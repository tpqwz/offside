#include "hooks.h"

#include <string.h>

static const char *const C_KEYWORDS[] = {
  "auto", "break", "case", "char", "const", "continue", "default", "do",
  "double", "else", "enum", "extern", "float", "for", "goto", "if", "inline",
  "int", "long", "register", "restrict", "return", "short", "signed", "sizeof",
  "static", "struct", "switch", "typedef", "union", "unsigned", "void",
  "volatile", "while", "_Bool", "_Complex", "_Imaginary",
  "_Alignas", "_Alignof", "_Atomic", "_Generic", "_Noreturn", "_Static_assert", "_Thread_local",
  "alignas", "alignof", "bool", "constexpr", "false", "nullptr", "static_assert",
  "thread_local", "true", "typeof", "typeof_unqual", "_BitInt",
  "asm", "__asm__", "__attribute__", "__attribute", "__declspec", "__typeof__",
  "__typeof_unqual__", "__auto_type", "__volatile__", "__inline__", "__restrict__",
  "__extension__", "__label__", "__thread", "__alignof__", "__alignof", "__complex__",
  "__real__", "__imag__", "__int128", "__signed__", "__unsigned__",
};

static const char *const PASCAL_KEYWORDS[] = {
  "absolute", "abstract", "add", "and", "array", "as", "asm", "assembler",
  "begin", "break", "case", "cdecl", "class", "const", "constructor", "contains",
  "continue", "cppdecl", "default", "destructor", "dispinterface", "div", "do",
  "downto", "else", "end", "except", "exit", "export", "exports", "external",
  "false", "far", "file", "final", "finalization", "finally", "for", "forward",
  "function", "generic", "goto", "helper", "if", "implementation", "implements",
  "in", "index", "inherited", "initialization", "inline", "interface", "is",
  "label", "library", "message", "mod", "nil", "not", "object", "of", "on",
  "operator", "or", "otherwise", "out", "overload", "override", "packed",
  "pascal", "platform", "private", "procedure", "program", "property",
  "protected", "public", "published", "raise", "read", "readonly", "record",
  "reference", "register", "reintroduce", "remove", "repeat", "requires",
  "resourcestring", "result", "safecall", "sealed", "self", "set", "shl",
  "shr", "specialize", "static", "stdcall", "strict", "string", "then",
  "threadvar", "to", "true", "try", "type", "unit", "unsafe", "until", "uses",
  "var", "virtual", "while", "with", "write", "writeonly", "xor",
};

static const char *const JAVA_KEYWORDS[] = {
  "abstract", "assert", "boolean", "break", "byte", "case", "catch", "char",
  "class", "const", "continue", "default", "do", "double", "else", "enum",
  "extends", "final", "finally", "float", "for", "goto", "if", "implements",
  "import", "instanceof", "int", "interface", "long", "native", "new",
  "package", "private", "protected", "public", "return", "short", "static",
  "strictfp", "super", "switch", "synchronized", "this", "throw", "throws",
  "transient", "try", "void", "volatile", "while", "record", "var", "yield",
  "sealed", "permits", "when",
};

static const char *const JS_KEYWORDS[] = {
  "break", "case", "catch", "class", "const", "continue", "debugger",
  "default", "delete", "do", "else", "export", "extends", "finally", "for",
  "function", "if", "import", "in", "instanceof", "let", "new", "return",
  "super", "switch", "this", "throw", "try", "typeof", "var", "void", "while",
  "with", "yield", "async", "await", "of",
};

static const char *const ZIG_KEYWORDS[] = {
  "addrspace", "align", "allowzero", "and", "anyframe", "anytype", "asm",
  "break", "callconv", "catch", "comptime", "const", "continue", "defer",
  "else", "enum", "errdefer", "error", "export", "extern", "fn", "for", "if",
  "inline", "linksection", "noalias", "noinline", "nosuspend", "opaque", "or",
  "orelse", "packed", "pub", "resume", "return", "struct", "suspend", "switch",
  "test", "threadlocal", "try", "union", "unreachable", "usingnamespace", "var", "volatile", "while",
};

static const char *const KOTLIN_KEYWORDS[] = {
  "abstract", "actual", "annotation", "as", "break", "by", "catch", "class",
  "companion", "const", "constructor", "continue", "crossinline", "data", "do",
  "else", "enum", "expect", "external", "false", "finally", "for", "fun", "get",
  "if", "import", "in", "infix", "init", "inline", "inner", "interface",
  "internal", "is", "lateinit", "noinline", "null", "object", "open", "operator",
  "out", "override", "package", "private", "protected", "public", "reified",
  "return", "sealed", "set", "super", "suspend", "tailrec", "this", "throw",
  "true", "try", "typealias", "val", "value", "var", "vararg", "when", "where",
  "while",
};

