import type { Hooks, Lexer } from "../hooks.ts";
import { BASE_LAYOUT, BASE_LEX, BASE_SPACED } from "./base.ts";

const DIGRAPHS: Array<[string, string]> = [
  ["%:%:", "##"],
  ["%:", "#"],
  ["<%", "{"],
  ["%>", "}"],
  ["<:", "["],
  [":>", "]"],
];

function digraph(lx: Lexer): boolean {
  for (const [from, to] of DIGRAPHS) {
    if (lx.starts(from)) {
      lx.take("punct", () => lx.bump(from.length), to);
      return true;
    }
  }
  return false;
}

export const C_HOOKS: Hooks = {
  lex: { ...BASE_LEX, digitSeparator: "'", numberSuffix: "c", digraphDirective: true, unicodeEscape: true, punct: digraph },
  layout: { ...BASE_LAYOUT, directiveIndent: true },
  spaced: {
    ...BASE_SPACED,
    statementExpr: true,
    aggregate: (view, start, brace) => view.hasAggregate(start, brace),
  },
};
