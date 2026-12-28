import type { BraceKind, BraceRole, FrameShape, Hooks, HostView, Lexer } from "../hooks.ts";
import type { Tok } from "../types.ts";
import { BASE_LAYOUT, BASE_LEX, BASE_SPACED, baseLabel, isLabelLine } from "./base.ts";

const OPERATORS = [
  "<=>", "->*", ">>=", "<<=", "...", "==", "!=", "<=", ">=", "&&", "||", "++", "--",
  "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<", ">>", "->", "::", ".*",
];

const ACCESS = new Set(["public", "private", "protected"]);
const AGGREGATE = new Set(["class", "struct", "union", "enum"]);
const CONTROL = new Set(["if", "while", "for", "switch", "catch"]);
const SUFFIX = new Set(["const", "volatile", "noexcept", "override", "final", "mutable", "constexpr", "consteval", "static", "throw", "&", "&&", "try"]);
const ATTR = new Set(["__attribute__", "__attribute", "__declspec", "alignas"]);
const TYPE_WORDS = new Set(["int", "char", "short", "long", "float", "double", "bool", "unsigned", "signed", "auto", "wchar_t", "char8_t", "char16_t", "char32_t"]);
const LAMBDA_LEAD = new Set(["=", "(", ",", "return", "{", ";", ":", "?", "co_return", "co_await", "co_yield", "&&", "||", "=>"]);

function isWord(ch: string): boolean {
  return /[A-Za-z0-9_]/.test(ch);
}

