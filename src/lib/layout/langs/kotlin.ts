import type { Hooks, HostView, Lexer, LineView } from "../hooks.ts";
import type { Tok } from "../types.ts";
import { BASE_LAYOUT, BASE_LEX, BASE_SPACED, baseCommaBody, isLabelLine } from "./base.ts";

function identStart(ch: string | undefined): boolean {
  return !!ch && /[A-Za-z_]/.test(ch);
}

function identPart(ch: string | undefined): boolean {
  return !!ch && /[A-Za-z0-9_]/.test(ch);
}

function skipKotlinChar(lx: Lexer): void {
  if (lx.at() !== "'") return;
  lx.bump();
  if (lx.at() === "\\") {
    lx.bump();
    if (lx.pos() < lx.source.length && lx.at() !== "\n") lx.bump();
  } else if (lx.at() && lx.at() !== "'" && lx.at() !== "\n") {
    lx.bump();
  }
  if (lx.at() === "'") lx.bump();
}

function skipNestedComment(lx: Lexer): void {
  if (!(lx.at() === "/" && lx.at(1) === "*")) return;
  lx.bump();
  lx.bump();
  let depth = 1;
  while (lx.pos() < lx.source.length && depth > 0) {
    if (lx.at() === "/" && lx.at(1) === "*") {
      depth++;
      lx.bump();
      lx.bump();
      continue;
    }
    if (lx.at() === "*" && lx.at(1) === "/") {
      depth--;
      lx.bump();
      lx.bump();
      continue;
    }
    lx.bump();
  }
}

function skipKotlinInterpolation(lx: Lexer): void {
  if (lx.at() !== "$") return;
  lx.bump();
  if (lx.at() === "{") {
    lx.bump();
    let depth = 1;
    while (lx.pos() < lx.source.length && depth > 0) {
      if (lx.starts('"""')) {
        skipKotlinString(lx, true);
        continue;
      }
      if (lx.at() === '"') {
        skipKotlinString(lx, false);
        continue;
      }
      if (lx.at() === "'") {
        skipKotlinChar(lx);
        continue;
      }
      if (lx.at() === "/" && lx.at(1) === "/") {
        while (lx.pos() < lx.source.length && lx.at() !== "\n") lx.bump();
        continue;
      }
      if (lx.at() === "/" && lx.at(1) === "*") {
        skipNestedComment(lx);
        continue;
      }
      if (lx.at() === "{") {
        depth++;
        lx.bump();
        continue;
      }
      if (lx.at() === "}") {
        depth--;
        lx.bump();
        continue;
      }
      lx.bump();
    }
    return;
  }
  if (identStart(lx.at())) {
    lx.bump();
    while (identPart(lx.at())) lx.bump();
  }
}

/** Consumes one Kotlin string at i, including `$` interpolations. */
function skipKotlinString(lx: Lexer, triple: boolean): boolean {
  if (triple) {
    if (!lx.starts('"""')) return false;
    lx.bump();
    lx.bump();
    lx.bump();
    while (lx.pos() < lx.source.length) {
      if (lx.starts('"""')) {
        lx.bump();
        lx.bump();
        lx.bump();
        return true;
      }
      if (lx.at() === "$") {
        skipKotlinInterpolation(lx);
        continue;
      }
      lx.bump();
    }
    return false;
  }
  if (lx.at() !== '"') return false;
  lx.bump();
  while (lx.pos() < lx.source.length) {
    const c = lx.at();
    if (c === "\\") {
      lx.bump();
      if (lx.pos() < lx.source.length && lx.at() !== "\n") lx.bump();
      continue;
    }
    if (c === "\n") return false;
    if (c === '"') {
      lx.bump();
      return true;
    }
    if (c === "$") {
      skipKotlinInterpolation(lx);
      continue;
    }
    lx.bump();
  }
  return false;
}

function kotlinString(lx: Lexer): boolean {
  lx.take("string", () => {
    if (!skipKotlinString(lx, lx.starts('"""'))) lx.note("Unclosed string");
  });
  return true;
}

