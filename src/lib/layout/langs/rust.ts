import type { BraceKind, BraceRole, FrameKind, FrameShape, Hooks, HostView, Lexer, LineView } from "../hooks.ts";
import type { Tok } from "../types.ts";
import { BASE_LAYOUT, BASE_LEX, BASE_SPACED, isLabelLine } from "./base.ts";

const OPERATORS = [
  "<<=", ">>=", "..=", "...", "=>", "==", "!=", "<=", ">=", "&&", "||",
  "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<", ">>", "->", "::", "..",
];

const OPEN = new Set([
  "fn", "impl", "struct", "enum", "union", "trait", "mod", "if", "else", "match",
  "loop", "while", "for", "unsafe", "async", "const", "static", "move",
]);

const ITEM_SEMI = new Set([
  "let", "const", "static", "type", "use", "mod", "extern", "fn", "struct", "enum",
  "union", "trait", "impl", "pub", "crate",
]);

const PREFIX = new Set(["pub", "unsafe", "async", "const", "default", "extern", "move"]);

function isWord(ch: string): boolean {
  return /[A-Za-z0-9_]/.test(ch);
}

function identStart(ch: string): boolean {
  return /[A-Za-z_]/.test(ch) || ch.charCodeAt(0) > 127;
}

function text(code: Tok[], i: number): string {
  return code[i]?.text ?? "";
}

function skipAttrs(code: Tok[], i: number): number {
  while (i < code.length && (text(code, i) === "#" || text(code, i) === "#!")) {
    i++;
    if (text(code, i) === "[") {
      let depth = 0;
      for (; i < code.length; i++) {
        if (text(code, i) === "[") depth++;
        else if (text(code, i) === "]") {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        }
      }
    }
  }
  return i;
}

function skipPrefix(code: Tok[]): number {
  let i = skipAttrs(code, 0);
  while (i < code.length && PREFIX.has(text(code, i))) {
    if (text(code, i) === "pub" && text(code, i + 1) === "(") {
      let depth = 0;
      i++;
      for (; i < code.length; i++) {
        if (text(code, i) === "(") depth++;
        else if (text(code, i) === ")") {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        }
      }
      continue;
    }
    i++;
  }
  return i;
}

function headWord(code: Tok[]): string {
  return text(code, skipPrefix(code));
}

function rustRawOrByte(lx: Lexer): boolean {
  const source = lx.source;
  const start = lx.pos();
  let k = start;
  if (source.startsWith("br", k) || source.startsWith("cr", k)) k += 2;
  else if (source[k] === "b" || source[k] === "c" || source[k] === "r") k++;
  else return false;
  let hashes = 0;
  if (source[k] === "r" || (k === start && source[k] === "r")) {
    if (source[k] === "r") k++;
    while (source[k] === "#") {
      hashes++;
      k++;
    }
    if (source[k] !== '"') {
      // `r#type` is a raw identifier, not a string.
      if (hashes > 0 && identStart(source[k] ?? "")) {
        lx.take("ident", () => {
          lx.bump(k - start);
          while (isWord(lx.at()) || (lx.at().charCodeAt(0) > 127)) lx.bump();
        });
        return true;
      }
      return false;
    }
    lx.take("string", () => {
      lx.bump(k - start + 1);
      const close = `"${"#".repeat(hashes)}`;
      while (lx.pos() < source.length) {
        if (lx.starts(close)) {
          lx.bump(close.length);
          return;
        }
        lx.bump();
      }
      lx.note("Unclosed string");
    });
    return true;
  }
  if (source[k] === '"') {
    lx.take("string", () => {
      lx.bump(k - start + 1);
      while (lx.pos() < source.length) {
        const c = lx.at();
        if (c === "\\") {
          lx.bump();
          if (lx.pos() < source.length) lx.bump();
          continue;
        }
        if (c === "\n") break;
        lx.bump();
        if (c === '"') return;
      }
      lx.note("Unclosed string");
    });
    return true;
  }
  if (source[k] === "'" && (source[start] === "b")) {
    lx.take("char", () => {
      lx.bump(k - start + 1);
      if (lx.at() === "\\") {
        lx.bump();
        if (lx.pos() < source.length && lx.at() !== "\n") lx.bump();
      } else if (lx.at() && lx.at() !== "'" && lx.at() !== "\n") {
        lx.bump();
      }
      if (lx.at() === "'") lx.bump();
      else lx.note("Unclosed string");
    });
    return true;
  }
  return false;
}

