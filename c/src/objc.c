/* Objective-C rules. Translation of src/lib/layout/langs/objc.ts. */
#include "hooks.h"

#include <string.h>

static const char *const AT_WORDS[] = {
  "interface", "implementation", "protocol", "end", "class", "property",
  "optional", "required", "public", "private", "protected", "package",
  "try", "catch", "finally", "throw", "synchronized", "autoreleasepool",
  "selector", "encode", "defs", "YES", "NO", "true", "false", "import", NULL
};
static const char *const END_FRAME[] = { "@interface", "@implementation", "@protocol", NULL };
static const char *const OPEN_WORDS[] = {
  "@autoreleasepool", "@synchronized", "@try", "@catch", "@finally", NULL
};

#define IS(s, i, x) span_is((s), (i), (x))
#define IN(s, i, set) span_in((s), (i), (set))

static bool word_ch(char ch) {
  return rt_is_alnum(ch) || ch == '_';
}

static int close_of(TokSpan code, int i, const char *left, const char *right) {
  int depth = 0;
  int k;
  for (k = i; k < code.n; k++) {
    if (IS(code, k, left)) {
      depth++;
    } else if (IS(code, k, right) && --depth == 0) {
      return k;
    }
  }
  return -1;
}

static int close_of_back(TokSpan code, int close) {
  int depth = 0;
  int k;
  for (k = close; k >= 0; k--) {
    if (IS(code, k, ")")) {
      depth++;
    } else if (IS(code, k, "(") && --depth == 0) {
      return k;
    }
  }
  return -1;
}

static bool at_word(const char *src, size_t n, size_t at, size_t *len) {
  size_t i = at;
  size_t k;
  if (i >= n || !(rt_is_alpha(src[i]) || src[i] == '_')) {
    return false;
  }
  i++;
  while (i < n && word_ch(src[i])) {
    i++;
  }
  *len = i - at;
  for (k = 0; AT_WORDS[k] != NULL; k++) {
    if (rt_eq_cstr(src + at, *len, AT_WORDS[k])) {
      return true;
    }
  }
  return false;
}

bool lex_objc_token(Lexer *lx) {
  const char *src = lexer_source(lx);
  size_t n = lexer_length(lx);
  size_t start = lexer_pos(lx);
  int line = lexer_line(lx);
  int col = lexer_col(lx);
  size_t word_n = 0;
  if (lexer_at(lx, start) != '@') {
    return false;
  }
  if (lexer_at(lx, start + 1u) == '"') {
    lexer_bump(lx, 2u);
    while (lexer_pos(lx) < n) {
      char c = lexer_at(lx, lexer_pos(lx));
      if (c == '\\') {
        lexer_bump(lx, 1u);
        if (lexer_pos(lx) < n) {
          lexer_bump(lx, 1u);
        }
        continue;
      }
      if (c == '\n') {
        lexer_note(lx, line, "Unclosed string");
        lexer_push(lx, TOK_STRING, line, col, start);
        return true;
      }
      lexer_bump(lx, 1u);
      if (c == '"') {
        lexer_push(lx, TOK_STRING, line, col, start);
        return true;
      }
    }
    lexer_note(lx, line, "Unclosed string");
    lexer_push(lx, TOK_STRING, line, col, start);
    return true;
  }
  if (at_word(src, n, start + 1u, &word_n)) {
    lexer_bump(lx, 1u + word_n);
    lexer_push(lx, TOK_KEYWORD, line, col, start);
    return true;
  }
  if (rt_is_digit(lexer_at(lx, start + 1u))) {
    lexer_bump(lx, 1u);
    while (word_ch(lexer_at(lx, lexer_pos(lx))) || lexer_at(lx, lexer_pos(lx)) == '.') {
      lexer_bump(lx, 1u);
    }
    lexer_push(lx, TOK_NUMBER, line, col, start);
    return true;
  }
  return false;
}

static bool method_head(TokSpan code) {
  return IS(code, 0, "-") || IS(code, 0, "+");
}

static int skip_lead(TokSpan code) {
  int i = 0;
  while (i < code.n) {
    int end;
    if (!IS(code, i, "__attribute__") && !IS(code, i, "__attribute")) {
      break;
    }
    end = close_of(code, i + 1, "(", ")");
    if (end < 0) {
      return i;
    }
    i = end + 1;
  }
  return i;
}

