import type { BraceKind, FrameKind, LayoutHooks, LexHooks, SpacedHooks } from "../hooks.ts";
import type { Tok } from "../types.ts";

export const DECL_START = new Set([
  "if", "else", "for", "while", "do", "switch", "return", "goto", "break", "continue",
  "case", "default", "sizeof", "typedef", "struct", "union", "enum", "int", "void", "char",
  "long", "short", "float", "double", "signed", "unsigned", "const", "static", "extern",
  "volatile", "inline", "auto", "register", "restrict", "_Bool", "_Complex", "_Imaginary",
]);

const HEADER_KEYWORDS = new Set([
  "else", "do", "struct", "union", "enum", "class", "interface", "record", "try", "finally",
]);

export function isLabelLine(code: Tok[]): boolean {
  const first = code[0];
  if (first && (first.text === "case" || first.text === "default")) return true;
  return code.length === 2 && code[0]?.kind === "ident" && code[1]?.text === ":";
}

export function baseOpens(code: Tok[], labelColon: boolean): boolean {
  if (isLabelLine(code)) return false;
  if (code.length === 1 && code[0]?.text === ":") return !labelColon;
  const prev = code[code.length - 2];
  if (prev && (prev.text === ")" || prev.text === "=>")) return true;
  return code.some((t) => HEADER_KEYWORDS.has(t.text));
}

export function baseBraceKind(code: Tok[], index: number, hangText: string): BraceKind {
  const prev = code[index - 1];
  if (!prev) return hangText === "=" || hangText === "," ? "init" : "stmt";
  if (prev.text === "=" || prev.text === "," || prev.text === "{") return "init";
  if (prev.text === "(") return "stmt";
  if (prev.text !== ")") return "stmt";
  let depth = 0;
  for (let i = index - 1; i >= 0; i--) {
    const tok = code[i];
    if (!tok) continue;
    if (tok.text === ")") depth++;
    else if (tok.text === "(") {
      depth--;
      if (depth === 0) {
        const before = code[i - 1];
        if (!before || before.text === "=" || before.text === "," || before.text === "return" || before.text === "(") return "init";
        if (before.text === "]" || before.text === "struct" || before.text === "union" || before.text === "enum") return "init";
        if (before.kind === "keyword" && DECL_START.has(before.text) && !["if", "while", "for", "switch"].includes(before.text)) return "init";
        return "stmt";
      }
    }
  }
  return "stmt";
}

export function baseCommaBody(top: FrameKind | undefined): boolean {
  return top === "switch" || top === "enum" || top === "error";
}

export function baseLabel(code: Tok[], index: number): boolean {
  const tok = code[index];
  return !!tok && tok.kind === "ident" && code[index + 1]?.text === ":";
}

export const BASE_LEX: LexHooks = {
  blockComments: true,
  nestedComments: false,
  digitSeparator: "_",
  numberSuffix: "plain",
  digraphDirective: false,
  unicodeIdentStart: true,
  unicodeEscape: false,
  foldCase: false,
};

export const BASE_LAYOUT: LayoutHooks = {
  beginEnd: false,
  directiveIndent: false,
  ternary: true,
  opens: baseOpens,
  braceKind: baseBraceKind,
  commaBody: baseCommaBody,
};

export const BASE_SPACED: SpacedHooks = {
  controlBreaks: true,
  statementExpr: false,
  krBody: true,
  krDecl: true,
  inlineColon: false,
  label: baseLabel,
};