/** Lifetimes `'a` stay identifiers. Character literals keep their quotes. */
function rustLifetimeOrChar(lx: Lexer): boolean {
  if (lx.at() !== "'") return false;
  const next = lx.at(1);
  if (next === "\\") {
    lx.take("char", () => {
      lx.bump();
      lx.bump();
      if (lx.pos() < lx.source.length && lx.at() !== "\n") lx.bump();
      if (lx.at() === "'") lx.bump();
      else lx.note("Unclosed string");
    });
    return true;
  }
  if (identStart(next) || next === "_") {
    let n = 2;
    while (isWord(lx.at(n)) || (lx.at(n).charCodeAt(0) > 127)) n++;
    if (lx.at(n) === "'" && n === 2) {
      lx.take("char", () => lx.bump(3));
      return true;
    }
    lx.take("ident", () => lx.bump(n));
    return true;
  }
  if (next && next !== "'" && next !== "\n") {
    lx.take("char", () => {
      lx.bump(2);
      if (lx.at() === "'") lx.bump();
      else lx.note("Unclosed string");
    });
    return true;
  }
  return false;
}

function rustToken(lx: Lexer): boolean {
  if (rustRawOrByte(lx)) return true;
  return rustLifetimeOrChar(lx);
}

function rustOpens(code: Tok[], labelColon: boolean): boolean {
  if (isLabelLine(code)) return false;
  if (code.length === 2 && code[0]?.text.startsWith("'") && code[1]?.text === ":") return false;
  if (code.length === 1 && code[0]?.text === ":") return !labelColon;
  if (code.at(-1)?.text !== ":") return false;
  const prev = code[code.length - 2];
  if (prev && (prev.text === ")" || prev.text === "=>" || prev.text === "]" || prev.kind === "ident" || prev.kind === "keyword" || prev.kind === "string")) {
    return true;
  }
  return code.some((tok) => tok.kind === "keyword" && OPEN.has(tok.text));
}

function rustBraceKind(code: Tok[], index: number): BraceKind {
  const prev = text(code, index - 1);
  if (prev === "=" || prev === "," || prev === "(" || prev === "[" || prev === "{" || prev === ":" || prev === "!") return "init";
  if (prev === "->" || prev === "=>") return "stmt";
  const head = headWord(code);
  if (["struct", "enum", "union", "impl", "trait", "mod", "fn", "if", "else", "match", "loop", "while", "for", "unsafe", "async"].includes(head)) {
    if (prev === "=") return "init";
    return "stmt";
  }
  if (code[index - 1]?.kind === "ident" || prev === ">") return "init";
  return "stmt";
}

function anglesBalance(code: Tok[]): boolean {
  let depth = 0;
  for (const tok of code) {
    if (tok.text === "<") depth++;
    else if (tok.text === ">") {
      if (depth === 0) return false;
      depth--;
    } else if (tok.text === ">>") {
      if (depth < 2) return depth === 0;
      depth -= 2;
    }
  }
  return depth === 0;
}

function rustFinished(code: Tok[]): boolean {
  const last = code.at(-1)?.text ?? "";
  return (last === ">" || last === ">>") && anglesBalance(code);
}

function rustContinues(code: Tok[], ahead: Tok[]): boolean {
  const next = text(ahead, 0);
  if (next === "where" || next === "->" || next === "=>") return true;
  if (text(code, 0) === "where") return next !== "" && next !== "{" && next !== ":";
  return false;
}

function attributeOnly(code: Tok[]): boolean {
  if (code.length === 0) return false;
  if (text(code, 0) !== "#" && text(code, 0) !== "#!") return false;
  return true;
}