/** String and character literals with an encoding prefix, raw strings, and literal suffixes. */
function cppLiteral(lx: Lexer): boolean {
  const source = lx.source;
  const start = lx.pos();
  let k = start;
  if (source.startsWith("u8", k)) k += 2;
  else if (source[k] === "u" || source[k] === "U" || source[k] === "L") k++;
  const raw = source[k] === "R" && source[k + 1] === '"';
  if (raw) k++;
  const quote = source[k];
  if (quote !== '"' && quote !== "'") return false;
  if (raw) {
    const open = source.indexOf("(", k + 1);
    if (open < 0 || open - k - 1 > 16) return false;
    const delim = source.slice(k + 1, open);
    if (/[\s\\)"]/.test(delim)) return false;
    const close = `)${delim}"`;
    const end = source.indexOf(close, open + 1);
    lx.take("string", () => {
      if (end < 0) {
        lx.note("Unclosed string");
        lx.bump(source.length - start);
        return;
      }
      lx.bump(end + close.length - start);
      while (isWord(lx.at())) lx.bump();
    });
    return true;
  }
  lx.take(quote === "'" ? "char" : "string", () => {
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
      if (c === quote) {
        while (isWord(lx.at())) lx.bump();
        return;
      }
    }
    lx.note("Unclosed string");
  });
  return true;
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

/** Index of the `>` that closes the `<` at `i`, or -1 when this is not a template list. */
function angleClose(code: Tok[], i: number): number {
  let depth = 0;
  let paren = 0;
  for (let k = i; k < code.length; k++) {
    const t = text(code, k);
    if (t === "(" || t === "[") paren++;
    else if (t === ")" || t === "]") {
      if (paren === 0) return -1;
      paren--;
    } else if (t === ";" || (paren === 0 && (t === "{" || t === "}"))) return -1;
    else if (paren === 0) {
      if (t === "<") depth++;
      else if (t === ">") depth--;
      else if (t === ">>") depth -= 2;
      if (depth <= 0) return depth === 0 ? k : -1;
    }
  }
  return -1;
}

function skipAttrs(code: Tok[], i: number): number {
  for (;;) {
    const t = text(code, i);
    if (t === "[" && text(code, i + 1) === "[") {
      const end = closeOf(code, i, "[", "]");
      if (end < 0) return i;
      i = end + 1;
    } else if (ATTR.has(t) && text(code, i + 1) === "(") {
      const end = closeOf(code, i + 1, "(", ")");
      if (end < 0) return i;
      i = end + 1;
    } else return i;
  }
}

/** Skip `template <...>` prefixes. */
function skipTemplates(code: Tok[], i: number): number {
  for (;;) {
    i = skipAttrs(code, i);
    if (text(code, i) === "export" && text(code, i + 1) === "template") i++;
    if (text(code, i) !== "template" || text(code, i + 1) !== "<") return i;
    const end = angleClose(code, i + 1);
    if (end < 0) return i;
    i = end + 1;
  }
}

function isMacro(tok: Tok | undefined): boolean {
  return !!tok && tok.kind === "ident" && /^_*[A-Z][A-Z0-9]*(_[A-Z0-9]+)+_*$/.test(tok.text);
}

/** Skip leading `MACRO` prefixes that sit in front of a declaration. */
function skipMacros(code: Tok[], i: number): number {
  while (isMacro(code[i])) {
    const after = code[i + 1];
    if (!after || (after.kind !== "keyword" && after.kind !== "ident")) return i;
    i = skipAttrs(code, i + 1);
  }
  return i;
}

/** Skip a leading `requires ...` clause in front of a declaration. */
function skipRequires(code: Tok[], i: number): number {
  if (text(code, i) !== "requires") return i;
  let k = i + 1;
  for (;;) {
    if (text(code, k) === "(") {
      const end = closeOf(code, k, "(", ")");
      if (end < 0) return i;
      k = end + 1;
    } else if (code[k]?.kind === "ident" || text(code, k) === "::") {
      if (text(code, k) === "::") k++;
      while (code[k]?.kind === "ident") {
        k++;
        if (text(code, k) === "<") {
          const end = angleClose(code, k);
          if (end < 0) return i;
          k = end + 1;
        }
        if (text(code, k) !== "::") break;
        k++;
      }
    } else return i;
    if (text(code, k) === "&&" || text(code, k) === "||") {
      k++;
      continue;
    }
    return k < code.length ? k : i;
  }
}

/** The tokens of a header with template prefixes, macros, and attributes removed. */
function headerBody(code: Tok[]): Tok[] {
  const body = code.at(-1)?.text === ":" ? code.slice(0, -1) : code;
  let i = skipMacros(body, 0);
  i = skipTemplates(body, i);
  i = skipRequires(body, i);
  i = skipMacros(body, i);
  return body.slice(i);
}

type Shape = "namespace" | "linkage" | "aggregate" | "lambda" | "function" | "control" | "other";

interface Header {
  shape: Shape;
  aggregate?: "enum" | "struct" | "union";
}

/** Index of the `[` that opens the lambda whose body follows `code`. */
function lambdaAt(code: Tok[]): number {
  for (let i = 0; i < code.length; i++) {
    if (text(code, i) === "(") {
      const end = closeOf(code, i, "(", ")");
      if (end < 0) return -1;
      i = end;
      continue;
    }
    if (text(code, i) !== "[") continue;
    const prev = code[i - 1];
    if (prev && !LAMBDA_LEAD.has(prev.text)) {
      const end = closeOf(code, i, "[", "]");
      if (end < 0) return -1;
      i = end;
      continue;
    }
    const end = closeOf(code, i, "[", "]");
    if (end < 0) return -1;
    if (lambdaTail(code, end + 1)) return i;
    i = end;
  }
  return -1;
}

function lambdaTail(code: Tok[], i: number): boolean {
  if (text(code, i) === "<") {
    const end = angleClose(code, i);
    if (end < 0) return false;
    i = end + 1;
  }
  i = skipAttrs(code, i);
  if (text(code, i) === "(") {
    const end = closeOf(code, i, "(", ")");
    if (end < 0) return false;
    i = end + 1;
  }
  return suffixOnly(code, i);
}

/** Skip `MACRO(...)` calls that follow a function declarator. */
function skipMacroCalls(code: Tok[], i: number): number {
  for (;;) {
    i = skipAttrs(code, i);
    if (!isMacro(code[i]) || text(code, i + 1) !== "(") return i;
    const end = closeOf(code, i + 1, "(", ")");
    if (end < 0) return i;
    i = end + 1;
  }
}

/** Qualifiers, then only attribute macros. */
function macroTail(code: Tok[], i: number): boolean {
  let saw = false;
  while (i < code.length) {
    i = skipAttrs(code, i);
    if (i >= code.length) return saw;
    const t = text(code, i);
    if (SUFFIX.has(t)) {
      i++;
      if ((t === "noexcept" || t === "throw") && text(code, i) === "(") {
        const end = closeOf(code, i, "(", ")");
        if (end < 0) return false;
        i = end + 1;
      }
      continue;
    }
    const next = skipMacroCalls(code, i);
    if (next === i) return false;
    saw = true;
    i = next;
  }
  return saw;
}

/** Only qualifiers, a trailing return type, or a requires clause remain. */
function suffixOnly(code: Tok[], i: number): boolean {
  while (i < code.length) {
    i = skipAttrs(code, i);
    if (i >= code.length) return true;
    const t = text(code, i);
    if (t === "->" || t === "requires") return true;
    if (!SUFFIX.has(t)) return false;
    i++;
    if ((t === "noexcept" || t === "throw") && text(code, i) === "(") {
      const end = closeOf(code, i, "(", ")");
      if (end < 0) return false;
      i = end + 1;
    }
  }
  return true;
}

function header(code: Tok[]): Header {
  const body = headerBody(code);
  if (body.length === 0) return { shape: "other" };
  let i = 0;
  while (["export", "inline", "typedef", "static", "friend", "const", "constexpr", "thread_local", "extern"].includes(text(body, i)) && i < body.length) {
    if (text(body, i) === "extern" && body[i + 1]?.kind === "string") {
      if (i + 2 === body.length) return { shape: "linkage" };
      i += 2;
      continue;
    }
    i++;
  }
  const first = text(body, i);
  if (first === "namespace") return { shape: "namespace" };
  if (CONTROL.has(first) || first === "else" || first === "do" || first === "try") return { shape: "control" };
  if (AGGREGATE.has(first)) {
    const kind = first === "enum" ? "enum" : first === "union" ? "union" : "struct";
    let k = i + 1;
    let plain = true;
    while (k < body.length) {
      k = skipAttrs(body, k);
      if (k >= body.length) break;
      const t = text(body, k);
      if (t === "<") {
        const end = angleClose(body, k);
        if (end < 0) {
          plain = false;
          break;
        }
        k = end + 1;
        continue;
      }
      if (t === "(" || t === "=" || t === "{" || t === "*" || t === "&" || t === "[") {
        plain = false;
        break;
      }
      k++;
    }
    if (plain) return { shape: "aggregate", aggregate: kind };
  }
  if (lambdaAt(body) >= 0) return { shape: "lambda" };
  if (first === "requires" || first === "return" || first === "co_return" || first === "using" || first === "throw" || first === "delete" || first === "new") {
    return { shape: "other" };
  }
  return functionHeader(body) ? { shape: "function" } : { shape: "other" };
}

function functionHeader(body: Tok[]): boolean {
  let k = 0;
  let params = -1;
  while (k < body.length) {
    const t = text(body, k);
    if (t === "operator") {
      k++;
      if (text(body, k) === "(" && text(body, k + 1) === ")") k += 2;
      else if (text(body, k) === "[" && text(body, k + 1) === "]") k += 2;
      else if (body[k]?.kind === "punct") k++;
      continue;
    }
    if (t === "<") {
      const end = angleClose(body, k);
      if (end > 0) {
        k = end + 1;
        continue;
      }
    }
    if (t === "=" || t === "{" || t === ";" || t === "return" || t === "throw" || t === ".") return false;
    if (t === "[") {
      const end = closeOf(body, k, "[", "]");
      if (end < 0) return false;
      k = end + 1;
      continue;
    }
    if (t === "(") {
      const end = closeOf(body, k, "(", ")");
      if (end < 0) return false;
      const before = body[k - 1];
      if (!before) return false;
      if (ATTR.has(before.text) || before.text === "decltype" || before.text === "noexcept" || before.text === "typeof" || before.text === "__typeof__") {
        k = end + 1;
        continue;
      }
      params = end;
      break;
    }
    k++;
  }
  if (params < 0) return false;
  // A trailing attribute macro such as `GTEST_LOCK_EXCLUDED_(mutex_)` is part of the header.
  let rest = params + 1;
  for (;;) {
    const skipped = skipMacroCalls(body, rest);
    if (skipped === rest) break;
    rest = skipped;
  }
  if (suffixOnly(body, rest)) return true;
  if (macroTail(body, rest)) return true;
  // Constructor initializer list: `Foo() : x(1), y{2}`.
  let c = rest;
  while (c < body.length && (SUFFIX.has(text(body, c)) || text(body, c) === "(")) {
    if (text(body, c) === "(") {
      const end = closeOf(body, c, "(", ")");
      if (end < 0) return false;
      c = end + 1;
    } else c++;
  }
  if (text(body, c) === ":") return [")", "}", "..."].includes(text(body, body.length - 1));
  // `int (*f(int a))(int)` and similar declarators.
  if (text(body, rest) === "(" || text(body, rest) === "[") {
    let d = rest;
    while (text(body, d) === "(" || text(body, d) === "[") {
      const end = text(body, d) === "(" ? closeOf(body, d, "(", ")") : closeOf(body, d, "[", "]");
      if (end < 0) return false;
      d = end + 1;
    }
    return suffixOnly(body, d);
  }
  return false;
}

function cppOpens(code: Tok[], labelColon: boolean): boolean {
  if (isLabelLine(code)) return false;
  if (code.length === 1 && code[0]?.text === ":") return !labelColon;
  if (code.length === 2 && ACCESS.has(text(code, 0))) return false;
  return true;
}

function splitBitfield(code: Tok[], ahead: Tok[]): boolean {
  return ahead[0]?.kind === "number" && !code.some((t) => t.text === "(") && header(code).shape === "other";
}

function cppBraceKind(code: Tok[], index: number, hangText: string): BraceKind {
  const prev = code[index - 1];
  if (!prev) return hangText === "=" || hangText === "," || hangText === "return" ? "init" : "stmt";
  const p = prev.text;
  if (p === "else" || p === "do" || p === "try" || p === "__try" || p === "__except" || p === "__finally" || p === ";" || p === "}") return "stmt";
  if (p === "]") {
    let depth = 0;
    for (let k = index - 1; k >= 0; k--) {
      const t = text(code, k);
      if (t === "]") depth++;
      else if (t === "[" && --depth === 0) {
        const lead = code[k - 1];
        return !lead || LAMBDA_LEAD.has(lead.text) ? "stmt" : "init";
      }
    }
    return "init";
  }
  if (p === ")") {
    let depth = 0;
    for (let k = index - 1; k >= 0; k--) {
      const t = text(code, k);
      if (t === ")") depth++;
      else if (t === "(" && --depth === 0) {
        const lead = text(code, k - 1);
        if (lead === "requires") return "stmt";
        if (TYPE_WORDS.has(lead) && text(code, k - 2) !== "operator") return "init";
        return "stmt";
      }
    }
    return "stmt";
  }
  if (SUFFIX.has(p) && p !== "&" && p !== "&&" && code.slice(0, index).some((t) => t.text === ")" || t.text === "]")) return "stmt";
  if (p === "requires") return "stmt";
  if (isMacro(prev)) return "stmt";
  let from = 0;
  for (let k = 0; k < index; k++) {
    const t = text(code, k);
    if (t === ";" || t === "else" || t === "do") from = k + 1;
    else if (CONTROL.has(t)) {
      let open = k + 1;
      if (text(code, open) === "constexpr") open++;
      if (text(code, open) === "(") {
        const end = closeOf(code, open, "(", ")");
        if (end > 0 && end < index - 1) {
          from = end + 1;
          k = end;
        }
      }
    }
  }
  const shape = header(code.slice(from, index)).shape;
  if (shape !== "other") return "stmt";
  return "init";
}

function templateOnly(code: Tok[]): boolean {
  const start = skipAttrs(code, skipMacros(code, 0));
  if (text(code, start) !== "template" || text(code, start + 1) !== "<") return false;
  const end = skipTemplates(code, start);
  return end === code.length || text(code, end) === "requires";
}

function macroOnly(code: Tok[]): boolean {
  return code.length === 1 && isMacro(code[0]);
}

/** `SECTION("x")` or `TEST_CASE("y")`: a call to an upper-case macro name. */
function macroCall(code: Tok[]): boolean {
  const name = code[0];
  if (!name || name.kind !== "ident" || !/^_*[A-Z][A-Z0-9_]+$/.test(name.text) || text(code, 1) !== "(") return false;
  let end = closeOf(code, 1, "(", ")");
  if (end > 0 && text(code, end + 1) === "(") end = closeOf(code, end + 1, "(", ")");
  return end === code.length - 1;
}

/** The tokens after the last `;` or unclosed `{` in `code`. */
function innermost(code: Tok[]): Tok[] {
  let depth = 0;
  for (let k = code.length - 1; k >= 0; k--) {
    const t = text(code, k);
    if (t === "}" || t === ")") depth++;
    else if (t === "{" || t === "(") {
      if (depth === 0) return code.slice(k + 1);
      depth--;
    } else if (t === ";" && depth === 0) return code.slice(k + 1);
  }
  return code;
}

/** The statement's control header closes on this line and nothing follows it. */
function headerEnds(statement: Tok[]): boolean {
  let i = 0;
  if (text(statement, 0) === "else") i = 1;
  if (!CONTROL.has(text(statement, i)) && text(statement, i) !== "catch") return false;
  i++;
  if (text(statement, i) === "constexpr") i++;
  if (text(statement, i) !== "(") return false;
  return closeOf(statement, i, "(", ")") === statement.length - 1;
}

/** `if (x)`, `else if (x)`, `else`, or `do` with no body on the same line. */
function openControl(code: Tok[]): boolean {
  let i = 0;
  if (text(code, 0) === "}") i = 1;
  if (text(code, i) === "else" || text(code, i) === "do") {
    i++;
    if (i === code.length) return true;
  }
  if (!CONTROL.has(text(code, i)) || text(code, i) === "catch") return false;
  i++;
  if (text(code, i) === "constexpr") i++;
  return text(code, i) === "(" && closeOf(code, i, "(", ")") === code.length - 1;
}

/** A named function declarator, not a call or a template-id call. */
function declaratorHeader(statement: Tok[]): boolean {
  if (header(statement).shape !== "function") return false;
  const body = headerBody(statement);
  if (!functionHeader(body)) return false;
  let open = -1;
  for (let i = 0; i < body.length; i++) {
    if (text(body, i) === "(") {
      open = i;
      break;
    }
    if (text(body, i) === "<") {
      const end = angleClose(body, i);
      if (end > 0) i = end;
    }
  }
  const name = body[open - 1];
  return open > 1 && name?.kind === "ident" && !isMacro(name);
}

/** A declaration-like function header, as opposed to a call. */
function declares(statement: Tok[]): boolean {
  const body = headerBody(statement);
  const open = body.findIndex((t) => t.text === "(");
  const name = body[open - 1];
  if (open <= 0 || !name || isMacro(name)) return false;
  if (open > 1) return true;
  return name.kind === "ident" && /^[A-Z]/.test(name.text);
}

const SPECIFIERS = new Set([
  "const", "constexpr", "consteval", "constinit", "static", "inline", "virtual", "explicit", "extern",
  "friend", "mutable", "thread_local", "typename", "volatile", "unsigned", "signed", "long", "short",
]);

/** A line that is only a type, such as `constexpr MatchExpr<A, B>`, waits for its declarator. */
function typeOnly(code: Tok[]): boolean {
  let i = skipTemplates(code, skipMacros(code, 0));
  let sawSpec = false;
  let completeType = false;
  while (i < code.length && SPECIFIERS.has(text(code, i))) {
    sawSpec = true;
    if (TYPE_WORDS.has(text(code, i))) completeType = true;
    i++;
  }
  if (i >= code.length) return sawSpec;
  let named = false;
  let templ = false;
  let qualified = false;
  while (i < code.length) {
    const tok = code[i]!;
    if (tok.kind === "ident" || TYPE_WORDS.has(tok.text) || tok.text === "void") {
      // `long phase_` is a declaration: a type word followed by a name is the declarator.
      // A name after `::` is still the type (`std::unique_ptr`).
      if (!qualified && tok.kind === "ident" && !TYPE_WORDS.has(tok.text) && (completeType || (named && tok.kind === "ident"))) return false;
      if (TYPE_WORDS.has(tok.text)) completeType = true;
      named = true;
      qualified = false;
      i++;
      if (text(code, i) === "<") {
        const end = angleClose(code, i);
        if (end < 0) return false;
        templ = true;
        i = end + 1;
      }
      if (text(code, i) === "::") {
        i++;
        qualified = true;
        continue;
      }
      break;
    }
    if (tok.text === "::") {
      i++;
      qualified = true;
      continue;
    }
    return false;
  }
  while (i < code.length && (text(code, i) === "*" || text(code, i) === "&" || text(code, i) === "&&" || text(code, i) === "const")) i++;
  return named && i === code.length && (sawSpec || templ || code.some((t) => t.text === "::"));
}

/** `friend A::B` and `using A::B` are whole declarations. */
function wholeDecl(code: Tok[]): boolean {
  const body = headerBody(code);
  const first = text(body, 0);
  if (first === "friend") return body.length > 1;
  if (first === "typedef") return body.length > 1 && !typeOnly(body.slice(1));
  return first === "using" && body.length > 1;
}

function cppContinues(code: Tok[], ahead: Tok[], statement: Tok[]): boolean {
  const last = code.at(-1)?.text ?? "";
  if (macroOnly(code)) return true;
  if (ahead.length === 0) return false;
  if (templateOnly(statement)) return true;
  const next = text(ahead, 0);
  if (next === "{") {
    const shape = header(statement).shape;
    if (shape === "control" || shape === "namespace" || shape === "linkage" || shape === "aggregate") return true;
    if ((shape === "function" || shape === "lambda") && ahead[0]?.col === statement[0]?.col && statement.some((t) => t.kind === "keyword" || t.text === "::" || t.text === "[")) return true;
  }
  const deeper = (ahead[0]?.col ?? 0) > (statement[0]?.col ?? 0);
  // An attribute macro with no semicolon still belongs to the declaration under it.
  // A macro call continued from the previous line still belongs to that header.
  // A finished declarator does not continue into the next declaration.
  if (macroCall(code) && statement.length > code.length && !declaratorHeader(statement)) return true;
  if (next === "," || next === "&&" || next === "||" || next === "requires") return true;
  // A trailing `&&` or `||` continues an expression. A ref-qualifier ends the declaration.
  if (last === "||") return true;
  if (last === "&&") {
    const before = code.at(-2)?.text;
    const ref = (before === ")" || before === "const" || before === "noexcept") && declaratorHeader(statement);
    if (!ref) return true;
  }
  // Adjacent string literals concatenate, including a macro that expands to one.
  // The next piece is indented under the statement; a later declaration is not.
  if ((ahead[0]?.col ?? 0) > (statement[0]?.col ?? 0)) {
    if (ahead[0]?.kind === "string" && (code.at(-1)?.kind === "string" || isMacro(code.at(-1)))) return true;
    if (code.at(-1)?.kind === "string" && ahead[0] && isMacro(ahead[0])) return true;
  }
  // A following subscript continues the expression. `[[` starts an attribute.
  if (next === "[" && text(ahead, 1) !== "[") return true;
  // Clara writes `Opt(...) ["--flag"] ("help")` across lines.
  if (next === "(" && text(code, 0) === "[" && text(code, code.length - 1) === "]") return true;
  if (next === "::" && deeper) return true;
  const below = (ahead[0]?.col ?? 0) > (code[0]?.col ?? 0);
  if (below && next !== ";" && next !== "}" && (openControl(code) || macroCall(code))) return true;
  if (SPECIFIERS.has(last) && statement.some((t) => t.text === "->") && functionHeader(headerBody(statement))) return true;
  if (last === ")" && deeper && next !== ";" && next !== "{" && next !== "else" && (headerEnds(statement) || headerEnds(code) || code.some((tok) => tok.text === "("))) return true;
  if (last === ")" && (next === "noexcept" || next === "override" || next === "final" || next === "mutable")) {
    return functionHeader(headerBody(statement));
  }
  if (last === ")" && (next === "const" || next === "volatile") && (ahead.length <= 2 || text(ahead, 1) === "->" || text(ahead, 1) === "noexcept" || text(ahead, 1) === "override" || text(ahead, 1) === ":")) {
    return functionHeader(headerBody(statement));
  }
  // A function header continues onto a trailing macro such as `GTEST_LOCK_EXCLUDED_(...)`.
  if ((last === ")" || SUFFIX.has(last)) && ahead[0] && isMacro(ahead[0]) && text(ahead, 1) === "(" && declaratorHeader(statement) && ((ahead[0].col ?? 0) > (statement[0]?.col ?? 0) || ahead.at(-1)?.text === ":")) return true;
  if (last === ")" && next === "try" && text(ahead, 1) === ":" && ahead.length > 2 && declares(statement) && functionHeader(headerBody(statement))) return true;
  if (code.length === 2 && text(code, 0) === "extern" && code[1]?.kind === "string") return true;
  if (last === "operator") return true;
  if (last === ":" && splitBitfield(code, ahead)) return true;
  const body = headerBody(statement);
  const type = text(body, 0) === "typedef" ? body.slice(1) : statement;
  if ((ahead[0]?.kind === "ident" || next === "operator" || next === "~") && !wholeDecl(statement) && typeOnly(type)) return true;
  // `GTEST_API_ ElementMatcherPairs` is still only a type.
  let lead = 0;
  while (lead < statement.length && isMacro(statement[lead])) lead++;
  const typed = statement.slice(lead);
  if (lead > 0 && (ahead[0]?.kind === "ident" || next === "operator") && (typeOnly(typed) || (typed.length === 1 && typed[0]?.kind === "ident" && (text(ahead, 1) === "(" || text(ahead, 1) === ";")))) return true;
  // A bare type name on its own line, followed by a declarator.
  if (body.length === 1 && code.length === 1 && body[0]?.kind === "ident" && ahead[0]?.kind === "ident" && (text(ahead, 1) === "(" || text(ahead, 1) === "::" || text(ahead, 1) === "=" || text(ahead, 1) === "<" || text(ahead, 1) === ";" || text(ahead, 1) === "[" || ahead.length === 1)) return true;
  return false;
}

function cppFinished(code: Tok[], statement: Tok[], ahead: Tok[]): boolean {
  const last = code.at(-1);
  if (!last) return false;
  if (last.text === "||" || last.text === ",") return false;
  if (last.text === "&&") {
    // `writeObject() &&` is a ref-qualifier. `) &&` in an expression continues,
    // even when the next line is not indented further.
    const body = headerBody(statement);
    const open = body.findIndex((tok) => tok.text === "(");
    const named = open > 1 && functionHeader(body);
    if (!named) return false;
    const next = ahead[0];
    if (next && next.text !== "{" && next.text !== ":" && next.text !== ";" && next.col > (code[0]?.col ?? 0)) return false;
    return true;
  }
  if (last.text === ":" && !cppOpens(code, false)) return true;
  if (last.text === "...") return true;
  if (last.text === "*" || last.text === "&" || last.text === "&&") {
    const before = code.at(-2)?.text;
    if (before === ")" || before === "const" || before === "noexcept") {
      // A ref qualifier ends a member declaration; otherwise this is a binary operator.
      const start = statement[0]?.col ?? 0;
      const next = ahead[0];
      if (next && next.col > start) return false;
      const body = headerBody(statement);
      const open = body.findIndex((t) => t.text === "(");
      const name = body[open - 1];
      if (open > 0 && name?.kind === "ident" && !isMacro(name) && (open > 1 || /^[A-Z]/.test(name.text)) && functionHeader(body)) return true;
    }
    if (last.text !== "&&" && (text(statement, 0) === "using" || text(statement, 0) === "typedef" || statement.some((t) => t.text === "->"))) return true;
  }
  if (code.at(-2)?.text === "operator" && last.kind === "punct") return true;
  if (last.text === ">" || last.text === ">>") {
    for (let k = 0; k < statement.length; k++) {
      if (text(statement, k) !== "<") continue;
      const end = angleClose(statement, k);
      if (end === statement.length - 1) return true;
      if (end > 0) k = end;
    }
    return false;
  }
  return false;
}

/** Index of the `{` that the last token of `code` closes. */
function braceOpen(code: Tok[]): number {
  let depth = 0;
  for (let k = code.length - 1; k >= 0; k--) {
    const t = text(code, k);
    if (t === "}") depth++;
    else if (t === "{" && --depth === 0) return k;
  }
  return -1;
}

/** A statement that is still only specifiers and a type. */
function isTypeTail(statement: Tok[]): boolean {
  const body = headerBody(statement);
  if (body.length === 0) return true;
  let names = 0;
  for (const tok of body) {
    if (tok.kind === "ident") names++;
    else if (tok.kind !== "keyword" && tok.text !== "*") return false;
  }
  return names <= 1 && (names === 0 || AGGREGATE.has(text(body, 0)));
}

function cppFrame(code: Tok[], shape: FrameShape): void {
  const h = header(code);
  shape.kind = h.shape === "aggregate" ? (h.aggregate ?? "struct") : "block";
  shape.semiOnClose = h.shape === "aggregate";
  shape.wantsTail = false;
  shape.valueSemi = h.shape === "lambda";
}

/** Start of the statement that holds `index`. */
function statementStart(view: HostView, index: number): number {
  const code = view.code;
  let k = index - 1;
  while (k >= 0) {
    const t = text(code, k);
    if (t === ";") break;
    if (t === "{") break;
    if (t === "}") {
      const open = view.matchBack(k, "}", "{");
      if (open < 0) break;
      // An initializer brace inside a constructor list or a declaration stays in the statement.
      const before = code[open - 1];
      const after = text(code, k + 1);
      if (before && (after === "," || (k + 1 === index && before.kind === "ident" && ctorList(code, open)))) {
        k = open - 1;
        continue;
      }
      break;
    }
    if (t === ")" || t === "]") {
      const open = view.matchBack(k, t, t === ")" ? "(" : "[");
      if (open < 0) break;
      const lead = text(code, open - 1);
      if (t === ")" && k + 1 < index && (CONTROL.has(lead) || (lead === "constexpr" && text(code, open - 2) === "if"))) break;
      // A macro call with no semicolon still ends its statement.
      if (t === ")" && k + 1 < index && macroCall(code.slice(open - 1, k + 1))) {
        const after = text(code, k + 1);
        if (after !== "(" && after !== "[" && after !== "." && after !== "->" && after !== "::" && after !== "," && after !== "{") break;
      }
      k = open - 1;
      continue;
    }
    if ((t === "else" || t === "do") && k + 1 < index) break;
    if (t === ":" && (ACCESS.has(text(code, k - 1)) || caseBefore(code, k))) break;
    k--;
  }
  return k + 1;
}

function caseBefore(code: Tok[], colon: number): boolean {
  if (text(code, colon - 1) === "default") return true;
  for (let k = colon - 1; k >= 0 && k > colon - 8; k--) {
    const t = text(code, k);
    if (t === "case") return true;
    if (t === ";" || t === "{" || t === "}") return false;
  }
  return false;
}

function ctorList(code: Tok[], open: number): boolean {
  let depth = 0;
  for (let k = open - 1; k >= 0; k--) {
    const t = text(code, k);
    if (t === ")" || t === "}") depth++;
    else if (t === "(" || t === "{") {
      if (depth === 0) return false;
      depth--;
    } else if (depth === 0) {
      if (t === ";") return false;
      if (t === ":") return text(code, k - 1) === ")" || SUFFIX.has(text(code, k - 1));
    }
  }
  return false;
}

function cppBrace(view: HostView, index: number): BraceRole {
  const code = view.code;
  const prev = code[index - 1];
  if (!prev) return "keep";
  if (prev.text === ";" || prev.text === "{" || (prev.text === "}" && !ctorList(code, view.matchBack(index - 1, "}", "{")))) return "keep";
  if (prev.text === ":" && (ACCESS.has(text(code, index - 2)) || caseBefore(code, index - 1))) return "keep";
  const start = statementStart(view, index);
  const head = code.slice(start, index);
  const close = view.match(index, "{", "}");
  if (close < 0) return "keep";
  const after = text(code, close + 1);
  const h = header(head);
  if (h.shape === "lambda") {
    const at = lambdaAt(headerBody(head));
    const body = headerBody(head);
    const lead = text(body, at - 1);
    return after === ";" && (lead === "=" || lead === "return") ? "colon" : "keep";
  }
  if (h.shape === "aggregate") {
    if (after !== ";") return "keep";
    // A directive between the header and `{` is not part of the header.
    if (prev && view.directiveBetween?.(prev.end, code[index]!.start)) return "keep";
    return "colon";
  }
  if (h.shape === "namespace" || h.shape === "linkage") {
    if (prev && view.directiveBetween?.(prev.end, code[index]!.start)) return "keep";
    return "colon";
  }
  if (h.shape === "function") {
    // `Foo() : x(1) {` is the body; `Foo() : x{1}, y(2) {` keeps `x{1}` as an initializer.
    if (after === "," || after === "{") return "init";
    // `BENCHMARK("x") { ... };` needs its semicolon, so it stays braced.
    if (after === ";" && macroCall(head)) return "keep";
    if (prev && view.directiveBetween?.(prev.end, code[index]!.start)) return "keep";
    return "colon";
  }
  if (h.shape === "control") return "colon";
  if (isMacro(prev) && head.length === 1) return "keep";
  return "init";
}

/** Move a constructor-list colon that ends a line onto the next line. */
function moveColon(text: string): string {
  return text.replace(/(\)|noexcept|const)[ \t]*:[ \t]*\n([ \t]*)/g, "$1\n$2: ");
}

