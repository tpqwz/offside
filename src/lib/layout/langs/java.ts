import type { Hooks } from "../hooks.ts";
import { BASE_LAYOUT, BASE_LEX, BASE_SPACED } from "./base.ts";

export const JAVA_HOOKS: Hooks = {
  lex: BASE_LEX,
  layout: {
    ...BASE_LAYOUT,
    frame(code, shape) {
      shape.valueSemi = code.at(-1)?.text === ":" && code.at(-2)?.text === ")" && code.some((t) => t.text === "=");
    },
  },
  spaced: BASE_SPACED,
};
