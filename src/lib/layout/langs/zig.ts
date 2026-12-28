import type { BraceKind, BraceRole, FrameKind, Hooks, HostView, Lexer } from "../hooks.ts";
import type { Tok } from "../types.ts";
import { BASE_LAYOUT, BASE_LEX, BASE_SPACED } from "./base.ts";

const CONTAINERS = new Set<FrameKind | undefined>(["struct", "enum", "union", "opaque", "error"]);

function zigToken(lx: Lexer): boolean {
  if (lx.atBol && lx.starts("\\\\")) {
    lx.take("string", () => {
      while (lx.pos() < lx.source.length && lx.at() !== "\n") lx.bump();
    });
    return true;
  }
  if (lx.at() === "@") {
    const next = lx.at(1);
    if (next === '"') {
      lx.take("ident", () => {
        lx.bump(2);
        while (lx.pos() < lx.source.length && lx.at() !== "\n") {
          if (lx.at() === "\\") {
            lx.bump();
            if (lx.pos() < lx.source.length && lx.at() !== "\n") lx.bump();
            continue;
          }
          if (lx.at() === '"') {
            lx.bump();
            break;
          }
          lx.bump();
        }
      });
      return true;
    }
    if (/[A-Za-z_]/.test(next)) {
      lx.take("ident", () => {
        lx.bump();
        while (/[A-Za-z0-9_]/.test(lx.at())) lx.bump();
      });
      return true;
    }
    // A lone `@` is dropped, as before.
    lx.bump();
  }
  return false;
}

function zigBraceKind(code: Tok[], index: number): BraceKind {
  const prev = code[index - 1];
  if (!prev) return "stmt";
  if (prev.text === "=" || prev.text === "," || prev.text === "{" || prev.text === "." || prev.kind === "ident") return "init";
  return "stmt";
}

function zigKeepsColon(code: Tok[]): boolean {
  if (code.at(-1)?.text !== ":") return false;
  const name = code.at(-2);
  if (!name || name.kind !== "ident") return false;
  const before = code.at(-3);
  if (!before) return true;
  if (before.text === "=" || before.text === "=>" || before.text === "|") return true;
  return (
    before.kind === "keyword" &&
    ["return", "orelse", "else", "catch", "and", "or", "defer", "errdefer"].includes(before.text)
  );
}

/** A container line takes a comma unless it is a declaration (`fn`, `const`, `var`). */
function zigContainerLine(code: Tok[]): boolean {
  let i = 0;
  if (code[i]?.text === "pub" || code[i]?.text === "export") i++;
  if (code[i]?.text === "pub" || code[i]?.text === "export") i++;
  const head = code[i];
  if (head?.kind === "keyword" && ["fn", "const", "var", "test", "usingnamespace", "comptime"].includes(head.text)) return false;
  return code.length > 0;
}

function zigSuffixLine(code: Tok[]): boolean {
  const head = code[0]?.text;
  return head === "align" || head === "addrspace" || head === "linksection" || head === "callconv";
}

function zigSwitch(code: Tok[]): boolean {
  let paren = 0;
  for (const tok of code) {
    if (tok.text === "(") paren++;
    else if (tok.text === ")" && paren > 0) paren--;
    else if (paren === 0 && tok.kind === "keyword" && tok.text === "switch") return true;
  }
  return false;
}

const ZIG_CONTAINERS = new Set(["struct", "enum", "union", "opaque", "error"]);

/** `error{E}!T` and `struct { x: i32 }` inside a signature are types, not the block being opened. */
function zigInlineContainer(code: Tok[]): boolean {
  for (let i = 0; i < code.length; i++) {
    const tok = code[i];
    if (!tok || tok.kind !== "keyword" || !ZIG_CONTAINERS.has(tok.text)) continue;
    let paren = 0;
    for (let j = i + 1; j < code.length; j++) {
      const next = code[j];
      if (!next || next.text === ":") break;
      if (next.text === "(") paren++;
      else if (next.text === ")" && paren > 0) paren--;
      else if (next.text === "{" && paren === 0) return true;
    }
  }
  return false;
}

function zigHasFn(code: Tok[]): boolean {
  let paren = 0;
  for (const tok of code) {
    if (tok.text === "(") paren++;
    else if (tok.text === ")" && paren > 0) paren--;
    else if (paren === 0 && tok.kind === "keyword" && (tok.text === "fn" || tok.text === "test")) return true;
  }
  return false;
}

/** `union(enum)` and `enum(u2)` are containers. A following `(` otherwise means the keyword is a type in a signature. */
function zigParenContainer(code: Tok[], keyword: string): boolean {
  let paren = 0;
  for (let i = 0; i < code.length; i++) {
    const tok = code[i];
    if (!tok) continue;
    if (tok.text === "(") paren++;
    else if (tok.text === ")" && paren > 0) paren--;
    else if (paren === 0 && tok.kind === "keyword" && tok.text === keyword && code[i + 1]?.text === "(") return true;
  }
  return false;
}

/** A Zig block whose brace is the end of a declaration, return, or catch takes a semicolon. */
function zigValueSemi(code: Tok[]): boolean {
  let paren = 0;
  let sawEq = false;
  let sawReturn = false;
  let sawDecl = false;
  let sawCatch = false;
  for (const tok of code) {
    if (tok.text === "(") paren++;
    else if (tok.text === ")" && paren > 0) paren--;
    else if (paren === 0) {
      if (tok.text === "=") sawEq = true;
      if (tok.text === "return") sawReturn = true;
      if (tok.text === "const" || tok.text === "var") sawDecl = true;
      if (tok.text === "catch" || tok.text === "orelse") sawCatch = true;
    }
  }
  if (sawReturn || sawCatch) return true;
  if (sawEq && (sawDecl || !sawReturn)) return true;
  return false;
}

