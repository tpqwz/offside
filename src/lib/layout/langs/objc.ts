import type { BraceKind, BraceRole, Hooks, HostView, Lexer } from "../hooks.ts";
import type { Tok } from "../types.ts";
import { BASE_LAYOUT, BASE_LEX, BASE_SPACED, isLabelLine } from "./base.ts";
import { C_HOOKS } from "./c.ts";

const AT_WORDS = new Set([
  "interface", "implementation", "protocol", "end", "class", "property",
  "optional", "required", "public", "private", "protected", "package",
  "try", "catch", "finally", "throw", "synchronized", "autoreleasepool",
  "selector", "encode", "defs", "YES", "NO", "true", "false", "import",
]);

const END_FRAME = new Set(["@interface", "@implementation", "@protocol"]);
function isWord(ch: string): boolean {
  return /[A-Za-z0-9_]/.test(ch);
}

function text(code: Tok[], i: number): string {
  return code[i]?.text ?? "";
}

function closeOf(code: Tok[], i: number, left: string, right: string): number {
  let depth = 0;
  for (let k = i; k < code.length; k++) {
    const t = text(code, k);
    if (t === left) depth++;
    else if (t === right && --depth === 0) return k;
  }
  return -1;
}

/** `@interface`, `@"…"`, `@selector`, and `@1` stay one token. */
function objcToken(lx: Lexer): boolean {
  if (lx.at() !== "@") return false;
  const next = lx.at(1);
  if (next === '"') {
    lx.take("string", () => {
      lx.bump(2);
      while (lx.pos() < lx.source.length) {
        const c = lx.at();
        if (c === "\\") {
          lx.bump();
          if (lx.pos() < lx.source.length) lx.bump();
          continue;
        }
        if (c === "\n") {
          lx.note("Unclosed string");
          return;
        }
        lx.bump();
        if (c === '"') return;
      }
      lx.note("Unclosed string");
    });
    return true;
  }
  if (/[A-Za-z_]/.test(next)) {
    let n = 1;
    while (isWord(lx.at(n))) n++;
    const word = lx.source.slice(lx.pos() + 1, lx.pos() + n);
    if (AT_WORDS.has(word)) {
      lx.take("keyword", () => lx.bump(n));
      return true;
    }
  }
  if (/[0-9]/.test(next)) {
    lx.take("number", () => {
      lx.bump();
      while (/[0-9A-Za-z._]/.test(lx.at())) lx.bump();
    });
    return true;
  }
  return false;
}

function methodHead(code: Tok[]): boolean {
  const first = text(code, 0);
  return first === "-" || first === "+";
}

function skipLead(code: Tok[]): number {
  let i = 0;
  while (i < code.length) {
    const t = text(code, i);
    if (t === "__attribute__" || t === "__attribute") {
      const end = closeOf(code, i + 1, "(", ")");
      if (end < 0) return i;
      i = end + 1;
      continue;
    }
    break;
  }
  return i;
}

function endFrameHead(code: Tok[]): boolean {
  const body = code.at(-1)?.text === ":" ? code.slice(0, -1) : code;
  const i = skipLead(body);
  return END_FRAME.has(text(body, i)) && body.at(-1)?.text !== ";";
}

function objcOpens(code: Tok[], labelColon: boolean): boolean {
  if (isLabelLine(code)) return false;
  if (code.length === 1 && code[0]?.text === ":") return !labelColon;
  if (methodHead(code) || endFrameHead(code)) return true;
  const first = text(code, 0);
  if (first === "@autoreleasepool" || first === "@synchronized" || first === "@try" || first === "@catch" || first === "@finally") return true;
  const prev = code[code.length - 2];
  if (prev && (prev.text === ")" || prev.text === "=>")) return true;
  return BASE_LAYOUT.opens(code, labelColon);
}

function insideBrackets(code: Tok[], index: number): boolean {
  let depth = 0;
  for (let k = 0; k < index; k++) {
    const t = text(code, k);
    if (t === "[") depth++;
    else if (t === "]" && depth > 0) depth--;
  }
  return depth > 0;
}

function objcBraceKind(code: Tok[], index: number, hangText: string): BraceKind {
  if (insideBrackets(code, index)) return "init";
  const prev = text(code, index - 1);
  if (prev === "^" || (prev === ")" && text(code, closeOfBack(code, index - 1) - 1) === "^")) return "stmt";
  if (END_FRAME.has(text(code, 0)) || methodHead(code)) return prev === "=" ? "init" : "stmt";
  return C_HOOKS.layout.braceKind(code, index, hangText);
}

function closeOfBack(code: Tok[], close: number): number {
  let depth = 0;
  for (let k = close; k >= 0; k--) {
    const t = text(code, k);
    if (t === ")") depth++;
    else if (t === "(" && --depth === 0) return k;
  }
  return -1;
}

