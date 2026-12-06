import { lex } from "./lex.ts";
import { MODIFIER } from "./pascal.ts";
import { PROFILES } from "./languages.ts";
import type { LangId, LayoutEvent, LayoutNote, LayoutResult, OutLine, OutSegment, Profile, Tok } from "./types.ts";

const HANGING = new Set([
  "+", "-", "*", "/", "%", "=", "<", ">", "!", "&", "|", "^", "~", "?", ":", ",", ".", "\\",
  "==", "!=", "<=", ">=", "&&", "||", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=",
  "<<", ">>", ">>>", "->", "=>", "?.", "?:", "??", "::", "<<=", ">>=", ">>>=",
]);

const CONT_START = new Set([
  "+", "-", "/", "%", "?", "<", ">", "=",
  "==", "!=", "<=", ">=", "&&", "||", "<<", ">>", ">>>",
  "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<=", ">>=", ">>>=",
  "->", ".", "|", "^", "?:",
]);

const TYPE_PREFIX = new Set([
  "auto", "char", "const", "double", "enum", "extern", "float", "inline",
  "int", "long", "register", "restrict", "short", "signed", "static", "struct",
  "typedef", "union", "unsigned", "void", "volatile", "_Bool", "_Complex", "_Imaginary",
  "bool", "constexpr", "thread_local", "_Thread_local", "__thread",
  "typeof", "typeof_unqual", "__typeof__", "__typeof_unqual__", "__auto_type",
  "_Atomic", "_BitInt", "__int128", "__complex__", "__signed__", "__unsigned__",
  "alignas", "_Alignas", "_Noreturn", "noreturn", "__inline__", "__restrict__",
]);

const SPEC_CALL = new Set([
  "typeof", "typeof_unqual", "__typeof__", "__typeof_unqual__",
  "_Atomic", "_BitInt", "alignas", "_Alignas", "alignof", "_Alignof",
  "__alignof__", "__alignof",
]);

const ATTR_NAME = new Set(["__attribute__", "__attribute", "__declspec"]);

function skipGroup(tokens: Tok[], index: number, open: string, close: string): number {
  if (tokens[index]?.text !== open) return index;
  let depth = 0;
  for (let i = index; i < tokens.length; i++) {
    const text = tokens[i]?.text;
    if (text === open) depth++;
    else if (text === close) {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return tokens.length;
}

function stripAttributeTokens(tokens: Tok[]): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i];
    if (!tok) break;
    if (ATTR_NAME.has(tok.text) || SPEC_CALL.has(tok.text)) {
      const next = skipGroup(tokens, i + 1, "(", ")");
      i = next === i + 1 ? i + 1 : next;
      continue;
    }
    if (tok.text === "[" && tokens[i + 1]?.text === "[") {
      i = skipGroup(tokens, i, "[", "]");
      continue;
    }
    out.push(tok);
    i++;
  }
  return out;
}

function isAttributeLine(tokens: Tok[]): boolean {
  let i = 0;
  let saw = false;
  while (i < tokens.length) {
    const tok = tokens[i];
    if (!tok) break;
    if (tok.text === "[") {
      const next = skipGroup(tokens, i, "[", "]");
      if (next === i) return false;
      i = next;
      saw = true;
      continue;
    }
    if (ATTR_NAME.has(tok.text)) {
      const next = skipGroup(tokens, i + 1, "(", ")");
      if (next === i + 1) return false;
      i = next;
      saw = true;
      continue;
    }
    if (tok.text === "alignas" || tok.text === "_Alignas") {
      const next = skipGroup(tokens, i + 1, "(", ")");
      if (next === i + 1) return false;
      i = next;
      saw = true;
      continue;
    }
    return false;
  }
  return saw;
}

function attributeContinues(code: Tok[], ahead: Tok[]): boolean {
  if (!isAttributeLine(code) || ahead.length === 0) return false;
  const head = ahead[0]?.text ?? "";
  return !["case", "default", "if", "for", "while", "switch", "return", "goto", "break", "continue", "do", "else"].includes(head);
}

/** A following attribute belongs to this declaration, unless it is a statement attribute such as [[fallthrough]]. */
function attributeSuffix(ahead: Tok[], after: Tok[]): boolean {
  if (ahead.length === 0) return false;
  const body = ahead.at(-1)?.text === ":" ? ahead.slice(0, -1) : ahead;
  if (!isAttributeLine(body)) return false;
  if (ahead.at(-1)?.text === ":") return true;
  return attributeContinues(body, after);
}

function specifierContinues(code: Tok[], ahead: Tok[]): boolean {
  const name = code[0]?.text ?? "";
  if (!SPEC_CALL.has(name) || code.at(-1)?.text !== ")") return false;
  const first = ahead[0];
  return !!first && (first.kind === "ident" || first.kind === "keyword" || first.text === "*" || first.text === "[");
}

const COLON_HEADER = new Set([
  "else", "do", "struct", "union", "enum", "try", "finally", "class", "interface", "record",
]);

interface LogicalLine {
  no: number;
  lead: string;
  gaps: string[];
  tokens: Tok[];
  trailing: string;
}

interface Frame {
  headerIndent: number;
  bodyIndent: number;
  semiOnClose: boolean;
  /** Zig: the closing brace also ends a const, var, return, or assignment. */
  valueSemi: boolean;
  /** Zig: this block is a switch prong, so it closes with `},`. */
  commaChild: boolean;
  name: string;
  kind: "enum" | "struct" | "union" | "block" | "opaque" | "error" | "switch";
  wantsTail: boolean;
  line: number;
  opener: "{" | "begin" | "none";
  closer: "}" | "end" | "until" | "none";
  delayedBegin: boolean;
  bodyStarted: boolean;
  dot: boolean;
  asm: boolean;
  keepOpen: boolean;
  /** Set when a Pascal try has already taken except or finally. */
  arm: string;
  /** Unclosed `{$if...}` emitted before a delayed `begin`. */
  condDepth: number;
  /** Unclosed `{$if...}` emitted inside this frame's body. Their `{$endif}` stays before `end`. */
  bodyCond: number;
  /** Body begin/end live inside `{$IF}` branches, so the routine must not grow its own. */
  skipShell: boolean;
  /** `procedure ...; assembler` — the body is `asm`, not an inserted `begin`. */
  assembler: boolean;
  /** Kotlin enum constant with a class body. Closes with `},` or `};`. */
  kotlinEnumConst?: boolean;
  /** A JavaScript method inside an object literal. Its body is not another field. */
  hidesInit?: boolean;
}

function groupLines(source: string, tokens: Tok[]): LogicalLine[] {
  const lines: LogicalLine[] = [];
  let pos = 0;
  let lineNo = 1;
  let current: LogicalLine | null = null;

  function flush(): void {
    if (current) lines.push(current);
    current = null;
  }

  function applyGap(gap: string, tok: Tok | null): void {
    const parts = gap.split("\n");
    if (parts.length === 1) {
      if (tok) {
        if (!current) current = { no: lineNo, lead: "", gaps: [], tokens: [], trailing: "" };
        if (current.tokens.length === 0) {
          current.lead += parts[0];
          current.gaps.push("");
        } else {
          current.gaps.push(parts[0]);
        }
        current.tokens.push(tok);
      } else if (current) {
        current.trailing += parts[0];
      } else if (parts[0].length) {
        current = { no: lineNo, lead: parts[0], gaps: [], tokens: [], trailing: "" };
      }
      return;
    }

    if (current) {
      current.trailing += parts[0];
      flush();
    } else {
      lines.push({ no: lineNo, lead: parts[0], gaps: [], tokens: [], trailing: "" });
    }
    for (let p = 1; p < parts.length - 1; p++) {
      lineNo++;
      lines.push({ no: lineNo, lead: parts[p], gaps: [], tokens: [], trailing: "" });
    }
    lineNo++;
    const lead = parts[parts.length - 1] ?? "";
    if (tok) {
      current = { no: lineNo, lead, gaps: [""], tokens: [tok], trailing: "" };
    } else if (lead.length > 0) {
      current = { no: lineNo, lead, gaps: [], tokens: [], trailing: "" };
    } else {
      current = null;
    }
  }

  for (const tok of tokens) {
    applyGap(source.slice(pos, tok.start), tok);
    // A comment, string, or directive keeps its newlines inside the token.
    // The gap splitter never sees them, so later lines would map short.
    const body = source.slice(tok.start, tok.end);
    for (let c = 0; c < body.length; c++) {
      if (body[c] === "\n") lineNo++;
    }
    pos = tok.end;
  }
  applyGap(source.slice(pos), null);
  flush();
  return lines;
}

function codeTokens(line: LogicalLine): Tok[] {
  return line.tokens.filter((t) => t.kind !== "comment");
}

function lineKind(line: LogicalLine): "blank" | "comment" | "directive" | "code" {
  if (line.tokens.length === 0) return "blank";
  const code = codeTokens(line);
  if (code.length === 0) return "comment";
  if (code[0]?.kind === "directive") return "directive";
  return "code";
}