static const char *const CPP_KEYWORDS[] = {
  "alignas", "alignof", "and", "and_eq", "asm", "auto", "bitand", "bitor", "bool", "break",
  "case", "catch", "char", "char8_t", "char16_t", "char32_t", "class", "compl", "concept",
  "const", "consteval", "constexpr", "constinit", "const_cast", "continue", "co_await",
  "co_return", "co_yield", "decltype", "default", "delete", "do", "double", "dynamic_cast",
  "else", "enum", "explicit", "export", "extern", "false", "float", "for", "friend", "goto",
  "if", "inline", "int", "long", "mutable", "namespace", "new", "noexcept", "not", "not_eq",
  "nullptr", "operator", "or", "or_eq", "private", "protected", "public", "register",
  "reinterpret_cast", "requires", "return", "short", "signed", "sizeof", "static",
  "static_assert", "static_cast", "struct", "switch", "template", "this", "thread_local",
  "throw", "true", "try", "typedef", "typeid", "typename", "union", "unsigned", "using",
  "virtual", "void", "volatile", "wchar_t", "while", "xor", "xor_eq", "override", "final",
  "__asm__", "__attribute__", "__attribute", "__declspec", "__typeof__", "__extension__",
  "__restrict__", "__restrict", "__int128", "__thread",
};

static const char *const OBJC_KEYWORDS[] = {
  "auto", "break", "case", "char", "const", "continue", "default", "do",
  "double", "else", "enum", "extern", "float", "for", "goto", "if", "inline",
  "int", "long", "register", "restrict", "return", "short", "signed", "sizeof",
  "static", "struct", "switch", "typedef", "union", "unsigned", "void",
  "volatile", "while", "_Bool", "_Complex", "_Imaginary",
  "_Alignas", "_Alignof", "_Atomic", "_Generic", "_Noreturn", "_Static_assert", "_Thread_local",
  "alignas", "alignof", "bool", "constexpr", "false", "nullptr", "static_assert",
  "thread_local", "true", "typeof", "typeof_unqual", "_BitInt",
  "asm", "__asm__", "__attribute__", "__attribute", "__declspec", "__typeof__",
  "__typeof_unqual__", "__auto_type", "__volatile__", "__inline__", "__restrict__",
  "__extension__", "__label__", "__thread", "__alignof__", "__alignof", "__complex__",
  "__real__", "__imag__", "__int128", "__signed__", "__unsigned__",
  "id", "Class", "SEL", "IMP", "BOOL", "YES", "NO", "nil", "Nil", "self", "super",
  "in", "out", "inout", "bycopy", "byref", "oneway", "instancetype",
  "@interface", "@implementation", "@protocol", "@end", "@class", "@property",
  "@optional", "@required", "@public", "@private", "@protected", "@package",
  "@try", "@catch", "@finally", "@throw", "@synchronized", "@autoreleasepool",
  "@selector", "@encode", "@defs", "@YES", "@NO", "@true", "@false", "@import",
};

static const char *const RUST_KEYWORDS[] = {
  "as", "async", "await", "break", "const", "continue", "crate", "dyn", "else", "enum",
  "extern", "false", "fn", "for", "if", "impl", "in", "let", "loop", "match", "mod",
  "move", "mut", "pub", "ref", "return", "self", "Self", "static", "struct", "super",
  "trait", "true", "type", "unsafe", "use", "where", "while",
  "abstract", "become", "box", "do", "final", "macro", "override", "priv", "typeof",
  "unsized", "virtual", "yield", "try", "union",
};

static const char *const CPP_SEMI[] = { "class", "struct", "union", "enum" };
static const char *const C_SEMI[] = { "struct", "union", "enum" };
static const char *const ZIG_SEMI[] = { "struct", "union", "enum", "opaque", "error" };

static const Hooks C_HOOKS = {
  .lex = { .block_comments = true, .digit_separator = '\'', .number_suffix = SUFFIX_C, .digraph_directive = true, .unicode_ident_start = true, .unicode_escape = true, .punct = lex_c_punct },
  .layout = { .ternary = true, .opens = layout_base_opens, .brace_kind = layout_base_brace, .comma_body = layout_base_comma_body, .directive_indent = true },
  .spaced = { .control_breaks = true, .kr_body = true, .kr_decl = true, .label = spaced_base_label, .statement_expr = true, .aggregate = spaced_c_aggregate },
};

