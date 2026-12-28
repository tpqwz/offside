/* Per-language rules. Each Profile carries one Hooks table, and the shared
   lexer, layout, and reverse pass ask it instead of branching on the language. */
#ifndef OFFSIDE_HOOKS_H
#define OFFSIDE_HOOKS_H

#include "engine.h"

typedef struct TokSpan {
  const Tok *t;
  int n;
} TokSpan;

typedef enum { BR_INIT = 0, BR_STMT } BraceKind;
typedef enum { FK_BLOCK = 0, FK_ENUM, FK_STRUCT, FK_UNION, FK_OPAQUE, FK_ERROR, FK_SWITCH } FrameKind;
typedef enum {
  ROLE_INIT = 0,
  ROLE_EXPR,
  ROLE_COLON,
  ROLE_KEEP
} BraceRole;

typedef enum { SUFFIX_NONE = 0, SUFFIX_PLAIN, SUFFIX_C, SUFFIX_CPP } NumberSuffix;

typedef struct Lexer Lexer;

typedef struct LexHooks {
  bool block_comments;
  bool nested_comments;
  char digit_separator;
  NumberSuffix number_suffix;
  bool digraph_directive;
  bool unicode_ident_start;
  bool unicode_escape;
  bool fold_case;
  const char *const *operators;
  size_t noperators;
  bool (*token)(Lexer *lx);
  bool (*string)(Lexer *lx);
  bool (*punct)(Lexer *lx);
} LexHooks;

typedef struct FrameShape {
  FrameKind kind;
  bool wants_tail;
  bool semi_on_close;
  bool value_semi;
  bool comma_child;
  bool enum_const;
} FrameShape;

typedef struct LineView {
  TokSpan code;
  TokSpan ahead;
  TokSpan statement;
  int indent;
  int ahead_indent;
  bool has_top;
  FrameKind top;
  bool opens;
  /* The engine would have ended this line with a semicolon. */
  bool open;
} LineView;

typedef struct LayoutHooks {
  bool begin_end;
  bool directive_indent;
  bool ternary;
  bool (*opens)(TokSpan code, bool label_colon);
  BraceKind (*brace_kind)(TokSpan code, int index, const char *hang);
  bool (*colon_in_init)(TokSpan code, int index);
  bool enum_const_close;
  bool (*suffix)(FrameKind kind, TokSpan code);
  bool (*no_glue)(TokSpan code, const char *head, bool has_top, FrameKind top);
  bool (*comma_body)(FrameKind top, TokSpan code);
  bool (*keeps_colon)(TokSpan code);
  bool (*force_open)(TokSpan code, bool has_top, FrameKind top, TokSpan statement);
  bool (*not_block)(TokSpan code, TokSpan ahead);
  bool (*continues)(TokSpan code, TokSpan ahead, TokSpan statement);
  bool (*finished)(TokSpan code, TokSpan statement, TokSpan ahead);
  const char *(*terminator)(const char *term, const LineView *line);
  bool (*term_below)(TokSpan code);
  bool (*comma_to_semi)(const LineView *line);
  bool whole_header;
  void (*frame)(TokSpan code, FrameShape *shape, bool has_top, FrameKind top, bool inherited);
  bool (*end_frame)(TokSpan code);
  bool (*breaks)(TokSpan code, TokSpan ahead, TokSpan statement);
} LayoutHooks;

typedef struct HostView {
  void *ctx;
  TokSpan code;
  int (*match)(void *ctx, int open, const char *left, const char *right);
  int (*match_back)(void *ctx, int close, const char *right, const char *left);
  bool (*has_keyword)(void *ctx, int from, int to, const char *word);
  bool (*has_aggregate)(void *ctx, int from, int brace);
  bool (*directive_between)(void *ctx, size_t from, size_t to);
} HostView;

typedef struct SpacedHooks {
  Result (*convert)(const char *source, size_t len);
  bool (*general)(TokSpan code, int index);
  bool control_breaks;
  bool (*control_joins)(const HostView *view, int index, int start);
  bool (*line_break)(const HostView *view, int index, int start);
  bool statement_expr;
  bool kr_body;
  bool kr_decl;
  bool (*comma_ends)(const HostView *view, int index);
  bool (*keep_semi)(const HostView *view, int index);
  const char *(*header)(Arena *arena, const char *text, size_t n, size_t *out_n);
  bool (*enum_body)(const HostView *view, int start, int brace);
  bool (*drop_after)(const HostView *view, int start, int brace, const Tok *next);
  bool (*aggregate)(const HostView *view, int start, int brace);
  bool (*list_break)(const HostView *view, int index);
  BraceRole (*brace)(const HostView *view, int index);
  bool inline_colon;
  bool (*label)(TokSpan code, int index);
  bool (*not_case)(TokSpan code, int index);
  bool keep_strings;
  const char *(*statement)(Arena *arena, const char *text, size_t n, size_t *out_n);
  bool (*flat_statement)(const char *text, size_t n);
  bool bare_body;
  bool keep_empty;
  const char *open_mark;
  const char *(*stmt_kind)(const char *text, size_t n);
  bool (*end_frame)(TokSpan code, int index);
} SpacedHooks;