function condKind(text: string): "open" | "close" | "mid" | "other" {
  const body = text.trim().toLowerCase();
  if (/^\{\$\s*(if|ifdef|ifndef|ifopt|ifc)\b/.test(body)) return "open";
  if (/^\{\$\s*(endif|ifend)\b/.test(body)) return "close";
  if (/^\{\$\s*(else|elseif)\b/.test(body)) return "mid";
  if (/^#\s*(if|ifdef|ifndef)\b/.test(body)) return "open";
  if (/^#\s*(endif)\b/.test(body)) return "close";
  if (/^#\s*(else|elifdef|elifndef|elif)\b/.test(body)) return "mid";
  return "other";
}

function indentOf(line: LogicalLine): number {
  const code = codeTokens(line);
  return code[0]?.col ?? 1;
}

function headerName(tokens: Tok[]): string {
  const control = new Set(["if", "else", "otherwise", "while", "for", "with", "on", "repeat", "case", "try"]);
  const paren = tokens.findIndex((t) => t.text === "(");
  if (paren > 0) {
    const prev = tokens[paren - 1];
    // `if (` is a condition. A later call (`Assigned (`) is not the frame name:
    // that name is not a statement, so the semicolon stays inside a wrapped {$ENDIF}.
    const guarded = tokens.slice(0, paren).some((t) => t.kind === "keyword" && control.has(t.text.toLowerCase()));
    if (!guarded && prev && prev.kind === "ident") return `${prev.text}()`;
  }
  const skip = new Set([
    "int", "void", "char", "long", "short", "float", "double", "signed", "unsigned",
    "const", "static", "extern", "volatile", "inline", "public", "private", "protected",
    "final", "abstract", "synchronized", "native", "strictfp", "var", "let",
  ]);
  const kw = tokens.find((t) => t.kind === "keyword" && !skip.has(t.text));
  return kw?.text ?? "block";
}

function semiOnClose(tokens: Tok[], profile: Profile): boolean {
  const stripped = stripAttributeTokens(tokens);
  if (stripped.some((t) => t.text === "(")) return false;
  return stripped.some((t) => t.kind === "keyword" && profile.semiClose.has(t.text));
}

function aggregateInfo(tokens: Tok[]): { kind: Frame["kind"]; wantsTail: boolean } {
  let kind: Frame["kind"] = "block";
  let kw = -1;
  let paren = 0;
  for (let i = 0; i < tokens.length; i++) {
    const text = tokens[i]?.text;
    if (text === "(") paren++;
    else if (text === ")" && paren > 0) paren--;
    else if (paren === 0 && tokens[i]?.kind === "keyword" && (text === "enum" || text === "struct" || text === "union" || text === "opaque" || text === "error")) {
      kind = text;
      kw = i;
      break;
    }
  }
  if (kind === "block" || kw < 0) return { kind, wantsTail: false };
  let depth = 0;
  for (let i = kw + 1; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok || tok.text === ":") break;
    if (tok.text === "(") {
      if (depth === 0) return { kind: "block", wantsTail: false };
      depth++;
    } else if (tok.text === ")" && depth > 0) depth--;
  }
  return { kind, wantsTail: true };
}

const HEADER_KEYWORDS = new Set([
  "else", "do", "struct", "union", "enum", "class", "interface", "record", "try", "finally",
]);

const KOTLIN_OPEN = new Set([
  "fun", "class", "interface", "object", "when", "if", "else", "for", "while", "do",
  "try", "catch", "finally", "init", "constructor", "companion", "where",
]);

function opensBlock(code: Tok[], blockColon: boolean, labelColon: boolean, lang: LangId): boolean {
  if (!blockColon) return false;
  if (lang === "zig") return true;
  const first = code[0];
  if (first && (first.text === "case" || first.text === "default")) return false;
  if (code.length === 2 && code[0]?.kind === "ident" && code[1]?.text === ":") return false;
  if (code.length === 1 && code[0]?.text === ":") return !labelColon;
  if (lang === "kotlin") {
    const prev = code[code.length - 2];
    if (prev && (prev.text === ")" || prev.text === "=>" || prev.text === "->")) return true;
    return code.some((t) => t.kind === "keyword" && KOTLIN_OPEN.has(t.text));
  }
  const prev = code[code.length - 2];
  if (prev && (prev.text === ")" || prev.text === "=>")) return true;
  return code.some((t) => HEADER_KEYWORDS.has(t.text));
}

const DECL_START = new Set([
  "if", "else", "for", "while", "do", "switch", "return", "goto", "break", "continue",
  "case", "default", "sizeof", "typedef", "struct", "union", "enum", "int", "void", "char",
  "long", "short", "float", "double", "signed", "unsigned", "const", "static", "extern",
  "volatile", "inline", "auto", "register", "restrict", "_Bool", "_Complex", "_Imaginary",
]);

function isDeclaratorTail(line: LogicalLine): boolean {
  const code = codeTokens(line);
  if (code.length === 0) return false;
  if (code.some((t) => t.text === "(" || t.text === ":" || t.text === "=" || t.text === "?" || t.text === "." || t.text === "->" || t.text === "{")) {
    return false;
  }
  const first = code[0];
  if (!first || DECL_START.has(first.text)) return false;
  let bracket = 0;
  for (const t of code) {
    if (t.text === "[") {
      bracket++;
      continue;
    }
    if (t.text === "]") {
      if (bracket === 0) return false;
      bracket--;
      continue;
    }
    if (t.kind === "ident" || t.text === "*" || t.text === "," || t.text === "const" || t.text === "volatile" || t.text === "restrict") continue;
    if (bracket > 0 && (t.kind === "number" || t.text === "+" || t.text === "-" || t.text === "/" || t.text === "%" || t.text === "~" || t.text === "&" || t.text === "|" || t.text === "^" || t.text === "<<" || t.text === ">>")) continue;
    return false;
  }
  return bracket === 0;
}

function isTypePrefix(code: Tok[]): boolean {
  let saw = false;
  let tag = false;
  for (const tok of code) {
    if (tok.text === "*") {
      tag = false;
      saw = true;
      continue;
    }
    if (tok.kind === "keyword" && TYPE_PREFIX.has(tok.text)) {
      tag = tok.text === "struct" || tok.text === "union" || tok.text === "enum";
      saw = true;
      continue;
    }
    if (tok.kind === "ident" && tag) {
      tag = false;
      continue;
    }
    return false;
  }
  return saw;
}

/** A parameter list, not a cast: `(...)` with nothing after it but an optional colon. */
function parameterListLine(tokens: Tok[]): boolean {
  if (tokens[0]?.text !== "(") return false;
  let depth = 0;
  for (let i = 0; i < tokens.length; i++) {
    const text = tokens[i]?.text;
    if (text === "(") depth++;
    else if (text === ")") {
      depth--;
      if (depth === 0) {
        const rest = tokens[i + 1]?.text;
        return rest === undefined || rest === ":";
      }
    }
  }
  return true;
}

function finishedAggregate(code: Tok[]): boolean {
  for (let i = 0; i < code.length; i++) {
    const text = code[i]?.text;
    if ((text === "struct" || text === "union" || text === "enum") && code[i + 1]?.kind === "ident" && i + 2 === code.length) {
      return true;
    }
  }
  return false;
}

function declarationContinues(code: Tok[], ahead: Tok[]): boolean {
  if (!isTypePrefix(code) || ahead.length === 0) return false;
  const first = ahead[0];
  if (!first) return false;
  if (first.kind === "ident" || first.text === "*" || first.text === "(") return true;
  if (finishedAggregate(code)) return false;
  return first.kind === "keyword" && TYPE_PREFIX.has(first.text);
}

function controlContinues(code: Tok[], ahead: Tok[], lineIndent: number): boolean {
  const head = code[0]?.text;
  if ((head !== "return" && head !== "goto") || code.length !== 1) return false;
  const first = ahead[0];
  return !!first && first.col > lineIndent;
}

/** `if ... then Halt(1)` is finished. A directive after it is the next statement. */
function pascalCueHasStatement(code: Tok[]): boolean {
  let paren = 0;
  let bracket = 0;
  for (let i = 0; i < code.length; i++) {
    const tok = code[i];
    if (!tok) continue;
    if (tok.text === "(") paren++;
    else if (tok.text === ")" && paren > 0) paren--;
    else if (tok.text === "[") bracket++;
    else if (tok.text === "]" && bracket > 0) bracket--;
    else if (paren === 0 && bracket === 0) {
      const word = tok.text.toLowerCase();
      if ((word === "then" || word === "do") && i + 1 < code.length) return true;
    }
  }
  return false;
}

type BraceKind = "init" | "stmt";

interface LayoutState {
  ternary: number;
  paren: number;
  bracket: number;
  braces: BraceKind[];
  braceParen: number[];
}

function braceKindAt(code: Tok[], index: number, hangText: string, lang: LangId): BraceKind {
  if (lang === "kotlin") return "stmt";
  const prev = code[index - 1];
  if (lang === "zig") {
    if (!prev) return "stmt";
    if (prev.text === "=" || prev.text === "," || prev.text === "{" || prev.text === "." || prev.kind === "ident") return "init";
    return "stmt";
  }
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

interface Classified {
  opens: boolean;
  hanging: boolean;
  ternary: number;
  paren: number;
  bracket: number;
  braces: BraceKind[];
  braceParen: number[];
  closedInit: boolean;
}

function atStatementLevel(braces: BraceKind[], braceParen: number[], paren: number, bracket: number): boolean {
  if (bracket !== 0) return false;
  for (let i = braces.length - 1; i >= 0; i--) {
    if (braces[i] === "init") return false;
    if (braces[i] === "stmt") return paren === (braceParen[i] ?? 0);
  }
  return paren === 0;
}

function classify(line: LogicalLine, state: LayoutState, hangText: string, labelColon: boolean, lang: LangId): Classified {
  let { ternary, paren, bracket } = state;
  const braces = state.braces.slice();
  const braceParen = state.braceParen.slice();
  const code = codeTokens(line);
  let blockColon = false;
  let closedInit = false;
  for (let n = 0; n < code.length; n++) {
    const t = code[n];
    if (!t) continue;
    if (t.text === "(") paren++;
    else if (t.text === ")" && paren > 0) paren--;
    else if (t.text === "[") bracket++;
    else if (t.text === "]" && bracket > 0) bracket--;
    else if (t.text === "{") {
      let kind = braceKindAt(code, n, hangText, lang);
      if (n === 0 && braces.at(-1) === "init") kind = "init";
      braces.push(kind);
      braceParen.push(paren);
    } else if (t.text === "}" && braces.length > 0) {
      const kind = braces.pop();
      braceParen.pop();
      if (kind === "init" && braces.at(-1) !== "init") closedInit = true;
    } else if (t.text === "?" && lang !== "zig" && lang !== "kotlin") ternary++;
    else if (t.text === ":") {
      const isLast = n === code.length - 1;
      if (ternary > 0) ternary--;
      else if (isLast && atStatementLevel(braces, braceParen, paren, bracket)) blockColon = true;
      else if (isLast && lang === "javascript" && code[n - 1]?.text === ")" && braces.at(-1) === "init" && bracket === 0) {
        blockColon = true;
      }
    }
  }
  const opens = opensBlock(code, blockColon, labelColon, lang);
  const last = code[code.length - 1];
  const hanging = !opens && !!last && (HANGING.has(last.text) || ternary > 0);
  return { opens, hanging, ternary, paren, bracket, braces, braceParen, closedInit };
}

function effectiveParen(paren: number, braces: BraceKind[], braceParen: number[]): number {
  for (let i = braces.length - 1; i >= 0; i--) {
    if (braces[i] === "stmt") return Math.max(0, paren - (braceParen[i] ?? 0));
  }
  return paren;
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

function zigSuffixLine(line: LogicalLine): boolean {
  const head = codeTokens(line)[0]?.text;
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

function terminatorOf(
  line: LogicalLine,
  opened: boolean,
  hanging: boolean,
  paren: number,
  bracket: number,
  inEnum: boolean,
  insideInit: boolean,
  closedInit: boolean,
  joinString: boolean,
): ";" | "," | "" {
  if (opened || hanging || paren !== 0 || bracket !== 0 || joinString) return "";
  const code = codeTokens(line);
  if (code.length === 0) return "";
  const last = code[code.length - 1]?.text;
  if (!last || last === ";" || last === "{") return "";
  if (last === ":") return "";
  if (insideInit || inEnum) return last === "," ? "" : ",";
  if (last === "}" && code.every((t) => t.text === "}" || t.text === "{")) {
    return closedInit ? ";" : "";
  }
  return ";";
}

function renderLine(
  line: LogicalLine,
  colon: "keep" | "brace" | "drop" | "semi" | "begin" | "arm" | "zlabel",
  terminator: string,
  skipLead = false,
): OutSegment[] {
  const segments: OutSegment[] = [];
  const push = (text: string, inserted: boolean) => {
    if (!text) return;
    const prev = segments[segments.length - 1];
    if (prev && prev.inserted === inserted) prev.text += text;
    else segments.push({ text, inserted });
  };
  if (!skipLead) push(line.lead, false);
  const code = line.tokens;
  let lastCode = -1;
  for (let n = 0; n < code.length; n++) {
    if (code[n]?.kind !== "comment") lastCode = n;
  }
  for (let n = 0; n < code.length; n++) {
    const tok = code[n];
    if (!tok) continue;
    // A declaration the host left unterminated. Drop the mark; do not invent a semicolon.
    if (tok.kind === "comment" && tok.text.replace(/\s+/g, "") === "{offside:open}") continue;
    push(line.gaps[n] ?? "", false);
    const colonHere = n === lastCode && tok.text === ":";
    if (colonHere && colon === "brace") {
      const prev = segments[segments.length - 1]?.text ?? "";
      if (prev.length > 0 && !/\s$/.test(prev)) push(" ", true);
      push("{", true);
    } else if (colonHere && colon === "zlabel") {
      push(":", false);
      push(" {", true);
    } else if (colonHere && colon === "begin") {
      push(" begin", true);
    } else if (colonHere && colon === "arm") {
      push(":", false);
      push(" begin", true);
    } else if (colonHere && colon === "semi") {
      push(";", true);
    } else if (colonHere && colon === "drop") {
      if (terminator) push(terminator, true);
    } else {
      push(tok.text, false);
      if (terminator && n === lastCode) push(terminator, true);
    }
  }
  push(line.trailing, false);
  return segments;
}

function explode(segments: OutSegment[], sourceLine: number): OutLine[] {
  const lines: OutLine[] = [];
  let lineNo = sourceLine;
  let current: OutLine = { segments: [], sourceLine: lineNo };
  const emit = (text: string, inserted: boolean) => {
    const parts = text.split("\n");
    for (let p = 0; p < parts.length; p++) {
      if (p > 0) {
        lines.push(current);
        lineNo++;
        current = { segments: [], sourceLine: lineNo };
      }
      const part = parts[p];
      if (!part) continue;
      const prev = current.segments[current.segments.length - 1];
      if (prev && prev.inserted === inserted) prev.text += part;
      else current.segments.push({ text: part, inserted });
    }
  };
  for (const seg of segments) emit(seg.text, seg.inserted);
  lines.push(current);
  return lines;
}

function textOf(line: OutLine): string {
  return line.segments.map((s) => s.text).join("");
}

/** Split a comma list at depth 0. Quotes stay intact so a string comma is not a break. */
function splitTopCommas(inner: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let paren = 0;
  let bracket = 0;
  let quote: "'" | '"' | "" = "";
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (quote) {
      if (ch === quote) {
        if (quote === "'" && inner[i + 1] === "'") i++;
        else quote = "";
      }
      continue;
    }
    if (ch === "'" || ch === '"') quote = ch;
    else if (ch === "(") paren++;
    else if (ch === ")" && paren > 0) paren--;
    else if (ch === "[") bracket++;
    else if (ch === "]" && bracket > 0) bracket--;
    else if (ch === "," && paren === 0 && bracket === 0) {
      parts.push(inner.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(inner.slice(start));
  return parts;
}

/**
 * A 64k-element Pascal initializer on one line crashes the host compiler.
 * Break the parenthesized list into one element per line. The last element
 * has no trailing comma; Pascal constructors reject one.
 */
function wrapPascalInit(text: string): string {
  if (!text.includes(",")) return text;
  const open = text.indexOf("(");
  const close = text.lastIndexOf(")");
  if (open < 0 || close <= open + 1) return text;
  const parts = splitTopCommas(text.slice(open + 1, close)).map((part) => part.trim()).filter(Boolean);
  if (parts.length < 32) return text;
  const indent = text.match(/^\s*/)?.[0] ?? "";
  const head = text.slice(0, open + 1).trimEnd();
  const tail = text.slice(close).trim();
  const body = parts.map((part, i) => `${indent}    ${part}${i < parts.length - 1 ? "," : ""}`);
  return [head, ...body, `${indent}${tail}`].join("\n");
}

interface PascalStyle {
  open: boolean;
  colon: "keep" | "drop" | "semi" | "begin" | "arm";
  opener: "begin" | "none";
  closer: "end" | "until" | "none";
  delayed: boolean;
  dot: boolean;
  asm: boolean;
  keepOpen: boolean;
}

const PASCAL_BARE = new Set([
  "var", "type", "const", "label", "threadvar", "resourcestring",
  "public", "private", "protected", "published", "strict", "strict private",
  "strict protected", "required", "optional", "interface", "implementation",
  "initialization", "finalization", "contains", "requires", "uses", "exports",
  "begin", "asm", "repeat", "try", "except", "finally", "else", "otherwise",
]);

function foldText(token: Tok | undefined): string {
  return token?.text.toLowerCase() ?? "";
}

function pascalWords(code: Tok[]): string[] {
  return code.filter((tok) => tok.kind !== "directive" && tok.text !== ":").map((tok) => tok.text.toLowerCase());
}

const ARM_SHELL = new Set(["begin", "asm", "var", "const", "type", "label", "resourcestring"]);

const EXPR_CONT = new Set([
  "(", "[", ".", "^", "+", "-", "*", "/",
  "=", "<", ">", "<>", "<=", ">=", "><", ":=",
  "div", "mod", "and", "or", "xor", "shl", "shr", "in", "as", "is",
]);

function exprContinues(tok: Tok | undefined): boolean {
  if (!tok || tok.kind === "directive" || tok.kind === "comment") return false;
  return EXPR_CONT.has(tok.text.toLowerCase());
}

function firstValue(tokens: Tok[]): Tok | undefined {
  return tokens.find((tok) => tok.kind !== "directive" && tok.kind !== "comment");
}

function followingExprContinues(lines: LogicalLine[], from: number): boolean {
  for (let i = from; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const kind = lineKind(line);
    if (kind === "blank" || kind === "comment" || kind === "directive") continue;
    if (kind !== "code") continue;
    return exprContinues(firstValue(codeTokens(line)));
  }
  return false;
}

/** `Dest := {$IFDEF} Name` / `{$ELSE}` / `Other {$ENDIF}(Arg)` is one cast.
 *  A semicolon on the first arm splits it. A finished value (`N := {$IFDEF} 1` / `{$ENDIF}`) keeps its semicolon. */
function pascalIfdefExprContinues(lines: LogicalLine[], index: number, code: Tok[]): boolean {
  let paren = 0;
  let bracket = 0;
  let cond = 0;
  let splitAt = -1;
  let awaitOpen = false;
  for (const tok of code) {
    if (tok.text === "(") paren++;
    else if (tok.text === ")" && paren > 0) paren--;
    else if (tok.text === "[") bracket++;
    else if (tok.text === "]" && bracket > 0) bracket--;
    else if (tok.kind === "directive") {
      const role = condKind(tok.text);
      if (role === "open") {
        if (awaitOpen && paren === 0 && bracket === 0) splitAt = cond;
        cond++;
      } else if (role === "close" && cond > 0) {
        cond--;
        if (cond <= splitAt) splitAt = -1;
      }
      awaitOpen = false;
      continue;
    }
    if (paren === 0 && bracket === 0 && (tok.text === ":=" || tok.text === "=")) {
      awaitOpen = true;
      continue;
    }
    awaitOpen = false;
  }
  if (splitAt < 0 || cond <= splitAt) return false;
  let depth = cond;
  for (let i = index + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const kind = lineKind(line);
    if (kind === "blank" || kind === "comment") continue;
    const tokens = codeTokens(line);
    if (kind === "directive") {
      const role = condKind(tokens.map((tok) => tok.text).join(""));
      if (role === "open") depth++;
      else if (role === "close" && depth > 0) {
        depth--;
        if (depth <= splitAt) return followingExprContinues(lines, i + 1);
      }
      continue;
    }
    for (let t = 0; t < tokens.length; t++) {
      const tok = tokens[t];
      if (tok?.kind !== "directive") continue;
      const role = condKind(tok.text);
      if (role === "open") depth++;
      else if (role === "close" && depth > 0) {
        depth--;
        if (depth <= splitAt) {
          const rest = firstValue(tokens.slice(t + 1));
          return rest ? exprContinues(rest) : followingExprContinues(lines, i + 1);
        }
      }
    }
  }
  return false;
}

/** A sibling {$else} that is itself begin/asm (or a declaration section) already has a shell. */
function branchArmsShelled(lines: LogicalLine[], index: number, around: number): boolean {
  if (around <= 0) return false;
  let depth = around;
  let check = false;
  for (let i = index + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const kind = lineKind(line);
    if (kind === "blank" || kind === "comment") continue;
    if (kind === "directive") {
      const role = condKind(line.tokens.map((tok) => tok.text).join(""));
      if (role === "open") depth++;
      else if (role === "close") {
        depth--;
        if (depth < around) return true;
      } else if (role === "mid" && depth === around) check = true;
      continue;
    }
    if (check) {
      const word = pascalWords(codeTokens(line))[0] ?? "";
      if (!ARM_SHELL.has(word)) return false;
      check = false;
    }
  }
  return true;
}

function labelNameLine(code: Tok[]): boolean {
  if (code.length === 0) return false;
  let any = false;
  for (const tok of code) {
    if (tok.text === ",") continue;
    if (tok.kind === "ident" || tok.kind === "number") {
      any = true;
      continue;
    }
    return false;
  }
  return any;
}

/** `label` / `Fail` is still the declaration. A bare name must not open `begin`. */
function labelContinuation(lines: LogicalLine[], index: number, code: Tok[]): boolean {
  const line = lines[index];
  if (!line || !labelNameLine(code)) return false;
  const indent = indentOf(line);
  for (let i = index - 1; i >= 0; i--) {
    const prev = lines[i];
    if (!prev) continue;
    const kind = lineKind(prev);
    if (kind === "blank" || kind === "comment" || kind === "directive") continue;
    if (kind !== "code") return false;
    const prevCode = codeTokens(prev);
    const head = pascalWords(prevCode)[0] ?? "";
    if (head === "label") return indent > indentOf(prev);
    if (!labelNameLine(prevCode)) return false;
  }
  return false;
}

/** The block colon is the header semicolon, unless that semicolon is already in front of a trailing directive. */
function routineColon(code: Tok[]): "semi" | "drop" {
  for (let i = code.length - 2; i >= 0; i--) {
    const tok = code[i];
    if (!tok || tok.kind === "directive") continue;
    return tok.text === ";" ? "drop" : "semi";
  }
  return "semi";
}

/** `BVal.Operator` is a field. A routine word counts only when it is not a selector. */
function bareWord(code: Tok[], word: string): boolean {
  for (let i = 0; i < code.length; i++) {
    const tok = code[i];
    if (!tok || tok.kind === "directive") continue;
    if (tok.text.toLowerCase() !== word) continue;
    if (code[i - 1]?.text === ".") continue;
    return true;
  }
  return false;
}

/** A unit initialization is a `begin:` nothing encloses and nothing follows. */
function beginClosesUnit(logical: LogicalLine[], index: number, indent: number, enclosed: boolean): boolean {
  if (enclosed) return false;
  for (let i = index + 1; i < logical.length; i++) {
    const line = logical[i];
    if (!line || lineKind(line) !== "code") continue;
    if (indentOf(line) <= indent) return false;
  }
  return true;
}

function loneBegin(code: Tok[]): boolean {
  const words = code.filter((tok) => tok.kind !== "directive" && tok.text !== ":");
  return words.length === 1 && words[0]?.text.toLowerCase() === "begin";
}

function pascalStyle(code: Tok[]): PascalStyle {
  const closed: PascalStyle = {
    open: false, colon: "keep", opener: "none", closer: "end",
    delayed: false, dot: false, asm: false, keepOpen: false,
  };
  if (code.at(-1)?.text !== ":") return closed;
  const words = pascalWords(code);
  const prev = words[words.length - 1] ?? "";
  const has = (word: string) => words.includes(word);
  const bare = (word: string) => bareWord(code, word);
  // `object abstract` / `class sealed` — the modifier is not the type keyword.
  const typeTail = new Set(["abstract", "sealed"]);
  let typeAt = words.length - 1;
  while (typeAt > 0 && typeTail.has(words[typeAt] ?? "")) typeAt--;
  const typeWord = words[typeAt] ?? "";
  const routine = ["procedure", "function", "constructor", "destructor", "operator", "program", "library"].find((word) => bare(word));
  if (routine === "program" || routine === "library") {
    return { open: true, colon: routineColon(code), opener: "begin", closer: "end", delayed: true, dot: true, asm: false, keepOpen: false };
  }
  if (routine) {
    return { open: true, colon: routineColon(code), opener: "begin", closer: "end", delayed: true, dot: false, asm: false, keepOpen: false };
  }
  if (prev === "repeat") {
    return { open: true, colon: "drop", opener: "none", closer: "until", delayed: false, dot: false, asm: false, keepOpen: false };
  }
  if (prev === "asm") {
    return { open: true, colon: "drop", opener: "none", closer: "end", delayed: false, dot: false, asm: true, keepOpen: false };
  }
  if (prev === "try") {
    return { open: true, colon: "drop", opener: "none", closer: "end", delayed: false, dot: false, asm: false, keepOpen: true };
  }
  if (prev === "of" && has("case")) {
    return { open: true, colon: "drop", opener: "none", closer: "end", delayed: false, dot: false, asm: false, keepOpen: false };
  }
  if (typeWord === "record" || typeWord === "object" || typeWord === "dispinterface" || typeWord === "objcclass" || typeWord === "objccategory" || typeWord === "objcprotocol" || words.some((word, i) => word === "helper" && words[i + 1] === "for")) {
    return { open: true, colon: "drop", opener: "none", closer: "end", delayed: false, dot: false, asm: false, keepOpen: false };
  }
  const objc = has("objcclass") || has("objccategory") || has("objcprotocol");
  if (
    !["then", "do", "else", "otherwise"].includes(prev) &&
    (typeWord === "class" || typeWord === "interface" || prev === ")" || objc) &&
    (has("class") || has("object") || has("interface") || has("dispinterface") || objc) &&
    !bare("procedure") && !bare("function") && !bare("constructor") && !bare("destructor") && !bare("operator")
  ) {
    return { open: true, colon: "drop", opener: "none", closer: "end", delayed: false, dot: false, asm: false, keepOpen: false };
  }
  if (words.length === 1 && words[0] === "begin") {
    return { open: true, colon: "drop", opener: "none", closer: "end", delayed: false, dot: false, asm: false, keepOpen: false };
  }
  if (prev === "then" || prev === "do" || prev === "else" || prev === "otherwise") {
    return { open: true, colon: "begin", opener: "begin", closer: "end", delayed: false, dot: false, asm: false, keepOpen: false };
  }
  if (words.length === 1 && (words[0] === "except" || words[0] === "finally")) {
    return { open: false, colon: "drop", opener: "none", closer: "none", delayed: false, dot: false, asm: false, keepOpen: false };
  }
  return closed;
}

function anglesBalance(code: Tok[]): boolean {
  let depth = 0;
  for (const tok of code) {
    if (tok.text === "<") depth++;
    else if (tok.text === ">") {
      if (depth === 0) return false;
      depth--;
    }
  }
  return depth === 0;
}

function depth0(code: Tok[], text: string): boolean {
  let paren = 0;
  let bracket = 0;
  for (const tok of code) {
    if (tok.text === "(") paren++;
    else if (tok.text === ")" && paren > 0) paren--;
    else if (tok.text === "[") bracket++;
    else if (tok.text === "]" && bracket > 0) bracket--;
    else if (paren === 0 && bracket === 0 && tok.text === text) return true;
  }
  return false;
}

function pascalDeclaration(code: Tok[]): boolean {
  const words = pascalWords(code);
  const head = words[0] ?? "";
  if ([
    "var", "type", "const", "label", "threadvar", "resourcestring", "exports",
    "property", "generic", "uses", "public", "private", "protected", "published", "strict",
  ].includes(head)) return true;
  if (["procedure", "function", "constructor", "destructor", "operator"].includes(head)) return true;
  if (words.length === 1 && MODIFIER.has(head)) return true;
  if (head === "class" && ["procedure", "function", "constructor", "destructor", "operator", "var", "property", "const"].includes(words[1] ?? "")) {
    return true;
  }
  if (depth0(code, ":=")) return false;
  let paren = 0;
  let bracket = 0;
  for (let i = 0; i < code.length; i++) {
    const tok = code[i];
    if (!tok) continue;
    if (tok.text === "(") paren++;
    else if (tok.text === ")" && paren > 0) paren--;
    else if (tok.text === "[") bracket++;
    else if (tok.text === "]" && bracket > 0) bracket--;
    else if (paren === 0 && bracket === 0 && tok.text === ":" && i < code.length - 1 && head !== "on") return true;
  }
  if (["if", "while", "for", "repeat", "try", "case", "with", "asm", "raise", "break", "continue", "exit", "goto", "on", "inherited", "else", "otherwise", "until", "begin", "end"].includes(head)) {
    return false;
  }
  if (depth0(code, "=")) return true;
  return false;
}

const USES_CLAUSE = new Set(["uses", "requires", "contains", "exports"]);
const USES_STOP = new Set([
  "var", "type", "const", "label", "threadvar", "resourcestring",
  "begin", "end", "implementation", "interface", "initialization", "finalization",
  "procedure", "function", "constructor", "destructor", "operator", "property",
  "program", "unit", "library", "package",
  "if", "while", "for", "repeat", "try", "case", "with", "asm",
  "public", "private", "protected", "published", "strict",
]);

function plainToks(code: Tok[]): Tok[] {
  return code.filter((tok) => tok.kind !== "directive");
}

/** A uses-list line: names, commas, `in 'file'`. A call or assignment is a statement. */
function pascalUsesItem(code: Tok[]): boolean {
  const words = pascalWords(code);
  const head = words[0] ?? "";
  if (!head) return false;
  if (USES_CLAUSE.has(head)) return words.length === 1;
  if (USES_STOP.has(head)) return false;
  const body = plainToks(code);
  if (body.length === 0) return false;
  for (const tok of body) {
    const t = tok.text.toLowerCase();
    if (t === "," || t === "." || t === "in") continue;
    if (tok.kind === "ident" || tok.kind === "string" || tok.kind === "number" || tok.kind === "char") continue;
    return false;
  }
  return true;
}

function startsUsesTail(code: Tok[]): boolean {
  const first = plainToks(code)[0];
  if (!first) return false;
  const t = first.text.toLowerCase();
  return t === "," || t === "in";
}

/**
 * The current line is still the uses clause opened by a bare `uses`.
 * A comma at the end of the previous item, or a leading comma / `in`, keeps it open.
 */
function pascalUsesOpen(lines: LogicalLine[], index: number): boolean {
  const here = lines[index];
  if (!here || !pascalUsesItem(codeTokens(here))) return false;
  const tail = startsUsesTail(codeTokens(here));
  for (let i = index - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line) continue;
    const kind = lineKind(line);
    if (kind === "blank" || kind === "comment" || kind === "directive") continue;
    if (kind !== "code") return false;
    const code = codeTokens(line);
    const words = pascalWords(code);
    const head = words[0] ?? "";
    const comma = plainToks(code).at(-1)?.text === ",";
    if (USES_CLAUSE.has(head) && (words.length === 1 || comma || tail)) return true;
    if (!pascalUsesItem(code)) return false;
    if (comma || tail) continue;
    return false;
  }
  return false;
}

/** A uses item that still has units after it. The semicolon belongs on the last item. */
function pascalUsesHoldsComma(lines: LogicalLine[], index: number, code: Tok[]): boolean {
  if (plainToks(code).at(-1)?.text !== ",") return false;
  const head = pascalWords(code)[0] ?? "";
  if (USES_CLAUSE.has(head)) return true;
  return pascalUsesOpen(lines, index);
}

function pascalEndModifier(line: LogicalLine): string | null {
  const code = codeTokens(line);
  const word = code[0]?.text.toLowerCase() ?? "";
  if (!["deprecated", "platform", "experimental", "unimplemented"].includes(word)) return null;
  if (code.length === 1) return word;
  const msg = code[1];
  if (code.length === 2 && msg && (msg.kind === "string" || msg.kind === "char")) return `${word} ${msg.text}`;
  return null;
}

function pascalTrySection(line: LogicalLine): boolean {
  const words = codeTokens(line).filter((tok) => tok.text !== ":").map((tok) => tok.text.toLowerCase());
  return words.length === 1 && (words[0] === "except" || words[0] === "finally");
}

export function layoutSource(source: string, lang: LangId): LayoutResult {
  const profile = PROFILES[lang];
  const normalized = source.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const { tokens, notes } = lex(normalized, profile);
  const events: LayoutEvent[] = [];
  const logical = groupLines(normalized, tokens);
  const out: OutLine[] = [];

  const tabAt = normalized.indexOf("\t");
  if (tabAt >= 0) {
    notes.unshift({
      line: normalized.slice(0, tabAt).split("\n").length,
      message: "Tabs are preserved. Indent columns use stops of 8, so spaces are safer.",
    });
  }

  const stack: Frame[] = [];
  let pending: Frame | null = null;
  let state: LayoutState = { ternary: 0, paren: 0, bracket: 0, braces: [], braceParen: [] };
  const popStack = (): void => {
    const frame = stack.pop();
    if (frame?.hidesInit && state.braces.at(-1) === "stmt") {
      state.braces.pop();
      state.braceParen.pop();
    }
  };
  const ppBrace: number[] = [];
  const deadStack: { if0: boolean; dead: boolean }[] = [];
  const inDead = (): boolean => deadStack.some((frame) => frame.dead);
  let hanging = false;
  let hangIndent = 1;
  let hangText = "";
  let expectWhile = false;
  let carryValueSemi = false;
  const held: LogicalLine[] = [];

  function closeEmptyPending(frame: Frame, sourceLine: number, tail: string | null, attaches: boolean): void {
    const inner: LogicalLine[] = [];
    const outer: LogicalLine[] = [];
    for (const item of held) {
      const col = item.tokens[0]?.col ?? 1;
      if (col > frame.headerIndent) inner.push(item);
      else outer.push(item);
    }
    held.length = 0;
    if (inner.length > 0 && frame.delayedBegin && !frame.bodyStarted && frame.opener === "begin") {
      const beginPad = " ".repeat(Math.max(0, frame.headerIndent - 1));
      out.push({ segments: [{ text: `${beginPad}begin`, inserted: true }], sourceLine: frame.line });
      frame.bodyStarted = true;
      events.push({ line: frame.line, message: `Inserted begin for ${frame.name}` });
    }
    held.push(...inner);
    flushClosing(frame);
    held.push(...outer);
    if (tail) closeFrame(frame, sourceLine, tail);
    else closeStatement(frame, sourceLine, held, attaches);
    notes.push({ line: frame.line, message: `${frame.name} has no indented body.` });
    events.push({ line: sourceLine, message: `Closed empty ${frame.name}` });
  }

  function closeFrame(frame: Frame, sourceLine: number, tail: string | null, openDecl = false, withSemi = true): void {
    if (frame.closer === "until" || frame.closer === "none" || frame.skipShell) {
      frame.bodyStarted = true;
      return;
    }
    if (frame.delayedBegin && !frame.bodyStarted && frame.opener === "begin") {
      const beginPad = " ".repeat(Math.max(0, frame.headerIndent - 1));
      out.push({ segments: [{ text: `${beginPad}begin`, inserted: true }], sourceLine });
      frame.bodyStarted = true;
      events.push({ line: sourceLine, message: `Inserted begin for ${frame.name}` });
    }
    const pad = " ".repeat(Math.max(0, frame.headerIndent - 1));
    const brace = frame.closer === "end"
      ? (frame.dot ? "end." : tail ? `end ${tail};` : withSemi ? "end;" : "end")
      : tail ? (openDecl ? `} ${tail}` : `} ${tail};`) : frame.commaChild ? "}," : (frame.semiOnClose || frame.valueSemi) ? "};" : "}";
    out.push({ segments: [{ text: pad + brace, inserted: true }], sourceLine });
    events.push({
      line: sourceLine,
      message: tail ? `Closed ${frame.name} as } ${tail};` : `Dedent closed ${frame.name} with ${brace}`,
    });
    if (frame.name === "do") expectWhile = true;
  }

  /** Close-directives at this statement's indent belong before its semicolon (`end` / `{$ENDIF};`). */
  function takeTrailingCloses(bucket: LogicalLine[], minCol: number): LogicalLine[] {
    let lastClose = -1;
    const prelim: LogicalLine[] = [];
    for (const item of bucket) {
      const kind = lineKind(item);
      if (kind === "blank") {
        prelim.push(item);
        continue;
      }
      const col = item.tokens[0]?.col ?? 1;
      if (col < minCol) break;
      if (kind === "comment") {
        prelim.push(item);
        continue;
      }
      if (kind === "directive" && condKind(item.tokens.map((tok) => tok.text).join("")) === "close") {
        prelim.push(item);
        lastClose = prelim.length - 1;
        continue;
      }
      break;
    }
    if (lastClose < 0) return [];
    const taken = prelim.slice(0, lastClose + 1);
    bucket.splice(0, taken.length);
    return taken;
  }

  function closeStatement(frame: Frame, sourceLine: number, bucket: LogicalLine[], attaches: boolean): void {
    if (attaches && frame.valueSemi) {
      frame.valueSemi = false;
      carryValueSemi = true;
    }
    // Only a statement frame. A routine's `end;` has to stay inside the conditional
    // that wraps the whole routine (`function Pick; begin ... end; {$ENDIF}`).
    // A body {$ENDIF} precedes `end` even inside a case, or an undefined {$IFDEF}
    // skips that end. An {$ENDIF} that wraps a case-else stays after `end` and
    // must not grow a semicolon (`{$ENDIF};` is an empty arm when compiled out).
    const statement = /^(if|else|otherwise|while|for|with|on|repeat|case|try)$/i.test(frame.name);
    const inCase = stack.at(-1)?.name === "case";
    const canMove = statement && profile.id === "pascal" && frame.closer === "end" && !frame.dot && !frame.skipShell;
    const closes = canMove ? takeTrailingCloses(bucket, frame.headerIndent) : [];
    // The first `bodyCond` endifs close ifdefs opened in this body (`stmt {$IFDEF} more {$ENDIF} end`).
    // Later ones close a conditional wrapped around the statement (`end {$ENDIF}; else`).
    let keep = 0;
    if (closes.length > 0 && frame.bodyCond > 0) {
      let remaining = frame.bodyCond;
      for (let i = 0; i < closes.length; i++) {
        const item = closes[i];
        if (!item) continue;
        if (lineKind(item) === "directive" && condKind(item.tokens.map((tok) => tok.text).join("")) === "close") {
          remaining--;
          keep = i + 1;
          if (remaining === 0) break;
        }
      }
      if (remaining > 0) keep = closes.length;
    }
    const stay = closes.slice(0, keep);
    const move = closes.slice(keep);
    for (const line of stay) emitLogical(line, "");
    if (attaches) {
      bucket.unshift(...move);
      closeFrame(frame, sourceLine, null, false, true);
      return;
    }
    // This frame is already popped. An {$ENDIF} it emits past its own bodyCond
    // closes a conditional a parent counted. Drop that count or the parent
    // keeps the next {$ENDIF} in front of its end.
    noteAncestorBodyCond(move);
    const outer = trailingEndifIsOuter(frame, move);
    closeFrame(frame, sourceLine, null, false, move.length === 0 || outer);
    if (move.length === 0) return;
    for (const line of move) emitLogical(line, "");
    if (outer) return;
    const last = out.at(-1);
    if (!inCase && last) last.segments.push({ text: ";", inserted: true });
  }

  /** The nearest still-open parent body that counted this {$ENDIF} no longer has it. */
  function noteAncestorBodyCond(lines: LogicalLine[]): void {
    for (const line of lines) {
      if (!line || lineKind(line) !== "directive") continue;
      if (condKind(line.tokens.map((tok) => tok.text).join("")) !== "close") continue;
      const col = line.tokens[0]?.col ?? 1;
      for (let i = stack.length - 1; i >= 0; i--) {
        const ancestor = stack[i];
        if (!ancestor || col < ancestor.bodyIndent || ancestor.bodyCond <= 0) continue;
        ancestor.bodyCond--;
        break;
      }
    }
  }

  /** Depth of conditionals already open at the routine that contains this statement. The frame has been popped. */
  function routineCondFloor(): number {
    const statement = /^(if|else|otherwise|while|for|with|on|repeat|case|try)$/i;
    for (let i = stack.length - 1; i >= 0; i--) {
      const parent = stack[i];
      if (!parent || statement.test(parent.name)) continue;
      let depth = 0;
      for (const line of logical) {
        if (!line || line.no >= parent.line) break;
        if (lineKind(line) !== "directive") continue;
        const role = condKind(line.tokens.map((tok) => tok.text).join(""));
        if (role === "open") depth++;
        else if (role === "close" && depth > 0) depth--;
      }
      return depth;
    }
    return 0;
  }

  /** A trailing {$ENDIF} for a conditional opened before the enclosing routine keeps the semicolon on `end`. */
  function trailingEndifIsOuter(_frame: Frame, move: LogicalLine[]): boolean {
    const first = move[0];
    if (!first) return false;
    const floor = routineCondFloor();
    let depth = 0;
    for (const line of logical) {
      if (!line || line.no >= first.no) break;
      if (lineKind(line) !== "directive") continue;
      const role = condKind(line.tokens.map((tok) => tok.text).join(""));
      if (role === "open") depth++;
      else if (role === "close" && depth > 0) depth--;
    }
    let outer = false;
    for (const line of move) {
      if (!line || lineKind(line) !== "directive") continue;
      if (condKind(line.tokens.map((tok) => tok.text).join("")) !== "close") continue;
      if (depth <= floor) outer = true;
      if (depth > 0) depth--;
    }
    return outer;
  }

  function emitLogical(line: LogicalLine, terminator: string): void {
    out.push(...explode(renderLine(line, "keep", terminator), line.no));
  }

  /** A code line can close an ifdef opened on the line before (`{$IFDEF} X` / `Name , {$ENDIF} Y`). */
  function noteInlineCond(line: LogicalLine): void {
    if (profile.id !== "pascal" || lineKind(line) !== "code") return;
    const top = stack.at(-1);
    if (!top || indentOf(line) < top.bodyIndent) return;
    for (const tok of line.tokens) {
      if (tok.kind !== "directive") continue;
      const role = condKind(tok.text);
      // `{$IFDEF}` on its own line is already counted. An `{$ENDIF}` at the end of
      // the next declaration closes it. An inline `{$IFDEF}` belongs to that
      // declaration, so it must not also raise the routine's depth.
      if (top.delayedBegin && !top.bodyStarted && role === "close") {
        top.condDepth = Math.max(0, top.condDepth - 1);
      }
      if (role === "open") top.bodyCond++;
      else if (role === "close") top.bodyCond = Math.max(0, top.bodyCond - 1);
    }
  }

  function flushHeld(): void {
    for (const line of held) {
      emitLogical(line, "");
      if (lineKind(line) === "directive") {
        events.push({ line: line.no, message: "Preprocessor line passed through" });
        const top = stack.at(-1);
        const role = condKind(line.tokens.map((tok) => tok.text).join(""));
        if (top?.delayedBegin && !top.bodyStarted) {
          if (role === "open") top.condDepth++;
          else if (role === "close") top.condDepth = Math.max(0, top.condDepth - 1);
        }
        // An ifdef opened in the body has to be closed before `end`. An endif
        // that only finishes a conditional from outside the body does not.
        if (profile.id === "pascal" && top && indentOf(line) >= top.bodyIndent) {
          if (role === "open") top.bodyCond++;
          else if (role === "close") top.bodyCond = Math.max(0, top.bodyCond - 1);
        }
      }
    }
    held.length = 0;
  }

  /** Trivia flushed while closing a frame sits beside the inserted `end`, so an ifdef there wraps that `end` and must not swallow a later endif. An endif flushed here already closed a body ifdef. */
  function flushClosing(frame: Frame): void {
    let closed = 0;
    for (const line of held) {
      if (lineKind(line) !== "directive" || indentOf(line) < frame.bodyIndent) continue;
      if (condKind(line.tokens.map((tok) => tok.text).join("")) === "close") closed++;
    }
    const prior = frame.bodyCond;
    flushHeld();
    frame.bodyCond = Math.max(0, prior - closed);
  }

  function nextCode(from: number): LogicalLine | null {
    for (let i = from + 1; i < logical.length; i++) {
      const candidate = logical[i];
      if (candidate && lineKind(candidate) === "code") return candidate;
    }
    return null;
  }

  /** A declarator split by a conditional continues when the next code line is the other branch and a parameter list follows it. */
  function paramListAcross(from: number): boolean {
    const own = codeTokens(logical[from]!);
    if (!isTypePrefix(own.slice(0, -1)) || own.at(-1)?.kind !== "ident") return false;
    const next = nextCode(from);
    if (!next || indentOf(next) !== indentOf(logical[from]!)) return false;
    const between = logical.slice(from + 1, logical.indexOf(next));
    const splits = between.some((line) => line && lineKind(line) === "directive" && condKind(line.tokens.map((tok) => tok.text).join("")) === "mid");
    if (!splits) return false;
    return parameterListLine(codeTokens(nextCode(logical.indexOf(next)) ?? { no: 0, lead: "", gaps: [], tokens: [], trailing: "" }));
  }

  function previousCode(from: number): LogicalLine | null {
    for (let i = from - 1; i >= 0; i--) {
      const candidate = logical[i];
      if (candidate && lineKind(candidate) === "code") return candidate;
    }
    return null;
  }

  function isLabelColon(index: number, line: LogicalLine): boolean {
    const toks = codeTokens(line);
    if (!(toks.length === 1 && toks[0]?.text === ":")) return false;
    const prev = previousCode(index);
    if (!prev) return false;
    const earlier = codeTokens(prev);
    if (earlier.length === 1 && earlier[0]?.kind === "ident") return true;
    const head = earlier[0]?.text;
    return head === "case" || head === "default";
  }

  function unbalanced(line: LogicalLine): boolean {
    let paren = 0;
    let bracket = 0;
    for (const tok of codeTokens(line)) {
      if (tok.text === "(") paren++;
      else if (tok.text === ")" && paren > 0) paren--;
      else if (tok.text === "[") bracket++;
      else if (tok.text === "]" && bracket > 0) bracket--;
    }
    return paren > 0 || bracket > 0;
  }

  function pascalCueTokens(index: number, line: LogicalLine, enteringParen: number): Tok[] {
    const own = codeTokens(line);
    const needsPrev = enteringParen > 0 || (own.length === 1 && own[0]?.text === ":");
    if (!needsPrev) return own;
    const lastOwn = own.at(-1)?.text ?? "";
    // `25,` inside a constructor is not a split header. Walking every comma is quadratic.
    if (enteringParen > 0 && (lastOwn === "," || lastOwn === ";")) return own;
    const cue = new Set([
      "procedure", "function", "constructor", "destructor", "operator", "program", "library",
      "if", "for", "while", "with", "repeat", "try", "case", "asm", "else", "otherwise", "on",
    ]);
    const lines: Tok[][] = [];
    for (let i = index - 1; i >= 0; i--) {
      const prev = logical[i];
      if (!prev || lineKind(prev) !== "code") continue;
      const toks = codeTokens(prev);
      lines.unshift(toks);
      if (pascalWords(toks).some((word) => cue.has(word))) break;
      const last = toks.at(-1)?.text ?? "";
      if (!unbalanced(prev) && last !== "(" && last !== ",") break;
    }
    return [...lines.flat(), ...own];
  }

  function statementStartIndent(index: number, line: LogicalLine): number {
    let indent = indentOf(line);
    let paren = 0;
    let bracket = 0;
    const count = (toks: Tok[]): void => {
      for (const tok of toks) {
        if (tok.text === "(") paren++;
        else if (tok.text === ")") paren--;
        else if (tok.text === "[") bracket++;
        else if (tok.text === "]") bracket--;
      }
    };
    count(codeTokens(line));
    if (paren < 0 || bracket < 0) {
      for (let i = index - 1; i >= 0 && (paren < 0 || bracket < 0); i--) {
        const prev = logical[i];
        if (!prev || lineKind(prev) !== "code") continue;
        indent = Math.min(indent, indentOf(prev));
        count(codeTokens(prev));
      }
      return indent;
    }
    for (let i = index - 1; i >= 0; i--) {
      const prev = logical[i];
      if (!prev || lineKind(prev) !== "code") continue;
      const toks = codeTokens(prev);
      const last = toks.at(-1)?.text ?? "";
      if (last === "(") {
        indent = Math.min(indent, indentOf(prev));
        break;
      }
      const continues =
        last === "," ||
        last === "\\" ||
        isTypePrefix(toks) ||
        (last !== ":" && HANGING.has(last)) ||
        unbalanced(prev);
      if (!continues) break;
      indent = Math.min(indent, indentOf(prev));
    }
    return indent;
  }

  /** A directive between this line and the next code line splits a header from its body. */
  function directiveBeforeNext(index: number, until: LogicalLine | null): boolean {
    if (!until) return false;
    for (let i = index + 1; i < logical.length; i++) {
      const cand = logical[i];
      if (!cand || cand === until) return false;
      if (lineKind(cand) === "directive") return true;
      if (lineKind(cand) === "code") return false;
    }
    return false;
  }

  /** The colon body starts on a conditional boundary, so `begin` has to follow that boundary.
   *  An indented `{$endif}` is already inside the body (`then begin` / `{$endif}` / statement). */
  function branchEndsBeforeBody(index: number): boolean {
    const header = indentOf(logical[index]!);
    for (let i = index + 1; i < logical.length; i++) {
      const cand = logical[i];
      if (!cand) continue;
      const kind = lineKind(cand);
      if (kind === "blank" || kind === "comment") continue;
      if (kind !== "directive") return false;
      const role = condKind(cand.tokens.map((tok) => tok.text).join(""));
      // An indented {$endif} is inside the body (`then begin` / {$endif} / statement),
      // unless the next code line is the shared `begin` that follows {$endif}.
      // An indented {$else} still splits two headers that share that begin.
      if (indentOf(cand) > header && role === "close") {
        let statementAt = -1;
        for (let j = i + 1; j < logical.length; j++) {
          const next = logical[j];
          if (!next) continue;
          const nextKind = lineKind(next);
          if (nextKind === "blank" || nextKind === "comment" || nextKind === "directive") continue;
          if (foldText(codeTokens(next)[0]) === "begin") return true;
          statementAt = j;
          break;
        }
        if (statementAt < 0) return false;
        // The statement after {$endif} is shared with the arm that is off.
        // Keep begin/end only when a later conditional still wraps that end.
        for (let j = statementAt + 1; j < logical.length; j++) {
          const next = logical[j];
          if (!next) continue;
          const nextKind = lineKind(next);
          if (nextKind === "blank" || nextKind === "comment") continue;
          if (indentOf(next) <= header) break;
          if (nextKind === "directive" && condKind(next.tokens.map((tok) => tok.text).join("")) === "open") return false;
        }
        return true;
      }
      if (indentOf(cand) > header) {
        // An indented {$ifdef} wraps this header's own statement. Keep scanning.
        // An indented {$else} still splits two headers that share the begin.
        if (role === "open") continue;
        return role !== "close";
      }
      return role === "close" || role === "mid";
    }
    return false;
  }

  function directiveIsInclude(text: string): boolean {
    const body = text.trim().toLowerCase();
    if (!body.startsWith("{$")) return false;
    const rest = body.slice(2).trimStart();
    if (rest.startsWith("include") && (rest.length === 7 || !/[a-z0-9_]/i.test(rest[7] ?? ""))) return true;
    if (rest.startsWith("i") && (rest.length === 1 || !/[a-z0-9_]/i.test(rest[1] ?? ""))) {
      const after = rest.slice(1).trimStart();
      return after.length === 0 || (after[0] !== "+" && after[0] !== "-");
    }
    return false;
  }

  /** `{$I file}` is the whole body. The include supplies the statements, so the shell stays. */
  function includeOnlyBody(index: number, headerIndent: number): boolean {
    let saw = false;
    for (let i = index + 1; i < logical.length; i++) {
      const cand = logical[i];
      if (!cand) continue;
      const kind = lineKind(cand);
      if (kind === "blank" || kind === "comment") continue;
      if (kind === "code") {
        if (indentOf(cand) <= headerIndent) break;
        return false;
      }
      if (kind === "directive" && indentOf(cand) > headerIndent && directiveIsInclude(cand.tokens.map((tok) => tok.text).join(""))) {
        saw = true;
      }
    }
    return saw;
  }

  /** An offside body after that boundary is one statement, so it must not grow its own begin/end. */
  function singleStatementBody(index: number, headerIndent: number): boolean {
    let bodyIndent = -1;
    let statements = 0;
    for (let i = index + 1; i < logical.length; i++) {
      const cand = logical[i];
      if (!cand) continue;
      const kind = lineKind(cand);
      if (kind === "blank" || kind === "comment" || kind === "directive") continue;
      const col = indentOf(cand);
      if (col <= headerIndent) break;
      if (bodyIndent < 0) bodyIndent = col;
      if (col < bodyIndent) break;
      if (col === bodyIndent) {
        statements++;
        if (statements > 1) return false;
      }
    }
    return true;
  }

  function isOpenHeader(index: number, line: LogicalLine, paren: number): boolean {
    if (paren !== 0) return false;
    const code = codeTokens(line);
    const first = code[0];
    if (!first || (first.kind !== "keyword" && first.kind !== "ident")) return false;
    if (code.at(-1)?.text !== ")" || !code.some((t) => t.text === "(")) return false;
    const headerIndent = indentOf(line);
    for (let i = index + 1; i < logical.length; i++) {
      const cand = logical[i];
      if (!cand || lineKind(cand) !== "code") continue;
      const toks = codeTokens(cand);
      if (toks.length === 1 && toks[0]?.text === ":") return true;
      if (indentOf(cand) > headerIndent) continue;
      return false;
    }
    return false;
  }

  /** The next preprocessor arm opens a `{` the previous arm also opened. */
  function armOpensBrace(from: number): boolean {
    let net = 0;
    const stack: { if0: boolean; dead: boolean }[] = [];
    const dead = (): boolean => stack.some((frame) => frame.dead);
    for (let i = from + 1; i < logical.length; i++) {
      const cand = logical[i];
      if (!cand) continue;
      if (lineKind(cand) === "directive") {
        const text = cand.tokens.map((tok) => tok.text).join("");
        const role = condKind(text);
        const zero = /^#\s*if\s+0\b/.test(text.trim().toLowerCase());
        if (role === "open") stack.push({ if0: zero, dead: dead() || zero });
        else if (role === "close") {
          if (stack.length === 0) break;
          stack.pop();
        } else if (role === "mid") {
          if (stack.length === 0) break;
          const frame = stack[stack.length - 1]!;
          const outer = stack.slice(0, -1).some((item) => item.dead);
          if (frame.if0 && !outer) frame.dead = /^#\s*elif\s+0\b/.test(text.trim().toLowerCase());
        }
        continue;
      }
      if (dead() || lineKind(cand) !== "code") continue;
      for (const tok of codeTokens(cand)) {
        if (tok.text === "{") net++;
        else if (tok.text === "}") net--;
      }
    }
    return net > 0;
  }

  for (let index = 0; index < logical.length; index++) {
    const line = logical[index];
    if (!line) continue;
    const kind = lineKind(line);
    if (kind === "directive") {
      const text = line.tokens.map((tok) => tok.text).join("");
      const col = line.tokens[0]?.col ?? 1;
      if (profile.id === "c") {
        if (pending && col > pending.headerIndent) {
          stack.push({ ...pending, bodyIndent: col });
          events.push({ line: line.no, message: `Body of ${pending.name} starts at column ${col}` });
          pending = null;
        }
        while (stack.length > 0) {
          const top = stack[stack.length - 1];
          if (!top || col >= top.bodyIndent) break;
          const inner: LogicalLine[] = [];
          const outer: LogicalLine[] = [];
          for (const item of held) {
            const at = item.tokens[0]?.col ?? 1;
            if (at >= top.bodyIndent) inner.push(item);
            else outer.push(item);
          }
          held.length = 0;
          held.push(...inner);
          flushHeld();
          held.push(...outer);
          closeFrame(top, line.no, null);
          popStack();
        }
        if (pending && col <= pending.headerIndent) {
          closeFrame(pending, line.no, null);
          pending = null;
        }
      }
      const role = condKind(text);
      const zero = /^#\s*if\s+0\b/.test(text.trim().toLowerCase());
      if (role === "open") {
        ppBrace.push(state.braces.length);
        deadStack.push({ if0: zero, dead: inDead() || zero });
      } else if (role === "mid" && deadStack.length > 0) {
        const frame = deadStack[deadStack.length - 1]!;
        const outer = deadStack.slice(0, -1).some((item) => item.dead);
        if (frame.if0 && !outer) frame.dead = /^#\s*elif\s+0\b/.test(text.trim().toLowerCase());
        else if (!inDead() && ppBrace.length > 0) {
          const base = ppBrace[ppBrace.length - 1]!;
          if (armOpensBrace(index) && state.braces.length > base) {
            state = { ...state, braces: state.braces.slice(0, base), braceParen: state.braceParen.slice(0, base) };
          }
        }
      } else if (role === "close") {
        if (ppBrace.length > 0) ppBrace.pop();
        deadStack.pop();
      }
      held.push(line);
      continue;
    }
    if (kind !== "code") {
      held.push(line);
      continue;
    }

    if (profile.id === "pascal" && hanging && indentOf(line) <= hangIndent) {
      const head = foldText(codeTokens(line)[0]);
      const fresh = [
        "procedure", "function", "constructor", "destructor", "operator", "begin", "end",
        "var", "type", "const", "label", "threadvar", "resourcestring", "if", "for", "while",
        "repeat", "try", "case", "with", "asm", "uses", "initialization", "finalization",
        "interface", "implementation", "program", "unit", "library",
      ].includes(head);
      if (fresh) {
        const prev = out.at(-1);
        const text = prev ? textOf(prev).trimEnd() : "";
        if (prev && text && !text.endsWith(";") && !text.endsWith(":")) {
          prev.segments.push({ text: ";", inserted: true });
        }
        hanging = false;
      }
    }

    const indentNow = indentOf(line);
    const openFrame = pending ?? stack.at(-1) ?? null;
    const outdented =
      openFrame !== null &&
      indentNow <= openFrame.headerIndent &&
      !(openFrame.wantsTail && indentNow === openFrame.headerIndent && isDeclaratorTail(line));
    const suppressed =
      (hanging && !outdented) ||
      effectiveParen(state.paren, state.braces, state.braceParen) > 0 ||
      state.bracket > 0 ||
      state.braces.at(-1) === "init";
    let closed = 0;
    let lastClosedHeader = -1;
    let absorbed = false;
    let absorbedHang = false;
    let noElseGlue = false;
    const bitfield = codeTokens(line).at(-1)?.text === ":" && /^\d/.test((nextCode(index) ? codeTokens(nextCode(index)!)[0]?.text : "") ?? "");
    if (!suppressed) {
      const indent = indentOf(line);
      if (
        pending &&
        indent <= pending.headerIndent &&
        !(pending.wantsTail && indent === pending.headerIndent && isDeclaratorTail(line))
      ) {
        if (profile.id === "pascal" && pending.keepOpen && indent === pending.headerIndent && pascalTrySection(line)) {
          // `try:` then `except:` is an empty protected block. Keep the try open.
          stack.push({ ...pending, bodyIndent: pending.headerIndent + 4 });
          pending = null;
        } else {
          const endMod = profile.id === "pascal" && indent === pending.headerIndent ? pascalEndModifier(line) : null;
          const headNow = profile.id === "pascal" ? foldText(codeTokens(line)[0]) : (codeTokens(line)[0]?.text ?? "");
          const onHandler = pending.name.toLowerCase() === "on";
          const elseWord = headNow === "else" || headNow === "otherwise";
          const attachesNow = (elseWord || headNow === "catch") && !onHandler;
          closeEmptyPending(pending, line.no, endMod, attachesNow);
          if (endMod) absorbed = true;
          if (onHandler && elseWord && indent === pending.headerIndent) noElseGlue = true;
          else {
            lastClosedHeader = pending.headerIndent;
            closed++;
          }
          pending = null;
        }
      }
      while (stack.length > 0) {
        const top = stack[stack.length - 1];
        if (!top || indent >= top.bodyIndent) break;
        if (bitfield && indent > indentOf(line)) break;
        if (profile.id === "pascal" && top.keepOpen && indent === top.headerIndent && pascalTrySection(line)) {
          const section = codeTokens(line)[0]?.text.toLowerCase() ?? "";
          if (top.arm && section && top.arm !== section) {
            notes.push({
              line: line.no,
              message: `This try already has ${top.arm}. A Pascal try takes except or finally, not both — nest a second try.`,
            });
          }
          top.arm = section || top.arm;
          break;
        }
        const inner: LogicalLine[] = [];
        const outer: LogicalLine[] = [];
        for (const item of held) {
          const col = item.tokens[0]?.col ?? 1;
          if (col >= top.bodyIndent) inner.push(item);
          else outer.push(item);
        }
        held.length = 0;
        held.push(...inner);
        flushClosing(top);
        held.push(...outer);
        const parent = stack.length > 1 ? stack[stack.length - 2] : undefined;
        if (profile.id === "kotlin" && top.kotlinEnumConst && parent?.kind === "enum" && indent === parent.bodyIndent) {
          const word = codeTokens(line)[0];
          if (word?.kind === "keyword") top.valueSemi = true;
          else top.commaChild = true;
        }
        popStack();
        lastClosedHeader = top.headerIndent;
        const lineCode = codeTokens(line);
        const declTail = top.wantsTail && isDeclaratorTail(line);
        const attrTail = top.closer === "}" && top.semiOnClose && isAttributeLine(lineCode);
        const endMod = profile.id === "pascal" ? pascalEndModifier(line) : null;
        const zigTail =
          profile.id === "zig" &&
          (top.kind === "struct" || top.kind === "union" || top.kind === "enum" || top.kind === "opaque" || top.kind === "error") &&
          zigSuffixLine(line);
        const tail =
          !absorbed &&
          stack.every((frame) => indent >= frame.bodyIndent) &&
          indent === top.headerIndent &&
          (declTail || attrTail || !!endMod || zigTail);
        if (tail) {
          const rendered = textOf({ segments: renderLine(line, "keep", ""), sourceLine: line.no }).trim();
          const openDecl = declTail && lineCode.at(-1)?.text === ",";
          closeFrame(top, line.no, declTail || attrTail || zigTail ? rendered : endMod, openDecl);
          absorbed = true;
          if (openDecl) absorbedHang = true;
        } else {
          const word = profile.id === "pascal" ? foldText(lineCode[0]) : (lineCode[0]?.text ?? "");
          const onHandler = top.name.toLowerCase() === "on";
          const elseWord = word === "else" || word === "otherwise";
          const attaches = (elseWord || word === "catch") && !onHandler;
          closeStatement(top, line.no, held, attaches);
          if (onHandler && elseWord && indent === top.headerIndent) noElseGlue = true;
        }
        closed++;
      }
      if (closed > 0 && !absorbed) {
        const aligned =
          indent === 1 ||
          state.braces.at(-1) === "stmt" ||
          stack.some((frame) => frame.bodyIndent === indent || frame.headerIndent === indent);
        if (!aligned && profile.id !== "pascal") {
          notes.push({
            line: line.no,
            message: `Indent column ${indent} is not an open block boundary.`,
          });
        }
      }
      if (!absorbed && pending) {
        if (indent > pending.headerIndent) {
          stack.push({ ...pending, bodyIndent: indent });
          events.push({
            line: line.no,
            message: `Body of ${pending.name} starts at column ${indent}`,
          });
        } else if (pending.wantsTail && indent === pending.headerIndent && isDeclaratorTail(line)) {
          const openDecl = codeTokens(line).at(-1)?.text === ",";
          closeFrame(pending, line.no, textOf({ segments: renderLine(line, "keep", ""), sourceLine: line.no }).trim(), openDecl);
          absorbed = true;
          if (openDecl) absorbedHang = true;
          notes.push({ line: pending.line, message: `${pending.name} has no indented body.` });
        } else {
          const pendingHead = profile.id === "pascal" ? foldText(codeTokens(line)[0]) : (codeTokens(line)[0]?.text ?? "");
          const onHandler = pending.name.toLowerCase() === "on";
          const elseWord = pendingHead === "else" || pendingHead === "otherwise";
          const attaches = (elseWord || pendingHead === "catch") && !onHandler;
          closeStatement(pending, line.no, held, attaches);
          if (onHandler && elseWord && indent === pending.headerIndent) noElseGlue = true;
          else {
            lastClosedHeader = pending.headerIndent;
            if (closed === 0 && attaches) closed = 1;
          }
          notes.push({ line: pending.line, message: `${pending.name} has no indented body.` });
          events.push({ line: line.no, message: `Closed empty ${pending.name}` });
        }
        pending = null;
      }
    }

    if (absorbed) {
      hanging = absorbedHang;
      hangText = absorbedHang ? "," : "";
      if (absorbedHang) hangIndent = indentOf(line);
      expectWhile = false;
      continue;
    }

    const code = codeTokens(line);
    const head = code[0];
    const headWord = profile.id === "pascal" ? foldText(head) : (head?.text ?? "");
    const doWhile = expectWhile && headWord === "while";
    expectWhile = false;
    const directiveBetween = held.some((line) => lineKind(line) === "directive");
    const glueWord = headWord === "else" || headWord === "catch" || headWord === "otherwise" || (profile.id !== "pascal" && headWord === "finally") || doWhile;
    const attaches = closed >= 1 && lastClosedHeader === indentOf(line);
    const glue =
      !!head &&
      (head.kind === "keyword" || profile.id === "pascal") &&
      glueWord &&
      attaches &&
      !directiveBetween &&
      held.every((line) => lineKind(line) !== "code") &&
      !noElseGlue &&
      !(profile.id === "zig" && stack.at(-1)?.kind === "switch" && headWord === "else") &&
      !(profile.id === "kotlin" && code.some((t) => t.text === "->"));
    let prefix: OutSegment[] | null = null;
    if (!noElseGlue && attaches && glueWord && out.length > 0) {
      let at = out.length;
      let skipped = 0;
      while (at > 0 && /^\s*(\{\$|#)/.test(textOf(out[at - 1]!))) {
        skipped++;
        at--;
      }
      const stmt = at > 0 ? out[at - 1] : undefined;
      // A directive between the then-statement and `else` is not a statement.
      // Body-indent directives are already flushed, so the semicolon sits above them.
      if ((directiveBetween || skipped > 0) && stmt && /;\s*$/.test(textOf(stmt))) {
        out.splice(at - 1, 1, {
          segments: [{ text: textOf(stmt).replace(/;\s*$/, ""), inserted: true }],
          sourceLine: stmt.sourceLine,
        });
        if (directiveBetween) flushHeld();
      }
    }
    if (inDead()) {
      flushHeld();
      out.push(...explode(renderLine(line, "keep", ""), line.no));
      hanging = false;
      hangText = "";
      continue;
    }
    if (glue) {
      const braceLine = out[out.length - 1];
      const glued = braceLine ? textOf(braceLine) : "";
      if (glued.trim() === "}") {
        out.pop();
        prefix = [...(braceLine?.segments ?? []), { text: " ", inserted: false }];
      } else if (/^\s*end;$/.test(glued) && braceLine) {
        out.pop();
        prefix = [{ text: glued.replace(/end;$/, "end "), inserted: true }];
      } else if (profile.id === "pascal" && braceLine && /;\s*$/.test(glued)) {
        // A dropped then-shell leaves the statement's semicolon in front of else.
        out.pop();
        out.push({
          segments: [{ text: glued.replace(/;\s*$/, ""), inserted: true }],
          sourceLine: braceLine.sourceLine,
        });
      }
    }

    const frameNow = stack.at(-1);
    const openingBody =
      !!frameNow?.delayedBegin &&
      !frameNow.bodyStarted &&
      indentOf(line) > frameNow.headerIndent &&
      !suppressed &&
      !pascalDeclaration(code) &&
      !pascalUsesOpen(logical, index) &&
      !labelContinuation(logical, index, code);
    if (openingBody && frameNow) {
      const bodyTrivia: LogicalLine[] = [];
      const headerTrivia: LogicalLine[] = [];
      let depth = frameNow.condDepth;
      let inBody = false;
      const boundaryAhead = (from: number): boolean => {
        for (let i = from; i < held.length; i++) {
          const ahead = held[i];
          if (!ahead) continue;
          const kind = lineKind(ahead);
          if (kind === "blank" || kind === "comment") continue;
          if (kind !== "directive") return false;
          const role = condKind(ahead.tokens.map((tok) => tok.text).join(""));
          return role === "close" || role === "mid";
        }
        return false;
      };
      for (let heldIndex = 0; heldIndex < held.length; heldIndex++) {
        const item = held[heldIndex];
        if (!item) continue;
        if (!inBody) {
          const kind = lineKind(item);
          const role = kind === "directive" ? condKind(item.tokens.map((tok) => tok.text).join("")) : "other";
          if (role === "close" && depth > 0) {
            headerTrivia.push(item);
            depth--;
            continue;
          }
          if ((role === "mid" || role === "open") && depth > 0) {
            headerTrivia.push(item);
            if (role === "open") depth++;
            continue;
          }
          // `{$endif}` / `{$else}` that close a conditional opened in the parent
          // must be emitted before this frame's begin, or the end survives when the branch is off.
          if (depth === 0 && (role === "close" || role === "mid" || ((kind === "blank" || kind === "comment") && boundaryAhead(heldIndex + 1)))) {
            headerTrivia.push(item);
            continue;
          }
          if (kind !== "code" && depth > 0) {
            headerTrivia.push(item);
            continue;
          }
          if ((item.tokens[0]?.col ?? 1) <= frameNow.headerIndent) {
            headerTrivia.push(item);
            continue;
          }
          inBody = true;
        }
        bodyTrivia.push(item);
      }
      frameNow.condDepth = depth;
      frameNow.bodyStarted = true;
      const openingWords = pascalWords(code);
      const branchShell = openingWords.length === 1 && (openingWords[0] === "begin" || openingWords[0] === "asm");
      let around = frameNow.condDepth;
      if (branchShell) {
        for (const item of held) {
          if (lineKind(item) !== "directive") continue;
          const role = condKind(item.tokens.map((tok) => tok.text).join(""));
          if (role === "open") around++;
          else if (role === "close") around = Math.max(0, around - 1);
        }
      }
      held.length = 0;
      held.push(...headerTrivia);
      flushHeld();
      // asm under {$ifdef} is not the whole body when {$else} is a statement.
      const assemblerBody = frameNow.assembler && openingWords.length === 1 && openingWords[0] === "asm";
      if (depth > 0 || (around > 0 && branchArmsShelled(logical, index, around)) || assemblerBody) {
        frameNow.skipShell = true;
        events.push({ line: line.no, message: `Left begin/end to the conditional branches of ${frameNow.name}` });
      } else {
        const beginPad = " ".repeat(Math.max(0, frameNow.headerIndent - 1));
        out.push({ segments: [{ text: `${beginPad}begin`, inserted: true }], sourceLine: line.no });
        events.push({ line: line.no, message: `Inserted begin for ${frameNow.name}` });
      }
      held.push(...bodyTrivia);
      flushHeld();
    } else {
      flushHeld();
    }

    const next = classify(line, state, hangText, isLabelColon(index, line), profile.id);
    const ahead = nextCode(index);
    const aheadCode = ahead ? codeTokens(ahead) : [];
    const aheadIndex = ahead ? logical.indexOf(ahead) : -1;
    const afterAhead = aheadIndex >= 0 ? nextCode(aheadIndex) : null;
    const afterCode = afterAhead ? codeTokens(afterAhead) : [];
    const headText = code[0]?.text;
    const loneColonNext =
      aheadCode.length === 1 &&
      aheadCode[0]?.text === ":" &&
      (COLON_HEADER.has(headText ?? "") ||
        code.at(-1)?.text === ")" ||
        (code.length === 1 && code[0]?.kind === "ident") ||
        headText === "case" ||
        headText === "default");
    const joinString = code.at(-1)?.kind === "string" && aheadCode[0]?.kind === "string";
    const topKind = stack.at(-1)?.kind;
    const zigContainer =
      profile.id === "zig" &&
      (topKind === "enum" || topKind === "error" || topKind === "struct" || topKind === "union" || topKind === "opaque");
    const kotlinMemberLine = profile.id === "kotlin" && topKind === "enum" && code[0]?.kind === "keyword";
    const inEnum =
      (topKind === "switch" ||
        (profile.id !== "zig" && (topKind === "enum" || topKind === "error")) ||
        (zigContainer && zigContainerLine(code))) &&
      next.braces.at(-1) !== "init" &&
      !kotlinMemberLine;
    const indentedStar =
      (aheadCode[0]?.text === "*" || aheadCode[0]?.text === "&") && (aheadCode[0]?.col ?? 0) > indentOf(line);
    const cont =
      isOpenHeader(index, line, next.paren) ||
      loneColonNext ||
      bitfield ||
      (!!aheadCode[0] && CONT_START.has(aheadCode[0].text) && aheadCode[0].text !== "=") ||
      (isTypePrefix(code.slice(0, -1)) && code.at(-1)?.kind === "ident" && ahead && ahead === nextCode(index) && ahead.no > line.no + 1 && parameterListLine(aheadCode)) ||
      paramListAcross(index) ||
      (headText === "else" && (code.length === 1 || aheadCode[0]?.text === "if" || aheadCode[0]?.text === "do")) ||
      (aheadCode[0]?.text === ":" && aheadCode.length > 1) ||
      indentedStar ||
      (aheadCode[0]?.text === "=" && !(code.at(-1)?.text === ")" && code.some((t) => t.text === "("))) ||
      declarationContinues(code, aheadCode) ||
      controlContinues(code, aheadCode, indentOf(line)) ||
      attributeContinues(code, aheadCode) ||
      attributeSuffix(aheadCode, afterCode) ||
      specifierContinues(code, aheadCode) ||
      (aheadCode[0]?.text === "(" && (aheadCode[0]?.col ?? 0) > indentOf(line));

    const styleSource = profile.id === "pascal" ? pascalCueTokens(index, line, state.paren) : code;
    let style = profile.id === "pascal" ? pascalStyle(styleSource) : null;
    const topFrame = stack.at(-1);
    if (
      profile.id === "pascal" &&
      !style?.open &&
      code.at(-1)?.text === ":" &&
      topFrame?.name === "case" &&
      indentOf(line) === topFrame.bodyIndent &&
      ahead &&
      indentOf(ahead) > indentOf(line)
    ) {
      style = {
        open: true,
        colon: "arm",
        opener: "begin",
        closer: "end",
        delayed: false,
        dot: false,
        asm: false,
        keepOpen: false,
      };
    }
    if (
      style?.open &&
      !style.delayed &&
      style.opener === "none" &&
      style.closer === "end" &&
      !style.asm &&
      !style.keepOpen &&
      loneBegin(styleSource) &&
      beginClosesUnit(logical, index, indentOf(line), stack.length > 0 || pending !== null)
    ) {
      style = { ...style, dot: true };
    }
    let opens = next.opens;
    let colon: "keep" | "brace" | "drop" | "semi" | "begin" | "arm" | "zlabel" = opens ? "brace" : "keep";
    if (profile.id === "zig" && opens && zigKeepsColon(code)) {
      colon = "zlabel";
    }
    if (doWhile) {
      opens = false;
      colon = code.at(-1)?.text === ":" ? "drop" : "keep";
    }
    if (
      profile.id === "pascal" &&
      style?.open &&
      style.colon === "begin" &&
      !style.delayed &&
      branchEndsBeforeBody(index)
    ) {
      // `else` / `{$endif}` / statement shares one statement with the branch that is off.
      // begin/end around it would leave the end inside the other arm.
      const at = statementStartIndent(index, line);
      const single = singleStatementBody(index, at);
      if (single && !includeOnlyBody(index, at)) {
        style = { ...style, colon: "drop", delayed: false, opener: "none", closer: "none" };
      } else if (!single) {
        style = { ...style, colon: "drop", delayed: true };
      }
    }
    if (style?.open) {
      opens = true;
      colon = style.colon;
    } else if (style?.colon === "drop") {
      opens = false;
      colon = "drop";
    }
    if (profile.id === "kotlin" && topKind === "enum" && code[0]?.kind !== "keyword" && code.at(-1)?.text === ":" && !opens) {
      // `RED:` is an enum constant body. A two-token ident colon is not a label here.
      opens = true;
      colon = "brace";
    }
    const anglesClosed = profile.id === "pascal" && code.at(-1)?.text === ">" && anglesBalance(code);
    const trySection = profile.id === "pascal" && pascalTrySection(line);
    const lineHanging = opens || anglesClosed || trySection ? false : next.hanging && !(profile.id === "pascal" && code.at(-1)?.text === "^");
    const effParen = effectiveParen(next.paren, next.braces, next.braceParen);
    const base = terminatorOf(
      line,
      opens,
      lineHanging,
      effParen,
      next.bracket,
      inEnum,
      next.braces.at(-1) === "init",
      next.closedInit,
      joinString,
    );
    let term = base === ";" && cont ? "" : base;
    const whileDone = effParen === 0 && next.bracket === 0 && (code.at(-1)?.text === ":" || !lineHanging);
    if (doWhile && code.at(-1)?.text !== ";" && !cont && whileDone) term = ";";
    const splitHead = headText === "if" || headText === "while" || headText === "for" || headText === "switch";
    if (splitHead && !doWhile && code.at(-1)?.text === ")" && !pascalCueHasStatement(code) && directiveBeforeNext(index, ahead)) term = "";
    if (term === "," && aheadCode[0]?.text === ",") term = "";
    if (term === ";" && aheadCode.length === 1 && aheadCode[0]?.text === ";") term = "";
    if (
      profile.id === "kotlin" &&
      term === ";" &&
      (aheadCode[0]?.text === "get" || aheadCode[0]?.text === "set" || aheadCode[0]?.text === "where") &&
      code.some((t) => t.text === "val" || t.text === "var" || t.text === "fun")
    ) {
      term = "";
    }
    if (profile.id === "kotlin" && term === ";" && kotlinAnnotationOnly(code)) term = "";
    const kotlinEnumMember =
      profile.id === "kotlin" &&
      topKind === "enum" &&
      !kotlinMemberLine &&
      !opens &&
      aheadCode[0]?.kind === "keyword" &&
      !!ahead &&
      indentOf(ahead) === indentOf(line);
    if (kotlinEnumMember) {
      const lastText = code.at(-1)?.text;
      term = lastText === ";" || lastText === "," ? "" : ";";
    }
    if (profile.id === "pascal") {
      if (stack.at(-1)?.asm) term = "";
      const words = pascalWords(code);
      const bare = words[0] ?? "";
      const pair = `${bare} ${words[1] ?? ""}`.trim();
      const sectionOnly = (PASCAL_BARE.has(bare) && words.length === 1) || (PASCAL_BARE.has(pair) && words.length === 2);
      if (sectionOnly) term = "";
      if (bare === "class" && words.length === 2 && ["var", "property", "const", "threadvar"].includes(words[1] ?? "")) term = "";
      if (code.at(-1)?.text === "." && words.includes("end")) term = "";
      let tail = code.at(-1);
      for (let i = code.length - 1; i >= 0; i--) {
        const tok = code[i];
        if (!tok || tok.kind === "directive") continue;
        tail = tok;
        break;
      }
      if (tail?.text === ";") term = "";
      if (line.tokens.some((tok) => tok.kind === "comment" && tok.text.replace(/\s+/g, "") === "{offside:open}")) term = "";
      if (term === ";" && pascalUsesHoldsComma(logical, index, code)) term = "";
      if (term === ";" && pascalIfdefExprContinues(logical, index, code)) term = "";
    }

    const zigMulti =
      profile.id === "zig" &&
      term === ";" &&
      code.length === 1 &&
      code[0]?.kind === "string" &&
      code[0].text.startsWith("\\\\");
    const rendered = renderLine(line, colon, zigMulti ? "" : term, prefix !== null);
    out.push(...explode(prefix ? [...prefix, ...rendered] : rendered, line.no));
    noteInlineCond(line);
    if (zigMulti) {
      const pad = " ".repeat(Math.max(0, statementStartIndent(index, line) - 1));
      out.push({ segments: [{ text: `${pad};`, inserted: true }], sourceLine: line.no });
    }
    if (profile.id === "pascal") {
      const last = out.at(-1);
      const joined = last ? textOf(last) : "";
      const wrapped = joined.includes(",") ? wrapPascalInit(joined) : joined;
      if (last && wrapped !== joined) {
        out.pop();
        for (const piece of wrapped.split("\n")) {
          out.push({ segments: [{ text: piece, inserted: false }], sourceLine: line.no });
        }
      }
    }
    if (term === ";") events.push({ line: line.no, message: "Inserted semicolon" });
    if (term === ",") events.push({ line: line.no, message: "Inserted comma" });
    if (kotlinEnumMember && code.at(-1)?.text === ",") {
      const last = out.at(-1);
      const seg = last?.segments.at(-1);
      if (seg?.text.endsWith(",")) {
        seg.text = `${seg.text.slice(0, -1)};`;
        seg.inserted = true;
      }
    }
    if (cont && base === ";" && term === "") {
      events.push({ line: line.no, message: "Left this line open for the next line" });
    }
    if (opens) {
      const tokens = styleSource;
      const info = aggregateInfo(code);
      if (profile.id === "zig") {
        info.wantsTail = false;
        if (zigInlineContainer(code)) info.kind = "block";
        else if (info.kind === "block" && !zigHasFn(code) && zigParenContainer(code, "union")) info.kind = "union";
        else if (info.kind === "block" && !zigHasFn(code) && zigParenContainer(code, "enum")) info.kind = "enum";
        if (zigSwitch(code)) info.kind = "switch";
      }
      if (profile.id === "kotlin") {
        info.wantsTail = false;
        if (code.some((t) => t.kind === "keyword" && t.text === "enum")) info.kind = "enum";
      }
      const pwords = profile.id === "pascal" ? pascalWords(code) : [];
      const openedName = pwords.includes("case") && pwords[pwords.length - 1] === "of" ? "case" : headerName(tokens);
      const inherited = headWord === "else" && carryValueSemi;
      if (headWord === "else") carryValueSemi = false;
      pending = {
        headerIndent: statementStartIndent(index, line),
        bodyIndent: indentOf(line),
        semiOnClose: semiOnClose(tokens, profile),
        valueSemi:
          (profile.id === "zig" && (zigValueSemi(code) || inherited)) ||
          (profile.id === "kotlin" && kotlinValueSemi(code)) ||
          (profile.id === "java" && code.at(-1)?.text === ":" && code.at(-2)?.text === ")" && code.some((t) => t.text === "=")),
        commaChild: profile.id === "zig" && stack.at(-1)?.kind === "switch",
        kotlinEnumConst: profile.id === "kotlin" && stack.at(-1)?.kind === "enum" && code[0]?.kind !== "keyword",
        name: openedName,
        kind: info.kind,
        wantsTail: info.wantsTail,
        line: line.no,
        opener: style?.opener ?? "{",
        closer: style?.closer ?? "}",
        delayedBegin: style?.delayed ?? false,
        bodyStarted: false,
        dot: style?.dot ?? false,
        asm: style?.asm ?? false,
        keepOpen: style?.keepOpen ?? false,
        arm: "",
        condDepth: 0,
        bodyCond: 0,
        skipShell: false,
        assembler: pwords.includes("assembler"),
        hidesInit: false,
      };
      if (
        profile.id === "javascript" &&
        next.braces.at(-1) === "init" &&
        code.at(-1)?.text === ":" &&
        code.at(-2)?.text === ")"
      ) {
        next.braces.push("stmt");
        next.braceParen.push(next.paren);
        pending.hidesInit = true;
        pending.commaChild = true;
      }
      events.push({
        line: line.no,
        message: pending.semiOnClose || pending.valueSemi ? `Opened ${pending.name}, will close with };` : `Opened ${pending.name}`,
      });
    }
    state = {
      ternary: next.ternary,
      paren: next.paren,
      bracket: next.bracket,
      braces: next.braces,
      braceParen: next.braceParen,
    };
    hanging = lineHanging;
    hangIndent = indentOf(line);
    hangText = hanging ? (code.at(-1)?.text ?? "") : "";
  }

  while (held.length > 0 && lineKind(held[held.length - 1]!) === "blank") held.pop();

  if (pending) {
    const inner: LogicalLine[] = [];
    const outer: LogicalLine[] = [];
    for (const line of held) {
      const col = line.tokens[0]?.col ?? 1;
      if (col > pending.headerIndent) inner.push(line);
      else outer.push(line);
    }
    held.length = 0;
    if (inner.length > 0 && pending.delayedBegin && !pending.bodyStarted && pending.opener === "begin") {
      const beginPad = " ".repeat(Math.max(0, pending.headerIndent - 1));
      out.push({ segments: [{ text: `${beginPad}begin`, inserted: true }], sourceLine: pending.line });
      pending.bodyStarted = true;
      events.push({ line: pending.line, message: `Inserted begin for ${pending.name}` });
    }
    held.push(...inner);
    flushClosing(pending);
    closeStatement(pending, logical[logical.length - 1]?.no ?? pending.line, held, false);
    notes.push({ line: pending.line, message: `${pending.name} has no indented body.` });
    pending = null;
    held.push(...outer);
  }
  while (stack.length > 0) {
    const frame = stack[stack.length - 1];
    if (!frame) break;
    const inner: LogicalLine[] = [];
    const outer: LogicalLine[] = [];
    for (const item of held) {
      const col = item.tokens[0]?.col ?? 1;
      if (col >= frame.bodyIndent) inner.push(item);
      else outer.push(item);
    }
    held.length = 0;
    held.push(...inner);
    flushClosing(frame);
    held.push(...outer);
    popStack();
    closeStatement(frame, logical[logical.length - 1]?.no ?? 1, held, false);
  }
  flushHeld();
  if (state.braces.length > 0) notes.push({ line: 1, message: "Unclosed { in the source." });
  if (state.paren > 0) notes.push({ line: 1, message: "Unclosed ( in the source." });

  const code = out.length === 0 ? "" : `${out.map(textOf).join("\n")}\n`;
  return { language: lang, lines: out, code, events, notes };
}
