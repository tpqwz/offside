import type { Hooks, Lexer } from "../hooks.ts";
import { toPascalSpaced } from "../pascal.ts";
import { BASE_LAYOUT, BASE_LEX, BASE_SPACED } from "./base.ts";

function consumePascalString(lx: Lexer): void {
  lx.take("string", () => {
    lx.bump();
    while (lx.pos() < lx.source.length) {
      if (lx.at() === "'" && lx.at(1) === "'") {
        lx.bump();
        lx.bump();
        continue;
      }
      if (lx.at() === "'") {
        lx.bump();
        break;
      }
      if (lx.at() === "\n") {
        lx.note("Unclosed string");
        break;
      }
      lx.bump();
    }
  });
}

function consumeNested(lx: Lexer, open: string, close: string, kind: "comment" | "directive"): void {
  lx.take(kind, () => {
    for (let k = 0; k < open.length; k++) lx.bump();
    let depth = 1;
    while (lx.pos() < lx.source.length && depth > 0) {
      if (lx.starts(open)) {
        depth++;
        for (let k = 0; k < open.length; k++) lx.bump();
        continue;
      }
      if (lx.starts(close)) {
        depth--;
        for (let k = 0; k < close.length; k++) lx.bump();
        continue;
      }
      lx.bump();
    }
    if (depth > 0) lx.note(kind === "comment" ? "Unclosed comment" : "Unclosed directive");
  });
}

function consumeUntil(lx: Lexer, end: string, kind: "comment" | "directive"): void {
  lx.take(kind, () => {
    while (lx.pos() < lx.source.length && !lx.starts(end)) lx.bump();
    if (lx.pos() >= lx.source.length) lx.note(kind === "comment" ? "Unclosed comment" : "Unclosed directive");
    else for (let k = 0; k < end.length; k++) lx.bump();
  });
}

function lexPascal(lx: Lexer): boolean {
  const c = lx.at();
  if (c === "^") {
    const n = lx.at(1);
    const code = n.charCodeAt(0);
    const ctrl = (code >= 64 && code <= 95) || (code >= 97 && code <= 122);
    const continues = /[A-Za-z0-9_]/.test(lx.at(2));
    const prev = lx.previous();
    const deref = !!prev && (prev.kind === "ident" || prev.text === ")" || prev.text === "]" || prev.text === "^");
    // `^M` / `^m` is a control character. `P^` and `^^` stay dereferences, `^Integer` stays a pointer type.
    if (ctrl && !continues && !deref) {
      lx.take("char", () => {
        lx.bump();
        lx.bump();
      });
      return true;
    }
  }
  if (c === "'") {
    consumePascalString(lx);
    return true;
  }
  if (c === "{") {
    const directive = lx.at(1) === "$" || lx.at(1) === "%";
    if (directive) consumeUntil(lx, "}", "directive");
    else consumeNested(lx, "{", "}", "comment");
    return true;
  }
  if (c === "(" && lx.at(1) === "*") {
    const directive = lx.at(2) === "$";
    if (directive) consumeUntil(lx, "*)", "directive");
    else consumeNested(lx, "(*", "*)", "comment");
    return true;
  }
  if (c === "/" && lx.at(1) === "/") {
    lx.lineComment();
    return true;
  }
  if (c === "$" && /[0-9A-Fa-f]/.test(lx.at(1))) {
    lx.take("number", () => {
      lx.bump();
      while (lx.pos() < lx.source.length && /[0-9A-Fa-f]/.test(lx.at())) lx.bump();
    });
    return true;
  }
  if (c === "%" && (lx.at(1) === "0" || lx.at(1) === "1")) {
    lx.take("number", () => {
      lx.bump();
      while (lx.pos() < lx.source.length && (lx.at() === "0" || lx.at() === "1")) lx.bump();
    });
    return true;
  }
  if (c === "&" && /[0-7]/.test(lx.at(1))) {
    lx.take("number", () => {
      lx.bump();
      while (lx.pos() < lx.source.length && /[0-7]/.test(lx.at())) lx.bump();
    });
    return true;
  }
  if (c === "&" && /[A-Za-z_]/.test(lx.at(1))) {
    lx.take("ident", () => {
      lx.bump();
      while (lx.pos() < lx.source.length && /[A-Za-z0-9_]/.test(lx.at())) lx.bump();
    });
    return true;
  }
  if (c === "#" && (lx.at(1) === "$" || lx.at(1) === "%" || /[0-9]/.test(lx.at(1)))) {
    lx.take("number", () => {
      lx.bump();
      if (lx.at() === "$") {
        lx.bump();
        while (lx.pos() < lx.source.length && /[0-9A-Fa-f]/.test(lx.at())) lx.bump();
      } else if (lx.at() === "%") {
        lx.bump();
        while (lx.pos() < lx.source.length && (lx.at() === "0" || lx.at() === "1")) lx.bump();
      } else {
        while (lx.pos() < lx.source.length && /[0-9]/.test(lx.at())) lx.bump();
      }
    });
    return true;
  }
  return false;
}

export const PASCAL_HOOKS: Hooks = {
  lex: { ...BASE_LEX, digitSeparator: "", foldCase: true, token: lexPascal },
  layout: { ...BASE_LAYOUT, beginEnd: true },
  spaced: { ...BASE_SPACED, convert: (source) => toPascalSpaced(source) },
};