typedef struct Hooks {
  LexHooks lex;
  LayoutHooks layout;
  SpacedHooks spaced;
} Hooks;

TokSpan span_of(const Tok *t, size_t n);
TokSpan span_slice(TokSpan s, int from, int to);
const Tok *span_at(TokSpan s, int i);
bool span_is(TokSpan s, int i, const char *text);
bool span_in(TokSpan s, int i, const char *const *words);
bool span_has(TokSpan s, const char *text);
bool tok_text_is(const Tok *tok, const char *text);

/* Lexer access for token hooks. */
const char *lexer_source(const Lexer *lx);
size_t lexer_length(const Lexer *lx);
size_t lexer_pos(const Lexer *lx);
char lexer_at(const Lexer *lx, size_t i);
bool lexer_at_bol(const Lexer *lx);
int lexer_line(const Lexer *lx);
int lexer_col(const Lexer *lx);
void lexer_bump(Lexer *lx, size_t count);
void lexer_push(Lexer *lx, TokenKind kind, int line, int col, size_t start);
void lexer_note(Lexer *lx, int line, const char *message);

/* Rules that live beside the engines. */
bool lex_pascal_token(Lexer *lx);
bool lex_zig_token(Lexer *lx);
bool lex_kotlin_string(Lexer *lx);
bool lex_c_punct(Lexer *lx);
bool lex_objc_token(Lexer *lx);
bool lex_rust_token(Lexer *lx);
bool lex_kotlin_punct(Lexer *lx);

bool layout_base_opens(TokSpan code, bool label_colon);
bool layout_zig_opens(TokSpan code, bool label_colon);
bool layout_kotlin_opens(TokSpan code, bool label_colon);
BraceKind layout_base_brace(TokSpan code, int index, const char *hang);
BraceKind layout_zig_brace(TokSpan code, int index, const char *hang);
BraceKind layout_kotlin_brace(TokSpan code, int index, const char *hang);
bool layout_js_colon_in_init(TokSpan code, int index);
bool layout_zig_suffix(FrameKind kind, TokSpan code);
bool layout_zig_no_glue(TokSpan code, const char *head, bool has_top, FrameKind top);
bool layout_kotlin_no_glue(TokSpan code, const char *head, bool has_top, FrameKind top);
bool layout_base_comma_body(FrameKind top, TokSpan code);
bool layout_zig_comma_body(FrameKind top, TokSpan code);
bool layout_kotlin_comma_body(FrameKind top, TokSpan code);
bool layout_zig_keeps_colon(TokSpan code);
bool layout_kotlin_force_open(TokSpan code, bool has_top, FrameKind top, TokSpan statement);
const char *layout_kotlin_terminator(const char *term, const LineView *line);
bool layout_zig_term_below(TokSpan code);
bool layout_kotlin_comma_to_semi(const LineView *line);
void layout_zig_frame(TokSpan code, FrameShape *shape, bool has_top, FrameKind top, bool inherited);
void layout_kotlin_frame(TokSpan code, FrameShape *shape, bool has_top, FrameKind top, bool inherited);
void layout_java_frame(TokSpan code, FrameShape *shape, bool has_top, FrameKind top, bool inherited);

bool spaced_base_label(TokSpan code, int index);
bool spaced_no_label(TokSpan code, int index);
bool spaced_c_aggregate(const HostView *view, int start, int brace);
bool spaced_zig_general(TokSpan code, int index);
bool spaced_zig_comma_ends(const HostView *view, int index);
const char *spaced_zig_header(Arena *arena, const char *text, size_t n, size_t *out_n);
bool spaced_zig_enum_body(const HostView *view, int start, int brace);
bool spaced_zig_drop_after(const HostView *view, int start, int brace, const Tok *next);
BraceRole spaced_zig_brace(const HostView *view, int index);
bool spaced_kotlin_general(TokSpan code, int index);
bool spaced_kotlin_line_break(const HostView *view, int index, int start);
bool spaced_kotlin_keep_semi(const HostView *view, int index);
bool spaced_kotlin_drop_after(const HostView *view, int start, int brace, const Tok *next);
bool spaced_kotlin_list_break(const HostView *view, int index);
BraceRole spaced_kotlin_brace(const HostView *view, int index);

extern const Hooks CPP_HOOKS;
extern const Hooks OBJC_HOOKS;
extern const Hooks RUST_HOOKS;

#endif