static bool end_frame_head(TokSpan code) {
  TokSpan body = code.n > 0 && IS(code, code.n - 1, ":") ? span_slice(code, 0, code.n - 1) : code;
  int i = skip_lead(body);
  return IN(body, i, END_FRAME) && !IS(body, body.n - 1, ";");
}

static bool label_line(TokSpan code) {
  if (IS(code, 0, "case") || IS(code, 0, "default")) {
    return true;
  }
  return code.n == 2 && span_at(code, 0) != NULL && span_at(code, 0)->kind == TOK_IDENT && IS(code, 1, ":");
}

static bool objc_opens(TokSpan code, bool label_colon) {
  const Tok *prev;
  if (label_line(code)) {
    return false;
  }
  if (code.n == 1 && IS(code, 0, ":")) {
    return !label_colon;
  }
  if (method_head(code) || end_frame_head(code) || IN(code, 0, OPEN_WORDS)) {
    return true;
  }
  prev = span_at(code, code.n - 2);
  if (prev != NULL && (tok_text_is(prev, ")") || tok_text_is(prev, "=>"))) {
    return true;
  }
  return layout_base_opens(code, label_colon);
}

static bool inside_brackets(TokSpan code, int index) {
  int depth = 0;
  int k;
  for (k = 0; k < index; k++) {
    if (IS(code, k, "[")) {
      depth++;
    } else if (IS(code, k, "]") && depth > 0) {
      depth--;
    }
  }
  return depth > 0;
}

static BraceKind objc_brace_kind(TokSpan code, int index, const char *hang) {
  int open;
  if (inside_brackets(code, index)) {
    return BR_INIT;
  }
  if (IS(code, index - 1, "^")) {
    return BR_STMT;
  }
  if (IS(code, index - 1, ")")) {
    open = close_of_back(code, index - 1);
    if (open > 0 && IS(code, open - 1, "^")) {
      return BR_STMT;
    }
  }
  if (IN(code, 0, END_FRAME) || method_head(code)) {
    return IS(code, index - 1, "=") ? BR_INIT : BR_STMT;
  }
  return layout_base_brace(code, index, hang);
}

static bool objc_breaks(TokSpan code, TokSpan ahead, TokSpan statement) {
  const char *last = code.n > 0 && span_at(code, code.n - 1) != NULL ? span_at(code, code.n - 1)->text : "";
  (void)statement;
  if (IS(code, 0, "[") && !IS(code, 1, "[")) {
    return true;
  }
  if (IS(ahead, 0, "[") && !IS(ahead, 1, "[") && last != NULL && strcmp(last, "]") == 0) {
    return true;
  }
  if (method_head(code) && strcmp(last, ":") != 0
      && (IS(ahead, 0, "__attribute__") || IS(ahead, 0, "__attribute") || (ahead.n > 0 && span_at(ahead, 0)->text[0] == '@')
          || IS(ahead, 0, "-") || IS(ahead, 0, "+"))) {
    return true;
  }
  if (IN(ahead, 0, END_FRAME) && (IS(code, 0, "__attribute__") || IS(code, 0, "__attribute"))) {
    return false;
  }
  if (!IS(ahead, 0, "-") && !IS(ahead, 0, "+") && !IS(ahead, 0, "@end") && !IS(ahead, 0, "@property") && !IN(ahead, 0, END_FRAME)) {
    return false;
  }
  return code.n > 0 && strcmp(last, ",") != 0 && strcmp(last, "(") != 0 && strcmp(last, "[") != 0;
}

static bool objc_continues(TokSpan code, TokSpan ahead, TokSpan statement) {
  const Tok *next;
  if (ahead.n == 0) {
    return false;
  }
  if (!method_head(statement) && !method_head(code)) {
    return false;
  }
  next = span_at(ahead, 0);
  if (IS(ahead, 0, "-") || IS(ahead, 0, "+") || IS(ahead, 0, "@end") || IN(ahead, 0, END_FRAME) || IS(ahead, 0, "@property")) {
    return false;
  }
  if (IS(code, code.n - 1, ";") || IS(code, code.n - 1, "{")) {
    return false;
  }
  return (next != NULL && statement.n > 0 && next->col > statement.t[0].col)
    || IS(ahead, 0, ":") || IS(ahead, 0, "(") || (next != NULL && next->kind == TOK_IDENT);
}