function zigBrace(view: HostView, index: number): BraceRole | null {
  const code = view.code;
  const prev = code[index - 1];
  if (!prev) return "keep";
  if (prev.text === "=" || prev.text === "," || prev.text === "{" || prev.text === ".") return "init";
  if (prev.text === "=>" || prev.text === "|" || prev.text === ")") return "colon";
  if (prev.text === ":" && code[index - 2]?.kind === "ident") return "colon";
  if (prev.text === "}" && (sawKeyword(code, index, "fn") || sawKeyword(code, index, "test"))) return "colon";
  if (["else", "orelse", "catch", "struct", "enum", "union", "opaque", "error", "comptime", "defer", "errdefer"].includes(prev.text)) {
    if (["struct", "enum", "union", "opaque", "error"].includes(prev.text) && containerBraceIsInline(view, index)) return "keep";
    return "colon";
  }
  if (prev.kind === "string") return "colon";
  if (prev.kind === "ident" || prev.kind === "keyword") {
    if (sawKeyword(code, index, "fn") || sawKeyword(code, index, "test")) return "colon";
    return "init";
  }
  return null;
}

/** A `{` after struct/enum/union/opaque/error is a type (`error{E}!T`) when the statement continues past the matching `}`. */
function containerBraceIsInline(view: HostView, brace: number): boolean {
  const close = view.match(brace, "{", "}");
  if (close < 0) return false;
  const next = view.code[close + 1];
  if (!next) return false;
  if (next.text === ";" || next.text === ",") return false;
  // `} align(4);` is the container's suffix, not a type that continues.
  if (next.text === "align" || next.text === "addrspace" || next.text === "linksection" || next.text === "callconv") return false;
  return true;
}

/** A comma ends a Zig statement unless it sits in a same-line switch item (`0, 1 =>`). */
function zigCommaEnds(view: HostView, comma: number): boolean {
  const code = view.code;
  const here = code[comma];
  if (!here) return true;
  let paren = 0;
  let bracket = 0;
  for (let k = comma + 1; k < code.length; k++) {
    const tok = code[k];
    if (!tok || tok.line !== here.line) return true;
    if (tok.text === "(") paren++;
    else if (tok.text === ")") {
      if (paren === 0) return true;
      paren--;
    } else if (tok.text === "[") bracket++;
    else if (tok.text === "]") {
      if (bracket === 0) return true;
      bracket--;
    } else if (paren === 0 && bracket === 0 && tok.text === "=>") return false;
    else if (paren === 0 && bracket === 0 && (tok.text === ";" || tok.text === "{" || tok.text === "}")) return true;
  }
  return true;
}

function sawKeyword(code: Tok[], brace: number, word: string): boolean {
  let paren = 0;
  let bracket = 0;
  let nest = 0;
  for (let k = brace - 1; k >= 0; k--) {
    const tok = code[k];
    if (!tok) continue;
    if (tok.text === ")") paren++;
    else if (tok.text === "(") {
      if (paren === 0) return false;
      paren--;
    } else if (tok.text === "}") nest++;
    else if (tok.text === "{") {
      if (nest === 0) return false;
      nest--;
    } else if (tok.text === "]") bracket++;
    else if (tok.text === "[") {
      if (bracket === 0) return false;
      bracket--;
    } else if (paren === 0 && bracket === 0 && nest === 0 && tok.text === ";") return false;
    else if (paren === 0 && bracket === 0 && nest === 0 && tok.kind === "keyword" && tok.text === word) return true;
  }
  return false;
}

export const ZIG_HOOKS: Hooks = {
  lex: { ...BASE_LEX, blockComments: false, numberSuffix: "none", token: zigToken },
  layout: {
    ...BASE_LAYOUT,
    ternary: false,
    opens: () => true,
    braceKind: zigBraceKind,
    suffix: (frame, code) => CONTAINERS.has(frame.kind) && zigSuffixLine(code),
    noGlue: (_code, head, top) => top === "switch" && head === "else",
    commaBody: (top, code) => top === "switch" || (CONTAINERS.has(top) && zigContainerLine(code)),
    keepsColon: zigKeepsColon,
    termBelow: (code) => code.length === 1 && code[0]?.kind === "string" && code[0].text.startsWith("\\\\"),
    frame(code, shape, top, inherited) {
      shape.wantsTail = false;
      if (zigInlineContainer(code)) shape.kind = "block";
      else if (shape.kind === "block" && !zigHasFn(code) && zigParenContainer(code, "union")) shape.kind = "union";
      else if (shape.kind === "block" && !zigHasFn(code) && zigParenContainer(code, "enum")) shape.kind = "enum";
      if (zigSwitch(code)) shape.kind = "switch";
      shape.valueSemi = zigValueSemi(code) || inherited;
      shape.commaChild = top === "switch";
    },
  },
  spaced: {
    ...BASE_SPACED,
    general: (code, index) => ["if", "while", "for", "switch", "catch", "synchronized", "try", "else"].includes(code[index]?.text ?? ""),
    controlBreaks: false,
    krBody: false,
    commaEnds: zigCommaEnds,
    header: (text) => text.replace(/:[ \t]*$/, ""),
    enumBody: (view, start, brace) => view.hasKeyword(start, brace, "enum") || view.code[brace - 1]?.text === "error",
    dropAfter: (_view, _start, _brace, next) => next?.text === ",",
    brace: zigBrace,
    inlineColon: true,
    label: () => false,
  },
};