function kotlinPunct(lx: Lexer): boolean {
  if (lx.starts("?:")) {
    let k = lx.pos() + 2;
    const source = lx.source;
    while (source[k] === " " || source[k] === "\t") k++;
    const end = k >= source.length || source[k] === "\n" || source[k] === "\r" || source.startsWith("//", k);
    // `File?:` is a nullable type and the block colon. `a ?: b` is elvis.
    if (!end) {
      lx.take("punct", () => lx.bump(2));
      return true;
    }
  }
  const bang = lx.starts("!is") ? "!is" : lx.starts("!in") ? "!in" : "";
  if (bang && !identPart(lx.at(bang.length))) {
    lx.take("punct", () => lx.bump(bang.length));
    return true;
  }
  return false;
}

const KOTLIN_OPEN = new Set([
  "fun", "class", "interface", "object", "when", "if", "else", "for", "while", "do",
  "try", "catch", "finally", "init", "constructor", "companion", "where",
]);

/** A Kotlin block on the right of `=` or `return` is an expression. It closes with `};`. */
function kotlinValueSemi(code: Tok[]): boolean {
  let paren = 0;
  for (const tok of code) {
    if (tok.text === "(") paren++;
    else if (tok.text === ")" && paren > 0) paren--;
    else if (paren === 0 && (tok.text === "=" || tok.text === "return")) return true;
  }
  return false;
}

/** A line of annotations only (`@Mark`, `@file:JvmName("x")`). It belongs to the next declaration. */
function kotlinAnnotationOnly(code: Tok[]): boolean {
  let i = 0;
  let any = false;
  while (i < code.length) {
    if (code[i]?.text !== "@") return false;
    any = true;
    i++;
    while (i < code.length) {
      const tok = code[i];
      if (!tok) break;
      if (tok.kind === "ident" || tok.kind === "keyword" || tok.text === "." || tok.text === ":") {
        i++;
        continue;
      }
      break;
    }
    if (code[i]?.text === "(") {
      let depth = 0;
      for (; i < code.length; i++) {
        const tok = code[i];
        if (tok?.text === "(") depth++;
        else if (tok?.text === ")") {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        }
      }
      if (depth !== 0) return false;
    }
  }
  return any;
}

function kotlinOpens(code: Tok[], labelColon: boolean): boolean {
  if (isLabelLine(code)) return false;
  if (code.length === 1 && code[0]?.text === ":") return !labelColon;
  const prev = code[code.length - 2];
  if (prev && (prev.text === ")" || prev.text === "=>" || prev.text === "->")) return true;
  return code.some((t) => t.kind === "keyword" && KOTLIN_OPEN.has(t.text));
}

function memberLine(top: string | undefined, code: Tok[]): boolean {
  return top === "enum" && code[0]?.kind === "keyword";
}

function enumMemberNext(line: LineView): boolean {
  return (
    line.top === "enum" &&
    !memberLine(line.top, line.code) &&
    !line.opens &&
    line.ahead[0]?.kind === "keyword" &&
    line.aheadIndent === line.indent
  );
}

const KOTLIN_HEADER = new Set(["fun", "class", "interface", "object", "init", "constructor", "companion"]);
const KOTLIN_BREAK = new Set([
"fun", "class", "interface", "object", "val", "var", "init", "constructor", "companion",
"typealias", "if", "for", "while", "do", "try", "when", "return", "throw", "else", "catch", "finally",
]);
const KOTLIN_HANG = new Set([
"=", ".", "?.", "?:", "+", "-", "*", "/", "%", "&&", "||", ",", "->", "=>", "(", "[", "{", ":", "?", "!",
"==", "!=", "<", ">", "<=", ">=", "+=", "-=", "*=", "/=", "%=", "in", "is", "!in", "!is", "to", "by", "::",
]);