static void objc_frame(TokSpan code, FrameShape *shape, bool has_top, FrameKind top, bool inherited) {
  (void)has_top;
  (void)top;
  (void)inherited;
  if (span_has(code, "^")) {
    shape->value_semi = true;
  }
}

static const char *objc_terminator(const char *term, const LineView *line) {
  if (IS(line->code, 0, "@end")) {
    return "";
  }
  return term;
}

static int statement_start(const HostView *view, int index) {
  TokSpan code = view->code;
  int k = index - 1;
  while (k >= 0) {
    if (IS(code, k, ";") || IS(code, k, "{") || IS(code, k, "}") || IS(code, k, "@end") || IN(code, k, END_FRAME)) {
      break;
    }
    if (IS(code, k, "-") || IS(code, k, "+")) {
      k--;
      break;
    }
    if (IS(code, k, ")") || IS(code, k, "]")) {
      bool paren = IS(code, k, ")");
      int open = view->match_back(view->ctx, k, paren ? ")" : "]", paren ? "(" : "[");
      if (open < 0) {
        break;
      }
      k = open - 1;
      continue;
    }
    k--;
  }
  return k + 1;
}

static BraceRole default_brace(const HostView *view, int index) {
  TokSpan code = view->code;
  const Tok *prev = span_at(code, index - 1);
  const Tok *before;
  int open;
  if (prev == NULL) {
    return ROLE_KEEP;
  }
  if (tok_text_is(prev, "=") || tok_text_is(prev, ",") || tok_text_is(prev, "{")) {
    return ROLE_INIT;
  }
  if (tok_text_is(prev, "=>")) {
    return ROLE_COLON;
  }
  if (tok_text_is(prev, "(")) {
    return ROLE_EXPR;
  }
  if (tok_text_is(prev, "]") && tok_text_is(span_at(code, index - 2), "]")) {
    return ROLE_COLON;
  }
  if (tok_text_is(prev, "else") || tok_text_is(prev, "do") || tok_text_is(prev, "try") || tok_text_is(prev, "finally")) {
    return ROLE_COLON;
  }
  if (tok_text_is(prev, "struct") || tok_text_is(prev, "union") || tok_text_is(prev, "enum")
      || tok_text_is(prev, "class") || tok_text_is(prev, "interface") || tok_text_is(prev, "record")) {
    return ROLE_COLON;
  }
  if (tok_text_is(prev, ")")) {
    open = view->match_back(view->ctx, index - 1, ")", "(");
    before = open > 0 ? span_at(code, open - 1) : NULL;
    if (before != NULL && (tok_text_is(before, "__attribute__") || tok_text_is(before, "__attribute")
        || tok_text_is(before, "__declspec") || tok_text_is(before, "alignas") || tok_text_is(before, "_Alignas"))) {
      return ROLE_COLON;
    }
    if (before == NULL || tok_text_is(before, "=") || tok_text_is(before, ",") || tok_text_is(before, "return") || tok_text_is(before, "(")) {
      return ROLE_INIT;
    }
    if (tok_text_is(before, "]") || tok_text_is(before, "struct") || tok_text_is(before, "union") || tok_text_is(before, "enum")) {
      return ROLE_INIT;
    }
    if (before->kind == TOK_KEYWORD && !tok_text_is(before, "if") && !tok_text_is(before, "while")
        && !tok_text_is(before, "for") && !tok_text_is(before, "switch") && !tok_text_is(before, "catch")
        && !tok_text_is(before, "synchronized") && !tok_text_is(before, "else") && !tok_text_is(before, "do")) {
      return ROLE_INIT;
    }
    return ROLE_COLON;
  }
  if (view->has_aggregate(view->ctx, 0, index)) {
    return ROLE_COLON;
  }
  return ROLE_KEEP;
}

