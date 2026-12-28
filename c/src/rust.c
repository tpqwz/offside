/* Rust rules. Translation of src/lib/layout/langs/rust.ts. */
#include "hooks.h"

#include <string.h>

static const char *const OPERATORS[] = {
  "<<=", ">>=", "..=", "...", "=>", "==", "!=", "<=", ">=", "&&", "||",
  "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<", ">>", "->", "::", "..",
};

static const char *const OPEN[] = {
  "fn", "impl", "struct", "enum", "union", "trait", "mod", "if", "else", "match",
  "loop", "while", "for", "unsafe", "async", "const", "static", "move", NULL
};
static const char *const ITEM_SEMI[] = {
  "let", "const", "static", "type", "use", "mod", "extern", "fn", "struct", "enum",
  "union", "trait", "impl", "pub", "crate", NULL
};
static const char *const PREFIX[] = {
  "pub", "unsafe", "async", "const", "default", "extern", "move", NULL
};
static const char *const COLON_HEAD[] = {
  "if", "else", "match", "loop", "while", "for", "unsafe", "async", "impl", "trait", "mod", "fn", NULL
};
static const char *const VALUE_HEAD[] = { "if", "loop", "while", "for", NULL };

#define IS(s, i, x) span_is((s), (i), (x))
#define IN(s, i, set) span_in((s), (i), (set))

static bool word_ch(char ch) {
  return rt_is_alnum(ch) || ch == '_';
}

static bool ident_start(char ch) {
  return rt_is_alpha(ch) || ch == '_' || (unsigned char)ch > 127u;
}

static int skip_attrs(TokSpan code, int i) {
  while (i < code.n && (IS(code, i, "#") || IS(code, i, "#!"))) {
    int depth = 0;
    i++;
    if (!IS(code, i, "[")) {
      continue;
    }
    for (; i < code.n; i++) {
      if (IS(code, i, "[")) {
        depth++;
      } else if (IS(code, i, "]")) {
        depth--;
        if (depth == 0) {
          i++;
          break;
        }
      }
    }
  }
  return i;
}

static int skip_prefix(TokSpan code) {
  int i = skip_attrs(code, 0);
  while (i < code.n && IN(code, i, PREFIX)) {
    if (IS(code, i, "pub") && IS(code, i + 1, "(")) {
      int depth = 0;
      i++;
      for (; i < code.n; i++) {
        if (IS(code, i, "(")) {
          depth++;
        } else if (IS(code, i, ")")) {
          depth--;
          if (depth == 0) {
            i++;
            break;
          }
        }
      }
      continue;
    }
    i++;
  }
  return i;
}

static const char *head_word(TokSpan code) {
  const Tok *tok = span_at(code, skip_prefix(code));
  return tok == NULL ? "" : tok->text;
}

static bool rust_match(TokSpan code) {
  int paren = 0;
  int i;
  for (i = 0; i < code.n; i++) {
    if (IS(code, i, "(")) {
      paren++;
    } else if (IS(code, i, ")") && paren > 0) {
      paren--;
    } else if (paren == 0 && span_at(code, i) != NULL && span_at(code, i)->kind == TOK_KEYWORD && IS(code, i, "match")) {
      return true;
    }
  }
  return false;
}

static bool rust_value_semi(TokSpan code) {
  int paren = 0;
  int i;
  for (i = 0; i < code.n; i++) {
    if (IS(code, i, "(")) {
      paren++;
    } else if (IS(code, i, ")") && paren > 0) {
      paren--;
    } else if (paren == 0 && (IS(code, i, "=") || IS(code, i, "return"))) {
      return true;
    }
  }
  return false;
}

static bool angles_balance(TokSpan code) {
  int depth = 0;
  int i;
  for (i = 0; i < code.n; i++) {
    if (IS(code, i, "<")) {
      depth++;
    } else if (IS(code, i, ">")) {
      if (depth == 0) {
        return false;
      }
      depth--;
    } else if (IS(code, i, ">>")) {
      if (depth < 2) {
        return depth == 0;
      }
      depth -= 2;
    }
  }
  return depth == 0;
}