function kotlinBrace(view: HostView, index: number): "init" | "expr" | "colon" | "keep" {
  const prev = view.code[index - 1];
  if (!prev) return "keep";
  if (prev.text === "=" || prev.text === "," || prev.text === "{") return "init";
  if (prev.text === "->") return "colon";
  if ((prev.kind === "ident" || prev.text === ")") && kotlinEnumConstant(view, index)) return "colon";
  if (prev.text === ")") {
    const open = view.matchBack(index - 1, ")", "(");
    const before = open > 0 ? view.code[open - 1] : undefined;
    const call = before?.text ?? "";
    if (call === "when") return "colon";
    if (["if", "for", "while"].includes(call) && kotlinStmtHead(view, open)) return "colon";
    if (call === "fun" || call === "constructor" || kotlinSees(view, open, KOTLIN_HEADER)) return "colon";
    return "keep";
  }
  if (["else", "do", "finally", "init", "object", "class", "interface", "fun", "when"].includes(prev.text)) return "colon";
  if (prev.text === "try") return kotlinStmtHead(view, index) ? "colon" : "keep";
  if (kotlinSees(view, index, KOTLIN_HEADER)) return "colon";
  return "keep";
}

/** `{` after an enum constant (`RED { ... }` or `RED(1) { ... }`), not a trailing lambda. */
function kotlinEnumConstant(view: HostView, index: number): boolean {
  const prev = view.code[index - 1];
  if (!prev || (prev.kind !== "ident" && prev.text !== ")")) return false;
  let paren = 0;
  let bracket = 0;
  let nest = 0;
  for (let k = index - 1; k >= 0; k--) {
    const tok = view.code[k];
    if (!tok) continue;
    if (tok.text === ")") paren++;
    else if (tok.text === "(") {
      if (paren === 0) return false;
      paren--;
    } else if (tok.text === "]") bracket++;
    else if (tok.text === "[") {
      if (bracket === 0) return false;
      bracket--;
    } else if (tok.text === "}") nest++;
    else if (tok.text === "{") {
      if (nest > 0) {
        nest--;
        continue;
      }
      if (paren !== 0 || bracket !== 0) return false;
      return enumHeaderBefore(view, k);
    } else if (paren === 0 && bracket === 0 && nest === 0) {
      if (
        tok.text === "," ||
        tok.text === "." ||
        tok.text === ":" ||
        tok.text === "@" ||
        tok.text === "?" ||
        tok.kind === "ident" ||
        tok.kind === "number" ||
        tok.kind === "string"
      ) {
        continue;
      }
      return false;
    }
  }
  return false;
}

/** The `{` at `brace` opens an enum body (`enum class Color {`). */
function enumHeaderBefore(view: HostView, brace: number): boolean {
  let paren = 0;
  for (let k = brace - 1; k >= 0; k--) {
    const tok = view.code[k];
    if (!tok) continue;
    if (tok.text === ")") paren++;
    else if (tok.text === "(") {
      if (paren === 0) return false;
      paren--;
    } else if (paren === 0) {
      if (tok.text === "{" || tok.text === "}" || tok.text === ";") return false;
      if (tok.kind === "keyword" && tok.text === "enum") return true;
    }
  }
  return false;
}

/** True when a header word sits before this brace. Parameter lists do not hide `fun`. Stops at `=`, `;`, `{`, or `}`. */
function kotlinSees(view: HostView, from: number, words: ReadonlySet<string>): boolean {
  let paren = 0;
  let bracket = 0;
  for (let k = from - 1; k >= 0; k--) {
    const tok = view.code[k];
    if (!tok) continue;
    if (tok.text === ")") paren++;
    else if (tok.text === "(") {
      if (paren === 0) continue;
      paren--;
    } else if (tok.text === "]") bracket++;
    else if (tok.text === "[") {
      if (bracket === 0) continue;
      bracket--;
    } else if (paren === 0 && bracket === 0) {
      if (tok.text === "=" || tok.text === ";" || tok.text === "{" || tok.text === "}" || tok.text === "." || tok.text === "?.") return false;
      if (tok.kind === "keyword" && words.has(tok.text)) return true;
    }
  }
  return false;
}

/** The keyword before `(` (or before `{` for `try`) starts a statement, not `val x = if`. */
function kotlinStmtHead(view: HostView, open: number): boolean {
  let paren = 0;
  let bracket = 0;
  for (let k = open - 2; k >= 0; k--) {
    const tok = view.code[k];
    if (!tok) continue;
    if (tok.text === ")") paren++;
    else if (tok.text === "(") {
      if (paren === 0) return false;
      paren--;
    } else if (tok.text === "]") bracket++;
    else if (tok.text === "[") {
      if (bracket === 0) return false;
      bracket--;
    } else if (paren === 0 && bracket === 0) {
      if (tok.text === "@") continue;
      if (tok.text === ";" || tok.text === "{" || tok.text === "}") return true;
      return false;
    }
  }
  return true;
}

