import type { Hooks } from "../hooks.ts";
import { BASE_LAYOUT, BASE_LEX, BASE_SPACED } from "./base.ts";

export const JAVASCRIPT_HOOKS: Hooks = {
  lex: { ...BASE_LEX, unicodeIdentStart: false },
  layout: {
    ...BASE_LAYOUT,
    colonInInit: (code, index) => code[index - 1]?.text === ")",
    hidesInit: (code) => code.at(-1)?.text === ":" && code.at(-2)?.text === ")",
  },
  spaced: BASE_SPACED,
};