function needsSemi(code: Tok[]): boolean {
  const head = headWord(code);
  if (ITEM_SEMI.has(head) || ITEM_SEMI.has(text(code, 0))) return true;
  if (head === "fn" || text(code, 0) === "fn") return true;
  return false;
}

function lastInBlock(line: LineView): boolean {
  if (line.top !== "block" && line.top !== undefined) return false;
  if (line.ahead.length === 0) return line.top === "block";
  return line.aheadIndent > 0 && line.aheadIndent < line.indent;
}

function rustTerminator(term: ";" | "," | "", line: LineView): ";" | "," | "" {
  if (attributeOnly(line.code)) return "";
  if (term === ";" && line.code.at(-1)?.text === "}" && line.top === undefined) return "";
  if (term === ";" && lastInBlock(line) && !needsSemi(line.code) && line.code.at(-1)?.text !== ";") return "";
  return term;
}

function rustCommaBody(top: FrameKind | undefined, code: Tok[]): boolean {
  if (top === "switch" || top === "enum") return true;
  if (top === "struct" || top === "union") {
    const head = headWord(code);
    return head !== "fn" && head !== "pub" && text(code, 0) !== "fn";
  }
  return false;
}

function rustMatch(code: Tok[]): boolean {
  let paren = 0;
  for (const tok of code) {
    if (tok.text === "(") paren++;
    else if (tok.text === ")" && paren > 0) paren--;
    else if (paren === 0 && tok.kind === "keyword" && tok.text === "match") return true;
  }
  return false;
}

function rustValueSemi(code: Tok[]): boolean {
  let paren = 0;
  for (const tok of code) {
    if (tok.text === "(") paren++;
    else if (tok.text === ")" && paren > 0) paren--;
    else if (paren === 0 && (tok.text === "=" || tok.text === "return")) return true;
  }
  return false;
}

function rustFrame(code: Tok[], shape: FrameShape, top: FrameKind | undefined, inherited: boolean): void {
  shape.wantsTail = false;
  shape.semiOnClose = false;
  const head = headWord(code);
  if (head === "struct") shape.kind = "struct";
  else if (head === "union") shape.kind = "union";
  else if (head === "enum") shape.kind = "enum";
  else if (rustMatch(code)) shape.kind = "switch";
  shape.valueSemi = rustValueSemi(code) || inherited;
  shape.commaChild = top === "switch";
}

function inMacro(code: Tok[], brace: number): boolean {
  let paren = 0;
  let bracket = 0;
  let nest = 0;
  for (let k = brace - 1; k >= 0; k--) {
    const t = text(code, k);
    if (t === ")") paren++;
    else if (t === "(") {
      if (paren === 0) break;
      paren--;
    } else if (t === "]") bracket++;
    else if (t === "[") {
      if (bracket === 0) break;
      bracket--;
    } else if (t === "}") nest++;
    else if (t === "{") {
      if (nest === 0) break;
      nest--;
    } else if (paren === 0 && bracket === 0 && nest === 0 && t === "!") return true;
    else if (paren === 0 && bracket === 0 && nest === 0 && (t === ";" || t === "=")) break;
  }
  return false;
}