/** A newline ends a Kotlin statement when the next line starts a new one and the previous token does not hang. */
function kotlinLineBreak(view: HostView, j: number, start: number): boolean {
  const tok = view.code[j];
  const prev = view.code[j - 1];
  if (!tok || !prev) return false;
  if (tok.line <= prev.line) return false;
  /* An annotation at this column belongs to the next declaration.
     A deeper one (`class Foo` / `@Ann` / `constructor`) stays with the header. */
  if (tok.text === "@") {
    const head = view.code[start];
    if (!head || tok.col > head.col) return false;
    return !KOTLIN_HANG.has(prev.text);
  }
  if (!KOTLIN_BREAK.has(tok.text)) return false;
  if ((tok.text === "catch" || tok.text === "finally" || tok.text === "else") && prev.text === "}") return false;
  return !KOTLIN_HANG.has(prev.text);
}

/** Keep the semicolon that ends a Kotlin enum entry list (`BLUE; fun paint`). */
function kotlinEnumSemi(view: HostView, semi: number): boolean {
  const prev = view.code[semi - 1];
  const next = view.code[semi + 1];
  if (!prev || !next) return false;
  if (!(prev.kind === "ident" || prev.text === ")" || prev.text === "}")) return false;
  return (
    next.kind === "keyword" &&
    ["fun", "val", "var", "class", "init", "companion", "constructor", "object", "override", "const"].includes(next.text)
  );
}

export const KOTLIN_HOOKS: Hooks = {
  lex: { ...BASE_LEX, nestedComments: true, string: kotlinString, punct: kotlinPunct },
  layout: {
    ...BASE_LAYOUT,
    ternary: false,
    opens: kotlinOpens,
    braceKind: () => "stmt",
    beforeClose(frame, parent, indent, code) {
      if (frame.enumConst && parent?.kind === "enum" && indent === parent.bodyIndent) {
        if (code[0]?.kind === "keyword") frame.valueSemi = true;
        else frame.commaChild = true;
      }
    },
    noGlue: (code) => code.some((t) => t.text === "->"),
    commaBody: (top, code) => baseCommaBody(top) && !memberLine(top, code),
    // `RED:` is an enum constant body. A two-token ident colon is not a label here.
    forceOpen: (code, top) => top === "enum" && code[0]?.kind !== "keyword" && code.at(-1)?.text === ":",
    terminator(term, line) {
      const { code, ahead } = line;
      if (
        term === ";" &&
        (ahead[0]?.text === "get" || ahead[0]?.text === "set" || ahead[0]?.text === "where") &&
        code.some((t) => t.text === "val" || t.text === "var" || t.text === "fun")
      ) {
        term = "";
      }
      if (term === ";" && kotlinAnnotationOnly(code)) term = "";
      if (enumMemberNext(line)) {
        const lastText = code.at(-1)?.text;
        term = lastText === ";" || lastText === "," ? "" : ";";
      }
      return term;
    },
    commaToSemi: (line) => enumMemberNext(line) && line.code.at(-1)?.text === ",",
    frame(code, shape, top) {
      shape.wantsTail = false;
      if (code.some((t) => t.kind === "keyword" && t.text === "enum")) shape.kind = "enum";
      shape.valueSemi = kotlinValueSemi(code);
      shape.enumConst = top === "enum" && code[0]?.kind !== "keyword";
    },
  },
  spaced: {
    ...BASE_SPACED,
    general: (code, index) => code[index]?.text === "else" && code[index + 1]?.text === "->",
    controlBreaks: false,
    lineBreak: kotlinLineBreak,
    krBody: false,
    krDecl: false,
    keepSemi: kotlinEnumSemi,
    dropAfter: (view, _start, brace, next) => kotlinEnumConstant(view, brace) && next?.text === ",",
    listBreak: (view, index) => view.code[index]?.text === ";" && view.code[index + 1]?.kind === "keyword",
    brace: kotlinBrace,
    inlineColon: true,
    label: () => false,
  },
};
