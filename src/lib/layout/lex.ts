import type { Lexer } from "./hooks.ts";
import type { LayoutNote, Profile, Tok, TokenKind } from "./types.ts";

const MULTI = [
  ">>>=",
  ">>=",
  "<<=",
  "...",
  ">>>",
  "=>",
  "?.",
  "??",
  "==",
  "!=",
  "<=",
  ">=",
  "<>",
  "><",
  "&&",
  "||",
  "++",
  "--",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "&=",
  "|=",
  "^=",
  "<<",
  ">>",
  "->",
  "::",
  ":=",
  "..",
];

export function lex(source: string, profile: Profile): { tokens: Tok[]; notes: LayoutNote[] } {
  const hooks = profile.hooks.lex;
  const operators = hooks.operators ?? MULTI;
  const tokens: Tok[] = [];
  const notes: LayoutNote[] = [];
  let i = 0;
  let line = 1;
  let col = 1;
  let atBol = true;

  function bump(): string {
    const c = source[i] ?? "";
    i++;
    if (c === "\n") {
      line++;
      col = 1;
    } else if (c === "\t") {
      col += 8 - ((col - 1) % 8);
    } else {
      col++;
    }
    return c;
  }

  function snapshot(): { line: number; col: number; start: number } {
    return { line, col, start: i };
  }

  function push(kind: TokenKind, from: { line: number; col: number; start: number }): void {
    tokens.push({
      kind,
      text: source.slice(from.start, i),
      line: from.line,
      col: from.col,
      start: from.start,
      end: i,
    });
    atBol = false;
  }

  function consumeString(quote: string): void {
    const from = snapshot();
    bump();
    while (i < source.length) {
      const c = source[i];
      if (c === "\\") {
        bump();
        if (i < source.length) bump();
        continue;
      }
      if (c === "\n") break;
      bump();
      if (c === quote) {
        push(quote === "'" ? "char" : "string", from);
        return;
      }
    }
    notes.push({ line: from.line, message: "Unclosed string" });
    push(quote === "'" ? "char" : "string", from);
  }

  function consumeLineComment(): void {
    const from = snapshot();
    bump();
    bump();
    while (i < source.length && source[i] !== "\n") bump();
    push("comment", from);
  }

  function consumeBlockComment(): void {
    const from = snapshot();
    bump();
    bump();
    let depth = 1;
    const nest = hooks.nestedComments;
    while (i < source.length && depth > 0) {
      if (nest && source[i] === "/" && source[i + 1] === "*") {
        depth++;
        bump();
        bump();
        continue;
      }
      if (source[i] === "*" && source[i + 1] === "/") {
        depth--;
        bump();
        bump();
        if (depth === 0) {
          push("comment", from);
          return;
        }
        continue;
      }
      bump();
    }
    notes.push({ line: from.line, message: "Unclosed block comment" });
    push("comment", from);
  }

  function consumeTemplate(): void {
    bump();
    let depth = 0;
    while (i < source.length) {
      const c = source[i];
      if (c === "\\") {
        bump();
        if (i < source.length) bump();
        continue;
      }
      if (c === "`" && depth === 0) {
        bump();
        return;
      }
      if (c === "$" && source[i + 1] === "{" && depth === 0) {
        bump();
        bump();
        depth = 1;
        continue;
      }
      if (depth > 0 && c === "`") {
        consumeTemplate();
        continue;
      }
      if (depth > 0 && (c === '"' || c === "'")) {
        const save = atBol;
        consumeString(c);
        tokens.pop();
        atBol = save;
        continue;
      }
      if (depth > 0 && c === "/" && source[i + 1] === "/") {
        while (i < source.length && source[i] !== "\n") bump();
        continue;
      }
      if (depth > 0 && c === "/" && source[i + 1] === "*") {
        bump();
        bump();
        while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) bump();
        if (i < source.length) {
          bump();
          bump();
        }
        continue;
      }
      if (depth > 0 && c === "{") {
        depth++;
        bump();
        continue;
      }
      if (depth > 0 && c === "}") {
        depth--;
        bump();
        continue;
      }
      bump();
    }
  }

  function consumeRegex(): boolean {
    const from = snapshot();
    const saved = { i, line, col, atBol };
    bump();
    let closed = false;
    while (i < source.length) {
      const c = source[i];
      if (c === "\n") break;
      if (c === "\\") {
        bump();
        if (i < source.length && source[i] !== "\n") bump();
        continue;
      }
      if (c === "[") {
        bump();
        while (i < source.length && source[i] !== "\n" && source[i] !== "]") {
          if (source[i] === "\\") bump();
          if (i < source.length) bump();
        }
        if (source[i] === "]") bump();
        continue;
      }
      bump();
      if (c === "/") {
        closed = true;
        break;
      }
    }
    if (!closed) {
      i = saved.i;
      line = saved.line;
      col = saved.col;
      atBol = saved.atBol;
      return false;
    }
    while (i < source.length && /[a-z]/i.test(source[i] ?? "")) bump();
    push("regex", from);
    return true;
  }

  function consumeNumber(): void {
    const from = snapshot();
    const hex = source[i] === "0" && (source[i + 1] === "x" || source[i + 1] === "X");
    const bin = source[i] === "0" && (source[i + 1] === "b" || source[i + 1] === "B");
    const oct = source[i] === "0" && (source[i + 1] === "o" || source[i + 1] === "O");
    if (hex || bin || oct) {
      bump();
      bump();
    }
    const isDigit = (ch: string): boolean => {
      if (hex) return /[0-9a-fA-F]/.test(ch);
      if (bin) return ch === "0" || ch === "1";
      return /[0-9]/.test(ch);
    };
    const eatDigits = (): void => {
      while (i < source.length) {
        const ch = source[i] ?? "";
        if (isDigit(ch)) {
          bump();
          continue;
        }
        if (hooks.digitSeparator === "_" && ch === "_") {
          bump();
          continue;
        }
        // C23 digit separator: 1'000, 0xFF'FF. A char literal cannot follow a digit without a boundary we already passed.
        if (hooks.digitSeparator === "'" && ch === "'" && isDigit(source[i + 1] ?? "")) {
          bump();
          continue;
        }
        break;
      }
    };
    eatDigits();
    if (hooks.numberSuffix === "cpp" && !hex && !bin && !oct && source[i] === "." && !/[0-9.]/.test(source[i + 1] ?? "")) {
      bump();
    } else if (!hex && !bin && !oct && source[i] === "." && /[0-9]/.test(source[i + 1] ?? "")) {
      bump();
      eatDigits();
    }
    if (!hex && !bin && source[i] === "e" || (!hex && !bin && source[i] === "E")) {
      const n = source[i + 1];
      if (n === "+" || n === "-" || /[0-9]/.test(n ?? "")) {
        bump();
        if (source[i] === "+" || source[i] === "-") bump();
        eatDigits();
      }
    }
    if (hooks.numberSuffix === "cpp") {
      while (i < source.length && /[A-Za-z0-9_]/.test(source[i] ?? "")) bump();
    } else if (hooks.numberSuffix === "c") {
      const rest = source.slice(i);
      const suffix = /^(?:[uU]?[wW][bB]|[dD][fFlL]|[uU][lL]{1,2}|[lL]{1,2}[uU]?|[uU]|[lL]|[fF])/.exec(rest);
      if (suffix && !/[A-Za-z0-9_$]/.test(rest[suffix[0].length] ?? "")) {
        for (let k = 0; k < suffix[0].length; k++) bump();
      }
    } else if (hooks.numberSuffix === "plain") {
      while (i < source.length && /[uUlLfFn]/.test(source[i] ?? "")) bump();
    }
    push("number", from);
  }

  function previousCode(): Tok | undefined {
    for (let k = tokens.length - 1; k >= 0; k--) {
      if (tokens[k].kind !== "comment") return tokens[k];
    }
    return undefined;
  }

  function canStartRegex(): boolean {
    const prev = previousCode();
    if (!prev) return true;
    if (prev.kind === "ident" || prev.kind === "number" || prev.kind === "string" || prev.kind === "char" || prev.kind === "template" || prev.kind === "regex") {
      return false;
    }
    if (prev.text === ")" || prev.text === "]" || prev.text === "++" || prev.text === "--") return false;
    if (prev.kind === "keyword" && (prev.text === "this" || prev.text === "super")) return false;
    return true;
  }

  let taking: { line: number; col: number; start: number } | null = null;
  const cursor: Lexer = {
    source,
    get atBol() {
      return atBol;
    },
    pos: () => i,
    at: (offset = 0) => source[i + offset] ?? "",
    starts: (text) => source.startsWith(text, i),
    bump: (count = 1) => {
      for (let k = 0; k < count; k++) bump();
    },
    take(kind, body, text) {
      const from = snapshot();
      taking = from;
      body();
      taking = null;
      push(kind, from);
      if (text !== undefined) tokens[tokens.length - 1]!.text = text;
    },
    note(message) {
      notes.push({ line: taking?.line ?? line, message });
    },
    previous: previousCode,
    lineComment: consumeLineComment,
  };

  while (i < source.length) {
    const c = source[i];
    if (c === " " || c === "\t" || c === "\r") {
      bump();
      continue;
    }
    if (c === "\n") {
      bump();
      atBol = true;
      continue;
    }
    if (atBol && profile.preprocessor && (c === "#" || (hooks.digraphDirective && source.startsWith("%:", i)))) {
      const from = snapshot();
      const digraph = c === "%";
      if (digraph) {
        bump();
        bump();
      }
      let comment = false;
      while (i < source.length && (comment || source[i] !== "\n")) {
        if (source[i] === "\\" && source[i + 1] === "\n") {
          bump();
          bump();
          continue;
        }
        if (!comment && source[i] === "/" && source[i + 1] === "*") comment = true;
        else if (comment && source[i] === "*" && source[i + 1] === "/") {
          comment = false;
          bump();
        }
        bump();
      }
      push("directive", from);
      if (digraph) {
        const last = tokens[tokens.length - 1];
        if (last) last.text = `#${last.text.slice(2)}`;
      }
      continue;
    }
    if (hooks.token?.(cursor)) continue;
    if (c === "/" && source[i + 1] === "/") {
      consumeLineComment();
      continue;
    }
    if (hooks.blockComments && c === "/" && source[i + 1] === "*") {
      consumeBlockComment();
      continue;
    }
    if (profile.regex && c === "/" && canStartRegex()) {
      if (consumeRegex()) continue;
    }
    if (c === '"' && hooks.string?.(cursor)) continue;
    if (c === '"' || c === "'") {
      consumeString(c);
      continue;
    }
    if (profile.templates && c === "`") {
      const from = snapshot();
      consumeTemplate();
      if (i >= source.length || source[from.start] === "`" && source[i - 1] !== "`") {
        notes.push({ line: from.line, message: "Unclosed template" });
      }
      push("template", from);
      continue;
    }
    if (/[A-Za-z_$]/.test(c) || (hooks.unicodeIdentStart && c.charCodeAt(0) > 127)) {
      const from = snapshot();
      while (i < source.length && (/[A-Za-z0-9_$]/.test(source[i] ?? "") || (hooks.unicodeEscape && (source.startsWith("\\u", i) || source.startsWith("\\U", i))) || ((source[i] ?? "").charCodeAt(0) > 127))) {
        if (hooks.unicodeEscape && (source.startsWith("\\u", i) || source.startsWith("\\U", i))) {
          const hexes = source[i + 1] === "u" ? 4 : 8;
          bump();
          bump();
          for (let h = 0; h < hexes && /[0-9A-Fa-f]/.test(source[i] ?? ""); h++) bump();
          continue;
        }
        bump();
      }
      const text = source.slice(from.start, i);
      const key = hooks.foldCase ? text.toLowerCase() : text;
      push(profile.keywords.has(key) ? "keyword" : "ident", from);
      continue;
    }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(source[i + 1] ?? ""))) {
      consumeNumber();
      continue;
    }
    if (hooks.punct?.(cursor)) continue;
    const from = snapshot();
    const rest = source.slice(i, i + 4);
    const op = operators.find((m) => rest.startsWith(m));
    if (op) {
      for (let k = 0; k < op.length; k++) bump();
      push("punct", from);
      continue;
    }
    bump();
    push("punct", from);
  }

  return { tokens, notes };
}