static const Hooks JAVA_HOOKS = {
  .lex = { .block_comments = true, .digit_separator = '_', .number_suffix = SUFFIX_PLAIN, .unicode_ident_start = true },
  .layout = { .ternary = true, .opens = layout_base_opens, .brace_kind = layout_base_brace, .comma_body = layout_base_comma_body, .frame = layout_java_frame },
  .spaced = { .control_breaks = true, .kr_body = true, .kr_decl = true, .label = spaced_base_label },
};

static const Hooks JS_HOOKS = {
  .lex = { .block_comments = true, .digit_separator = '_', .number_suffix = SUFFIX_PLAIN },
  .layout = { .ternary = true, .opens = layout_base_opens, .brace_kind = layout_base_brace, .comma_body = layout_base_comma_body, .colon_in_init = layout_js_colon_in_init },
  .spaced = { .control_breaks = true, .kr_body = true, .kr_decl = true, .label = spaced_base_label },
};

static const Hooks PASCAL_HOOKS = {
  .lex = { .block_comments = true, .number_suffix = SUFFIX_PLAIN, .unicode_ident_start = true, .fold_case = true, .token = lex_pascal_token },
  .layout = { .ternary = true, .opens = layout_base_opens, .brace_kind = layout_base_brace, .comma_body = layout_base_comma_body, .begin_end = true },
  .spaced = { .control_breaks = true, .kr_body = true, .kr_decl = true, .label = spaced_base_label, .convert = to_pascal_spaced },
};

static const Hooks ZIG_HOOKS = {
  .lex = { .digit_separator = '_', .number_suffix = SUFFIX_NONE, .unicode_ident_start = true, .token = lex_zig_token },
  .layout = { .opens = layout_zig_opens, .brace_kind = layout_zig_brace, .suffix = layout_zig_suffix, .no_glue = layout_zig_no_glue,
    .comma_body = layout_zig_comma_body, .keeps_colon = layout_zig_keeps_colon, .term_below = layout_zig_term_below, .frame = layout_zig_frame },
  .spaced = { .general = spaced_zig_general, .kr_decl = true, .comma_ends = spaced_zig_comma_ends, .header = spaced_zig_header,
    .enum_body = spaced_zig_enum_body, .drop_after = spaced_zig_drop_after, .brace = spaced_zig_brace, .inline_colon = true, .label = spaced_no_label },
};

static const Hooks KOTLIN_HOOKS = {
  .lex = { .block_comments = true, .digit_separator = '_', .number_suffix = SUFFIX_PLAIN, .unicode_ident_start = true, .nested_comments = true, .string = lex_kotlin_string, .punct = lex_kotlin_punct },
  .layout = { .opens = layout_kotlin_opens, .brace_kind = layout_kotlin_brace, .enum_const_close = true, .no_glue = layout_kotlin_no_glue,
    .comma_body = layout_kotlin_comma_body, .force_open = layout_kotlin_force_open, .terminator = layout_kotlin_terminator,
    .comma_to_semi = layout_kotlin_comma_to_semi, .frame = layout_kotlin_frame },
  .spaced = { .general = spaced_kotlin_general, .line_break = spaced_kotlin_line_break, .keep_semi = spaced_kotlin_keep_semi,
    .drop_after = spaced_kotlin_drop_after, .list_break = spaced_kotlin_list_break, .brace = spaced_kotlin_brace, .inline_colon = true, .label = spaced_no_label },
};