static BraceRole objc_brace(const HostView *view, int index) {
  TokSpan code = view->code;
  int close = view->match(view->ctx, index, "{", "}");
  int start;
  TokSpan head;
  const Tok *prev;
  int open;
  if (close < 0) {
    return ROLE_KEEP;
  }
  if (inside_brackets(code, index) || IS(code, close + 1, "]")) {
    return ROLE_KEEP;
  }
  start = statement_start(view, index);
  head = span_slice(code, start, index);
  if (IN(head, 0, END_FRAME)) {
    return ROLE_KEEP;
  }
  if (method_head(head)) {
    return ROLE_COLON;
  }
  prev = span_at(code, index - 1);
  if (tok_text_is(prev, "^")) {
    return ROLE_COLON;
  }
  if (tok_text_is(prev, ")")) {
    open = view->match_back(view->ctx, index - 1, ")", "(");
    if (open > 0 && IS(code, open - 1, "^")) {
      if (IS(code, close + 1, "]") || IS(code, close + 1, ")") || IS(code, close + 1, ",") || IS(code, close + 1, ";")) {
        return IS(code, close + 1, ";") ? ROLE_COLON : ROLE_KEEP;
      }
      return ROLE_COLON;
    }
  }
  if (IS(head, 0, "@autoreleasepool") || IS(head, 0, "@try") || IS(head, 0, "@finally")
      || IS(head, 0, "@synchronized") || IS(head, 0, "@catch")) {
    return ROLE_COLON;
  }
  prev = span_at(code, index - 1);
  if (prev != NULL && (tok_text_is(prev, ")") || prev->kind == TOK_IDENT) && method_head(span_slice(code, statement_start(view, index), index))) {
    return ROLE_COLON;
  }
  return default_brace(view, index);
}

static const char *objc_stmt_kind(const char *text, size_t n) {
  if (rt_eq_cstr(text, n, "@try") || rt_eq_cstr(text, n, "@autoreleasepool")) {
    return "try";
  }
  if (rt_eq_cstr(text, n, "@catch")) {
    return "catch";
  }
  if (rt_eq_cstr(text, n, "@synchronized")) {
    return "synchronized";
  }
  if (rt_eq_cstr(text, n, "@finally")) {
    return "finally";
  }
  return NULL;
}

static bool objc_end_frame(TokSpan code, int index) {
  return IN(code, index, END_FRAME);
}

static bool objc_drop_after(const HostView *view, int start, int brace, const Tok *next) {
  int i;
  if (!tok_text_is(next, ";")) {
    return false;
  }
  for (i = start; i < brace; i++) {
    if (span_is(view->code, i, "^")) {
      return true;
    }
  }
  return false;
}

static bool objc_line_break(const HostView *view, int index, int start) {
  TokSpan code = view->code;
  const Tok *here = span_at(code, index);
  const Tok *prev = span_at(code, index - 1);
  if (index > start && here != NULL && prev != NULL && here->line > prev->line
      && (IS(code, index, "-") || IS(code, index, "+") || IS(code, index, "@end") || IN(code, index, END_FRAME) || IS(code, index, "@property"))) {
    return true;
  }
  return false;
}

const Hooks OBJC_HOOKS = {
  .lex = {
    .block_comments = true,
    .digit_separator = '\'',
    .number_suffix = SUFFIX_C,
    .digraph_directive = true,
    .unicode_ident_start = true,
    .unicode_escape = true,
    .token = lex_objc_token,
    .punct = lex_c_punct,
  },
  .layout = {
    .directive_indent = true,
    .ternary = true,
    .opens = objc_opens,
    .brace_kind = objc_brace_kind,
    .comma_body = layout_base_comma_body,
    .continues = objc_continues,
    .breaks = objc_breaks,
    .terminator = objc_terminator,
    .whole_header = true,
    .frame = objc_frame,
    .end_frame = end_frame_head,
  },
  .spaced = {
    .control_breaks = true,
    .line_break = objc_line_break,
    .statement_expr = true,
    .brace = objc_brace,
    .inline_colon = true,
    .label = spaced_base_label,
    .aggregate = spaced_c_aggregate,
    .drop_after = objc_drop_after,
    .keep_strings = true,
    .bare_body = true,
    .keep_empty = true,
    .stmt_kind = objc_stmt_kind,
    .end_frame = objc_end_frame,
  },
};