function statementStart(view: HostView, index: number): number {
  const code = view.code;
  let k = index - 1;
  while (k >= 0) {
    const t = text(code, k);
    if (t === ";" || t === "{" || t === "}" || t === ",") break;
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

function rustBrace(view: HostView, index: number): BraceRole | null {
  const code = view.code;
  const close = view.match(index, "{", "}");
  if (close < 0) return "keep";
  if (inMacro(code, index)) return "keep";
  const prev = code[index - 1];
  if (!prev) return "keep";
  if (prev.text === "!") return "keep";
  // Closures and blocks inside a call stay braced.
  let paren = 0;
  let bracket = 0;
  for (let k = 0; k < index; k++) {
    const t = text(code, k);
    if (t === "(") paren++;
    else if (t === ")" && paren > 0) paren--;
    else if (t === "[") bracket++;
    else if (t === "]" && bracket > 0) bracket--;
  }
  if (paren > 0 || bracket > 0) return "keep";
  const start = statementStart(view, index);
  const head = code.slice(start, index);
  const word = headWord(head);
  if (rustMatch(head) || head.some((tok) => tok.kind === "keyword" && ["if", "loop", "while", "for"].includes(tok.text))) {
    if (prev.text === "=" || prev.text === "," || prev.text === "(") return "init";
    return "colon";
  }
  if (prev.text === "=" || prev.text === ",") return "init";
  if (prev.text === "=>") return "colon";
  if (["if", "else", "match", "loop", "while", "for", "unsafe", "async", "impl", "trait", "mod", "fn"].includes(word)) return "colon";
  if (word === "struct" || word === "enum" || word === "union") {
    // Tuple structs use `(`; a `{` after the name is the field list.
    if (head.some((tok) => tok.text === "(") && prev.text === ")") return "keep";
    return "colon";
  }
  if (prev.text === ")" || prev.text === ">" || prev.kind === "ident" || prev.kind === "keyword") {
    if (word === "let" || prev.text === "=") return "init";
    return "init";
  }
  if (prev.text === "|") return "colon";
  return "keep";
}

function rustCommaEnds(view: HostView, comma: number): boolean {
  const code = view.code;
  let paren = 0;
  let bracket = 0;
  let nest = 0;
  for (let k = comma; k >= 0; k--) {
    const t = text(code, k);
    if (t === ")") paren++;
    else if (t === "(") {
      if (paren === 0) return true;
      paren--;
    } else if (t === "]") bracket++;
    else if (t === "[") {
      if (bracket === 0) return true;
      bracket--;
    } else if (t === "}") nest++;
    else if (t === "{") {
      if (nest > 0) {
        nest--;
        continue;
      }
      const start = statementStart(view, k);
      const head = code.slice(start, k);
      const word = headWord(head);
      return word === "match" || word === "struct" || word === "enum" || word === "union" || rustMatch(head);
    } else if (paren === 0 && bracket === 0 && nest === 0 && (t === ";" || t === "=")) return false;
  }
  return false;
}

function rustDropAfter(view: HostView, start: number, brace: number, next: Tok | undefined): boolean {
  if (next?.text !== ",") return false;
  const head = view.code.slice(start, brace);
  return headWord(head) === "match" || text(head, head.length - 1) === "=>" || rustMatch(head) || view.code[brace - 1]?.text === "=>";
}

function rustLineBreak(view: HostView, index: number, start: number): boolean {
  const tok = view.code[index];
  const prev = view.code[index - 1];
  if (!tok || !prev || tok.line <= prev.line) return false;
  if (prev.text === "}" && tok.text !== "else" && tok.text !== "," && tok.text !== ";" && tok.text !== ")" && tok.text !== "?" && tok.text !== ".") {
    return true;
  }
  if (prev.text === "]" && tok.line > prev.line && tok.text !== "(" && tok.text !== "[" && tok.text !== "." && tok.text !== "?") return true;
  return false;
}

export const RUST_HOOKS: Hooks = {
  lex: {
    ...BASE_LEX,
    nestedComments: true,
    numberSuffix: "cpp",
    operators: OPERATORS,
    token: rustToken,
  },
  layout: {
    ...BASE_LAYOUT,
    ternary: false,
    opens: rustOpens,
    braceKind: rustBraceKind,
    continues: rustContinues,
    finished: rustFinished,
    commaBody: rustCommaBody,
    terminator: rustTerminator,
    frame: rustFrame,
    wholeHeader: true,
  },
  spaced: {
    ...BASE_SPACED,
    general: () => true,
    controlBreaks: false,
    krBody: false,
    krDecl: false,
    commaEnds: rustCommaEnds,
    dropAfter: rustDropAfter,
    brace: rustBrace,
    inlineColon: true,
    label: () => false,
    lineBreak: rustLineBreak,
    enumBody: (view, start, brace) => view.hasKeyword(start, brace, "enum"),
    keepStrings: true,
    keepEmpty: true,
    flatStatement: (text) => /macro_rules\s*!/.test(text) || /!\s*[\[({]/.test(text),
  },
};