static bool label_line(TokSpan code) {
  if (IS(code, 0, "case") || IS(code, 0, "default")) {
    return true;
  }
  if (code.n == 2 && span_at(code, 0) != NULL && span_at(code, 0)->kind == TOK_IDENT && IS(code, 1, ":")) {
    return true;
  }
  return code.n == 2 && span_at(code, 0) != NULL && span_at(code, 0)->len > 0 && span_at(code, 0)->text[0] == '\'' && IS(code, 1, ":");
}

static bool rust_raw_or_byte(Lexer *lx) {
  const char *src = lexer_source(lx);
  size_t n = lexer_length(lx);
  size_t start = lexer_pos(lx);
  size_t k = start;
  int line = lexer_line(lx);
  int col = lexer_col(lx);
  size_t hashes = 0;
  bool raw = false;
  if (start >= n) {
    return false;
  }
  if (start + 1u < n && ((src[start] == 'b' && src[start + 1u] == 'r') || (src[start] == 'c' && src[start + 1u] == 'r'))) {
    k += 2u;
    raw = true;
  } else if (src[start] == 'r') {
    k++;
    raw = true;
  } else if (src[start] == 'b' || src[start] == 'c') {
    k++;
  } else {
    return false;
  }
  if (raw) {
    while (k < n && src[k] == '#') {
      hashes++;
      k++;
    }
    if (k >= n || src[k] != '"') {
      if (hashes > 0 && k < n && ident_start(src[k])) {
        lexer_bump(lx, k - start);
        while (lexer_pos(lx) < n && (word_ch(lexer_at(lx, lexer_pos(lx))) || (unsigned char)lexer_at(lx, lexer_pos(lx)) > 127u)) {
          lexer_bump(lx, 1u);
        }
        lexer_push(lx, TOK_IDENT, line, col, start);
        return true;
      }
      return false;
    }
    lexer_bump(lx, k - start + 1u);
    while (lexer_pos(lx) < n) {
      size_t i;
      bool match = lexer_at(lx, lexer_pos(lx)) == '"';
      if (match) {
        for (i = 0; i < hashes; i++) {
          if (lexer_pos(lx) + 1u + i >= n || lexer_source(lx)[lexer_pos(lx) + 1u + i] != '#') {
            match = false;
            break;
          }
        }
      }
      if (match) {
        lexer_bump(lx, 1u + hashes);
        lexer_push(lx, TOK_STRING, line, col, start);
        return true;
      }
      lexer_bump(lx, 1u);
    }
    lexer_note(lx, line, "Unclosed string");
    lexer_push(lx, TOK_STRING, line, col, start);
    return true;
  }
  if (k < n && src[k] == '"') {
    lexer_bump(lx, k - start + 1u);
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
        break;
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
  if (k < n && src[k] == '\'' && src[start] == 'b') {
    lexer_bump(lx, k - start + 1u);
    if (lexer_at(lx, lexer_pos(lx)) == '\\') {
      lexer_bump(lx, 1u);
      if (lexer_pos(lx) < n && lexer_at(lx, lexer_pos(lx)) != '\n') {
        lexer_bump(lx, 1u);
      }
    } else if (lexer_pos(lx) < n && lexer_at(lx, lexer_pos(lx)) != '\'' && lexer_at(lx, lexer_pos(lx)) != '\n') {
      lexer_bump(lx, 1u);
    }
    if (lexer_at(lx, lexer_pos(lx)) == '\'') {
      lexer_bump(lx, 1u);
    } else {
      lexer_note(lx, line, "Unclosed string");
    }
    lexer_push(lx, TOK_CHAR, line, col, start);
    return true;
  }
  return false;
}

static bool rust_lifetime_or_char(Lexer *lx) {
  size_t n = lexer_length(lx);
  size_t start = lexer_pos(lx);
  int line = lexer_line(lx);
  int col = lexer_col(lx);
  char next;
  size_t i;
  if (lexer_at(lx, start) != '\'') {
    return false;
  }
  next = start + 1u < n ? lexer_source(lx)[start + 1u] : '\0';
  if (next == '\\') {
    lexer_bump(lx, 2u);
    if (lexer_pos(lx) < n && lexer_at(lx, lexer_pos(lx)) != '\n') {
      lexer_bump(lx, 1u);
    }
    if (lexer_at(lx, lexer_pos(lx)) == '\'') {
      lexer_bump(lx, 1u);
    } else {
      lexer_note(lx, line, "Unclosed string");
    }
    lexer_push(lx, TOK_CHAR, line, col, start);
    return true;
  }
  if (ident_start(next) || next == '_') {
    i = start + 2u;
    while (i < n && (word_ch(lexer_source(lx)[i]) || (unsigned char)lexer_source(lx)[i] > 127u)) {
      i++;
    }
    if (i < n && lexer_source(lx)[i] == '\'' && i == start + 2u) {
      lexer_bump(lx, 3u);
      lexer_push(lx, TOK_CHAR, line, col, start);
      return true;
    }
    lexer_bump(lx, i - start);
    lexer_push(lx, TOK_IDENT, line, col, start);
    return true;
  }
  if (next != '\0' && next != '\'' && next != '\n') {
    lexer_bump(lx, 2u);
    if (lexer_at(lx, lexer_pos(lx)) == '\'') {
      lexer_bump(lx, 1u);
    } else {
      lexer_note(lx, line, "Unclosed string");
    }
    lexer_push(lx, TOK_CHAR, line, col, start);
    return true;
  }
  return false;
}

bool lex_rust_token(Lexer *lx) {
  if (rust_raw_or_byte(lx)) {
    return true;
  }
  return rust_lifetime_or_char(lx);
}

static bool rust_opens(TokSpan code, bool label_colon) {
  const Tok *prev;
  int i;
  if (label_line(code)) {
    return false;
  }
  if (code.n == 1 && IS(code, 0, ":")) {
    return !label_colon;
  }
  if (!IS(code, code.n - 1, ":")) {
    return false;
  }
  prev = span_at(code, code.n - 2);
  if (prev != NULL && (tok_text_is(prev, ")") || tok_text_is(prev, "=>") || tok_text_is(prev, "]")
      || prev->kind == TOK_IDENT || prev->kind == TOK_KEYWORD || prev->kind == TOK_STRING)) {
    return true;
  }
  for (i = 0; i < code.n; i++) {
    if (span_at(code, i) != NULL && span_at(code, i)->kind == TOK_KEYWORD && IN(code, i, OPEN)) {
      return true;
    }
  }
  return false;
}

static BraceKind rust_brace_kind(TokSpan code, int index, const char *hang) {
  const char *prev = index > 0 && span_at(code, index - 1) != NULL ? span_at(code, index - 1)->text : "";
  const char *head = head_word(code);
  (void)hang;
  if (strcmp(prev, "=") == 0 || strcmp(prev, ",") == 0 || strcmp(prev, "(") == 0 || strcmp(prev, "[") == 0
      || strcmp(prev, "{") == 0 || strcmp(prev, ":") == 0 || strcmp(prev, "!") == 0) {
    return BR_INIT;
  }
  if (strcmp(prev, "->") == 0 || strcmp(prev, "=>") == 0) {
    return BR_STMT;
  }
  if (strcmp(head, "struct") == 0 || strcmp(head, "enum") == 0 || strcmp(head, "union") == 0 || strcmp(head, "impl") == 0
      || strcmp(head, "trait") == 0 || strcmp(head, "mod") == 0 || strcmp(head, "fn") == 0 || strcmp(head, "if") == 0
      || strcmp(head, "else") == 0 || strcmp(head, "match") == 0 || strcmp(head, "loop") == 0 || strcmp(head, "while") == 0
      || strcmp(head, "for") == 0 || strcmp(head, "unsafe") == 0 || strcmp(head, "async") == 0) {
    return strcmp(prev, "=") == 0 ? BR_INIT : BR_STMT;
  }
  if ((span_at(code, index - 1) != NULL && span_at(code, index - 1)->kind == TOK_IDENT) || strcmp(prev, ">") == 0) {
    return BR_INIT;
  }
  return BR_STMT;
}

static bool rust_continues(TokSpan code, TokSpan ahead, TokSpan statement) {
  (void)statement;
  if (IS(ahead, 0, "where") || IS(ahead, 0, "->") || IS(ahead, 0, "=>")) {
    return true;
  }
  if (IS(code, 0, "where")) {
    return ahead.n > 0 && !IS(ahead, 0, "{") && !IS(ahead, 0, ":");
  }
  return false;
}

static bool rust_finished(TokSpan code, TokSpan statement, TokSpan ahead) {
  const Tok *last;
  (void)statement;
  (void)ahead;
  last = span_at(code, code.n - 1);
  return last != NULL && (tok_text_is(last, ">") || tok_text_is(last, ">>")) && angles_balance(code);
}

static bool rust_comma_body(FrameKind top, TokSpan code) {
  const char *head = head_word(code);
  if (top == FK_SWITCH || top == FK_ENUM) {
    return true;
  }
  if (top == FK_STRUCT || top == FK_UNION) {
    return strcmp(head, "fn") != 0 && strcmp(head, "pub") != 0 && !IS(code, 0, "fn");
  }
  return false;
}

static bool attribute_only(TokSpan code) {
  return code.n > 0 && (IS(code, 0, "#") || IS(code, 0, "#!"));
}

static bool needs_semi(TokSpan code) {
  const char *head = head_word(code);
  size_t i;
  for (i = 0; ITEM_SEMI[i] != NULL; i++) {
    if (strcmp(head, ITEM_SEMI[i]) == 0 || IS(code, 0, ITEM_SEMI[i])) {
      return true;
    }
  }
  return strcmp(head, "fn") == 0 || IS(code, 0, "fn");
}

static bool last_in_block(const LineView *line) {
  if (line->has_top && line->top != FK_BLOCK) {
    return false;
  }
  if (line->ahead.n == 0) {
    return line->has_top && line->top == FK_BLOCK;
  }
  return line->ahead_indent > 0 && line->ahead_indent < line->indent;
}

static const char *rust_terminator(const char *term, const LineView *line) {
  if (attribute_only(line->code)) {
    return "";
  }
  if (strcmp(term, ";") == 0 && IS(line->code, line->code.n - 1, "}") && !line->has_top) {
    return "";
  }
  if (strcmp(term, ";") == 0 && last_in_block(line) && !needs_semi(line->code) && !IS(line->code, line->code.n - 1, ";")) {
    return "";
  }
  return term;
}

static void rust_frame(TokSpan code, FrameShape *shape, bool has_top, FrameKind top, bool inherited) {
  const char *head = head_word(code);
  (void)has_top;
  shape->wants_tail = false;
  shape->semi_on_close = false;
  if (strcmp(head, "struct") == 0) {
    shape->kind = FK_STRUCT;
  } else if (strcmp(head, "union") == 0) {
    shape->kind = FK_UNION;
  } else if (strcmp(head, "enum") == 0) {
    shape->kind = FK_ENUM;
  } else if (rust_match(code)) {
    shape->kind = FK_SWITCH;
  }
  shape->value_semi = rust_value_semi(code) || inherited;
  shape->comma_child = top == FK_SWITCH;
}

static int statement_start(const HostView *view, int index) {
  TokSpan code = view->code;
  int k = index - 1;
  while (k >= 0) {
    if (IS(code, k, ";") || IS(code, k, "{") || IS(code, k, "}") || IS(code, k, ",")) {
      break;
    }
    if (IS(code, k, ")") || IS(code, k, "]")) {
      const char *right = span_at(code, k)->text;
      const char *left = IS(code, k, ")") ? "(" : "[";
      int open = view->match_back(view->ctx, k, right, left);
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

static bool in_macro(TokSpan code, int brace) {
  int paren = 0;
  int bracket = 0;
  int nest = 0;
  int k;
  for (k = brace - 1; k >= 0; k--) {
    if (IS(code, k, ")")) {
      paren++;
    } else if (IS(code, k, "(")) {
      if (paren == 0) {
        break;
      }
      paren--;
    } else if (IS(code, k, "]")) {
      bracket++;
    } else if (IS(code, k, "[")) {
      if (bracket == 0) {
        break;
      }
      bracket--;
    } else if (IS(code, k, "}")) {
      nest++;
    } else if (IS(code, k, "{")) {
      if (nest == 0) {
        break;
      }
      nest--;
    } else if (paren == 0 && bracket == 0 && nest == 0 && IS(code, k, "!")) {
      return true;
    } else if (paren == 0 && bracket == 0 && nest == 0 && (IS(code, k, ";") || IS(code, k, "="))) {
      break;
    }
  }
  return false;
}

static bool head_has(TokSpan head, const char *const *words) {
  int i;
  for (i = 0; i < head.n; i++) {
    if (span_at(head, i) != NULL && span_at(head, i)->kind == TOK_KEYWORD && span_in(head, i, words)) {
      return true;
    }
  }
  return false;
}

static BraceRole rust_brace(const HostView *view, int index) {
  TokSpan code = view->code;
  const Tok *prev;
  int close = view->match(view->ctx, index, "{", "}");
  int paren = 0;
  int bracket = 0;
  int k;
  int start;
  TokSpan head;
  const char *word;
  if (close < 0) {
    return ROLE_KEEP;
  }
  if (in_macro(code, index)) {
    return ROLE_KEEP;
  }
  prev = span_at(code, index - 1);
  if (prev == NULL) {
    return ROLE_KEEP;
  }
  if (tok_text_is(prev, "!")) {
    return ROLE_KEEP;
  }
  for (k = 0; k < index; k++) {
    if (IS(code, k, "(")) {
      paren++;
    } else if (IS(code, k, ")") && paren > 0) {
      paren--;
    } else if (IS(code, k, "[")) {
      bracket++;
    } else if (IS(code, k, "]") && bracket > 0) {
      bracket--;
    }
  }
  if (paren > 0 || bracket > 0) {
    return ROLE_KEEP;
  }
  start = statement_start(view, index);
  head = span_slice(code, start, index);
  word = head_word(head);
  if (rust_match(head) || head_has(head, VALUE_HEAD)) {
    if (tok_text_is(prev, "=") || tok_text_is(prev, ",") || tok_text_is(prev, "(")) {
      return ROLE_INIT;
    }
    return ROLE_COLON;
  }
  if (tok_text_is(prev, "=") || tok_text_is(prev, ",")) {
    return ROLE_INIT;
  }
  if (tok_text_is(prev, "=>")) {
    return ROLE_COLON;
  }
  for (k = 0; COLON_HEAD[k] != NULL; k++) {
    if (strcmp(word, COLON_HEAD[k]) == 0) {
      return ROLE_COLON;
    }
  }
  if (strcmp(word, "struct") == 0 || strcmp(word, "enum") == 0 || strcmp(word, "union") == 0) {
    if (span_has(head, "(") && tok_text_is(prev, ")")) {
      return ROLE_KEEP;
    }
    return ROLE_COLON;
  }
  if (tok_text_is(prev, ")") || tok_text_is(prev, ">") || prev->kind == TOK_IDENT || prev->kind == TOK_KEYWORD) {
    return ROLE_INIT;
  }
  if (tok_text_is(prev, "|")) {
    return ROLE_COLON;
  }
  return ROLE_KEEP;
}

static bool rust_comma_ends(const HostView *view, int comma) {
  TokSpan code = view->code;
  int paren = 0;
  int bracket = 0;
  int nest = 0;
  int k;
  for (k = comma; k >= 0; k--) {
    if (IS(code, k, ")")) {
      paren++;
    } else if (IS(code, k, "(")) {
      if (paren == 0) {
        return true;
      }
      paren--;
    } else if (IS(code, k, "]")) {
      bracket++;
    } else if (IS(code, k, "[")) {
      if (bracket == 0) {
        return true;
      }
      bracket--;
    } else if (IS(code, k, "}")) {
      nest++;
    } else if (IS(code, k, "{")) {
      TokSpan head;
      const char *word;
      if (nest > 0) {
        nest--;
        continue;
      }
      head = span_slice(code, statement_start(view, k), k);
      word = head_word(head);
      return strcmp(word, "match") == 0 || strcmp(word, "struct") == 0 || strcmp(word, "enum") == 0
        || strcmp(word, "union") == 0 || rust_match(head);
    } else if (paren == 0 && bracket == 0 && nest == 0 && (IS(code, k, ";") || IS(code, k, "="))) {
      return false;
    }
  }
  return false;
}

static bool rust_drop_after(const HostView *view, int start, int brace, const Tok *next) {
  TokSpan head = span_slice(view->code, start, brace);
  if (!tok_text_is(next, ",")) {
    return false;
  }
  return strcmp(head_word(head), "match") == 0 || IS(head, head.n - 1, "=>") || rust_match(head) || IS(view->code, brace - 1, "=>");
}

static bool rust_line_break(const HostView *view, int index, int start) {
  const Tok *tok = span_at(view->code, index);
  const Tok *prev = span_at(view->code, index - 1);
  (void)start;
  if (tok == NULL || prev == NULL || tok->line <= prev->line) {
    return false;
  }
  if (tok_text_is(prev, "}") && !tok_text_is(tok, "else") && !tok_text_is(tok, ",") && !tok_text_is(tok, ";")
      && !tok_text_is(tok, ")") && !tok_text_is(tok, "?") && !tok_text_is(tok, ".")) {
    return true;
  }
  if (tok_text_is(prev, "]") && tok->line > prev->line && !tok_text_is(tok, "(") && !tok_text_is(tok, "[")
      && !tok_text_is(tok, ".") && !tok_text_is(tok, "?")) {
    return true;
  }
  return false;
}

static bool rust_general(TokSpan code, int index) {
  (void)code;
  (void)index;
  return true;
}

static bool rust_enum_body(const HostView *view, int start, int brace) {
  return view->has_keyword(view->ctx, start, brace, "enum");
}

static bool rust_flat_statement(const char *text, size_t n) {
  size_t i;
  if (text == NULL) {
    return false;
  }
  for (i = 0; i + 10u < n; i++) {
    if (memcmp(text + i, "macro_rules", 11) == 0) {
      return true;
    }
  }
  for (i = 0; i < n; i++) {
    if (text[i] == '!') {
      size_t k = i + 1u;
      while (k < n && (text[k] == ' ' || text[k] == '\t' || text[k] == '\n')) {
        k++;
      }
      if (k < n && (text[k] == '[' || text[k] == '(' || text[k] == '{')) {
        return true;
      }
    }
  }
  return false;
}

static bool rust_label(TokSpan code, int index) {
  (void)code;
  (void)index;
  return false;
}

const Hooks RUST_HOOKS = {
  .lex = {
    .block_comments = true,
    .nested_comments = true,
    .digit_separator = '_',
    .number_suffix = SUFFIX_CPP,
    .unicode_ident_start = true,
    .operators = OPERATORS,
    .noperators = sizeof OPERATORS / sizeof OPERATORS[0],
    .token = lex_rust_token,
  },
  .layout = {
    .ternary = false,
    .opens = rust_opens,
    .brace_kind = rust_brace_kind,
    .comma_body = rust_comma_body,
    .continues = rust_continues,
    .finished = rust_finished,
    .terminator = rust_terminator,
    .whole_header = true,
    .frame = rust_frame,
  },
  .spaced = {
    .general = rust_general,
    .control_breaks = false,
    .line_break = rust_line_break,
    .comma_ends = rust_comma_ends,
    .drop_after = rust_drop_after,
    .enum_body = rust_enum_body,
    .brace = rust_brace,
    .inline_colon = true,
    .label = rust_label,
    .keep_strings = true,
    .flat_statement = rust_flat_statement,
    .keep_empty = true,
  },
};