static const Profile PROFILES[] = {
  { LANG_C, C_KEYWORDS, sizeof C_KEYWORDS / sizeof C_KEYWORDS[0], C_SEMI, 3, true, false, false, &C_HOOKS },
  { LANG_JAVA, JAVA_KEYWORDS, sizeof JAVA_KEYWORDS / sizeof JAVA_KEYWORDS[0], NULL, 0, false, false, false, &JAVA_HOOKS },
  { LANG_JAVASCRIPT, JS_KEYWORDS, sizeof JS_KEYWORDS / sizeof JS_KEYWORDS[0], NULL, 0, false, true, true, &JS_HOOKS },
  { LANG_PASCAL, PASCAL_KEYWORDS, sizeof PASCAL_KEYWORDS / sizeof PASCAL_KEYWORDS[0], NULL, 0, false, false, false, &PASCAL_HOOKS },
  { LANG_ZIG, ZIG_KEYWORDS, sizeof ZIG_KEYWORDS / sizeof ZIG_KEYWORDS[0], ZIG_SEMI, 5, false, false, false, &ZIG_HOOKS },
  { LANG_KOTLIN, KOTLIN_KEYWORDS, sizeof KOTLIN_KEYWORDS / sizeof KOTLIN_KEYWORDS[0], NULL, 0, false, false, false, &KOTLIN_HOOKS },
  { LANG_CPP, CPP_KEYWORDS, sizeof CPP_KEYWORDS / sizeof CPP_KEYWORDS[0], CPP_SEMI, 4, true, false, false, &CPP_HOOKS },
  { LANG_OBJC, OBJC_KEYWORDS, sizeof OBJC_KEYWORDS / sizeof OBJC_KEYWORDS[0], C_SEMI, 3, true, false, false, &OBJC_HOOKS },
  { LANG_RUST, RUST_KEYWORDS, sizeof RUST_KEYWORDS / sizeof RUST_KEYWORDS[0], NULL, 0, false, false, false, &RUST_HOOKS },
};

const Profile *profile_get(LangId lang) {
  if (lang > LANG_RUST) {
    return &PROFILES[0];
  }
  return &PROFILES[lang];
}

static bool list_has(const char *const *words, size_t n, const char *word, size_t len) {
  size_t i;
  if (word == NULL) {
    return false;
  }
  for (i = 0; i < n; i++) {
    if (rt_eq_cstr(word, len, words[i])) {
      return true;
    }
  }
  return false;
}

bool profile_keyword(const Profile *profile, const char *word, size_t len) {
  if (profile == NULL) {
    return false;
  }
  return list_has(profile->keywords, profile->nkeywords, word, len);
}

bool profile_semi_close(const Profile *profile, const char *word, size_t len) {
  if (profile == NULL || profile->semi_close == NULL) {
    return false;
  }
  return list_has(profile->semi_close, profile->nsemi_close, word, len);
}

bool lang_parse(const char *text, LangId *out) {
  if (text == NULL || out == NULL) {
    return false;
  }
  if (strcmp(text, "c") == 0) {
    *out = LANG_C;
    return true;
  }
  if (strcmp(text, "java") == 0) {
    *out = LANG_JAVA;
    return true;
  }
  if (strcmp(text, "javascript") == 0) {
    *out = LANG_JAVASCRIPT;
    return true;
  }
  if (strcmp(text, "pascal") == 0) {
    *out = LANG_PASCAL;
    return true;
  }
  if (strcmp(text, "zig") == 0) {
    *out = LANG_ZIG;
    return true;
  }
  if (strcmp(text, "cpp") == 0) {
    *out = LANG_CPP;
    return true;
  }
  if (strcmp(text, "kotlin") == 0) {
    *out = LANG_KOTLIN;
    return true;
  }
  if (strcmp(text, "objc") == 0) {
    *out = LANG_OBJC;
    return true;
  }
  if (strcmp(text, "rust") == 0) {
    *out = LANG_RUST;
    return true;
  }
  return false;
}

TokSpan span_of(const Tok *t, size_t n) {
  TokSpan s;
  s.t = t;
  s.n = t == NULL ? 0 : (int)n;
  return s;
}

TokSpan span_slice(TokSpan s, int from, int to) {
  if (from < 0) {
    from = 0;
  }
  if (to > s.n) {
    to = s.n;
  }
  if (from >= to) {
    return span_of(NULL, 0);
  }
  return span_of(s.t + from, (size_t)(to - from));
}

const Tok *span_at(TokSpan s, int i) {
  return i >= 0 && i < s.n ? &s.t[i] : NULL;
}

bool tok_text_is(const Tok *tok, const char *text) {
  return tok != NULL && rt_eq_cstr(tok->text, tok->len, text);
}

bool span_is(TokSpan s, int i, const char *text) {
  return tok_text_is(span_at(s, i), text);
}

bool span_in(TokSpan s, int i, const char *const *words) {
  const Tok *tok = span_at(s, i);
  size_t k;
  if (tok == NULL) {
    return false;
  }
  for (k = 0; words[k] != NULL; k++) {
    if (rt_eq_cstr(tok->text, tok->len, words[k])) {
      return true;
    }
  }
  return false;
}

bool span_has(TokSpan s, const char *text) {
  int i;
  for (i = 0; i < s.n; i++) {
    if (span_is(s, i, text)) {
      return true;
    }
  }
  return false;
}