function objcBreaks(code: Tok[], ahead: Tok[], _statement: Tok[]): boolean {
  const next = text(ahead, 0);
  const last = code.at(-1)?.text ?? "";
  if (text(code, 0) === "[" && text(code, 1) !== "[") return true;
  if (next === "[" && text(ahead, 1) !== "[" && last === "]") return true;
  if (methodHead(code) && last !== ":" && (next === "__attribute__" || next === "__attribute" || next.startsWith("@") || next === "-" || next === "+")) return true;
  if (END_FRAME.has(next) && (text(code, 0) === "__attribute__" || text(code, 0) === "__attribute")) return false;
  if (next !== "-" && next !== "+" && next !== "@end" && next !== "@property" && !END_FRAME.has(next)) return false;
  return code.length > 0 && last !== "," && last !== "(" && last !== "[";
}

function objcContinues(code: Tok[], ahead: Tok[], statement: Tok[]): boolean {
  if (ahead.length === 0) return false;
  if (!methodHead(statement) && !methodHead(code)) return false;
  const next = text(ahead, 0);
  if (next === "-" || next === "+" || next === "@end" || END_FRAME.has(next) || next === "@property") return false;
  if (code.at(-1)?.text === ";" || code.at(-1)?.text === "{") return false;
  return (ahead[0]?.col ?? 0) > (statement[0]?.col ?? 0) || next === ":" || next === "(" || ahead[0]?.kind === "ident";
}

function statementStart(view: HostView, index: number): number {
  const code = view.code;
  let k = index - 1;
  while (k >= 0) {
    const t = text(code, k);
    if (t === ";" || t === "{" || t === "}" || t === "@end" || END_FRAME.has(t)) break;
    if (t === "-" || t === "+") {
      k--;
      break;
    }
    if (t === ")" || t === "]") {
      const open = view.matchBack(k, t, t === ")" ? "(" : "[");
      if (open < 0) break;
      k = open - 1;
      continue;
    }
    k--;
  }
  return k + 1;
}

function blockFollowedByBracket(view: HostView, close: number): boolean {
  const next = view.code[close + 1];
  return next?.text === "]";
}

function objcBrace(view: HostView, index: number): BraceRole | null {
  const code = view.code;
  const close = view.match(index, "{", "}");
  if (close < 0) return "keep";
  if (insideBrackets(code, index) || blockFollowedByBracket(view, close)) return "keep";
  const start = statementStart(view, index);
  const head = code.slice(start, index);
  if (END_FRAME.has(text(head, 0))) return "keep";
  if (methodHead(head)) return "colon";
  const prev = code[index - 1];
  if (prev?.text === "^") return "colon";
  if (prev?.text === ")") {
    const open = view.matchBack(index - 1, ")", "(");
    if (open > 0 && text(code, open - 1) === "^") {
      const after = text(code, close + 1);
      if (after === "]" || after === ")" || after === "," || after === ";") return after === ";" ? "colon" : "keep";
      return "colon";
    }
  }
  if (text(head, 0) === "@autoreleasepool" || text(head, 0) === "@try" || text(head, 0) === "@finally") return "colon";
  if (text(head, 0) === "@synchronized" || text(head, 0) === "@catch") return "colon";
  return objcBraceFallback(view, index);
}

function objcBraceFallback(view: HostView, index: number): BraceRole | null {
  const prev = view.code[index - 1];
  if (prev?.text === ")" || prev?.kind === "ident") {
    const start = statementStart(view, index);
    if (methodHead(view.code.slice(start, index))) return "colon";
  }
  return null;
}

function stmtKind(word: string): string {
  if (word === "@try" || word === "@autoreleasepool") return "try";
  if (word === "@catch" || word === "@synchronized") return word === "@catch" ? "catch" : "synchronized";
  if (word === "@finally") return "finally";
  return word;
}

export const OBJC_HOOKS: Hooks = {
  lex: {
    ...BASE_LEX,
    digitSeparator: "'",
    numberSuffix: "c",
    digraphDirective: true,
    unicodeEscape: true,
    punct: C_HOOKS.lex.punct,
    token: objcToken,
  },
  layout: {
    ...BASE_LAYOUT,
    directiveIndent: true,
    opens: objcOpens,
    braceKind: objcBraceKind,
    continues: objcContinues,
    breaks: objcBreaks,
    wholeHeader: true,
    endFrame: endFrameHead,
    frame(code, shape) {
      if (code.some((tok) => tok.text === "^")) shape.valueSemi = true;
    },
    terminator(term, line) {
      if (line.code[0]?.text === "@end") return "";
      return term;
    },
  },
  spaced: {
    ...BASE_SPACED,
    statementExpr: true,
    krBody: false,
    krDecl: false,
    inlineColon: true,
    brace: objcBrace,
    stmtKind,
    endFrame: (code, index) => END_FRAME.has(text(code, index)),
    aggregate: (view, start, brace) => view.hasAggregate(start, brace),
    dropAfter: (view, start, brace, next) => next?.text === ";" && view.code.slice(start, brace).some((tok) => tok.text === "^"),
    bareBody: true,
    keepEmpty: true,
    keepStrings: true,
    lineBreak(view, index, start) {
      const next = text(view.code, index);
      if (index > start && (next === "-" || next === "+" || next === "@end" || END_FRAME.has(next) || next === "@property")) {
        const prev = view.code[index - 1];
        return !!prev && view.code[index]!.line > prev.line;
      }
      return false;
    },
  },
};