/** Put a multi-line header's later lines relative to its first line. */
function cppHeaderText(raw: string): string {
  const header = moveColon(raw);
  const lines = header.split("\n");
  if (lines.length < 2) return header;
  const widths = lines.slice(1).filter((l) => l.trim()).map((l) => (l.match(/^[ \t]*/) ?? [""])[0].length);
  const base = widths.length > 0 ? Math.min(...widths) : 0;
  return lines
    .map((line, n) => {
      if (n === 0 || !line.trim()) return line;
      const width = (line.match(/^[ \t]*/) ?? [""])[0].length;
      return `${" ".repeat(Math.max(0, width - base))}${line.trimStart()}`;
    })
    .join("\n");
}

function hostHeader(view: HostView, start: number, brace: number): Header {
  return header(view.code.slice(start, brace));
}

export const CPP_HOOKS: Hooks = {
  lex: { ...BASE_LEX, digitSeparator: "'", numberSuffix: "cpp", unicodeEscape: true, operators: OPERATORS, token: cppLiteral },
  layout: {
    ...BASE_LAYOUT,
    directiveIndent: true,
    opens: cppOpens,
    notBlock: splitBitfield,
    braceKind: cppBraceKind,
    continues: cppContinues,
    finished: cppFinished,
    forceOpen(code, _top, statement) {
      // `struct A : B,\n  C:` ends on a line that looks like a label.
      if (statement.length === code.length || code.at(-1)?.text !== ":" || !isLabelLine(code)) return false;
      return header(statement).shape !== "other";
    },
    terminator(term, line) {
      const { code, ahead, statement } = line;
      // A kept block such as `CATCH_TRY { ... }` or `f() {}` ends without a semicolon.
      if (term === ";" && code.at(-1)?.text === "}") {
        const open = braceOpen(statement);
        if (open > 0) {
          const head = innermost(statement.slice(0, open));
          const shape = header(head).shape;
          if (shape === "control" || shape === "namespace" || shape === "linkage") return "";
          if (head.some((tok) => tok.text === "__try" || tok.text === "__except" || tok.text === "__finally")) return "";
          if (shape === "function") {
            const call = head[0]?.kind === "ident" && text(head, 1) === "(" && !/^[A-Z~]/.test(text(head, 0));
            const end = call ? closeOf(head, 1, "(", ")") : -1;
            if (!call || (end > 0 && end < head.length - 1)) return "";
          }
          if (head.length === 1 && isMacro(head[0])) return "";
        }
      }
      // The shared rules read only this line, so a carried tail can look like a type prefix.
      if (term === "" && line.open && statement.length > code.length && !cppContinues(code, ahead, statement)) {
        const next = text(ahead, 0);
        const lead = ahead[0];
        if (lead && (lead.kind === "ident" || lead.kind === "keyword") && next !== "else" && next !== "while" && text(code, 0) !== "else" && !code.some((t) => t.text === "(") && !isTypeTail(statement)) return ";";
      }
      // A braced initializer keeps a missing trailing comma.
      if (term === "," && text(ahead, 0) === "}") return "";
      // `struct Impl` on its own line is a forward declaration.
      if (term === "" && line.open && code.length === 2 && AGGREGATE.has(text(code, 0)) && code[1]?.kind === "ident" && ahead[0]?.text !== "{" && ahead[0]?.text !== ":" && ahead.length > 0) {
        return ";";
      }
      // `[[nodiscard]]` on the next line starts a new declaration.
      if (term === "" && line.open && text(ahead, 0) === "[" && text(ahead, 1) === "[" && skipAttrs(code, 0) < code.length && !templateOnly(code) && !macroOnly(code)) return ";";
      // A continued subscript starts with `[`, which the shared rules read as an attribute and leave open.
      if (term === "" && line.open && statement.length > code.length && text(code, 0) === "[" && text(code, 1) !== "[" && closeOf(code, 0, "[", "]") === code.length - 1 && ahead.length > 0 && !cppContinues(code, ahead, statement)) return ";";
      // `Type() {}` is a constructor. The shared closer keeps the braces, and the semicolon is not part of the definition.
      if (term === ";" && code.at(-1)?.text === "}" && code.some((tok) => tok.text === "{")) {
        const open = braceOpen(statement);
        if (open > 0 && header(statement.slice(0, open)).shape === "function") return "";
      }
      return term;
    },
    wholeHeader: true,
    frame: cppFrame,
  },
  spaced: {
    ...BASE_SPACED,
    krBody: false,
    krDecl: false,
    inlineColon: true,
    header: cppHeaderText,
    brace: cppBrace,
    label: (code, i) => baseLabel(code, i) || (ACCESS.has(text(code, i)) && text(code, i + 1) === ":"),
    notCase: (code, i) => {
      if (text(code, i) !== "default") return false;
      const next = text(code, i + 1);
      return next !== ":";
    },
    enumBody: (view, start, brace) => hostHeader(view, start, brace).aggregate === "enum",
    aggregate: (view, start, brace) => hostHeader(view, start, brace).shape === "aggregate",
    dropAfter: (view, start, brace, next) => next?.text === ";" && hostHeader(view, start, brace).shape === "lambda",
    controlJoins(view, index, start) {
      // A function-try-block: `Q() try : P() {`.
      if (text(view.code, index) !== "try" || text(view.code, index - 1) !== ")") return false;
      const before = view.code.slice(start, index);
      return declares(before) && functionHeader(headerBody(before));
    },
    lineBreak(view, index, start) {
      const code = view.code;
      // A finished statement on the previous line, including a macro call with no semicolon.
      if (index > start && code[index] && code[index - 1] && code[index]!.line > code[index - 1]!.line) {
        const next = text(code, index);
        // `[[attribute]]` on the next line starts a new declaration. A single `[` can still be a subscript.
        const attribute = next === "[" && text(code, index + 1) === "[";
        if (attribute || (next !== "(" && next !== "[" && next !== "{" && next !== "." && next !== "->" && next !== "::" && next !== "," && next !== ";" && next !== ")" && next !== "]")) {
          const head = code.slice(start, index);
          if (macroCall(head) || (head.length === 1 && isMacro(head[0]))) return true;
        }
      }
      // A kept block with no semicolon after it ends its statement.
      if (text(code, index - 1) !== "}") return false;
      const t = text(code, index);
      if (t === ";" || t === "," || t === ")" || t === "." || t === "->" || t === "(" || t === "[" || t === "{" || t === "else" || t === "catch") return false;
      const open = view.matchBack(index - 1, "}", "{");
      if (open <= start) return false;
      const head = code.slice(start, open);
      if (head.length === 1 && isMacro(head[0])) return true;
      const shape = header(head).shape;
      return shape === "function" || shape === "control" || shape === "namespace" || shape === "linkage";
    },
    keepSemi(view, index) {
      const code = view.code;
      const prev = code[index - 1];
      const before = code[index - 2];
      if (isMacro(prev) && (!before || before.line < prev!.line || before.text === ";" || before.text === "{" || before.text === "}" || before.text === ":")) return true;
      if (!prev) return false;
      if (prev.text === "}") {
        const open = view.matchBack(index - 1, "}", "{");
        if (open > 0 && macroCall(code.slice(statementStart(view, open), open))) return true;
        // A kept class body still ends with `};`.
        if (open >= 0 && header(code.slice(statementStart(view, open), open)).shape === "aggregate") return true;
      }
      const next = code[index + 1];
      if (!next || next.text === "}") return false;
      // Keep a semicolon that the forward pass would read as a continuation.
      const start = statementStart(view, index);
      const statement = code.slice(start, index);
      let from = index - 1;
      while (from > start && code[from - 1]!.line === prev.line) from--;
      const line = code.slice(from, index);
      let end = index + 1;
      while (end < code.length && code[end]!.line === next.line && text(code, end) !== ";" && text(code, end) !== "{") end++;
      const ahead = code.slice(index + 1, Math.max(end, index + 2));
      return cppContinues(line, ahead, statement);
    },
    keepStrings: true,
    bareBody: true,
    keepEmpty: true,
    openMark: "/*offside:open*/",
    statement: moveColon,
    flatStatement: (raw) => /^\s*(template\s*<|export\s+template|extern\s+"|\[\[|_*[A-Z][A-Z0-9]*_[A-Z0-9_]*[ \t]*\n)/.test(raw),
  },
};
