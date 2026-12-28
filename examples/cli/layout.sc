#include "hooks.h"

#include <stdlib.h>
#include <string.h>

typedef enum:
    COL_KEEP = 0
    COL_BRACE
    COL_DROP
    COL_SEMI
    COL_BEGIN
    COL_ARM
    COL_ZLABEL
ColonMode

typedef enum:
    OP_LBRACE = 0
    OP_BEGIN
    OP_NONE
Opener
typedef enum:
    CL_RBRACE = 0
    CL_END
    CL_UNTIL
    CL_NONE
Closer
typedef enum:
    CK_OTHER = 0
    CK_OPEN
    CK_CLOSE
    CK_MID
CondKind
typedef enum:
    LK_BLANK = 0
    LK_COMMENT
    LK_DIRECTIVE
    LK_CODE
LineKind

typedef struct LogicalLine:
    int no
    const char *lead
    const char **gaps
    size_t ngaps
    size_t gapcap
    Tok *tokens
    size_t ntokens
    size_t tokcap
    const char *trailing
LogicalLine

typedef struct Frame:
    int header_indent
    int body_indent
    bool semi_on_close
    bool value_semi
    bool comma_child
    const char *name
    FrameKind kind
    bool wants_tail
    int line
    Opener opener
    Closer closer
    bool delayed_begin
    bool body_started
    bool dot
    bool asm_frame
    bool keep_open
    const char *arm
    int cond_depth
    int body_cond
    bool skip_shell
    bool assembler
    bool kotlin_enum_const
    /* A JavaScript method inside an object literal. Its body is not another field. */
    bool hides_init
    /* The host enum had no trailing comma. */
    bool exact_comma
Frame

typedef struct LayoutState:
    int ternary
    int paren
    int bracket
    BraceKind *braces
    int *brace_paren
    size_t nbraces
    size_t bracecap
LayoutState

typedef struct Classified:
    bool opens
    bool hanging
    int ternary
    int paren
    int bracket
    BraceKind *braces
    int *brace_paren
    size_t nbraces
    bool closed_init
    /* The line pushed a statement brace over an object literal so the method body is not a field. */
    bool hid_init
Classified

typedef struct PascalStyle:
    bool open
    ColonMode colon
    Opener opener
    Closer closer
    bool delayed
    bool dot
    bool asm_frame
    bool keep_open
    bool present
PascalStyle

typedef struct SegBuf:
    OutSeg *items
    size_t len
    size_t cap
SegBuf

typedef struct Outer:
    size_t depth
    TokSpan tokens
    int indent
Outer

typedef struct Layout:
    Arena *arena
    const Profile *profile
    LogicalLine *logical
    size_t nlogical
    OutLine *out
    size_t nout
    size_t outcap
    NoteBuf notes
    Frame *stack
    size_t nstack
    size_t stackcap
    bool has_pending
    Frame pending
    LayoutState state
    int *pp_brace
    size_t npp
    size_t ppcap
    bool *dead_if0
    bool *dead_flag
    size_t ndead
    size_t deadcap
    bool hanging
    int hang_indent
    const char *hang_text
    bool expect_while
    bool carry_value_semi
    LogicalLine *held
    size_t nheld
    size_t heldcap
    /* Tokens of a statement that continues onto the next line. */
    TokSpan carried
    int carried_indent
    Outer *outer
    size_t nouter
    size_t outercap
    bool *enum_braces
    size_t enum_brace_n
    size_t enum_brace_cap
    bool pending_enum
Layout

static const char *const HANGING[] = {
  "+", "-", "*", "/", "%", "=", "<", ">", "!", "&", "|", "^", "~", "?", ":", ",", ".", "\\",
  "==", "!=", "<=", ">=", "&&", "||", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=",
  "<<", ">>", ">>>", "->", "=>", "?.", "?:", "??", "::", "<<=", ">>=", ">>>=",
}
static const char *const CONT_START[] = {
  "+", "-", "/", "%", "?", "<", ">", "=",
  "==", "!=", "<=", ">=", "&&", "||", "<<", ">>", ">>>",
  "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<=", ">>=", ">>>=",
  "->", ".", "|", "^", "?:",
}
static const char *const TYPE_PREFIX[] = {
  "auto", "char", "const", "double", "enum", "extern", "float", "inline",
  "int", "long", "register", "restrict", "short", "signed", "static", "struct",
  "typedef", "union", "unsigned", "void", "volatile", "_Bool", "_Complex", "_Imaginary",
  "bool", "constexpr", "thread_local", "_Thread_local", "__thread",
  "typeof", "typeof_unqual", "__typeof__", "__typeof_unqual__", "__auto_type",
  "_Atomic", "_BitInt", "__int128", "__complex__", "__signed__", "__unsigned__",
  "alignas", "_Alignas", "_Noreturn", "noreturn", "__inline__", "__restrict__",
}
static const char *const SPEC_CALL[] = {
  "typeof", "typeof_unqual", "__typeof__", "__typeof_unqual__",
  "_Atomic", "_BitInt", "alignas", "_Alignas", "alignof", "_Alignof",
  "__alignof__", "__alignof",
}
static const char *const ATTR_NAME[] = { "__attribute__", "__attribute", "__declspec" }
static const char *const COLON_HEADER[] = {
  "else", "do", "struct", "union", "enum", "try", "finally", "class", "interface", "record",
}
static const char *const HEADER_KEYWORDS[] = {
  "else", "do", "struct", "union", "enum", "class", "interface", "record", "try", "finally",
}
static const char *const KOTLIN_OPEN[] = {
  "fun", "class", "interface", "object", "when", "if", "else", "for", "while", "do",
  "try", "catch", "finally", "init", "constructor", "companion", "where",
}
static const char *const DECL_START[] = {
  "if", "else", "for", "while", "do", "switch", "return", "goto", "break", "continue",
  "case", "default", "sizeof", "typedef", "struct", "union", "enum", "int", "void", "char",
  "long", "short", "float", "double", "signed", "unsigned", "const", "static", "extern",
  "volatile", "inline", "auto", "register", "restrict", "_Bool", "_Complex", "_Imaginary",
}
static const char *const HEADER_SKIP[] = {
  "int", "void", "char", "long", "short", "float", "double", "signed", "unsigned",
  "const", "static", "extern", "volatile", "inline", "public", "private", "protected",
  "final", "abstract", "synchronized", "native", "strictfp", "var", "let",
}
static const char *const MODIFIER[] = {
  "forward", "external", "overload", "inline", "noinline", "noreturn", "nostackframe",
  "virtual", "abstract", "override", "reintroduce", "static", "cdecl", "stdcall", "pascal",
  "register", "safecall", "assembler", "message", "deprecated", "platform", "far", "near",
  "export", "name", "saveregisters", "interrupt", "varargs", "alias", "cppdecl", "mwpascal",
  "hardfloat", "softfloat", "iocheck", "extdecl",
}
static const char *const PASCAL_BARE[] = {
  "var", "type", "const", "label", "threadvar", "resourcestring",
  "public", "private", "protected", "published", "strict", "strict private",
  "strict protected", "required", "optional", "interface", "implementation",
  "initialization", "finalization", "contains", "requires", "uses", "exports",
  "begin", "asm", "repeat", "try", "except", "finally", "else", "otherwise",
}
static const char *const USES_CLAUSE[] = {
  "uses", "requires", "contains", "exports",
}
static const char *const USES_STOP[] = {
  "var", "type", "const", "label", "threadvar", "resourcestring",
  "begin", "end", "implementation", "interface", "initialization", "finalization",
  "procedure", "function", "constructor", "destructor", "operator", "property",
  "program", "unit", "library", "package",
  "if", "while", "for", "repeat", "try", "case", "with", "asm",
  "public", "private", "protected", "published", "strict",
}
static const char *const STMT_NAMES[] = {
  "if", "else", "otherwise", "while", "for", "with", "on", "repeat", "case", "try",
}
static const char *const NOT_ATTR_HEAD[] = {
  "case", "default", "if", "for", "while", "switch", "return", "goto", "break", "continue", "do", "else",
}
static const char *const CTRL_NOT_INIT[] = { "if", "while", "for", "switch" }
static const char *const FRESH_HEAD[] = {
  "procedure", "function", "constructor", "destructor", "operator", "begin", "end",
  "var", "type", "const", "label", "threadvar", "resourcestring", "if", "for", "while",
  "repeat", "try", "case", "with", "asm", "uses", "initialization", "finalization",
  "interface", "implementation", "program", "unit", "library",
}
static const char *const DECL_HEAD[] = {
  "var", "type", "const", "label", "threadvar", "resourcestring", "exports",
  "property", "generic", "uses", "public", "private", "protected", "published", "strict",
}
static const char *const ROUTINE_HEAD[] = {
  "procedure", "function", "constructor", "destructor", "operator",
}
static const char *const NOT_DECL_HEAD[] = {
  "if", "while", "for", "repeat", "try", "case", "with", "asm", "raise", "break", "continue",
  "exit", "goto", "on", "inherited", "else", "otherwise", "until", "begin", "end",
}
static const char *const CLASS_MEMBER[] = {
  "procedure", "function", "constructor", "destructor", "operator", "var", "property", "const",
}
static const char *const CLASS_SECTION[] = { "var", "property", "const", "threadvar" }
static const char *const END_MOD[] = { "deprecated", "platform", "experimental", "unimplemented" }
static const char *const TYPE_TAIL[] = { "abstract", "sealed" }
static const char *const CUE_WORDS[] = {
  "procedure", "function", "constructor", "destructor", "operator", "program", "library",
  "if", "for", "while", "with", "repeat", "try", "case", "asm", "else", "otherwise", "on",
}

static bool set_has(const char *const *set, size_t n, const char *text, size_t len):
    size_t i
    for (i = 0; i < n; i++):
        if (rt_eq_cstr(text, len, set[i])):
            return true
    return false

static bool set_has_ci(const char *const *set, size_t n, const char *text):
    size_t i
    if (text == NULL):
        return false
    for (i = 0; i < n; i++):
        if (rt_eq_ci(text, strlen(text), set[i])):
            return true
    return false

#define HAS(set, text, len) set_has((set), sizeof(set) / sizeof((set)[0]), (text), (len))
#define HAS_C(set, cstr) set_has((set), sizeof(set) / sizeof((set)[0]), (cstr), strlen(cstr))

static bool tok_is(const Tok *tok, const char *text):
    return tok != NULL && rt_eq_cstr(tok->text, tok->len, text)

static const char *lower_tok(Arena *arena, const Tok *tok):
    if (tok == NULL):
        return ""
    return arena_lower(arena, tok->text, tok->len)

static char *join_text(Arena *arena, const Tok *tokens, size_t n):
    Buf buf
    size_t i
    char *out
    buf_init(&buf)
    for (i = 0; i < n; i++):
        buf_append(&buf, tokens[i].text, tokens[i].len)
    out = buf_arena(&buf, arena)
    buf_free(&buf)
    return out

static void *grow_to(void *ptr, size_t *cap, size_t need, size_t elem):
    size_t ncap
    if (need <= *cap):
        return ptr
    ncap = *cap == 0 ? 8u : *cap
    while (ncap < need):
        if (ncap > SIZE_MAX / 2u):
            rt_oom()
        ncap *= 2u
    if (elem != 0 && ncap > SIZE_MAX / elem):
        rt_oom()
    *cap = ncap
    return rt_realloc(ptr, ncap * elem)

static void line_add_tok(Arena *arena, LogicalLine *line, Tok tok, const char *gap):
    (void)arena
    if (line->ntokens == line->tokcap):
        line->tokens = grow_to(line->tokens, &line->tokcap, line->ntokens + 1u, sizeof(Tok))
    if (line->ngaps == line->gapcap):
        line->gaps = grow_to(line->gaps, &line->gapcap, line->ngaps + 1u, sizeof(char *))
    line->tokens[line->ntokens++] = tok
    line->gaps[line->ngaps++] = gap

static LogicalLine blank_line(Arena *arena, int no, const char *lead):
    LogicalLine line
    memset(&line, 0, sizeof line)
    line.no = no
    line.lead = lead == NULL ? arena_cstr(arena, "") : lead
    line.trailing = arena_cstr(arena, "")
    return line

static size_t skip_group(const Tok *tokens, size_t n, size_t index, const char *open, const char *close):
    size_t i
    int depth = 0
    if (index >= n || !tok_is(&tokens[index], open)):
        return index
    for (i = index; i < n; i++):
        if (tok_is(&tokens[i], open)):
            depth++
        else if (tok_is(&tokens[i], close)):
            depth--
            if (depth == 0):
                return i + 1u
    return n

static Tok *strip_attributes(Arena *arena, const Tok *tokens, size_t n, size_t *out_n):
    Tok *out = NULL
    size_t len = 0
    size_t cap = 0
    size_t i = 0
    while (i < n):
        if (HAS(ATTR_NAME, tokens[i].text, tokens[i].len) || HAS(SPEC_CALL, tokens[i].text, tokens[i].len)):
            size_t next = skip_group(tokens, n, i + 1u, "(", ")")
            i = next == i + 1u ? i + 1u : next
            continue
        if (tok_is(&tokens[i], "[") && i + 1u < n && tok_is(&tokens[i + 1u], "[")):
            i = skip_group(tokens, n, i, "[", "]")
            continue
        if (len == cap):
            out = grow_to(out, &cap, len + 1u, sizeof(Tok))
        out[len++] = tokens[i]
        i++
    (void)arena
    *out_n = len
    return out

static bool is_attribute_line(const Tok *tokens, size_t n):
    size_t i = 0
    bool saw = false
    while (i < n):
        if (tok_is(&tokens[i], "[")):
            size_t next = skip_group(tokens, n, i, "[", "]")
            if (next == i):
                return false
            i = next
            saw = true
            continue
        if (HAS(ATTR_NAME, tokens[i].text, tokens[i].len) || tok_is(&tokens[i], "alignas") || tok_is(&tokens[i], "_Alignas")):
            size_t next = skip_group(tokens, n, i + 1u, "(", ")")
            if (next == i + 1u):
                return false
            i = next
            saw = true
            continue
        return false
    return saw

static Tok *code_tokens(const LogicalLine *line, size_t *out_n):
    Tok *out = NULL
    size_t n = 0
    size_t cap = 0
    size_t i
    for (i = 0; i < line->ntokens; i++):
        if (line->tokens[i].kind == TOK_COMMENT):
            continue
        if (n == cap):
            out = grow_to(out, &cap, n + 1u, sizeof(Tok))
        out[n++] = line->tokens[i]
    *out_n = n
    return out

static LineKind line_kind(const LogicalLine *line):
    size_t n = 0
    Tok *code
    LineKind kind
    if (line->ntokens == 0):
        return LK_BLANK
    code = code_tokens(line, &n)
    if (n == 0):
        free(code)
        return LK_COMMENT
    kind = code[0].kind == TOK_DIRECTIVE ? LK_DIRECTIVE : LK_CODE
    free(code)
    return kind

static const char *trim_lower(Arena *arena, const char *text):
    const char *start
    size_t n
    rt_trim(text, text == NULL ? 0 : strlen(text), &start, &n)
    return arena_lower(arena, start, n)

static bool word_at(const char *body, const char *word):
    size_t n = strlen(word)
    if (!rt_starts(body, strlen(body), word)):
        return false
    return body[n] == '\0' || !(rt_is_alnum(body[n]) || body[n] == '_')

static CondKind cond_kind(Arena *arena, const char *text):
    const char *body = trim_lower(arena, text)
    const char *p = body
    if (rt_starts(body, strlen(body), "{$")):
        p = body + 2
        while (*p == ' ' || *p == '\t'):
            p++
        if (word_at(p, "if") || word_at(p, "ifdef") || word_at(p, "ifndef") || word_at(p, "ifopt") || word_at(p, "ifc")):
            return CK_OPEN
        if (word_at(p, "endif") || word_at(p, "ifend")):
            return CK_CLOSE
        if (word_at(p, "else") || word_at(p, "elseif")):
            return CK_MID
        return CK_OTHER
    if (*body == '#'):
        p = body + 1
        while (*p == ' ' || *p == '\t'):
            p++
        if (word_at(p, "if") || word_at(p, "ifdef") || word_at(p, "ifndef")):
            return CK_OPEN
        if (word_at(p, "endif")):
            return CK_CLOSE
        if (word_at(p, "else") || word_at(p, "elifdef") || word_at(p, "elifndef") || word_at(p, "elif")):
            return CK_MID
    return CK_OTHER

static bool hash_if_zero(Arena *arena, const char *text, bool elif):
    const char *body = trim_lower(arena, text)
    const char *p
    if (*body != '#'):
        return false
    p = body + 1
    while (*p == ' ' || *p == '\t'):
        p++
    if (elif):
        if (!word_at(p, "elif")):
            return false
        p += 4
    else:
        if (!word_at(p, "if")):
            return false
        p += 2
    while (*p == ' ' || *p == '\t'):
        p++
    return *p == '0' && (p[1] == '\0' || !(rt_is_alnum(p[1]) || p[1] == '_'))

static int indent_of(const LogicalLine *line):
    size_t n = 0
    Tok *code = code_tokens(line, &n)
    int col = n == 0 ? 1 : code[0].col
    free(code)
    return col

static const char *header_name(Arena *arena, const Tok *tokens, size_t n):
    size_t i
    for (i = 0; i < n; i++):
        if (tok_is(&tokens[i], "(") && i > 0):
            const Tok *prev = &tokens[i - 1u]
            /* `if (` is a condition. A later call (`Assigned (`) is not the frame
                     name either: naming it `Assigned()` skips the statement closer, so
                     the semicolon stays inside an {$ENDIF} wrapped around `else if`. */
            if (prev->kind == TOK_IDENT):
                size_t k
                bool control = false
                for (k = 0; k < i; k++):
                    if (tokens[k].kind == TOK_KEYWORD && set_has_ci(STMT_NAMES, sizeof STMT_NAMES / sizeof STMT_NAMES[0], tokens[k].text)):
                        control = true
                        break
                if (!control):
                    return arena_printf(arena, "%s()", prev->text)
    for (i = 0; i < n; i++):
        if (tokens[i].kind == TOK_KEYWORD && !HAS(HEADER_SKIP, tokens[i].text, tokens[i].len)):
            return tokens[i].text
    return "block"

static bool semi_on_close(const Tok *tokens, size_t n, const Profile *profile):
    size_t sn = 0
    size_t i
    Tok *stripped = strip_attributes(NULL, tokens, n, &sn)
    bool paren = false
    bool semi = false
    for (i = 0; i < sn; i++):
        if (tok_is(&stripped[i], "(")):
            paren = true
        if (stripped[i].kind == TOK_KEYWORD && profile_semi_close(profile, stripped[i].text, stripped[i].len)):
            semi = true
    free(stripped)
    return !paren && semi

static void aggregate_info(const Tok *tokens, size_t n, FrameKind *kind, bool *wants_tail):
    size_t i
    int paren = 0
    int kw = -1
    *kind = FK_BLOCK
    *wants_tail = false
    for (i = 0; i < n; i++):
        if (tok_is(&tokens[i], "(")):
            paren++
        else if (tok_is(&tokens[i], ")") && paren > 0):
            paren--
        else if (paren == 0 && tokens[i].kind == TOK_KEYWORD
                       && (tok_is(&tokens[i], "enum") || tok_is(&tokens[i], "struct") || tok_is(&tokens[i], "union")
                           || tok_is(&tokens[i], "opaque") || tok_is(&tokens[i], "error"))):
                               if (tok_is(&tokens[i], "enum")):
                                   *kind = FK_ENUM
                               else if (tok_is(&tokens[i], "struct")):
                                   *kind = FK_STRUCT
                               else if (tok_is(&tokens[i], "union")):
                                   *kind = FK_UNION
                               else if (tok_is(&tokens[i], "opaque")):
                                   *kind = FK_OPAQUE
                               else:
                                   *kind = FK_ERROR
                               kw = (int)i
                               break
    if (*kind == FK_BLOCK || kw < 0):
        return
    {
        int depth = 0
        for (i = (size_t)kw + 1u; i < n; i++):
            if (tok_is(&tokens[i], ":")):
                break
            if (tok_is(&tokens[i], "(")):
                if (depth == 0):
                    *kind = FK_BLOCK
                    return
                depth++
            else if (tok_is(&tokens[i], ")") && depth > 0):
                depth--
    }
    *wants_tail = true

static bool label_line(TokSpan code):
    if (code.n > 0 && (span_is(code, 0, "case") || span_is(code, 0, "default"))):
        return true
    return code.n == 2 && code.t[0].kind == TOK_IDENT && span_is(code, 1, ":")

bool layout_base_opens(TokSpan code, bool label_colon):
    int i
    if (label_line(code)):
        return false
    if (code.n == 1 && span_is(code, 0, ":")):
        return !label_colon
    if (code.n >= 2 && (span_is(code, code.n - 2, ")") || span_is(code, code.n - 2, "=>"))):
        return true
    for (i = 0; i < code.n; i++):
        if (HAS(HEADER_KEYWORDS, code.t[i].text, code.t[i].len)):
            return true
    return false

bool layout_zig_opens(TokSpan code, bool label_colon):
    (void)code
    (void)label_colon
    return true

bool layout_kotlin_opens(TokSpan code, bool label_colon):
    int i
    if (label_line(code)):
        return false
    if (code.n == 1 && span_is(code, 0, ":")):
        return !label_colon
    if (code.n >= 2 && (span_is(code, code.n - 2, ")") || span_is(code, code.n - 2, "=>") || span_is(code, code.n - 2, "->"))):
        return true
    for (i = 0; i < code.n; i++):
        if (code.t[i].kind == TOK_KEYWORD && HAS(KOTLIN_OPEN, code.t[i].text, code.t[i].len)):
            return true
    return false

static bool is_declarator_tail(const LogicalLine *line):
    size_t n = 0
    size_t i
    int bracket = 0
    Tok *code = code_tokens(line, &n)
    bool ok = true
    if (n == 0):
        free(code)
        return false
    for (i = 0; i < n; i++):
        if (tok_is(&code[i], "(") || tok_is(&code[i], ":") || tok_is(&code[i], "=") || tok_is(&code[i], "?")
                || tok_is(&code[i], ".") || tok_is(&code[i], "->") || tok_is(&code[i], "{")):
                    free(code)
                    return false
    if (HAS(DECL_START, code[0].text, code[0].len)):
        free(code)
        return false
    for (i = 0; i < n; i++):
        if (tok_is(&code[i], "[")):
            bracket++
            continue
        if (tok_is(&code[i], "]")):
            if (bracket == 0):
                ok = false
                break
            bracket--
            continue
        if (code[i].kind == TOK_IDENT || tok_is(&code[i], "*") || tok_is(&code[i], ",") || tok_is(&code[i], "const")
                || tok_is(&code[i], "volatile") || tok_is(&code[i], "restrict")):
                    continue
        if (bracket > 0 && (code[i].kind == TOK_NUMBER || tok_is(&code[i], "+") || tok_is(&code[i], "-") || tok_is(&code[i], "/")
                    || tok_is(&code[i], "%") || tok_is(&code[i], "~") || tok_is(&code[i], "&") || tok_is(&code[i], "|")
                    || tok_is(&code[i], "^") || tok_is(&code[i], "<<") || tok_is(&code[i], ">>"))):
                        continue
        ok = false
        break
    free(code)
    return ok && bracket == 0

static bool is_type_prefix(const Tok *code, size_t n):
    bool saw = false
    bool tag = false
    size_t i
    for (i = 0; i < n; i++):
        if (tok_is(&code[i], "*")):
            tag = false
            saw = true
            continue
        if (code[i].kind == TOK_KEYWORD && HAS(TYPE_PREFIX, code[i].text, code[i].len)):
            tag = tok_is(&code[i], "struct") || tok_is(&code[i], "union") || tok_is(&code[i], "enum")
            saw = true
            continue
        if (code[i].kind == TOK_IDENT && tag):
            tag = false
            continue
        return false
    return saw

static bool parameter_list_line(const Tok *tokens, size_t n):
    int depth = 0
    size_t i
    if (n == 0 || !tok_is(&tokens[0], "(")):
        return false
    for (i = 0; i < n; i++):
        if (tok_is(&tokens[i], "(")):
            depth++
        else if (tok_is(&tokens[i], ")")):
            depth--
            if (depth == 0):
                return i + 1u >= n || tok_is(&tokens[i + 1u], ":")
    return true

static bool finished_aggregate(const Tok *code, size_t n):
    size_t i
    for (i = 0; i < n; i++):
        if ((tok_is(&code[i], "struct") || tok_is(&code[i], "union") || tok_is(&code[i], "enum"))
                && i + 1u < n && code[i + 1u].kind == TOK_IDENT && i + 2u == n):
                    return true
    return false

static bool attribute_continues(const Tok *code, size_t n, const Tok *ahead, size_t an):
    if (!is_attribute_line(code, n) || an == 0):
        return false
    return !HAS(NOT_ATTR_HEAD, ahead[0].text, ahead[0].len)

static bool attribute_suffix(const Tok *ahead, size_t an, const Tok *after, size_t after_n):
    const Tok *body = ahead
    size_t bn = an
    if (an == 0):
        return false
    if (tok_is(&ahead[an - 1u], ":")):
        bn = an - 1u
    if (!is_attribute_line(body, bn)):
        return false
    if (tok_is(&ahead[an - 1u], ":")):
        return true
    return attribute_continues(body, bn, after, after_n)

static bool specifier_continues(const Tok *code, size_t n, const Tok *ahead, size_t an):
    if (n == 0 || !HAS(SPEC_CALL, code[0].text, code[0].len) || !tok_is(&code[n - 1u], ")")):
        return false
    if (an == 0):
        return false
    return ahead[0].kind == TOK_IDENT || ahead[0].kind == TOK_KEYWORD || tok_is(&ahead[0], "*") || tok_is(&ahead[0], "[")

static bool declaration_continues(const Tok *code, size_t n, const Tok *ahead, size_t an):
    if (!is_type_prefix(code, n) || an == 0):
        return false
    if (ahead[0].kind == TOK_IDENT || tok_is(&ahead[0], "*") || tok_is(&ahead[0], "(")):
        return true
    if (finished_aggregate(code, n)):
        return false
    return ahead[0].kind == TOK_KEYWORD && HAS(TYPE_PREFIX, ahead[0].text, ahead[0].len)

static bool control_continues(const Tok *code, size_t n, const Tok *ahead, size_t an, int line_indent):
    if (n != 1 || (!tok_is(&code[0], "return") && !tok_is(&code[0], "goto"))):
        return false
    return an > 0 && ahead[0].col > line_indent

BraceKind layout_kotlin_brace(TokSpan code, int index, const char *hang):
    (void)code
    (void)index
    (void)hang
    return BR_STMT

BraceKind layout_zig_brace(TokSpan code, int index, const char *hang):
    const Tok *prev
    (void)hang
    if (index <= 0 || index > code.n):
        return BR_STMT
    prev = &code.t[index - 1]
    if (tok_is(prev, "=") || tok_is(prev, ",") || tok_is(prev, "{") || tok_is(prev, ".") || prev->kind == TOK_IDENT):
        return BR_INIT
    return BR_STMT

BraceKind layout_base_brace(TokSpan span, int at, const char *hang):
    const Tok *code = span.t
    size_t n = (size_t)span.n
    size_t index = (size_t)at
    const Tok *prev
    int depth
    size_t i
    if (index == 0 || index > n):
        return (hang != NULL && (strcmp(hang, "=") == 0 || strcmp(hang, ",") == 0)) ? BR_INIT : BR_STMT
    prev = &code[index - 1u]
    if (tok_is(prev, "=") || tok_is(prev, ",") || tok_is(prev, "{")):
        return BR_INIT
    if (tok_is(prev, "(") || !tok_is(prev, ")")):
        return BR_STMT
    depth = 0
    for (i = index; i > 0; i--):
        const Tok *tok = &code[i - 1u]
        if (tok_is(tok, ")")):
            depth++
        else if (tok_is(tok, "(")):
            depth--
            if (depth == 0):
                const Tok *before = i >= 2u ? &code[i - 2u] : NULL
                if (before == NULL || tok_is(before, "=") || tok_is(before, ",") || tok_is(before, "return") || tok_is(before, "(")):
                    return BR_INIT
                if (tok_is(before, "]") || tok_is(before, "struct") || tok_is(before, "union") || tok_is(before, "enum")):
                    return BR_INIT
                if (before->kind == TOK_KEYWORD && HAS(DECL_START, before->text, before->len) && !HAS(CTRL_NOT_INIT, before->text, before->len)):
                    return BR_INIT
                return BR_STMT
    return BR_STMT

static bool at_statement_level(const BraceKind *braces, const int *brace_paren, size_t n, int paren, int bracket):
    size_t i
    if (bracket != 0):
        return false
    for (i = n; i > 0; i--):
        if (braces[i - 1u] == BR_INIT):
            return false
        if (braces[i - 1u] == BR_STMT):
            return paren == brace_paren[i - 1u]
    return paren == 0

static void state_copy(LayoutState *dst, const LayoutState *src):
    dst->ternary = src->ternary
    dst->paren = src->paren
    dst->bracket = src->bracket
    dst->nbraces = src->nbraces
    dst->bracecap = src->nbraces
    dst->braces = NULL
    dst->brace_paren = NULL
    if (src->nbraces > 0):
        dst->braces = rt_malloc_array(src->nbraces, sizeof(BraceKind))
        dst->brace_paren = rt_malloc_array(src->nbraces, sizeof(int))
        memcpy(dst->braces, src->braces, src->nbraces * sizeof(BraceKind))
        memcpy(dst->brace_paren, src->brace_paren, src->nbraces * sizeof(int))

static void state_free(LayoutState *state):
    free(state->braces)
    free(state->brace_paren)
    state->braces = NULL
    state->brace_paren = NULL
    state->nbraces = 0
    state->bracecap = 0

static void drop_frame(Layout *lx):
    if (lx->nstack == 0):
        return
    if (lx->stack[lx->nstack - 1u].hides_init && lx->state.nbraces > 0
          && lx->state.braces[lx->state.nbraces - 1u] == BR_STMT):
              lx->state.nbraces--
    lx->nstack--

static void state_push_brace(LayoutState *state, BraceKind kind, int paren):
    if (state->nbraces == state->bracecap):
        size_t cap = state->bracecap
        state->braces = grow_to(state->braces, &cap, state->nbraces + 1u, sizeof(BraceKind))
        cap = state->bracecap
        state->brace_paren = grow_to(state->brace_paren, &cap, state->nbraces + 1u, sizeof(int))
        state->bracecap = cap
    state->braces[state->nbraces] = kind
    state->brace_paren[state->nbraces] = paren
    state->nbraces++

static bool zig_keeps_colon(const Tok *code, size_t n):
    const Tok *name
    const Tok *before
    if (n < 2u || !tok_is(&code[n - 1u], ":")):
        return false
    name = &code[n - 2u]
    if (name->kind != TOK_IDENT):
        return false
    if (n < 3u):
        return true
    before = &code[n - 3u]
    if (tok_is(before, "=") || tok_is(before, "=>") || tok_is(before, "|")):
        return true
    if (before->kind == TOK_KEYWORD
          && (tok_is(before, "return") || tok_is(before, "orelse") || tok_is(before, "else")
              || tok_is(before, "catch") || tok_is(before, "and") || tok_is(before, "or")
              || tok_is(before, "defer") || tok_is(before, "errdefer"))):
                  return true
    return false

static bool zig_container_line(const Tok *code, size_t n):
    size_t i = 0
    const Tok *head
    if (n > 0 && (tok_is(&code[0], "pub") || tok_is(&code[0], "export"))):
        i++
    if (i < n && (tok_is(&code[i], "pub") || tok_is(&code[i], "export"))):
        i++
    if (i >= n):
        return false
    head = &code[i]
    if (head->kind == TOK_KEYWORD
          && (tok_is(head, "fn") || tok_is(head, "const") || tok_is(head, "var") || tok_is(head, "test")
              || tok_is(head, "usingnamespace") || tok_is(head, "comptime"))):
                  return false
    return true

static bool zig_has_fn(const Tok *code, size_t n):
    int paren = 0
    size_t i
    for (i = 0; i < n; i++):
        if (tok_is(&code[i], "(")):
            paren++
        else if (tok_is(&code[i], ")") && paren > 0):
            paren--
        else if (paren == 0 && code[i].kind == TOK_KEYWORD && (tok_is(&code[i], "fn") || tok_is(&code[i], "test"))):
            return true
    return false

static bool zig_inline_container(const Tok *code, size_t n):
    size_t i
    for (i = 0; i < n; i++):
        int paren
        size_t j
        if (code[i].kind != TOK_KEYWORD):
            continue
        if (!tok_is(&code[i], "struct") && !tok_is(&code[i], "enum") && !tok_is(&code[i], "union")
                && !tok_is(&code[i], "opaque") && !tok_is(&code[i], "error")):
                    continue
        paren = 0
        for (j = i + 1u; j < n; j++):
            if (tok_is(&code[j], ":")):
                break
            if (tok_is(&code[j], "(")):
                paren++
            else if (tok_is(&code[j], ")") && paren > 0):
                paren--
            else if (tok_is(&code[j], "{") && paren == 0):
                return true
    return false

static bool zig_paren_container(const Tok *code, size_t n, const char *keyword):
    int paren = 0
    size_t i
    for (i = 0; i < n; i++):
        if (tok_is(&code[i], "(")):
            paren++
        else if (tok_is(&code[i], ")") && paren > 0):
            paren--
        else if (paren == 0 && code[i].kind == TOK_KEYWORD && tok_is(&code[i], keyword) && i + 1u < n
                       && tok_is(&code[i + 1u], "(")):
                           return true
    return false

static bool zig_suffix_line(const Tok *code, size_t n):
    if (n == 0):
        return false
    return tok_is(&code[0], "align") || tok_is(&code[0], "addrspace") || tok_is(&code[0], "linksection") || tok_is(&code[0], "callconv")

static bool zig_switch(const Tok *code, size_t n):
    int paren = 0
    size_t i
    for (i = 0; i < n; i++):
        if (tok_is(&code[i], "(")):
            paren++
        else if (tok_is(&code[i], ")") && paren > 0):
            paren--
        else if (paren == 0 && code[i].kind == TOK_KEYWORD && tok_is(&code[i], "switch")):
            return true
    return false

static bool zig_value_semi(const Tok *code, size_t n):
    int paren = 0
    bool saw_eq = false
    bool saw_return = false
    bool saw_decl = false
    bool saw_catch = false
    size_t i
    for (i = 0; i < n; i++):
        if (tok_is(&code[i], "(")):
            paren++
        else if (tok_is(&code[i], ")") && paren > 0):
            paren--
        else if (paren == 0):
            if (tok_is(&code[i], "=")):
                saw_eq = true
            if (tok_is(&code[i], "return")):
                saw_return = true
            if (tok_is(&code[i], "const") || tok_is(&code[i], "var")):
                saw_decl = true
            if (tok_is(&code[i], "catch") || tok_is(&code[i], "orelse")):
                saw_catch = true
    if (saw_return || saw_catch):
        return true
    if (saw_eq && (saw_decl || !saw_return)):
        return true
    return false

static bool kotlin_value_semi(const Tok *code, size_t n):
    int paren = 0
    size_t i
    for (i = 0; i < n; i++):
        if (tok_is(&code[i], "(")):
            paren++
        else if (tok_is(&code[i], ")") && paren > 0):
            paren--
        else if (paren == 0 && (tok_is(&code[i], "=") || tok_is(&code[i], "return"))):
            return true
    return false

/** `Adder anon = new Adder():` closes with `};`. A method `plus():` does not. */
static bool java_anon_value(const Tok *code, size_t n):
    size_t i
    if (n < 2u || !tok_is(&code[n - 1u], ":") || !tok_is(&code[n - 2u], ")")):
        return false
    for (i = 0; i < n; i++):
        if (tok_is(&code[i], "=")):
            return true
    return false

static bool kotlin_annotation_only(const Tok *code, size_t n):
    size_t i = 0
    bool any = false
    while (i < n):
        size_t k
        int depth
        if (!tok_is(&code[i], "@")):
            return false
        any = true
        i++
        while (i < n && (code[i].kind == TOK_IDENT || code[i].kind == TOK_KEYWORD || tok_is(&code[i], ".") || tok_is(&code[i], ":"))):
            i++
        if (i < n && tok_is(&code[i], "(")):
            depth = 0
            for (k = i; k < n; k++):
                if (tok_is(&code[k], "(")):
                    depth++
                else if (tok_is(&code[k], ")")):
                    depth--
                    if (depth == 0):
                        i = k + 1u
                        break
            if (depth != 0):
                return false
    return any

static bool code_has(const Tok *code, size_t n, const char *text):
    size_t i
    for (i = 0; i < n; i++):
        if (tok_is(&code[i], text)):
            return true
    return false

static Classified classify_line(const LogicalLine *line, const LayoutState *state, const char *hang, bool label_colon, const LayoutHooks *hooks):
    Classified out
    size_t n = 0
    size_t i
    Tok *code = code_tokens(line, &n)
    LayoutState local
    bool block_colon = false
    memset(&out, 0, sizeof out)
    state_copy(&local, state)
    for (i = 0; i < n; i++):
        if (tok_is(&code[i], "(")):
            local.paren++
        else if (tok_is(&code[i], ")") && local.paren > 0):
            local.paren--
        else if (tok_is(&code[i], "[")):
            local.bracket++
        else if (tok_is(&code[i], "]") && local.bracket > 0):
            local.bracket--
        else if (tok_is(&code[i], "{")):
            BraceKind kind = hooks->brace_kind(span_of(code, n), (int)i, hang)
            if (i == 0 && local.nbraces > 0 && local.braces[local.nbraces - 1u] == BR_INIT):
                kind = BR_INIT
            state_push_brace(&local, kind, local.paren)
        else if (tok_is(&code[i], "}") && local.nbraces > 0):
            BraceKind kind = local.braces[local.nbraces - 1u]
            local.nbraces--
            if (kind == BR_INIT && (local.nbraces == 0 || local.braces[local.nbraces - 1u] != BR_INIT)):
                out.closed_init = true
        else if (tok_is(&code[i], "?") && hooks->ternary):
            local.ternary++
        else if (tok_is(&code[i], ":")):
            bool is_last = i + 1u == n
            if (local.ternary > 0):
                local.ternary--
            else if (is_last && at_statement_level(local.braces, local.brace_paren, local.nbraces, local.paren, local.bracket)):
                block_colon = true
            else if (is_last && hooks->colon_in_init != NULL && hooks->colon_in_init(span_of(code, n), (int)i) && local.bracket == 0
                    && local.nbraces > 0 && local.braces[local.nbraces - 1u] == BR_INIT):
                        block_colon = true
                        state_push_brace(&local, BR_STMT, local.paren)
                        out.hid_init = true
    out.opens = block_colon && hooks->opens(span_of(code, n), label_colon)
    out.hanging = !out.opens && n > 0 && (HAS(HANGING, code[n - 1u].text, code[n - 1u].len) || local.ternary > 0)
    out.ternary = local.ternary
    out.paren = local.paren
    out.bracket = local.bracket
    out.braces = local.braces
    out.brace_paren = local.brace_paren
    out.nbraces = local.nbraces
    free(code)
    return out

static int effective_paren(int paren, const BraceKind *braces, const int *brace_paren, size_t n):
    size_t i
    for (i = n; i > 0; i--):
        if (braces[i - 1u] == BR_STMT):
            int diff = paren - brace_paren[i - 1u]
            return diff < 0 ? 0 : diff
    return paren

static const char *terminator_of(const LogicalLine *line, bool opened, bool hanging, int paren, int bracket, bool in_enum, bool inside_init, bool closed_init, bool join_string):
    size_t n = 0
    Tok *code
    const char *last
    size_t i
    bool only_braces
    if (opened || hanging || paren != 0 || bracket != 0 || join_string):
        return ""
    code = code_tokens(line, &n)
    if (n == 0):
        free(code)
        return ""
    last = code[n - 1u].text
    if (rt_eq_cstr(last, code[n - 1u].len, ";") || rt_eq_cstr(last, code[n - 1u].len, "{") || rt_eq_cstr(last, code[n - 1u].len, ":")):
        free(code)
        return ""
    if (inside_init || in_enum):
        bool comma = rt_eq_cstr(last, code[n - 1u].len, ",")
        free(code)
        return comma ? "" : ","
    only_braces = true
    for (i = 0; i < n; i++):
        if (!tok_is(&code[i], "}") && !tok_is(&code[i], "{")):
            only_braces = false
    if (tok_is(&code[n - 1u], "}") && only_braces):
        free(code)
        return closed_init ? ";" : ""
    free(code)
    return ";"

static void seg_push(Arena *arena, SegBuf *segs, const char *text, bool inserted):
    if (text == NULL || text[0] == '\0'):
        return
    if (segs->len == segs->cap):
        segs->items = grow_to(segs->items, &segs->cap, segs->len + 1u, sizeof(OutSeg))
    segs->items[segs->len].text = text
    segs->items[segs->len].inserted = inserted
    segs->len++
    (void)arena

static bool ends_space(const char *text):
    size_t n
    if (text == NULL):
        return false
    n = strlen(text)
    return n > 0 && rt_is_space(text[n - 1u])

static bool comment_is(const Tok *tok, const char *text):
    return tok != NULL && tok->kind == TOK_COMMENT && tok->text != NULL && strcmp(tok->text, text) == 0

static bool offside_open_comment(const Tok *tok):
    return comment_is(tok, "{offside:open}") || comment_is(tok, "/*offside:open*/") || comment_is(tok, "/*offside:comma*/")

static bool line_offside_comma(const LogicalLine *line):
    size_t i
    for (i = 0; i < line->ntokens; i++):
        if (comment_is(&line->tokens[i], "/*offside:comma*/")):
            return true
    return false

static bool line_offside_open(const LogicalLine *line):
    size_t i
    for (i = 0; i < line->ntokens; i++):
        if (offside_open_comment(&line->tokens[i])):
            return true
    return false

static SegBuf render_line(Arena *arena, const LogicalLine *line, ColonMode colon, const char *terminator, bool skip_lead):
    SegBuf segs
    size_t last_code = (size_t)-1
    size_t n
    memset(&segs, 0, sizeof segs)
    if (!skip_lead):
        seg_push(arena, &segs, line->lead, false)
    for (n = 0; n < line->ntokens; n++):
        if (line->tokens[n].kind != TOK_COMMENT):
            last_code = n
    for (n = 0; n < line->ntokens; n++):
        const Tok *tok = &line->tokens[n]
        bool colon_here = n == last_code && tok_is(tok, ":")
        const char *gap = n < line->ngaps && line->gaps[n] != NULL ? line->gaps[n] : ""
        if (offside_open_comment(tok)):
            continue
        seg_push(arena, &segs, gap, false)
        if (colon_here && colon == COL_BRACE):
            const char *prev = segs.len > 0 ? segs.items[segs.len - 1u].text : ""
            if (prev[0] != '\0' && !ends_space(prev)):
                seg_push(arena, &segs, " ", true)
            seg_push(arena, &segs, "{", true)
        else if (colon_here && colon == COL_ZLABEL):
            seg_push(arena, &segs, ":", false)
            seg_push(arena, &segs, " {", true)
        else if (colon_here && colon == COL_BEGIN):
            seg_push(arena, &segs, " begin", true)
        else if (colon_here && colon == COL_ARM):
            seg_push(arena, &segs, ":", false)
            seg_push(arena, &segs, " begin", true)
        else if (colon_here && colon == COL_SEMI):
            seg_push(arena, &segs, ";", true)
        else if (colon_here && colon == COL_DROP):
            if (terminator != NULL && terminator[0] != '\0'):
                seg_push(arena, &segs, terminator, true)
        else:
            seg_push(arena, &segs, tok->text, false)
            if (terminator != NULL && terminator[0] != '\0' && n == last_code):
                seg_push(arena, &segs, terminator, true)
    seg_push(arena, &segs, line->trailing, false)
    return segs

static const char *text_of_segs(Arena *arena, const OutSeg *segs, size_t n):
    Buf buf
    size_t i
    char *out
    buf_init(&buf)
    for (i = 0; i < n; i++):
        if (segs[i].text != NULL):
            buf_puts(&buf, segs[i].text)
    out = buf_arena(&buf, arena)
    buf_free(&buf)
    return out

static const char *text_of_line(Arena *arena, const OutLine *line):
    return text_of_segs(arena, line->segs, line->nsegs)

static void push_out_line(Layout *lx, OutSeg *segs, size_t nsegs, int source_line):
    OutLine *line
    if (lx->nout == lx->outcap):
        lx->out = grow_to(lx->out, &lx->outcap, lx->nout + 1u, sizeof(OutLine))
    line = &lx->out[lx->nout++]
    line->segs = segs
    line->nsegs = nsegs
    line->source_line = source_line

static OutSeg *copy_segs(Arena *arena, const OutSeg *segs, size_t n):
    OutSeg *out
    if (n == 0):
        return NULL
    out = arena_alloc(arena, n * sizeof(OutSeg), sizeof(void *))
    memcpy(out, segs, n * sizeof(OutSeg))
    return out

static void explode_into(Layout *lx, const OutSeg *segs, size_t nsegs, int source_line):
    OutSeg *current = NULL
    size_t ncur = 0
    size_t cap = 0
    int line_no = source_line
    size_t s
    Buf run
    bool run_on = false
    bool run_inserted = false
    buf_init(&run)
    for (s = 0; s < nsegs; s++):
        const char *text = segs[s].text == NULL ? "" : segs[s].text
        bool inserted = segs[s].inserted
        size_t len = strlen(text)
        size_t from = 0
        size_t i
        for (i = 0; i <= len; i++):
            if (i == len || text[i] == '\n'):
                if (i > from):
                    if (run_on && run_inserted != inserted):
                        char *joined = buf_arena(&run, lx->arena)
                        if (ncur == cap):
                            current = grow_to(current, &cap, ncur + 1u, sizeof(OutSeg))
                        current[ncur].text = joined
                        current[ncur].inserted = run_inserted
                        ncur++
                        buf_clear(&run)
                        run_on = false
                    buf_append(&run, text + from, i - from)
                    run_on = true
                    run_inserted = inserted
                if (i < len && text[i] == '\n'):
                    if (run_on):
                        char *joined = buf_arena(&run, lx->arena)
                        if (ncur == cap):
                            current = grow_to(current, &cap, ncur + 1u, sizeof(OutSeg))
                        current[ncur].text = joined
                        current[ncur].inserted = run_inserted
                        ncur++
                        buf_clear(&run)
                        run_on = false
                    push_out_line(lx, copy_segs(lx->arena, current, ncur), ncur, line_no)
                    free(current)
                    current = NULL
                    ncur = 0
                    cap = 0
                    line_no++
                from = i + 1u
    if (run_on):
        char *joined = buf_arena(&run, lx->arena)
        if (ncur == cap):
            current = grow_to(current, &cap, ncur + 1u, sizeof(OutSeg))
        current[ncur].text = joined
        current[ncur].inserted = run_inserted
        ncur++
    push_out_line(lx, copy_segs(lx->arena, current, ncur), ncur, line_no)
    free(current)
    buf_free(&run)

static char **split_top_commas(Arena *arena, const char *inner, size_t n, size_t *out_n):
    char **parts = NULL
    size_t np = 0
    size_t cap = 0
    size_t start = 0
    size_t i
    int paren = 0
    int bracket = 0
    char quote = 0
    for (i = 0; i < n; i++):
        char ch = inner[i]
        if (quote != 0):
            if (ch == quote):
                if (quote == '\'' && i + 1u < n && inner[i + 1u] == '\''):
                    i++
                else:
                    quote = 0
            continue
        if (ch == '\'' || ch == '"'):
            quote = ch
        else if (ch == '('):
            paren++
        else if (ch == ')' && paren > 0):
            paren--
        else if (ch == '['):
            bracket++
        else if (ch == ']' && bracket > 0):
            bracket--
        else if (ch == ',' && paren == 0 && bracket == 0):
            if (np == cap):
                parts = grow_to(parts, &cap, np + 1u, sizeof(char *))
            parts[np++] = arena_copy(arena, inner + start, i - start)
            start = i + 1u
    if (np == cap):
        parts = grow_to(parts, &cap, np + 1u, sizeof(char *))
    parts[np++] = arena_copy(arena, inner + start, n - start)
    *out_n = np
    return parts

static const char *wrap_pascal_init(Arena *arena, const char *text):
    const char *open
    const char *close
    const char *indent_end
    size_t indent_n
    size_t np = 0
    size_t i
    size_t kept = 0
    char **parts
    Buf buf
    char *out
    if (text == NULL || strchr(text, ',') == NULL):
        return text
    open = strchr(text, '(')
    close = strrchr(text, ')')
    if (open == NULL || close == NULL || close <= open + 1):
        return text
    parts = split_top_commas(arena, open + 1, (size_t)(close - open - 1), &np)
    for (i = 0; i < np; i++):
        const char *s
        size_t n
        rt_trim(parts[i], strlen(parts[i]), &s, &n)
        if (n == 0):
            parts[i] = NULL
        else:
            parts[i] = arena_copy(arena, s, n)
            kept++
    if (kept < 32u):
        free(parts)
        return text
    indent_end = text
    while (*indent_end == ' ' || *indent_end == '\t'):
        indent_end++
    indent_n = (size_t)(indent_end - text)
    buf_init(&buf)
    {
        const char *head_end = open + 1
        while (head_end > text && rt_is_space(head_end[-1]) && head_end - 1 > open):
            head_end--
        /* trimEnd of head, but keep the '('. */
        {
            const char *head = text
            size_t hn = (size_t)(open + 1 - text)
            while (hn > 0 && rt_is_space(head[hn - 1u]) && hn > (size_t)(open - text) + 1u):
                hn--
            buf_append(&buf, head, hn)
        }
        (void)head_end
    }
    {
        size_t seen = 0
        for (i = 0; i < np; i++):
            if (parts[i] == NULL):
                continue
            seen++
            buf_putc(&buf, '\n')
            buf_append(&buf, text, indent_n)
            buf_puts(&buf, "    ")
            buf_puts(&buf, parts[i])
            if (seen < kept):
                buf_putc(&buf, ',')
    }
    buf_putc(&buf, '\n')
    buf_append(&buf, text, indent_n)
    {
        const char *tail = close
        size_t tn
        while (*tail != '\0' && rt_is_space(*tail) && tail == close):
            tail++
        /* trim() of the tail starting at ')'. */
        rt_trim(close, strlen(close), &tail, &tn)
        buf_append(&buf, tail, tn)
    }
    out = buf_arena(&buf, arena)
    buf_free(&buf)
    free(parts)
    return out

static char **pascal_words(Arena *arena, const Tok *code, size_t n, size_t *out_n):
    char **words = NULL
    size_t nw = 0
    size_t cap = 0
    size_t i
    for (i = 0; i < n; i++):
        if (code[i].kind == TOK_DIRECTIVE || tok_is(&code[i], ":")):
            continue
        if (nw == cap):
            words = grow_to(words, &cap, nw + 1u, sizeof(char *))
        words[nw++] = arena_lower(arena, code[i].text, code[i].len)
    *out_n = nw
    return words

/* A sibling {$else} that is itself begin/asm (or a declaration section) already
   has a shell. A plain statement still needs the routine's begin/end. */
static bool pascal_arm_shell(Arena *arena, const Tok *code, size_t n):
    size_t nw = 0
    char **words = pascal_words(arena, code, n, &nw)
    bool shell = nw > 0 && (strcmp(words[0], "begin") == 0 || strcmp(words[0], "asm") == 0
    || strcmp(words[0], "var") == 0 || strcmp(words[0], "const") == 0
    || strcmp(words[0], "type") == 0 || strcmp(words[0], "label") == 0
    || strcmp(words[0], "resourcestring") == 0)
    free(words)
    return shell

static bool pascal_branch_arms_shelled(Layout *lx, size_t index, int around):
    int depth = around
    bool check = false
    size_t i
    if (around <= 0):
        return false
    for (i = index + 1u; i < lx->nlogical; i++):
        LogicalLine *line = &lx->logical[i]
        LineKind kind = line_kind(line)
        if (kind == LK_BLANK || kind == LK_COMMENT):
            continue
        if (kind == LK_DIRECTIVE):
            CondKind role = cond_kind(lx->arena, join_text(lx->arena, line->tokens, line->ntokens))
            if (role == CK_OPEN):
                depth++
            else if (role == CK_CLOSE):
                depth--
                if (depth < around):
                    return true
            else if (role == CK_MID && depth == around):
                check = true
            continue
        if (check):
            size_t n = 0
            Tok *code = code_tokens(line, &n)
            bool shell = pascal_arm_shell(lx->arena, code, n)
            free(code)
            if (!shell):
                return false
            check = false
    return true

/* `label` / `Fail` is still the declaration. A bare name must not open `begin`. */
static bool pascal_label_name_line(const Tok *code, size_t n):
    bool any = false
    size_t i
    if (n == 0):
        return false
    for (i = 0; i < n; i++):
        if (tok_is(&code[i], ",")):
            continue
        if (code[i].kind == TOK_IDENT || code[i].kind == TOK_NUMBER):
            any = true
            continue
        return false
    return any

static bool pascal_label_continuation(Layout *lx, size_t index, const Tok *code, size_t n):
    int indent
    size_t i
    if (!pascal_label_name_line(code, n)):
        return false
    indent = indent_of(&lx->logical[index])
    i = index
    while (i > 0):
        size_t cn = 0
        Tok *prev
        LineKind kind
        const char *head
        bool names
        i--
        kind = line_kind(&lx->logical[i])
        if (kind == LK_BLANK || kind == LK_COMMENT || kind == LK_DIRECTIVE):
            continue
        if (kind != LK_CODE):
            return false
        prev = code_tokens(&lx->logical[i], &cn)
        head = cn == 0 ? "" : lower_tok(lx->arena, &prev[0])
        names = pascal_label_name_line(prev, cn)
        if (strcmp(head, "label") == 0):
            bool under = indent > indent_of(&lx->logical[i])
            free(prev)
            return under
        free(prev)
        if (!names):
            return false
    return false

static bool words_has(char **words, size_t n, const char *word):
    size_t i
    for (i = 0; i < n; i++):
        if (strcmp(words[i], word) == 0):
            return true
    return false

/* `class helper for` is those two words in order. `for helper.FStep` is a loop. */
static bool words_seq(char **words, size_t n, const char *a, const char *b):
    size_t i
    for (i = 0; i + 1u < n; i++):
        if (strcmp(words[i], a) == 0 && strcmp(words[i + 1u], b) == 0):
            return true
    return false

static ColonMode routine_colon(const Tok *code, size_t n):
    size_t i
    if (n < 2u):
        return COL_SEMI
    for (i = n - 1u; i > 0; i--):
        if (code[i - 1u].kind == TOK_DIRECTIVE):
            continue
        return tok_is(&code[i - 1u], ";") ? COL_DROP : COL_SEMI
    return COL_SEMI

static PascalStyle style_closed(void):
    PascalStyle style
    memset(&style, 0, sizeof style)
    style.colon = COL_KEEP
    style.opener = OP_NONE
    style.closer = CL_END
    style.present = true
    return style

/* `BVal.Operator` is a field. A routine word counts only when it is not a selector. */
static bool bare_word(const Tok *code, size_t n, const char *word):
    size_t i
    for (i = 0; i < n; i++):
        if (code[i].kind == TOK_DIRECTIVE):
            continue
        if (!rt_eq_ci(code[i].text, code[i].len, word)):
            continue
        if (i > 0u && tok_is(&code[i - 1u], ".")):
            continue
        return true
    return false

static PascalStyle pascal_style(Arena *arena, const Tok *code, size_t n):
    PascalStyle style = style_closed()
    size_t nw = 0
    char **words
    const char *prev
    const char *type_word
    size_t type_at
    bool objc
    if (n == 0 || !tok_is(&code[n - 1u], ":")):
        style.open = false
        return style
    words = pascal_words(arena, code, n, &nw)
    prev = nw == 0 ? "" : words[nw - 1u]
    type_at = nw == 0 ? 0 : nw - 1u
    while (type_at > 0 && HAS_C(TYPE_TAIL, words[type_at])):
        type_at--
    type_word = nw == 0 ? "" : words[type_at]
    if (bare_word(code, n, "procedure") || bare_word(code, n, "function") || bare_word(code, n, "constructor")
          || bare_word(code, n, "destructor") || bare_word(code, n, "operator")):
              style.open = true
              style.colon = routine_colon(code, n)
              style.opener = OP_BEGIN
              style.closer = CL_END
              style.delayed = true
              free(words)
              return style
    if (bare_word(code, n, "program") || bare_word(code, n, "library")):
        style.open = true
        style.colon = routine_colon(code, n)
        style.opener = OP_BEGIN
        style.closer = CL_END
        style.delayed = true
        style.dot = true
        free(words)
        return style
    if (strcmp(prev, "repeat") == 0):
        style.open = true
        style.colon = COL_DROP
        style.opener = OP_NONE
        style.closer = CL_UNTIL
        free(words)
        return style
    if (strcmp(prev, "asm") == 0):
        style.open = true
        style.colon = COL_DROP
        style.opener = OP_NONE
        style.closer = CL_END
        style.asm_frame = true
        free(words)
        return style
    if (strcmp(prev, "try") == 0):
        style.open = true
        style.colon = COL_DROP
        style.opener = OP_NONE
        style.closer = CL_END
        style.keep_open = true
        free(words)
        return style
    if (strcmp(prev, "of") == 0 && words_has(words, nw, "case")):
        style.open = true
        style.colon = COL_DROP
        style.opener = OP_NONE
        style.closer = CL_END
        free(words)
        return style
    objc = words_has(words, nw, "objcclass") || words_has(words, nw, "objccategory") || words_has(words, nw, "objcprotocol")
    if (strcmp(type_word, "record") == 0 || strcmp(type_word, "object") == 0 || strcmp(type_word, "dispinterface") == 0
          || strcmp(type_word, "objcclass") == 0 || strcmp(type_word, "objccategory") == 0 || strcmp(type_word, "objcprotocol") == 0
          || words_seq(words, nw, "helper", "for")):
              style.open = true
              style.colon = COL_DROP
              style.opener = OP_NONE
              style.closer = CL_END
              free(words)
              return style
    if (strcmp(prev, "then") != 0 && strcmp(prev, "do") != 0 && strcmp(prev, "else") != 0 && strcmp(prev, "otherwise") != 0
          && (strcmp(type_word, "class") == 0 || strcmp(type_word, "interface") == 0 || strcmp(prev, ")") == 0 || objc)
          && (words_has(words, nw, "class") || words_has(words, nw, "object") || words_has(words, nw, "interface")
              || words_has(words, nw, "dispinterface") || objc)
          && !bare_word(code, n, "procedure") && !bare_word(code, n, "function") && !bare_word(code, n, "constructor")
          && !bare_word(code, n, "destructor") && !bare_word(code, n, "operator")):
              style.open = true
              style.colon = COL_DROP
              style.opener = OP_NONE
              style.closer = CL_END
              free(words)
              return style
    if (nw == 1 && strcmp(words[0], "begin") == 0):
        style.open = true
        style.colon = COL_DROP
        style.opener = OP_NONE
        style.closer = CL_END
        free(words)
        return style
    if (strcmp(prev, "then") == 0 || strcmp(prev, "do") == 0 || strcmp(prev, "else") == 0 || strcmp(prev, "otherwise") == 0):
        style.open = true
        style.colon = COL_BEGIN
        style.opener = OP_BEGIN
        style.closer = CL_END
        free(words)
        return style
    if (nw == 1 && (strcmp(words[0], "except") == 0 || strcmp(words[0], "finally") == 0)):
        style.open = false
        style.colon = COL_DROP
        style.opener = OP_NONE
        style.closer = CL_NONE
        free(words)
        return style
    free(words)
    style.open = false
    return style

/* `begin:` alone. `class of` and `record` share the same closer shape. */
static bool lone_begin(const Tok *code, size_t n):
    size_t i
    int words = 0
    bool begin = false
    for (i = 0; i < n; i++):
        if (code[i].kind == TOK_DIRECTIVE || tok_is(&code[i], ":")):
            continue
        words++
        begin = rt_eq_ci(code[i].text, code[i].len, "begin")
    return words == 1 && begin

/* A unit initialization is a `begin:` nothing encloses and nothing follows.
   A procedure body at column 0 still has a later declaration or `end.`. */
static bool begin_closes_unit(const Layout *lx, size_t index, int indent):
    size_t i
    if (lx->nstack > 0 || lx->has_pending):
        return false
    for (i = index + 1u; i < lx->nlogical; i++):
        if (line_kind(&lx->logical[i]) != LK_CODE):
            continue
        if (indent_of(&lx->logical[i]) <= indent):
            return false
    return true

static bool depth0_text(const Tok *code, size_t n, const char *text):
    int paren = 0
    int bracket = 0
    size_t i
    for (i = 0; i < n; i++):
        if (tok_is(&code[i], "(")):
            paren++
        else if (tok_is(&code[i], ")") && paren > 0):
            paren--
        else if (tok_is(&code[i], "[")):
            bracket++
        else if (tok_is(&code[i], "]") && bracket > 0):
            bracket--
        else if (paren == 0 && bracket == 0 && tok_is(&code[i], text)):
            return true
    return false

static bool angles_balance(const Tok *code, size_t n):
    int depth = 0
    size_t i
    for (i = 0; i < n; i++):
        if (tok_is(&code[i], "<")):
            depth++
        else if (tok_is(&code[i], ">")):
            if (depth == 0):
                return false
            depth--
    return depth == 0

static bool pascal_declaration(Arena *arena, const Tok *code, size_t n):
    size_t nw = 0
    char **words = pascal_words(arena, code, n, &nw)
    const char *head = nw == 0 ? "" : words[0]
    bool result
    int paren = 0
    int bracket = 0
    size_t i
    if (HAS_C(DECL_HEAD, head) || HAS_C(ROUTINE_HEAD, head)):
        free(words)
        return true
    if (nw == 1 && HAS_C(MODIFIER, head)):
        free(words)
        return true
    if (strcmp(head, "class") == 0 && nw > 1 && HAS_C(CLASS_MEMBER, words[1])):
        free(words)
        return true
    if (depth0_text(code, n, ":=")):
        free(words)
        return false
    for (i = 0; i < n; i++):
        if (tok_is(&code[i], "(")):
            paren++
        else if (tok_is(&code[i], ")") && paren > 0):
            paren--
        else if (tok_is(&code[i], "[")):
            bracket++
        else if (tok_is(&code[i], "]") && bracket > 0):
            bracket--
        else if (paren == 0 && bracket == 0 && tok_is(&code[i], ":") && i + 1u < n && strcmp(head, "on") != 0):
            free(words)
            return true
    if (HAS_C(NOT_DECL_HEAD, head)):
        free(words)
        return false
    result = depth0_text(code, n, "=")
    free(words)
    return result

static const Tok *plain_last(const Tok *code, size_t n):
    size_t i = n
    while (i > 0):
        i--
        if (code[i].kind != TOK_DIRECTIVE):
            return &code[i]
    return NULL

static const Tok *plain_first(const Tok *code, size_t n):
    size_t i
    for (i = 0; i < n; i++):
        if (code[i].kind != TOK_DIRECTIVE):
            return &code[i]
    return NULL

static bool ends_comma(const Tok *code, size_t n):
    const Tok *last = plain_last(code, n)
    return last != NULL && tok_is(last, ",")

static bool starts_uses_tail(Arena *arena, const Tok *code, size_t n):
    const Tok *first = plain_first(code, n)
    const char *t
    if (first == NULL):
        return false
    t = lower_tok(arena, first)
    return strcmp(t, ",") == 0 || strcmp(t, "in") == 0

/* A uses-list line: names, commas, `in 'file'`. A call or assignment is a statement. */
static bool pascal_uses_item(Arena *arena, const Tok *code, size_t n):
    size_t nw = 0
    char **words = pascal_words(arena, code, n, &nw)
    const char *head = nw == 0 ? "" : words[0]
    size_t i
    bool any = false
    if (nw == 0):
        free(words)
        return false
    if (HAS_C(USES_CLAUSE, head)):
        bool bare = nw == 1
        free(words)
        return bare
    if (HAS_C(USES_STOP, head)):
        free(words)
        return false
    free(words)
    for (i = 0; i < n; i++):
        const char *t
        if (code[i].kind == TOK_DIRECTIVE):
            continue
        any = true
        t = lower_tok(arena, &code[i])
        if (strcmp(t, ",") == 0 || strcmp(t, ".") == 0 || strcmp(t, "in") == 0):
            continue
        if (code[i].kind == TOK_IDENT || code[i].kind == TOK_STRING || code[i].kind == TOK_NUMBER || code[i].kind == TOK_CHAR):
            continue
        return false
    return any

/* The current line is still the uses clause opened by a bare `uses`. */
static bool pascal_uses_open(Layout *lx, size_t index):
    size_t hn = 0
    Tok *here
    bool tail
    size_t i
    if (index >= lx->nlogical):
        return false
    here = code_tokens(&lx->logical[index], &hn)
    if (!pascal_uses_item(lx->arena, here, hn)):
        free(here)
        return false
    tail = starts_uses_tail(lx->arena, here, hn)
    free(here)
    i = index
    while (i > 0):
        size_t cn = 0
        Tok *prev
        size_t nw = 0
        char **words
        const char *head
        bool comma
        LineKind kind
        i--
        kind = line_kind(&lx->logical[i])
        if (kind == LK_BLANK || kind == LK_COMMENT || kind == LK_DIRECTIVE):
            continue
        if (kind != LK_CODE):
            return false
        prev = code_tokens(&lx->logical[i], &cn)
        words = pascal_words(lx->arena, prev, cn, &nw)
        head = nw == 0 ? "" : words[0]
        comma = ends_comma(prev, cn)
        if (HAS_C(USES_CLAUSE, head) && (nw == 1 || comma || tail)):
            free(words)
            free(prev)
            return true
        if (!pascal_uses_item(lx->arena, prev, cn)):
            free(words)
            free(prev)
            return false
        free(words)
        free(prev)
        if (comma || tail):
            continue
        return false
    return false

/* A uses item that still has units after it. The semicolon belongs on the last item. */
static bool pascal_uses_holds_comma(Layout *lx, size_t index, const Tok *code, size_t n):
    size_t nw = 0
    char **words
    const char *head
    if (!ends_comma(code, n)):
        return false
    words = pascal_words(lx->arena, code, n, &nw)
    head = nw == 0 ? "" : words[0]
    if (HAS_C(USES_CLAUSE, head)):
        free(words)
        return true
    free(words)
    return pascal_uses_open(lx, index)

static const char *pascal_end_modifier(Arena *arena, const LogicalLine *line):
    size_t n = 0
    Tok *code = code_tokens(line, &n)
    const char *word
    const char *out = NULL
    if (n == 0):
        free(code)
        return NULL
    word = arena_lower(arena, code[0].text, code[0].len)
    if (!HAS_C(END_MOD, word)):
        free(code)
        return NULL
    if (n == 1):
        free(code)
        return word
    if (n == 2 && (code[1].kind == TOK_STRING || code[1].kind == TOK_CHAR)):
        out = arena_printf(arena, "%s %s", word, code[1].text)
    free(code)
    return out

static bool pascal_try_section(Arena *arena, const LogicalLine *line):
    size_t n = 0
    size_t i
    size_t words = 0
    const char *only = NULL
    Tok *code = code_tokens(line, &n)
    for (i = 0; i < n; i++):
        if (tok_is(&code[i], ":")):
            continue
        words++
        only = arena_lower(arena, code[i].text, code[i].len)
    free(code)
    return words == 1 && only != NULL && (strcmp(only, "except") == 0 || strcmp(only, "finally") == 0)

/* Forward layout: spaced source to host tokens the compiler already accepts. */
typedef struct Group:
    Arena *arena
    LogicalLine *lines
    size_t n
    size_t cap
    int line_no
    bool has
    LogicalLine current
Group

static void group_push(Group *group, LogicalLine line):
    if (group->n == group->cap):
        group->lines = grow_to(group->lines, &group->cap, group->n + 1u, sizeof(LogicalLine))
    group->lines[group->n++] = line

static void group_flush(Group *group):
    if (group->has):
        group_push(group, group->current)
    group->has = false

static void apply_gap(Group *group, const char *gap, size_t glen, const Tok *tok):
    size_t parts = 1
    size_t i
    size_t start
    size_t part_i
    for (i = 0; i < glen; i++):
        if (gap[i] == '\n'):
            parts++
    if (parts == 1u):
        const char *piece = arena_copy(group->arena, gap, glen)
        if (tok != NULL):
            if (!group->has):
                group->current = blank_line(group->arena, group->line_no, arena_cstr(group->arena, ""))
                group->has = true
            if (group->current.ntokens == 0):
                group->current.lead = arena_join(group->arena, group->current.lead, strlen(group->current.lead), piece, glen)
                line_add_tok(group->arena, &group->current, *tok, arena_cstr(group->arena, ""))
            else:
                line_add_tok(group->arena, &group->current, *tok, piece)
        else if (group->has):
            group->current.trailing = arena_join(group->arena, group->current.trailing, strlen(group->current.trailing), piece, glen)
        else if (glen > 0):
            group->current = blank_line(group->arena, group->line_no, piece)
            group->has = true
        return
    start = 0
    part_i = 0
    for (i = 0; i <= glen; i++):
        if (i < glen && gap[i] != '\n'):
            continue
        {
            const char *piece = arena_copy(group->arena, gap + start, i - start)
            size_t plen = i - start
            if (part_i == 0):
                if (group->has):
                    group->current.trailing = arena_join(group->arena, group->current.trailing, strlen(group->current.trailing), piece, plen)
                    group_flush(group)
                else:
                    group_push(group, blank_line(group->arena, group->line_no, piece))
            else if (part_i + 1u < parts):
                group->line_no++
                group_push(group, blank_line(group->arena, group->line_no, piece))
            else:
                group->line_no++
                if (tok != NULL):
                    group->current = blank_line(group->arena, group->line_no, piece)
                    line_add_tok(group->arena, &group->current, *tok, arena_cstr(group->arena, ""))
                    group->has = true
                else if (plen > 0):
                    group->current = blank_line(group->arena, group->line_no, piece)
                    group->has = true
                else:
                    group->has = false
            part_i++
            start = i + 1u
        }

static LogicalLine *group_lines(Arena *arena, const char *source, size_t nsrc, const Tok *tokens, size_t nt, size_t *out_n):
    Group group
    size_t pos = 0
    size_t i
    memset(&group, 0, sizeof group)
    group.arena = arena
    group.line_no = 1
    for (i = 0; i < nt; i++):
        size_t from = pos
        size_t to = tokens[i].start
        if (to < from):
            to = from
        if (to > nsrc):
            to = nsrc
        apply_gap(&group, source + from, to - from, &tokens[i])
        /* Newlines inside a comment, string, or directive are not in the gap. */
        {
            size_t begin = tokens[i].start
            size_t tend = tokens[i].end
            size_t k
            if (begin > nsrc):
                begin = nsrc
            if (tend > nsrc):
                tend = nsrc
            for (k = begin; k < tend; k++):
                if (source[k] == '\n'):
                    group.line_no++
        }
        pos = tokens[i].end
        if (pos > nsrc):
            pos = nsrc
    apply_gap(&group, source + pos, nsrc > pos ? nsrc - pos : 0, NULL)
    group_flush(&group)
    *out_n = group.n
    return group.lines

static void hold(Layout *lx, LogicalLine line):
    if (lx->nheld == lx->heldcap):
        lx->held = grow_to(lx->held, &lx->heldcap, lx->nheld + 1u, sizeof(LogicalLine))
    lx->held[lx->nheld++] = line

static bool in_dead(const Layout *lx):
    size_t i
    for (i = 0; i < lx->ndead; i++):
        if (lx->dead_flag[i]):
            return true
    return false

static void push_dead(Layout *lx, bool if0, bool dead):
    if (lx->ndead == lx->deadcap):
        size_t cap = lx->deadcap
        lx->dead_if0 = grow_to(lx->dead_if0, &cap, lx->ndead + 1u, sizeof(bool))
        cap = lx->deadcap
        lx->dead_flag = grow_to(lx->dead_flag, &cap, lx->ndead + 1u, sizeof(bool))
        lx->deadcap = cap
    lx->dead_if0[lx->ndead] = if0
    lx->dead_flag[lx->ndead] = dead
    lx->ndead++

static void push_pp(Layout *lx, int base):
    if (lx->npp == lx->ppcap):
        lx->pp_brace = grow_to(lx->pp_brace, &lx->ppcap, lx->npp + 1u, sizeof(int))
    lx->pp_brace[lx->npp++] = base

static void push_stack(Layout *lx, Frame frame):
    if (lx->nstack == lx->stackcap):
        lx->stack = grow_to(lx->stack, &lx->stackcap, lx->nstack + 1u, sizeof(Frame))
    lx->stack[lx->nstack++] = frame

static int col_of(const LogicalLine *line):
    return line->ntokens == 0 ? 1 : line->tokens[0].col

static void emit_logical(Layout *lx, const LogicalLine *line, const char *terminator):
    SegBuf segs = render_line(lx->arena, line, COL_KEEP, terminator, false)
    explode_into(lx, segs.items, segs.len, line->no)
    free(segs.items)

/* A code line can close an ifdef opened on the previous line (`{$IFDEF} X` / `Name , {$ENDIF} Y`).
   That close has to count, or a later endif that wraps the whole statement is kept before `end`. */
static void note_inline_cond(Layout *lx, const LogicalLine *line):
    Frame *top
    size_t i
    if (!lx->profile->hooks->layout.begin_end || line_kind(line) != LK_CODE || lx->nstack == 0):
        return
    top = &lx->stack[lx->nstack - 1u]
    if (indent_of(line) < top->body_indent):
        return
    for (i = 0; i < line->ntokens; i++):
        CondKind role
        if (line->tokens[i].kind != TOK_DIRECTIVE):
            continue
        role = cond_kind(lx->arena, line->tokens[i].text)
        /* `{$IFDEF}` on its own line is already counted. An `{$ENDIF}` at the end of
               the next declaration closes it. An inline `{$IFDEF}` belongs to the
               declaration it sits on, so it must not also raise the routine's depth. */
        if (top->delayed_begin && !top->body_started && role == CK_CLOSE && top->cond_depth > 0):
            top->cond_depth--
        if (role == CK_OPEN):
            top->body_cond++
        else if (role == CK_CLOSE && top->body_cond > 0):
            top->body_cond--

static void flush_held(Layout *lx):
    size_t i
    for (i = 0; i < lx->nheld; i++):
        LogicalLine *line = &lx->held[i]
        emit_logical(lx, line, "")
        if (line_kind(line) == LK_DIRECTIVE):
            char *text = join_text(lx->arena, line->tokens, line->ntokens)
            CondKind role = cond_kind(lx->arena, text)
            if (lx->nstack > 0):
                Frame *top = &lx->stack[lx->nstack - 1u]
                if (top->delayed_begin && !top->body_started):
                    if (role == CK_OPEN):
                        top->cond_depth++
                    else if (role == CK_CLOSE && top->cond_depth > 0):
                        top->cond_depth--
                if (lx->profile->hooks->layout.begin_end && indent_of(line) >= top->body_indent):
                    if (role == CK_OPEN):
                        top->body_cond++
                    else if (role == CK_CLOSE && top->body_cond > 0):
                        top->body_cond--
    lx->nheld = 0

static void flush_closing(Layout *lx, Frame *frame):
    size_t i
    int closed = 0
    int prior = frame->body_cond
    for (i = 0; i < lx->nheld; i++):
        if (line_kind(&lx->held[i]) != LK_DIRECTIVE || indent_of(&lx->held[i]) < frame->body_indent):
            continue
        if (cond_kind(lx->arena, join_text(lx->arena, lx->held[i].tokens, lx->held[i].ntokens)) == CK_CLOSE):
            closed++
    flush_held(lx)
    frame->body_cond = prior - closed
    if (frame->body_cond < 0):
        frame->body_cond = 0

static void close_frame(Layout *lx, Frame *frame, int source_line, const char *tail, bool open_decl, bool with_semi):
    size_t pad_n = frame->header_indent > 0 ? (size_t)(frame->header_indent - 1) : 0
    const char *pad = arena_repeat(lx->arena, ' ', pad_n)
    const char *brace
    OutSeg seg
    if (frame->closer == CL_UNTIL || frame->closer == CL_NONE || frame->skip_shell):
        frame->body_started = true
        return
    if (frame->delayed_begin && !frame->body_started && frame->opener == OP_BEGIN):
        seg.text = arena_printf(lx->arena, "%sbegin", pad)
        seg.inserted = true
        explode_into(lx, &seg, 1, source_line)
        frame->body_started = true
    if (frame->closer == CL_END):
        if (frame->dot):
            brace = "end."
        else if (tail != NULL):
            brace = arena_printf(lx->arena, "end %s;", tail)
        else if (with_semi):
            brace = "end;"
        else:
            brace = "end"
    else if (tail != NULL):
        brace = open_decl ? arena_printf(lx->arena, "} %s", tail) : arena_printf(lx->arena, "} %s;", tail)
    else:
        brace = frame->comma_child ? "}," : (frame->semi_on_close || frame->value_semi) ? "};" : "}"
    seg.text = arena_printf(lx->arena, "%s%s", pad, brace)
    seg.inserted = true
    explode_into(lx, &seg, 1, source_line)
    if (strcmp(frame->name, "do") == 0):
        lx->expect_while = true

static bool statement_name(const char *name):
    return set_has_ci(STMT_NAMES, sizeof STMT_NAMES / sizeof STMT_NAMES[0], name)

static LogicalLine *take_trailing_closes(Layout *lx, int min_col, size_t *out_n):
    LogicalLine *prelim = NULL
    size_t n = 0
    size_t cap = 0
    int last_close = -1
    size_t i
    for (i = 0; i < lx->nheld; i++):
        LineKind kind = line_kind(&lx->held[i])
        int col
        if (kind == LK_BLANK):
            if (n == cap):
                prelim = grow_to(prelim, &cap, n + 1u, sizeof(LogicalLine))
            prelim[n++] = lx->held[i]
            continue
        col = col_of(&lx->held[i])
        if (col < min_col):
            break
        if (kind == LK_COMMENT):
            if (n == cap):
                prelim = grow_to(prelim, &cap, n + 1u, sizeof(LogicalLine))
            prelim[n++] = lx->held[i]
            continue
        if (kind == LK_DIRECTIVE && cond_kind(lx->arena, join_text(lx->arena, lx->held[i].tokens, lx->held[i].ntokens)) == CK_CLOSE):
            if (n == cap):
                prelim = grow_to(prelim, &cap, n + 1u, sizeof(LogicalLine))
            prelim[n++] = lx->held[i]
            last_close = (int)n - 1
            continue
        break
    if (last_close < 0):
        free(prelim)
        *out_n = 0
        return NULL
    n = (size_t)last_close + 1u
    memmove(lx->held, lx->held + n, (lx->nheld - n) * sizeof(LogicalLine))
    lx->nheld -= n
    *out_n = n
    return prelim

static void unshift_held(Layout *lx, const LogicalLine *lines, size_t n):
    size_t i
    if (n == 0):
        return
    while (lx->nheld + n > lx->heldcap):
        lx->held = grow_to(lx->held, &lx->heldcap, lx->nheld + n, sizeof(LogicalLine))
    memmove(lx->held + n, lx->held, lx->nheld * sizeof(LogicalLine))
    for (i = 0; i < n; i++):
        lx->held[i] = lines[i]
    lx->nheld += n

static void note_cond(int *depth, CondKind role):
    if (role == CK_OPEN):
        (*depth)++
    else if (role == CK_CLOSE && *depth > 0):
        (*depth)--

static int cond_depth_before(const Layout *lx, int line_no):
    int depth = 0
    size_t i
    for (i = 0; i < lx->nlogical; i++):
        LogicalLine *line = &lx->logical[i]
        if (line->no >= line_no):
            break
        if (line_kind(line) != LK_DIRECTIVE):
            continue
        note_cond(&depth, cond_kind(lx->arena, join_text(lx->arena, line->tokens, line->ntokens)))
    return depth

/* Depth of conditionals already open at the routine that contains this statement.
   The frame has been popped, so the stack is its parents. */
static int routine_cond_floor(const Layout *lx):
    size_t i
    if (lx->nstack == 0):
        return 0
    for (i = lx->nstack; i-- > 0;):
        if (!statement_name(lx->stack[i].name)):
            return cond_depth_before(lx, lx->stack[i].line)
    return 0

/* A trailing {$ENDIF} that closes a conditional opened before the enclosing
   routine must not take the statement's semicolon. That semicolon would survive
   at implementation level when the routine is compiled out. An {$ENDIF} opened
   inside the routine (an else arm, a wrapped statement) still owns the semicolon. */
static bool trailing_endif_is_outer(const Layout *lx, const Frame *frame, const LogicalLine *closes, size_t nclose, size_t keep):
    int floor
    int depth
    size_t i
    int first
    bool outer = false
    (void)frame
    if (nclose <= keep || closes == NULL):
        return false
    first = closes[keep].no
    floor = routine_cond_floor(lx)
    depth = cond_depth_before(lx, first)
    for (i = keep; i < nclose; i++):
        if (line_kind(&closes[i]) != LK_DIRECTIVE):
            continue
        if (cond_kind(lx->arena, join_text(lx->arena, closes[i].tokens, closes[i].ntokens)) != CK_CLOSE):
            continue
        if (depth <= floor):
            outer = true
        if (depth > 0):
            depth--
    return outer

/* An {$ENDIF} emitted past this statement's bodyCond closes a conditional a
   parent counted. The frame is already off the stack. Leave the count and the
   parent keeps the next {$ENDIF} in front of its end. */
static void note_ancestor_body_cond(Layout *lx, const LogicalLine *lines, size_t from, size_t to):
    size_t i
    if (lines == NULL):
        return
    for (i = from; i < to; i++):
        int col
        size_t s
        if (line_kind(&lines[i]) != LK_DIRECTIVE):
            continue
        if (cond_kind(lx->arena, join_text(lx->arena, lines[i].tokens, lines[i].ntokens)) != CK_CLOSE):
            continue
        col = col_of(&lines[i])
        for (s = lx->nstack; s > 0; s--):
            Frame *ancestor = &lx->stack[s - 1u]
            if (col < ancestor->body_indent || ancestor->body_cond <= 0):
                continue
            ancestor->body_cond--
            break

static void close_statement(Layout *lx, Frame *frame, int source_line, bool attaches):
    bool statement
    bool in_case
    bool can_move
    size_t nclose = 0
    LogicalLine *closes
    size_t keep = 0
    size_t i
    if (attaches && frame->value_semi):
        frame->value_semi = false
        lx->carry_value_semi = true
    statement = statement_name(frame->name)
    in_case = lx->nstack > 0 && strcmp(lx->stack[lx->nstack - 1u].name, "case") == 0
    /* A {$ENDIF} opened in this body has to precede `end`, or an undefined
         {$IFDEF} skips the end and the next case label falls outside the case.
         An {$ENDIF} that wraps a case-else stays after `end` and must not grow a
         semicolon: {$ENDIF}; is an empty arm when that else is compiled out. */
    can_move = statement && lx->profile->hooks->layout.begin_end && frame->closer == CL_END && !frame->dot && !frame->skip_shell
    closes = can_move ? take_trailing_closes(lx, frame->header_indent, &nclose) : NULL
    if (nclose > 0 && frame->body_cond > 0):
        int remaining = frame->body_cond
        for (i = 0; i < nclose; i++):
            if (line_kind(&closes[i]) == LK_DIRECTIVE
                      && cond_kind(lx->arena, join_text(lx->arena, closes[i].tokens, closes[i].ntokens)) == CK_CLOSE):
                          remaining--
                          keep = i + 1u
                          if (remaining == 0):
                              break
        if (remaining > 0):
            keep = nclose
    for (i = 0; i < keep; i++):
        emit_logical(lx, &closes[i], "")
    if (attaches):
        unshift_held(lx, closes + keep, nclose - keep)
        close_frame(lx, frame, source_line, NULL, false, true)
        free(closes)
        return
    note_ancestor_body_cond(lx, closes, keep, nclose)
    {
        bool outer = trailing_endif_is_outer(lx, frame, closes, nclose, keep)
        close_frame(lx, frame, source_line, NULL, false, nclose == keep || outer)
        if (nclose == keep):
            free(closes)
            return
        for (i = keep; i < nclose; i++):
            emit_logical(lx, &closes[i], "")
        if (outer):
            free(closes)
            return
    }
    if (!in_case && lx->nout > 0):
        OutLine *last = &lx->out[lx->nout - 1u]
        OutSeg *next = arena_alloc(lx->arena, (last->nsegs + 1u) * sizeof(OutSeg), sizeof(void *))
        if (last->nsegs > 0):
            memcpy(next, last->segs, last->nsegs * sizeof(OutSeg))
        next[last->nsegs].text = ";"
        next[last->nsegs].inserted = true
        last->segs = next
        last->nsegs++
    free(closes)

static void partition_held(Layout *lx, int limit, bool strict_gt, LogicalLine **inner, size_t *ni, LogicalLine **outer, size_t *no):
    size_t i
    *inner = NULL
    *outer = NULL
    *ni = 0
    *no = 0
    *inner = rt_malloc_array(lx->nheld + 1u, sizeof(LogicalLine))
    *outer = rt_malloc_array(lx->nheld + 1u, sizeof(LogicalLine))
    *ni = 0
    *no = 0
    for (i = 0; i < lx->nheld; i++):
        int col = col_of(&lx->held[i])
        bool inside = strict_gt ? col > limit : col >= limit
        if (inside):
            (*inner)[(*ni)++] = lx->held[i]
        else:
            (*outer)[(*no)++] = lx->held[i]
    lx->nheld = 0

static void held_set(Layout *lx, const LogicalLine *lines, size_t n):
    size_t i
    lx->nheld = 0
    for (i = 0; i < n; i++):
        hold(lx, lines[i])

static void close_empty_pending(Layout *lx, Frame *frame, int source_line, const char *tail, bool attaches):
    LogicalLine *inner = NULL
    LogicalLine *outer = NULL
    size_t ni = 0
    size_t no = 0
    size_t i
    partition_held(lx, frame->header_indent, true, &inner, &ni, &outer, &no)
    if (ni > 0 && frame->delayed_begin && !frame->body_started && frame->opener == OP_BEGIN):
        OutSeg seg
        size_t pad_n = frame->header_indent > 0 ? (size_t)(frame->header_indent - 1) : 0
        seg.text = arena_printf(lx->arena, "%sbegin", arena_repeat(lx->arena, ' ', pad_n))
        seg.inserted = true
        explode_into(lx, &seg, 1, frame->line)
        frame->body_started = true
    held_set(lx, inner, ni)
    flush_closing(lx, frame)
    for (i = 0; i < no; i++):
        hold(lx, outer[i])
    if (tail != NULL):
        close_frame(lx, frame, source_line, tail, false, true)
    else:
        close_statement(lx, frame, source_line, attaches)
    note_push(&lx->notes, frame->line, arena_printf(lx->arena, "%s has no indented body.", frame->name))
    free(inner)
    free(outer)

static size_t next_code_at(const Layout *lx, size_t from):
    size_t i
    for (i = from + 1u; i < lx->nlogical; i++):
        if (line_kind(&lx->logical[i]) == LK_CODE):
            return i
    return (size_t)-1

static size_t prev_code_at(const Layout *lx, size_t from):
    size_t i = from
    while (i > 0):
        i--
        if (line_kind(&lx->logical[i]) == LK_CODE):
            return i
    return (size_t)-1

static bool is_label_colon(Layout *lx, size_t index, const LogicalLine *line):
    size_t n = 0
    Tok *toks = code_tokens(line, &n)
    size_t prev_i
    bool yes = false
    if (!(n == 1 && tok_is(&toks[0], ":"))):
        free(toks)
        return false
    free(toks)
    prev_i = prev_code_at(lx, index)
    if (prev_i == (size_t)-1):
        return false
    toks = code_tokens(&lx->logical[prev_i], &n)
    if (n == 1 && toks[0].kind == TOK_IDENT):
        yes = true
    else if (n > 0 && (tok_is(&toks[0], "case") || tok_is(&toks[0], "default"))):
        yes = true
    free(toks)
    return yes

static bool unbalanced_line(const LogicalLine *line):
    size_t n = 0
    Tok *code = code_tokens(line, &n)
    int paren = 0
    int bracket = 0
    size_t i
    for (i = 0; i < n; i++):
        if (tok_is(&code[i], "(")):
            paren++
        else if (tok_is(&code[i], ")") && paren > 0):
            paren--
        else if (tok_is(&code[i], "[")):
            bracket++
        else if (tok_is(&code[i], "]") && bracket > 0):
            bracket--
    free(code)
    return paren > 0 || bracket > 0

static Tok *pascal_cue_tokens(Layout *lx, size_t index, const LogicalLine *line, int entering_paren, size_t *out_n):
    size_t own_n = 0
    Tok *own = code_tokens(line, &own_n)
    bool needs_prev
    const char *last_own
    Tok **chunks = NULL
    size_t *lens = NULL
    size_t nchunks = 0
    size_t cap = 0
    size_t i
    size_t total
    Tok *out
    size_t at
    if (own_n == 0):
        *out_n = 0
        return own
    needs_prev = entering_paren > 0 || (own_n == 1 && tok_is(&own[0], ":"))
    last_own = own[own_n - 1u].text
    if (!needs_prev || (entering_paren > 0 && (rt_eq_cstr(last_own, own[own_n - 1u].len, ",") || rt_eq_cstr(last_own, own[own_n - 1u].len, ";")))):
        *out_n = own_n
        return own
    for (i = index; i > 0; i--):
        size_t n = 0
        Tok *toks
        size_t nw = 0
        char **words
        bool cue
        const char *last
        if (line_kind(&lx->logical[i - 1u]) != LK_CODE):
            continue
        toks = code_tokens(&lx->logical[i - 1u], &n)
        if (nchunks == cap):
            chunks = grow_to(chunks, &cap, nchunks + 1u, sizeof(Tok *))
            cap = nchunks
            lens = grow_to(lens, &cap, nchunks + 1u, sizeof(size_t))
        chunks[nchunks] = toks
        lens[nchunks] = n
        nchunks++
        words = pascal_words(lx->arena, toks, n, &nw)
        cue = false
        {
            size_t w
            for (w = 0; w < nw; w++):
                if (HAS_C(CUE_WORDS, words[w])):
                    cue = true
        }
        free(words)
        last = n == 0 ? "" : toks[n - 1u].text
        if (cue || (!unbalanced_line(&lx->logical[i - 1u]) && !rt_eq_cstr(last, n == 0 ? 0 : toks[n - 1u].len, "(") && !rt_eq_cstr(last, n == 0 ? 0 : toks[n - 1u].len, ","))):
            break
    total = own_n
    for (i = 0; i < nchunks; i++):
        total += lens[i]
    out = rt_malloc_array(total + 1u, sizeof(Tok))
    at = 0
    for (i = nchunks; i > 0; i--):
        memcpy(out + at, chunks[i - 1u], lens[i - 1u] * sizeof(Tok))
        at += lens[i - 1u]
        free(chunks[i - 1u])
    memcpy(out + at, own, own_n * sizeof(Tok))
    free(own)
    free(chunks)
    free(lens)
    *out_n = total
    return out

static int statement_start_indent(Layout *lx, size_t index, const LogicalLine *line):
    int indent = indent_of(line)
    int paren = 0
    int bracket = 0
    size_t n = 0
    Tok *toks = code_tokens(line, &n)
    size_t i
    size_t t
    for (t = 0; t < n; t++):
        if (tok_is(&toks[t], "(")):
            paren++
        else if (tok_is(&toks[t], ")")):
            paren--
        else if (tok_is(&toks[t], "[")):
            bracket++
        else if (tok_is(&toks[t], "]")):
            bracket--
    free(toks)
    if (paren < 0 || bracket < 0):
        for (i = index; i > 0 && (paren < 0 || bracket < 0); i--):
            if (line_kind(&lx->logical[i - 1u]) != LK_CODE):
                continue
            if (indent_of(&lx->logical[i - 1u]) < indent):
                indent = indent_of(&lx->logical[i - 1u])
            toks = code_tokens(&lx->logical[i - 1u], &n)
            for (t = 0; t < n; t++):
                if (tok_is(&toks[t], "(")):
                    paren++
                else if (tok_is(&toks[t], ")")):
                    paren--
                else if (tok_is(&toks[t], "[")):
                    bracket++
                else if (tok_is(&toks[t], "]")):
                    bracket--
            free(toks)
        return indent
    for (i = index; i > 0; i--):
        const char *last
        bool continues
        if (line_kind(&lx->logical[i - 1u]) != LK_CODE):
            continue
        toks = code_tokens(&lx->logical[i - 1u], &n)
        last = n == 0 ? "" : toks[n - 1u].text
        if (n > 0 && tok_is(&toks[n - 1u], "(")):
            if (indent_of(&lx->logical[i - 1u]) < indent):
                indent = indent_of(&lx->logical[i - 1u])
            free(toks)
            break
        continues = (n > 0 && (tok_is(&toks[n - 1u], ",") || tok_is(&toks[n - 1u], "\\"))) || is_type_prefix(toks, n)
        || (n > 0 && !tok_is(&toks[n - 1u], ":") && HAS(HANGING, toks[n - 1u].text, toks[n - 1u].len))
        || unbalanced_line(&lx->logical[i - 1u])
        free(toks)
        (void)last
        if (!continues):
            break
        if (indent_of(&lx->logical[i - 1u]) < indent):
            indent = indent_of(&lx->logical[i - 1u])
    return indent

/* `if ... then Halt(1)` is finished. A directive after it is the next statement. */
static bool pascal_cue_has_statement(const Tok *code, size_t code_n):
    int paren = 0
    int bracket = 0
    size_t i
    for (i = 0; i < code_n; i++):
        const Tok *tok = &code[i]
        if (tok_is(tok, "(")):
            paren++
        else if (tok_is(tok, ")") && paren > 0):
            paren--
        else if (tok_is(tok, "[")):
            bracket++
        else if (tok_is(tok, "]") && bracket > 0):
            bracket--
        else if (paren == 0 && bracket == 0 && tok->text != NULL
                       && (rt_eq_ci(tok->text, tok->len, "then") || rt_eq_ci(tok->text, tok->len, "do"))
                       && i + 1u < code_n):
                           return true
    return false

static bool directive_before_next(const Layout *lx, size_t index, size_t until):
    size_t i
    if (until == (size_t)-1):
        return false
    for (i = index + 1u; i < lx->nlogical; i++):
        LineKind kind
        if (i == until):
            return false
        kind = line_kind(&lx->logical[i])
        if (kind == LK_DIRECTIVE):
            return true
        if (kind == LK_CODE):
            return false
    return false

static const char *const EXPR_CONT[] = {
  "(", "[", ".", "^", "+", "-", "*", "/",
  "=", "<", ">", "<>", "<=", ">=", "><", ":=",
  "div", "mod", "and", "or", "xor", "shl", "shr", "in", "as", "is",
}

static bool expr_continues_tok(Arena *arena, const Tok *tok):
    if (tok == NULL || tok->kind == TOK_DIRECTIVE || tok->kind == TOK_COMMENT):
        return false
    return set_has_ci(EXPR_CONT, sizeof EXPR_CONT / sizeof EXPR_CONT[0], lower_tok(arena, tok))

static const Tok *first_value_tok(const Tok *tokens, size_t n):
    size_t i
    for (i = 0; i < n; i++):
        if (tokens[i].kind != TOK_DIRECTIVE && tokens[i].kind != TOK_COMMENT):
            return &tokens[i]
    return NULL

static bool following_expr_continues(const Layout *lx, size_t from):
    size_t i
    for (i = from; i < lx->nlogical; i++):
        LineKind kind = line_kind(&lx->logical[i])
        Tok *code
        size_t n = 0
        const Tok *first
        bool yes
        if (kind == LK_BLANK || kind == LK_COMMENT || kind == LK_DIRECTIVE):
            continue
        if (kind != LK_CODE):
            continue
        code = code_tokens(&lx->logical[i], &n)
        first = first_value_tok(code, n)
        yes = expr_continues_tok(lx->arena, first)
        free(code)
        return yes
    return false

/* Dest := {$IFDEF} Name / {$ELSE} / Other {$ENDIF}(Arg) is one cast.
   A semicolon on the first arm splits it. A finished value keeps its semicolon. */
static bool pascal_ifdef_expr_continues(const Layout *lx, size_t index, const Tok *code, size_t n):
    int paren = 0
    int bracket = 0
    int cond = 0
    int split_at = -1
    bool await_open = false
    int depth
    size_t i
    if (n == 0):
        return false
    for (i = 0; i < n; i++):
        const Tok *tok = &code[i]
        if (tok_is(tok, "(")):
            paren++
        else if (tok_is(tok, ")") && paren > 0):
            paren--
        else if (tok_is(tok, "[")):
            bracket++
        else if (tok_is(tok, "]") && bracket > 0):
            bracket--
        else if (tok->kind == TOK_DIRECTIVE):
            CondKind role = cond_kind(lx->arena, tok->text)
            if (role == CK_OPEN):
                if (await_open && paren == 0 && bracket == 0):
                    split_at = cond
                cond++
            else if (role == CK_CLOSE && cond > 0):
                cond--
                if (cond <= split_at):
                    split_at = -1
            await_open = false
            continue
        if (paren == 0 && bracket == 0 && (tok_is(tok, ":=") || tok_is(tok, "="))):
            await_open = true
            continue
        await_open = false
    if (split_at < 0 || cond <= split_at):
        return false
    depth = cond
    for (i = index + 1u; i < lx->nlogical; i++):
        LineKind kind = line_kind(&lx->logical[i])
        Tok *line_code
        size_t ln = 0
        size_t t
        bool decided = false
        bool yes = false
        if (kind == LK_BLANK || kind == LK_COMMENT):
            continue
        if (kind == LK_DIRECTIVE):
            CondKind role = cond_kind(lx->arena, join_text(lx->arena, lx->logical[i].tokens, lx->logical[i].ntokens))
            if (role == CK_OPEN):
                depth++
            else if (role == CK_CLOSE && depth > 0):
                depth--
                if (depth <= split_at):
                    return following_expr_continues(lx, i + 1u)
            continue
        if (kind != LK_CODE):
            continue
        line_code = code_tokens(&lx->logical[i], &ln)
        for (t = 0; t < ln; t++):
            const Tok *tok = &line_code[t]
            CondKind role
            const Tok *rest
            if (tok->kind != TOK_DIRECTIVE):
                continue
            role = cond_kind(lx->arena, tok->text)
            if (role == CK_OPEN):
                depth++
                continue
            if (role != CK_CLOSE || depth <= 0):
                continue
            depth--
            if (depth > split_at):
                continue
            rest = t + 1u < ln ? first_value_tok(line_code + t + 1u, ln - (t + 1u)) : NULL
            yes = rest != NULL ? expr_continues_tok(lx->arena, rest) : following_expr_continues(lx, i + 1u)
            decided = true
            break
        free(line_code)
        if (decided):
            return yes
    return false

static bool branch_ends_before_body(Layout *lx, size_t index):
    int header = indent_of(&lx->logical[index])
    size_t i
    for (i = index + 1u; i < lx->nlogical; i++):
        LineKind kind = line_kind(&lx->logical[i])
        CondKind role
        if (kind == LK_BLANK || kind == LK_COMMENT):
            continue
        if (kind != LK_DIRECTIVE):
            return false
        role = cond_kind(lx->arena, join_text(lx->arena, lx->logical[i].tokens, lx->logical[i].ntokens))
        /* An indented {$endif} is inside the body, so `then begin` stays ahead of it,
               unless the next code line is the shared `begin` after that {$endif}.
               An indented {$else} still splits two headers that share that begin. */
        if (indent_of(&lx->logical[i]) > header && role == CK_CLOSE):
            size_t j
            bool saw_statement = false
            for (j = i + 1u; j < lx->nlogical; j++):
                LineKind next_kind = line_kind(&lx->logical[j])
                Tok *next_code
                size_t nn = 0
                bool shared
                if (next_kind == LK_BLANK || next_kind == LK_COMMENT || next_kind == LK_DIRECTIVE):
                    continue
                next_code = code_tokens(&lx->logical[j], &nn)
                shared = nn > 0 && rt_eq_ci(next_code[0].text, next_code[0].len, "begin")
                free(next_code)
                if (shared):
                    return true
                saw_statement = true
                break
            if (!saw_statement):
                return false
            /* The statement after {$endif} is shared with the arm that is off.
                     Keep begin/end only when a later conditional still wraps that end. */
            for (j = j + 1u; j < lx->nlogical; j++):
                LineKind next_kind = line_kind(&lx->logical[j])
                if (next_kind == LK_BLANK || next_kind == LK_COMMENT):
                    continue
                if (indent_of(&lx->logical[j]) <= header):
                    break
                if (next_kind == LK_DIRECTIVE
                            && cond_kind(lx->arena, join_text(lx->arena, lx->logical[j].tokens, lx->logical[j].ntokens)) == CK_OPEN):
                                return false
            return true
        if (indent_of(&lx->logical[i]) > header):
            /* An indented {$ifdef} wraps this header's own statement. Keep scanning.
                     An indented {$else} still splits two headers that share the begin. */
            if (role == CK_OPEN):
                continue
            return role != CK_CLOSE
        return role == CK_CLOSE || role == CK_MID
    return false

static bool include_word_end(char c):
    return c == '\0' || !((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_')

static bool starts_ci_word(const char *p, const char *word):
    size_t i
    for (i = 0; word[i] != '\0'; i++):
        char c = p[i]
        if (c >= 'A' && c <= 'Z'):
            c = (char)(c - 'A' + 'a')
        if (c != word[i]):
            return false
    return include_word_end(p[i])

static bool directive_is_include(const char *text):
    const char *p = text == NULL ? "" : text
    while (*p == ' ' || *p == '\t' || *p == '\n' || *p == '\r'):
        p++
    if (p[0] != '{' || p[1] != '$'):
        return false
    p += 2
    while (*p == ' ' || *p == '\t'):
        p++
    if (starts_ci_word(p, "include")):
        return true
    if ((p[0] == 'i' || p[0] == 'I') && include_word_end(p[1])):
        p++
        while (*p == ' ' || *p == '\t'):
            p++
        return *p != '+' && *p != '-'
    return false

static bool include_only_body(Layout *lx, size_t index, int header_indent):
    bool saw = false
    size_t i
    for (i = index + 1u; i < lx->nlogical; i++):
        LineKind kind = line_kind(&lx->logical[i])
        if (kind == LK_BLANK || kind == LK_COMMENT):
            continue
        if (kind == LK_CODE):
            if (indent_of(&lx->logical[i]) <= header_indent):
                break
            return false
        if (kind == LK_DIRECTIVE && indent_of(&lx->logical[i]) > header_indent
                && directive_is_include(join_text(lx->arena, lx->logical[i].tokens, lx->logical[i].ntokens))):
                    saw = true
    return saw

static bool single_statement_body(Layout *lx, size_t index, int header_indent):
    int body_indent = -1
    int statements = 0
    size_t i
    for (i = index + 1u; i < lx->nlogical; i++):
        LineKind kind = line_kind(&lx->logical[i])
        int col
        if (kind == LK_BLANK || kind == LK_COMMENT || kind == LK_DIRECTIVE):
            continue
        col = indent_of(&lx->logical[i])
        if (col <= header_indent):
            break
        if (body_indent < 0):
            body_indent = col
        if (col < body_indent):
            break
        if (col == body_indent):
            statements++
            if (statements > 1):
                return false
    return true

static bool is_open_header(Layout *lx, size_t index, const LogicalLine *line, int paren):
    size_t n = 0
    Tok *code = code_tokens(line, &n)
    bool has_paren = false
    size_t i
    int header
    bool yes = false
    if (paren != 0 || n == 0 || (code[0].kind != TOK_KEYWORD && code[0].kind != TOK_IDENT) || !tok_is(&code[n - 1u], ")")):
        free(code)
        return false
    for (i = 0; i < n; i++):
        if (tok_is(&code[i], "(")):
            has_paren = true
    if (!has_paren):
        free(code)
        return false
    free(code)
    header = indent_of(line)
    for (i = index + 1u; i < lx->nlogical; i++):
        size_t cn = 0
        Tok *toks
        if (line_kind(&lx->logical[i]) != LK_CODE):
            continue
        toks = code_tokens(&lx->logical[i], &cn)
        if (cn == 1 && tok_is(&toks[0], ":")):
            yes = true
            free(toks)
            break
        if (indent_of(&lx->logical[i]) > header):
            free(toks)
            continue
        free(toks)
        break
    return yes

static bool arm_opens_brace(Layout *lx, size_t from):
    int net = 0
    bool *if0 = NULL
    bool *dead = NULL
    size_t nd = 0
    size_t cap = 0
    size_t i
    for (i = from + 1u; i < lx->nlogical; i++):
        LineKind kind = line_kind(&lx->logical[i])
        if (kind == LK_DIRECTIVE):
            char *text = join_text(lx->arena, lx->logical[i].tokens, lx->logical[i].ntokens)
            CondKind role = cond_kind(lx->arena, text)
            bool zero = hash_if_zero(lx->arena, text, false)
            bool any = false
            size_t d
            for (d = 0; d < nd; d++):
                if (dead[d]):
                    any = true
            if (role == CK_OPEN):
                if (nd == cap):
                    size_t c2 = cap
                    if0 = grow_to(if0, &c2, nd + 1u, sizeof(bool))
                    c2 = cap
                    dead = grow_to(dead, &c2, nd + 1u, sizeof(bool))
                    cap = c2
                if0[nd] = zero
                dead[nd] = any || zero
                nd++
            else if (role == CK_CLOSE):
                if (nd == 0):
                    break
                nd--
            else if (role == CK_MID):
                bool outer = false
                if (nd == 0):
                    break
                for (d = 0; d + 1u < nd; d++):
                    if (dead[d]):
                        outer = true
                if (if0[nd - 1u] && !outer):
                    dead[nd - 1u] = hash_if_zero(lx->arena, text, true)
            continue
        {
            bool any = false
            size_t d
            size_t n = 0
            Tok *code
            for (d = 0; d < nd; d++):
                if (dead[d]):
                    any = true
            if (any || kind != LK_CODE):
                continue
            code = code_tokens(&lx->logical[i], &n)
            for (d = 0; d < n; d++):
                if (tok_is(&code[d], "{")):
                    net++
                else if (tok_is(&code[d], "}")):
                    net--
            free(code)
        }
    free(if0)
    free(dead)
    return net > 0

static bool param_list_across(Layout *lx, size_t from):
    size_t own_n = 0
    Tok *own = code_tokens(&lx->logical[from], &own_n)
    size_t next
    size_t between
    bool splits = false
    size_t after
    bool yes = false
    if (own_n == 0 || !is_type_prefix(own, own_n - 1u) || own[own_n - 1u].kind != TOK_IDENT):
        free(own)
        return false
    free(own)
    next = next_code_at(lx, from)
    if (next == (size_t)-1 || indent_of(&lx->logical[next]) != indent_of(&lx->logical[from])):
        return false
    for (between = from + 1u; between < next; between++):
        if (line_kind(&lx->logical[between]) == LK_DIRECTIVE
                && cond_kind(lx->arena, join_text(lx->arena, lx->logical[between].tokens, lx->logical[between].ntokens)) == CK_MID):
                    splits = true
    if (!splits):
        return false
    after = next_code_at(lx, next)
    if (after == (size_t)-1):
        return false
    own = code_tokens(&lx->logical[after], &own_n)
    yes = parameter_list_line(own, own_n)
    free(own)
    return yes

static const char *trim_copy(Arena *arena, const char *text):
    const char *s
    size_t n
    rt_trim(text, text == NULL ? 0 : strlen(text), &s, &n)
    return arena_copy(arena, s, n)

static bool stack_body_ok(const Layout *lx, int indent):
    size_t i
    for (i = 0; i < lx->nstack; i++):
        if (indent < lx->stack[i].body_indent):
            return false
    return true

static void adopt_state(Layout *lx, Classified *next):
    free(lx->state.braces)
    free(lx->state.brace_paren)
    lx->state.ternary = next->ternary
    lx->state.paren = next->paren
    lx->state.bracket = next->bracket
    lx->state.braces = next->braces
    lx->state.brace_paren = next->brace_paren
    lx->state.nbraces = next->nbraces
    lx->state.bracecap = next->nbraces
    next->braces = NULL
    next->brace_paren = NULL

static void free_logical(LogicalLine *lines, size_t n):
    size_t i
    for (i = 0; i < n; i++):
        free(lines[i].tokens)
        free(lines[i].gaps)
    free(lines)

static TokSpan span_copy(Arena *arena, TokSpan s):
    Tok *out
    if (s.n <= 0):
        return span_of(NULL, 0)
    out = arena_alloc(arena, (size_t)s.n * sizeof(Tok), _Alignof(Tok))
    memcpy(out, s.t, (size_t)s.n * sizeof(Tok))
    return span_of(out, (size_t)s.n)

static TokSpan span_join(Arena *arena, TokSpan a, TokSpan b):
    Tok *out
    if (a.n <= 0):
        return b
    out = arena_alloc(arena, (size_t)(a.n + b.n) * sizeof(Tok), _Alignof(Tok))
    memcpy(out, a.t, (size_t)a.n * sizeof(Tok))
    if (b.n > 0):
        memcpy(out + a.n, b.t, (size_t)b.n * sizeof(Tok))
    return span_of(out, (size_t)(a.n + b.n))

static TokSpan statement_tokens(Layout *lx, TokSpan code, bool *resumed):
    *resumed = false
    if (lx->nouter > 0):
        const Outer *saved = &lx->outer[lx->nouter - 1u]
        long depth = (long)lx->state.nbraces
        long low = depth
        int i
        for (i = 0; i < code.n; i++):
            if (span_is(code, i, "{")):
                depth++
            else if (span_is(code, i, "}")):
                depth--
                if (depth < low):
                    low = depth
        if (low <= (long)saved->depth):
            *resumed = true
            return span_join(lx->arena, saved->tokens, code)
    return span_join(lx->arena, lx->carried, code)

bool layout_js_colon_in_init(TokSpan code, int index):
    return index > 0 && span_is(code, index - 1, ")")

bool layout_zig_suffix(FrameKind kind, TokSpan code):
    return zig_suffix_line(code.t, (size_t)code.n)
    && (kind == FK_STRUCT || kind == FK_UNION || kind == FK_ENUM || kind == FK_OPAQUE || kind == FK_ERROR)

bool layout_zig_no_glue(TokSpan code, const char *head, bool has_top, FrameKind top):
    (void)code
    return has_top && top == FK_SWITCH && head != NULL && strcmp(head, "else") == 0

bool layout_kotlin_no_glue(TokSpan code, const char *head, bool has_top, FrameKind top):
    (void)head
    (void)has_top
    (void)top
    return code_has(code.t, (size_t)code.n, "->")

bool layout_base_comma_body(FrameKind top, TokSpan code):
    (void)code
    return top == FK_SWITCH || top == FK_ENUM || top == FK_ERROR

bool layout_zig_comma_body(FrameKind top, TokSpan code):
    bool container = top == FK_ENUM || top == FK_ERROR || top == FK_STRUCT || top == FK_UNION || top == FK_OPAQUE
    return top == FK_SWITCH || (container && zig_container_line(code.t, (size_t)code.n))

bool layout_kotlin_comma_body(FrameKind top, TokSpan code):
    if (top == FK_ENUM && code.n > 0 && code.t[0].kind == TOK_KEYWORD):
        return false
    return layout_base_comma_body(top, code)

bool layout_zig_keeps_colon(TokSpan code):
    return zig_keeps_colon(code.t, (size_t)code.n)

bool layout_kotlin_force_open(TokSpan code, bool has_top, FrameKind top, TokSpan statement):
    (void)statement
    return has_top && top == FK_ENUM && code.n > 0 && code.t[0].kind != TOK_KEYWORD && span_is(code, code.n - 1, ":")

static bool kotlin_enum_member(const LineView *line):
    return !line->opens && line->has_top && line->top == FK_ENUM
    && !(line->code.n > 0 && line->code.t[0].kind == TOK_KEYWORD) && line->ahead.n > 0
    && line->ahead.t[0].kind == TOK_KEYWORD && line->ahead_indent == line->indent

const char *layout_kotlin_terminator(const char *term, const LineView *line):
    TokSpan code = line->code
    TokSpan ahead = line->ahead
    size_t n = (size_t)code.n
    if (strcmp(term, ";") == 0 && ahead.n > 0
          && (span_is(ahead, 0, "get") || span_is(ahead, 0, "set") || span_is(ahead, 0, "where"))
          && (depth0_text(code.t, n, "val") || depth0_text(code.t, n, "var") || depth0_text(code.t, n, "fun"))):
              term = ""
    if (strcmp(term, ";") == 0 && kotlin_annotation_only(code.t, n)):
        term = ""
    if (kotlin_enum_member(line)):
        if (code.n > 0 && (span_is(code, code.n - 1, ";") || span_is(code, code.n - 1, ","))):
            term = ""
        else if (code.n > 0):
            term = ";"
    return term

bool layout_zig_term_below(TokSpan code):
    return code.n == 1 && code.t[0].kind == TOK_STRING
    && code.t[0].len >= 2u && code.t[0].text[0] == '\\' && code.t[0].text[1] == '\\'

bool layout_kotlin_comma_to_semi(const LineView *line):
    return kotlin_enum_member(line) && line->code.n > 0 && span_is(line->code, line->code.n - 1, ",")

void layout_zig_frame(TokSpan code, FrameShape *shape, bool has_top, FrameKind top, bool inherited):
    const Tok *t = code.t
    size_t n = (size_t)code.n
    shape->wants_tail = false
    if (zig_inline_container(t, n)):
        shape->kind = FK_BLOCK
    else if (shape->kind == FK_BLOCK && !zig_has_fn(t, n) && zig_paren_container(t, n, "union")):
        shape->kind = FK_UNION
    else if (shape->kind == FK_BLOCK && !zig_has_fn(t, n) && zig_paren_container(t, n, "enum")):
        shape->kind = FK_ENUM
    if (zig_switch(t, n)):
        shape->kind = FK_SWITCH
    shape->value_semi = zig_value_semi(t, n) || inherited
    shape->comma_child = has_top && top == FK_SWITCH

void layout_kotlin_frame(TokSpan code, FrameShape *shape, bool has_top, FrameKind top, bool inherited):
    int i
    int paren = 0
    (void)inherited
    shape->wants_tail = false
    for (i = 0; i < code.n; i++):
        if (span_is(code, i, "(")):
            paren++
        else if (span_is(code, i, ")") && paren > 0):
            paren--
        else if (paren == 0 && code.t[i].kind == TOK_KEYWORD && span_is(code, i, "enum")):
            shape->kind = FK_ENUM
            break
    shape->value_semi = kotlin_value_semi(code.t, (size_t)code.n)
    shape->enum_const = has_top && top == FK_ENUM && (code.n == 0 || code.t[0].kind != TOK_KEYWORD)

void layout_java_frame(TokSpan code, FrameShape *shape, bool has_top, FrameKind top, bool inherited):
    (void)has_top
    (void)top
    (void)inherited
    shape->value_semi = java_anon_value(code.t, (size_t)code.n)

Result layout_source(const char *source, size_t len, LangId lang):
    Arena *arena = arena_new()
    const Profile *profile = profile_get(lang)
    const LayoutHooks *hooks = &profile->hooks->layout
    LexOut lexed
    Layout lx
    size_t index
    Result result
    const char *tab
    memset(&lx, 0, sizeof lx)
    memset(&result, 0, sizeof result)
    lx.arena = arena
    lx.profile = profile
    note_init(&lx.notes, arena)
    lex_source(arena, source == NULL ? "" : source, source == NULL ? 0 : len, profile, &lexed)
    {
        size_t i
        for (i = 0; i < lexed.nnotes; i++):
            note_push(&lx.notes, lexed.notes[i].line, lexed.notes[i].message)
    }
    lx.logical = group_lines(arena, lexed.source, lexed.sourcelen, lexed.tokens, lexed.ntokens, &lx.nlogical)
    tab = memchr(lexed.source, '\t', lexed.sourcelen)
    if (tab != NULL):
        int line = 1
        size_t i
        for (i = 0; i < (size_t)(tab - lexed.source); i++):
            if (lexed.source[i] == '\n'):
                line++
        note_unshift(&lx.notes, line, "Tabs are preserved. Indent columns use stops of 8, so spaces are safer.")
    lx.hang_indent = 1
    lx.hang_text = ""
    for (index = 0; index < lx.nlogical; index++):
        LogicalLine *line = &lx.logical[index]
        LineKind kind = line_kind(line)
        size_t code_n = 0
        Tok *code = NULL
        if (kind == LK_DIRECTIVE):
            char *text = join_text(arena, line->tokens, line->ntokens)
            int col = col_of(line)
            CondKind role = cond_kind(arena, text)
            if (hooks->directive_indent):
                if (lx.has_pending && col > lx.pending.header_indent):
                    Frame body = lx.pending
                    body.body_indent = col
                    push_stack(&lx, body)
                    lx.has_pending = false
                while (lx.nstack > 0 && col < lx.stack[lx.nstack - 1u].body_indent):
                    Frame top = lx.stack[lx.nstack - 1u]
                    LogicalLine *inner = NULL
                    LogicalLine *outer = NULL
                    size_t ni = 0
                    size_t no = 0
                    size_t h
                    partition_held(&lx, top.body_indent, false, &inner, &ni, &outer, &no)
                    held_set(&lx, inner, ni)
                    flush_held(&lx)
                    for (h = 0; h < no; h++):
                        hold(&lx, outer[h])
                    close_frame(&lx, &top, line->no, NULL, false, true)
                    drop_frame(&lx)
                    free(inner)
                    free(outer)
                if (lx.has_pending && col <= lx.pending.header_indent):
                    close_frame(&lx, &lx.pending, line->no, NULL, false, true)
                    lx.has_pending = false
            if (role == CK_OPEN):
                push_pp(&lx, (int)lx.state.nbraces)
                push_dead(&lx, hash_if_zero(arena, text, false), in_dead(&lx) || hash_if_zero(arena, text, false))
            else if (role == CK_MID && lx.ndead > 0):
                bool outer = false
                size_t d
                for (d = 0; d + 1u < lx.ndead; d++):
                    if (lx.dead_flag[d]):
                        outer = true
                if (lx.dead_if0[lx.ndead - 1u] && !outer):
                    lx.dead_flag[lx.ndead - 1u] = hash_if_zero(arena, text, true)
                else if (!in_dead(&lx) && lx.npp > 0):
                    int base = lx.pp_brace[lx.npp - 1u]
                    if (arm_opens_brace(&lx, index) && (int)lx.state.nbraces > base):
                        lx.state.nbraces = (size_t)base
            else if (role == CK_CLOSE):
                if (lx.npp > 0):
                    lx.npp--
                if (lx.ndead > 0):
                    lx.ndead--
            hold(&lx, *line)
            continue
        if (kind != LK_CODE):
            hold(&lx, *line)
            continue
        code = code_tokens(line, &code_n)
        if (hooks->begin_end && lx.hanging && indent_of(line) <= lx.hang_indent):
            const char *head = code_n == 0 ? "" : lower_tok(arena, &code[0])
            if (HAS_C(FRESH_HEAD, head)):
                if (lx.nout > 0):
                    const char *prev = trim_copy(arena, text_of_line(arena, &lx.out[lx.nout - 1u]))
                    size_t pn = strlen(prev)
                    while (pn > 0 && (prev[pn - 1u] == ' ' || prev[pn - 1u] == '\t')):
                        pn--
                    if (pn > 0 && prev[pn - 1u] != ';' && prev[pn - 1u] != ':'):
                        OutLine *last = &lx.out[lx.nout - 1u]
                        OutSeg *next = arena_alloc(arena, (last->nsegs + 1u) * sizeof(OutSeg), sizeof(void *))
                        if (last->nsegs > 0):
                            memcpy(next, last->segs, last->nsegs * sizeof(OutSeg))
                        next[last->nsegs].text = ";"
                        next[last->nsegs].inserted = true
                        last->segs = next
                        last->nsegs++
                lx.hanging = false
        {
            int indent = indent_of(line)
            bool outdented = false
            if (lx.has_pending):
                outdented = indent <= lx.pending.header_indent
                && !(lx.pending.wants_tail && indent == lx.pending.header_indent && is_declarator_tail(line))
            else if (lx.nstack > 0):
                const Frame *top = &lx.stack[lx.nstack - 1u]
                outdented = indent <= top->header_indent
                && !(top->wants_tail && indent == top->header_indent && is_declarator_tail(line))
            bool suppressed = (lx.hanging && !outdented) || effective_paren(lx.state.paren, lx.state.braces, lx.state.brace_paren, lx.state.nbraces) > 0
            || lx.state.bracket > 0 || (lx.state.nbraces > 0 && lx.state.braces[lx.state.nbraces - 1u] == BR_INIT)
            int closed = 0
            int last_closed = -1
            bool absorbed = false
            bool absorbed_hang = false
            bool no_else_glue = false
            size_t ahead_i = next_code_at(&lx, index)
            bool bitfield = false
            if (code_n > 0 && tok_is(&code[code_n - 1u], ":") && ahead_i != (size_t)-1):
                size_t an = 0
                Tok *ahead = code_tokens(&lx.logical[ahead_i], &an)
                if (an > 0 && ahead[0].len > 0 && rt_is_digit(ahead[0].text[0])):
                    bitfield = true
                free(ahead)
            if (!suppressed):
                const char *head_now = hooks->begin_end ? (code_n == 0 ? "" : lower_tok(arena, &code[0])) : (code_n == 0 ? "" : code[0].text)
                if (lx.has_pending && indent <= lx.pending.header_indent
                            && !(lx.pending.wants_tail && indent == lx.pending.header_indent && is_declarator_tail(line))):
                                if (hooks->begin_end && lx.pending.keep_open
                                              && indent == lx.pending.header_indent && pascal_try_section(arena, line)):
                                                  /* `try:` then `except:` is an empty protected block. Keep the try open. */
                                                  Frame body = lx.pending
                                                  body.body_indent = lx.pending.header_indent + 4
                                                  push_stack(&lx, body)
                                                  lx.has_pending = false
                                else:
                                    const char *end_mod = hooks->begin_end && indent == lx.pending.header_indent ? pascal_end_modifier(arena, line) : NULL
                                    bool on_handler = lx.pending.name != NULL && rt_eq_ci(lx.pending.name, strlen(lx.pending.name), "on")
                                    bool else_word = strcmp(head_now, "else") == 0 || strcmp(head_now, "otherwise") == 0
                                    bool attaches_now = (else_word || strcmp(head_now, "catch") == 0) && !on_handler
                                    close_empty_pending(&lx, &lx.pending, line->no, end_mod, attaches_now)
                                    if (end_mod != NULL):
                                        absorbed = true
                                    /* `else` at the `on` indent belongs to `except`. A further-out `else` belongs to `if`. */
                                    if (on_handler && else_word && indent == lx.pending.header_indent):
                                        no_else_glue = true
                                    else:
                                        last_closed = lx.pending.header_indent
                                        closed++
                                    lx.has_pending = false
                while (lx.nstack > 0):
                    Frame *top = &lx.stack[lx.nstack - 1u]
                    LogicalLine *inner = NULL
                    LogicalLine *outer = NULL
                    size_t ni = 0
                    size_t no = 0
                    size_t h
                    bool decl_tail
                    bool attr_tail
                    const char *end_mod
                    bool tail
                    const char *word
                    bool attaches
                    if (indent >= top->body_indent):
                        break
                    if (bitfield && indent > indent_of(line)):
                        break
                    if (hooks->begin_end && top->keep_open && indent == top->header_indent && pascal_try_section(arena, line)):
                        const char *section = code_n == 0 ? "" : lower_tok(arena, &code[0])
                        if (top->arm != NULL && top->arm[0] != '\0' && section[0] != '\0' && strcmp(top->arm, section) != 0):
                            note_push(&lx.notes, line->no, arena_printf(arena, "This try already has %s. A Pascal try takes except or finally, not both — nest a second try.", top->arm))
                        if (section[0] != '\0'):
                            top->arm = section
                        break
                    partition_held(&lx, top->body_indent, false, &inner, &ni, &outer, &no)
                    held_set(&lx, inner, ni)
                    flush_closing(&lx, top)
                    for (h = 0; h < no; h++):
                        hold(&lx, outer[h])
                    free(inner)
                    free(outer)
                    if (hooks->enum_const_close && top->kotlin_enum_const && lx.nstack > 1u):
                        Frame *parent = &lx.stack[lx.nstack - 2u]
                        if (parent->kind == FK_ENUM && indent == parent->body_indent && code_n > 0):
                            if (code[0].kind == TOK_KEYWORD):
                                top->value_semi = true
                            else:
                                top->comma_child = true
                    drop_frame(&lx)
                    last_closed = top->header_indent
                    decl_tail = top->wants_tail && is_declarator_tail(line)
                    attr_tail = top->closer == CL_RBRACE && top->semi_on_close && is_attribute_line(code, code_n)
                    end_mod = hooks->begin_end ? pascal_end_modifier(arena, line) : NULL
                    bool zig_tail = hooks->suffix != NULL && hooks->suffix(top->kind, span_of(code, code_n))
                    tail = !absorbed && stack_body_ok(&lx, indent) && indent == top->header_indent && (decl_tail || attr_tail || end_mod != NULL || zig_tail)
                    if (tail):
                        SegBuf rendered = render_line(arena, line, COL_KEEP, "", false)
                        const char *shown = trim_copy(arena, text_of_segs(arena, rendered.items, rendered.len))
                        bool open_decl = decl_tail && code_n > 0 && tok_is(&code[code_n - 1u], ",")
                        close_frame(&lx, top, line->no, decl_tail || attr_tail || zig_tail ? shown : end_mod, open_decl, true)
                        absorbed = true
                        if (open_decl):
                            absorbed_hang = true
                        free(rendered.items)
                    else:
                        bool on_handler
                        bool else_word
                        word = hooks->begin_end ? (code_n == 0 ? "" : lower_tok(arena, &code[0])) : (code_n == 0 ? "" : code[0].text)
                        on_handler = top->name != NULL && rt_eq_ci(top->name, strlen(top->name), "on")
                        else_word = strcmp(word, "else") == 0 || strcmp(word, "otherwise") == 0
                        attaches = (else_word || strcmp(word, "catch") == 0) && !on_handler
                        close_statement(&lx, top, line->no, attaches)
                        if (on_handler && else_word && indent == top->header_indent):
                            no_else_glue = true
                    closed++
                if (closed > 0 && !absorbed):
                    bool aligned = indent == 1 || (lx.state.nbraces > 0 && lx.state.braces[lx.state.nbraces - 1u] == BR_STMT)
                    size_t s
                    if (!aligned):
                        for (s = 0; s < lx.nstack; s++):
                            if (lx.stack[s].body_indent == indent || lx.stack[s].header_indent == indent):
                                aligned = true
                    if (!aligned && !hooks->begin_end):
                        note_push(&lx.notes, line->no, arena_printf(arena, "Indent column %d is not an open block boundary.", indent))
                if (!absorbed && lx.has_pending):
                    if (indent > lx.pending.header_indent):
                        Frame body = lx.pending
                        body.body_indent = indent
                        push_stack(&lx, body)
                    else if (lx.pending.wants_tail && indent == lx.pending.header_indent && is_declarator_tail(line)):
                        SegBuf rendered = render_line(arena, line, COL_KEEP, "", false)
                        bool open_decl = code_n > 0 && tok_is(&code[code_n - 1u], ",")
                        close_frame(&lx, &lx.pending, line->no, trim_copy(arena, text_of_segs(arena, rendered.items, rendered.len)), open_decl, true)
                        absorbed = true
                        if (open_decl):
                            absorbed_hang = true
                        note_push(&lx.notes, lx.pending.line, arena_printf(arena, "%s has no indented body.", lx.pending.name))
                        free(rendered.items)
                    else:
                        const char *pending_head = hooks->begin_end ? (code_n == 0 ? "" : lower_tok(arena, &code[0])) : (code_n == 0 ? "" : code[0].text)
                        bool on_handler = lx.pending.name != NULL && rt_eq_ci(lx.pending.name, strlen(lx.pending.name), "on")
                        bool else_word = strcmp(pending_head, "else") == 0 || strcmp(pending_head, "otherwise") == 0
                        bool attaches = (else_word || strcmp(pending_head, "catch") == 0) && !on_handler
                        close_statement(&lx, &lx.pending, line->no, attaches)
                        if (on_handler && else_word && indent == lx.pending.header_indent):
                            no_else_glue = true
                        else:
                            last_closed = lx.pending.header_indent
                            if (closed == 0 && attaches):
                                closed = 1
                        note_push(&lx.notes, lx.pending.line, arena_printf(arena, "%s has no indented body.", lx.pending.name))
                    lx.has_pending = false
            if (closed > 0 || absorbed):
                lx.carried.n = 0
            if (absorbed):
                lx.hanging = absorbed_hang
                lx.hang_text = absorbed_hang ? "," : ""
                if (absorbed_hang):
                    lx.hang_indent = indent
                lx.expect_while = false
                free(code)
                continue
            {
                const char *head_word = hooks->begin_end ? (code_n == 0 ? "" : lower_tok(arena, &code[0])) : (code_n == 0 ? "" : code[0].text)
                bool do_while = lx.expect_while && strcmp(head_word, "while") == 0
                bool directive_between = false
                bool glue_word
                bool attaches
                bool glue
                bool only_trivia = true
                size_t h
                OutSeg *prefix = NULL
                size_t nprefix = 0
                Frame *frame_now = lx.nstack > 0 ? &lx.stack[lx.nstack - 1u] : NULL
                bool opening_body
                Classified next
                size_t ahead = next_code_at(&lx, index)
                size_t ahead_n = 0
                Tok *ahead_code = NULL
                size_t after = ahead == (size_t)-1 ? (size_t)-1 : next_code_at(&lx, ahead)
                size_t after_n = 0
                Tok *after_code = NULL
                const char *head_text = code_n == 0 ? NULL : code[0].text
                bool lone_colon_next
                bool join_string
                bool in_enum
                bool indented_star
                bool cont
                size_t style_n = 0
                Tok *style_source = NULL
                PascalStyle style
                bool opens
                ColonMode colon
                const char *base_term
                const char *term
                bool line_hanging
                int eff
                TokSpan here = span_of(code, code_n)
                TokSpan ahead_span
                TokSpan statement = here
                bool resumed = false
                bool has_top
                FrameKind top_frame
                LineView view
                memset(&style, 0, sizeof style)
                lx.expect_while = false
                for (h = 0; h < lx.nheld; h++):
                    if (line_kind(&lx.held[h]) == LK_DIRECTIVE):
                        directive_between = true
                    if (line_kind(&lx.held[h]) == LK_CODE):
                        only_trivia = false
                glue_word = strcmp(head_word, "else") == 0 || strcmp(head_word, "catch") == 0 || strcmp(head_word, "otherwise") == 0
                || (!hooks->begin_end && strcmp(head_word, "finally") == 0) || do_while
                attaches = closed >= 1 && last_closed == indent
                glue = code_n > 0 && (code[0].kind == TOK_KEYWORD || hooks->begin_end) && glue_word && attaches && !directive_between && only_trivia
                && !no_else_glue
                && !(hooks->no_glue != NULL && hooks->no_glue(here, head_word, lx.nstack > 0, lx.nstack > 0 ? lx.stack[lx.nstack - 1u].kind : FK_BLOCK))
                if (!no_else_glue && attaches && glue_word && lx.nout > 0):
                    size_t at = lx.nout
                    size_t skipped = 0
                    while (at > 0):
                        const char *shown = text_of_line(arena, &lx.out[at - 1u])
                        while (*shown == ' ' || *shown == '\t'):
                            shown++
                        if (!((shown[0] == '{' && shown[1] == '$') || shown[0] == '#')):
                            break
                        skipped++
                        at--
                    /* A directive between the then-statement and `else` is not a statement.
                                 Body-indent directives are already flushed, so the semicolon sits
                                 on the statement above them. */
                    if ((directive_between || skipped > 0) && at > 0):
                        const char *glued = text_of_line(arena, &lx.out[at - 1u])
                        const char *trim = glued
                        size_t tn
                        while (*trim == ' ' || *trim == '\t'):
                            trim++
                        tn = strlen(trim)
                        while (tn > 0 && (trim[tn - 1u] == ' ' || trim[tn - 1u] == '\t')):
                            tn--
                        if (tn > 0 && trim[tn - 1u] == ';'):
                            OutSeg *seg = arena_alloc(arena, sizeof(OutSeg), sizeof(void *))
                            seg->text = arena_printf(arena, "%.*s%.*s", (int)(trim - glued), glued, (int)(tn - 1u), trim)
                            seg->inserted = true
                            lx.out[at - 1u].segs = seg
                            lx.out[at - 1u].nsegs = 1
                            if (directive_between):
                                flush_held(&lx)
                if (in_dead(&lx)):
                    flush_held(&lx)
                    {
                        SegBuf rendered = render_line(arena, line, COL_KEEP, "", false)
                        explode_into(&lx, rendered.items, rendered.len, line->no)
                        free(rendered.items)
                    }
                    lx.hanging = false
                    lx.hang_text = ""
                    lx.carried.n = 0
                    free(code)
                    continue
                if (glue && lx.nout > 0):
                    const char *glued = text_of_line(arena, &lx.out[lx.nout - 1u])
                    const char *trim = glued
                    while (*trim == ' ' || *trim == '\t'):
                        trim++
                    if (strcmp(trim, "}") == 0):
                        OutLine *brace = &lx.out[lx.nout - 1u]
                        prefix = rt_malloc_array(brace->nsegs + 1u, sizeof(OutSeg))
                        if (brace->nsegs > 0):
                            memcpy(prefix, brace->segs, brace->nsegs * sizeof(OutSeg))
                        nprefix = brace->nsegs
                        prefix[nprefix].text = " "
                        prefix[nprefix].inserted = false
                        nprefix++
                        lx.nout--
                    else if (strcmp(trim, "end;") == 0):
                        prefix = rt_malloc_array(1, sizeof(OutSeg))
                        prefix[0].text = glued == trim ? "end " : arena_printf(arena, "%.*send ", (int)(trim - glued), glued)
                        prefix[0].inserted = true
                        nprefix = 1
                        lx.nout--
                    else if (hooks->begin_end):
                        /* A dropped then-shell leaves the statement's semicolon in front of else. */
                        size_t tn = strlen(trim)
                        while (tn > 0 && (trim[tn - 1u] == ' ' || trim[tn - 1u] == '\t')):
                            tn--
                        if (tn > 0 && trim[tn - 1u] == ';'):
                            OutLine *last = &lx.out[lx.nout - 1u]
                            int src = last->source_line
                            OutSeg seg
                            lx.nout--
                            seg.text = arena_printf(arena, "%.*s%.*s", (int)(trim - glued), glued, (int)(tn - 1u), trim)
                            seg.inserted = true
                            explode_into(&lx, &seg, 1, src)
                /* An open `(`, `[`, or hanging initializer is still the declaration.
                           `'none', { 0 }` is not a declaration, but it must not start `begin`. */
                opening_body = frame_now != NULL && frame_now->delayed_begin && !frame_now->body_started && indent > frame_now->header_indent
                && !suppressed && !pascal_declaration(arena, code, code_n)
                && !pascal_uses_open(&lx, index)
                && !pascal_label_continuation(&lx, index, code, code_n)
                if (opening_body):
                    /* Header trivia before a delayed begin stays outside the inserted begin. */
                    LogicalLine *header_tr = rt_malloc_array(lx.nheld + 1u, sizeof(LogicalLine))
                    LogicalLine *body_tr = rt_malloc_array(lx.nheld + 1u, sizeof(LogicalLine))
                    size_t nh = 0
                    size_t nb = 0
                    int depth = frame_now->cond_depth
                    bool in_body = false
                    size_t hi
                    for (hi = 0; hi < lx.nheld; hi++):
                        LogicalLine *item = &lx.held[hi]
                        if (!in_body):
                            LineKind ik = line_kind(item)
                            CondKind role = ik == LK_DIRECTIVE ? cond_kind(arena, join_text(arena, item->tokens, item->ntokens)) : CK_OTHER
                            bool boundary = false
                            size_t look
                            if (role == CK_CLOSE && depth > 0):
                                header_tr[nh++] = *item
                                depth--
                                continue
                            if ((role == CK_MID || role == CK_OPEN) && depth > 0):
                                header_tr[nh++] = *item
                                if (role == CK_OPEN):
                                    depth++
                                continue
                            for (look = hi + 1u; look < lx.nheld; look++):
                                LineKind ak = line_kind(&lx.held[look])
                                if (ak == LK_BLANK || ak == LK_COMMENT):
                                    continue
                                if (ak == LK_DIRECTIVE):
                                    CondKind ar = cond_kind(arena, join_text(arena, lx.held[look].tokens, lx.held[look].ntokens))
                                    boundary = ar == CK_CLOSE || ar == CK_MID
                                break
                            if (depth == 0 && (role == CK_CLOSE || role == CK_MID || ((ik == LK_BLANK || ik == LK_COMMENT) && boundary))):
                                header_tr[nh++] = *item
                                continue
                            if (ik != LK_CODE && depth > 0):
                                header_tr[nh++] = *item
                                continue
                            if (col_of(item) <= frame_now->header_indent):
                                header_tr[nh++] = *item
                                continue
                            in_body = true
                        body_tr[nb++] = *item
                    frame_now->cond_depth = depth
                    frame_now->body_started = true
                    {
                        size_t nw = 0
                        char **words = pascal_words(arena, code, code_n, &nw)
                        bool branch_shell = nw == 1 && (strcmp(words[0], "begin") == 0 || strcmp(words[0], "asm") == 0)
                        int around = frame_now->cond_depth
                        if (branch_shell):
                            for (hi = 0; hi < lx.nheld; hi++):
                                CondKind role
                                if (line_kind(&lx.held[hi]) != LK_DIRECTIVE):
                                    continue
                                role = cond_kind(arena, join_text(arena, lx.held[hi].tokens, lx.held[hi].ntokens))
                                if (role == CK_OPEN):
                                    around++
                                else if (role == CK_CLOSE && around > 0):
                                    around--
                        lx.nheld = 0
                        held_set(&lx, header_tr, nh)
                        flush_held(&lx)
                        /* asm under {$ifdef} is not the whole body when {$else} is a statement.
                                       An assembler routine's asm is the body, so it must not grow a begin. */
                        if (depth > 0 || (around > 0 && pascal_branch_arms_shelled(&lx, index, around))
                                        || (frame_now->assembler && nw == 1 && strcmp(words[0], "asm") == 0)):
                                            frame_now->skip_shell = true
                        else:
                            OutSeg seg
                            size_t pad_n = frame_now->header_indent > 0 ? (size_t)(frame_now->header_indent - 1) : 0
                            seg.text = arena_printf(arena, "%sbegin", arena_repeat(arena, ' ', pad_n))
                            seg.inserted = true
                            explode_into(&lx, &seg, 1, line->no)
                        held_set(&lx, body_tr, nb)
                        flush_held(&lx)
                        free(words)
                    }
                    free(header_tr)
                    free(body_tr)
                else:
                    flush_held(&lx)
                if (hooks->whole_header):
                    while (lx.nouter > 0 && lx.outer[lx.nouter - 1u].depth >= lx.state.nbraces):
                        lx.nouter--
                    statement = statement_tokens(&lx, here, &resumed)
                next = classify_line(line, &lx.state, lx.hang_text, is_label_colon(&lx, index, line), hooks)
                if (ahead != (size_t)-1):
                    ahead_code = code_tokens(&lx.logical[ahead], &ahead_n)
                if (after != (size_t)-1):
                    after_code = code_tokens(&lx.logical[after], &after_n)
                ahead_span = span_of(ahead_code, ahead_n)
                has_top = lx.nstack > 0
                top_frame = has_top ? lx.stack[lx.nstack - 1u].kind : FK_BLOCK
                lone_colon_next = ahead_n == 1 && tok_is(&ahead_code[0], ":")
                && ((head_text != NULL && HAS(COLON_HEADER, head_text, strlen(head_text))) || (code_n > 0 && tok_is(&code[code_n - 1u], ")"))
                || (code_n == 1 && code[0].kind == TOK_IDENT) || (head_text != NULL && (strcmp(head_text, "case") == 0 || strcmp(head_text, "default") == 0)))
                join_string = code_n > 0 && code[code_n - 1u].kind == TOK_STRING && ahead_n > 0 && ahead_code[0].kind == TOK_STRING
                in_enum = !(next.nbraces > 0 && next.braces[next.nbraces - 1u] == BR_INIT)
                && ((has_top && hooks->comma_body(top_frame, here)) || (lang == LANG_CPP && lx.enum_brace_n > 0 && lx.enum_braces[lx.enum_brace_n - 1u]))
                indented_star = ahead_n > 0 && (tok_is(&ahead_code[0], "*") || tok_is(&ahead_code[0], "&")) && ahead_code[0].col > indent
                cont = is_open_header(&lx, index, line, next.paren) || lone_colon_next || bitfield
                || (ahead_n > 0 && HAS(CONT_START, ahead_code[0].text, ahead_code[0].len) && !tok_is(&ahead_code[0], "="))
                || (code_n > 0 && is_type_prefix(code, code_n - 1u) && code[code_n - 1u].kind == TOK_IDENT && ahead != (size_t)-1 && lx.logical[ahead].no > line->no + 1 && parameter_list_line(ahead_code, ahead_n))
                || param_list_across(&lx, index)
                || (head_text != NULL && strcmp(head_text, "else") == 0 && (code_n == 1 || (ahead_n > 0 && (tok_is(&ahead_code[0], "if") || tok_is(&ahead_code[0], "do")))))
                || (ahead_n > 1 && tok_is(&ahead_code[0], ":"))
                || indented_star
                || (ahead_n > 0 && tok_is(&ahead_code[0], "=") && !(code_n > 0 && tok_is(&code[code_n - 1u], ")") && depth0_text(code, code_n, "(")))
                || declaration_continues(code, code_n, ahead_code, ahead_n)
                || control_continues(code, code_n, ahead_code, ahead_n, indent)
                || attribute_continues(code, code_n, ahead_code, ahead_n)
                || attribute_suffix(ahead_code, ahead_n, after_code, after_n)
                || specifier_continues(code, code_n, ahead_code, ahead_n)
                || (ahead_n > 0 && tok_is(&ahead_code[0], "(") && ahead_code[0].col > indent)
                || (hooks->continues != NULL && hooks->continues(here, ahead_span, statement))
                if (hooks->begin_end):
                    style_source = pascal_cue_tokens(&lx, index, line, lx.state.paren, &style_n)
                    style = pascal_style(arena, style_source, style_n)
                    if (style.open && !style.delayed && style.opener == OP_NONE && style.closer == CL_END
                                  && !style.asm_frame && !style.keep_open && lone_begin(style_source, style_n)
                                  && begin_closes_unit(&lx, index, indent)):
                                      style.dot = true
                else:
                    style_source = code
                    style_n = code_n
                    style.present = false
                if (hooks->begin_end && !style.open && code_n > 0 && tok_is(&code[code_n - 1u], ":") && lx.nstack > 0
                            && strcmp(lx.stack[lx.nstack - 1u].name, "case") == 0 && indent == lx.stack[lx.nstack - 1u].body_indent
                            && ahead != (size_t)-1 && indent_of(&lx.logical[ahead]) > indent):
                                memset(&style, 0, sizeof style)
                                style.open = true
                                style.colon = COL_ARM
                                style.opener = OP_BEGIN
                                style.closer = CL_END
                                style.present = true
                opens = next.opens && !(hooks->not_block != NULL && hooks->not_block(here, ahead_span))
                colon = opens ? COL_BRACE : COL_KEEP
                if (opens && hooks->keeps_colon != NULL && hooks->keeps_colon(here)):
                    colon = COL_ZLABEL
                if (do_while):
                    opens = false
                    colon = code_n > 0 && tok_is(&code[code_n - 1u], ":") ? COL_DROP : COL_KEEP
                if (hooks->begin_end && style.open && style.colon == COL_BEGIN && !style.delayed && branch_ends_before_body(&lx, index)):
                    int at = statement_start_indent(&lx, index, line)
                    if (single_statement_body(&lx, index, at) && !include_only_body(&lx, index, at)):
                        style.colon = COL_DROP
                        style.delayed = false
                        style.opener = OP_NONE
                        style.closer = CL_NONE
                    else if (!single_statement_body(&lx, index, at)):
                        style.colon = COL_DROP
                        style.delayed = true
                if (style.open):
                    opens = true
                    colon = style.colon
                else if (style.present && style.colon == COL_DROP):
                    opens = false
                    colon = COL_DROP
                if (!opens && hooks->force_open != NULL && hooks->force_open(here, has_top, top_frame, statement)):
                    opens = true
                    colon = COL_BRACE
                line_hanging = opens || (hooks->begin_end && code_n > 0 && tok_is(&code[code_n - 1u], ">") && angles_balance(code, code_n))
                || (hooks->begin_end && pascal_try_section(arena, line))
                || (hooks->finished != NULL && hooks->finished(here, statement, ahead_span))
                ? false
                : next.hanging && !(hooks->begin_end && code_n > 0 && tok_is(&code[code_n - 1u], "^"))
                eff = effective_paren(next.paren, next.braces, next.brace_paren, next.nbraces)
                base_term = terminator_of(line, opens, line_hanging, eff, next.bracket, in_enum, next.nbraces > 0 && next.braces[next.nbraces - 1u] == BR_INIT, next.closed_init, join_string)
                term = (strcmp(base_term, ";") == 0 && cont) ? "" : base_term
                if (do_while && !(code_n > 0 && tok_is(&code[code_n - 1u], ";")) && !cont && eff == 0 && next.bracket == 0
                            && ((code_n > 0 && tok_is(&code[code_n - 1u], ":")) || !line_hanging)):
                                term = ";"
                if ((head_text != NULL && (strcmp(head_text, "if") == 0 || strcmp(head_text, "while") == 0 || strcmp(head_text, "for") == 0 || strcmp(head_text, "switch") == 0))
                            && !do_while && code_n > 0 && tok_is(&code[code_n - 1u], ")")
                            && !pascal_cue_has_statement(code, code_n) && directive_before_next(&lx, index, ahead)):
                                term = ""
                if (strcmp(term, ",") == 0 && ahead_n > 0 && tok_is(&ahead_code[0], ",")):
                    term = ""
                if (strcmp(term, ";") == 0 && ahead_n == 1 && tok_is(&ahead_code[0], ";")):
                    term = ""
                view.code = here
                view.ahead = ahead_span
                view.statement = statement
                view.indent = indent
                view.ahead_indent = ahead != (size_t)-1 ? indent_of(&lx.logical[ahead]) : 0
                view.has_top = has_top
                view.top = top_frame
                view.opens = opens
                view.open = strcmp(base_term, ";") == 0
                if (hooks->terminator != NULL):
                    term = hooks->terminator(term, &view)
                if (line_offside_open(line)):
                    term = ""
                if (strcmp(term, ",") == 0 && lx.nstack > 0 && lx.stack[lx.nstack - 1u].exact_comma
                            && (ahead == (size_t)-1 || indent_of(&lx.logical[ahead]) <= lx.stack[lx.nstack - 1u].header_indent)):
                                term = ""
                if (hooks->begin_end):
                    size_t nw = 0
                    char **words = pascal_words(arena, code, code_n, &nw)
                    const char *bare = nw == 0 ? "" : words[0]
                    char pair[128]
                    const Tok *tail_tok = code_n == 0 ? NULL : &code[code_n - 1u]
                    size_t ti
                    if (lx.nstack > 0 && lx.stack[lx.nstack - 1u].asm_frame):
                        term = ""
                    snprintf(pair, sizeof pair, "%s %s", bare, nw > 1 ? words[1] : "")
                    if ((HAS_C(PASCAL_BARE, bare) && nw == 1) || (nw == 2 && HAS_C(PASCAL_BARE, pair))):
                        term = ""
                    if (strcmp(bare, "class") == 0 && nw == 2 && HAS_C(CLASS_SECTION, words[1])):
                        term = ""
                    if (code_n > 0 && tok_is(&code[code_n - 1u], ".") && words_has(words, nw, "end")):
                        term = ""
                    for (ti = code_n; ti > 0; ti--):
                        if (code[ti - 1u].kind == TOK_DIRECTIVE):
                            continue
                        tail_tok = &code[ti - 1u]
                        break
                    if (tail_tok != NULL && tok_is(tail_tok, ";")):
                        term = ""
                    if (line_offside_open(line)):
                        term = ""
                    if (strcmp(term, ";") == 0 && pascal_uses_holds_comma(&lx, index, code, code_n)):
                        term = ""
                    if (strcmp(term, ";") == 0 && pascal_ifdef_expr_continues(&lx, index, code, code_n)):
                        term = ""
                    free(words)
                {
                    bool zig_multi = strcmp(term, ";") == 0 && hooks->term_below != NULL && hooks->term_below(here)
                    SegBuf rendered = render_line(arena, line, colon, zig_multi ? "" : term, prefix != NULL)
                    OutSeg *all = NULL
                    size_t na = nprefix + rendered.len
                    if (na > 0):
                        all = rt_malloc_array(na, sizeof(OutSeg))
                    if (nprefix > 0):
                        memcpy(all, prefix, nprefix * sizeof(OutSeg))
                    if (rendered.len > 0):
                        memcpy(all + nprefix, rendered.items, rendered.len * sizeof(OutSeg))
                    explode_into(&lx, all, na, line->no)
                    note_inline_cond(&lx, line)
                    free(all)
                    free(rendered.items)
                    free(prefix)
                    if (hooks->comma_to_semi != NULL && hooks->comma_to_semi(&view) && lx.nout > 0):
                        OutLine *last = &lx.out[lx.nout - 1u]
                        if (last->nsegs > 0):
                            OutSeg *seg = &last->segs[last->nsegs - 1u]
                            size_t n = seg->text == NULL ? 0 : strlen(seg->text)
                            if (n > 0 && seg->text[n - 1u] == ','):
                                seg->text = arena_printf(arena, "%.*s;", (int)(n - 1u), seg->text)
                                seg->inserted = true
                    if (zig_multi):
                        OutSeg semi
                        int at = statement_start_indent(&lx, index, line)
                        size_t pad_n = at > 0 ? (size_t)(at - 1) : 0
                        semi.text = arena_printf(arena, "%s;", arena_repeat(arena, ' ', pad_n))
                        semi.inserted = true
                        explode_into(&lx, &semi, 1, line->no)
                }
                if (hooks->begin_end && lx.nout > 0):
                    const char *joined = text_of_line(arena, &lx.out[lx.nout - 1u])
                    const char *wrapped = strchr(joined, ',') != NULL ? wrap_pascal_init(arena, joined) : joined
                    if (wrapped != joined):
                        const char *p = wrapped
                        lx.nout--
                        while (*p != '\0'):
                            const char *nl = strchr(p, '\n')
                            size_t piece_n = nl == NULL ? strlen(p) : (size_t)(nl - p)
                            OutSeg seg
                            seg.text = arena_copy(arena, p, piece_n)
                            seg.inserted = false
                            explode_into(&lx, &seg, 1, line->no)
                            if (nl == NULL):
                                break
                            p = nl + 1
                if (opens):
                    FrameKind fk = FK_BLOCK
                    bool wants = false
                    size_t nw = 0
                    char **pwords = hooks->begin_end ? pascal_words(arena, code, code_n, &nw) : NULL
                    Frame opened
                    memset(&opened, 0, sizeof opened)
                    TokSpan header = hooks->whole_header ? statement : here
                    FrameShape shape
                    bool inherited = head_text != NULL && strcmp(head_text, "else") == 0 && lx.carry_value_semi
                    aggregate_info(header.t, (size_t)header.n, &fk, &wants)
                    memset(&shape, 0, sizeof shape)
                    shape.kind = fk
                    shape.wants_tail = wants
                    shape.semi_on_close = hooks->whole_header ? semi_on_close(header.t, (size_t)header.n, profile) : semi_on_close(style_source, style_n, profile)
                    if (head_text != NULL && strcmp(head_text, "else") == 0):
                        lx.carry_value_semi = false
                    if (hooks->frame != NULL):
                        hooks->frame(header, &shape, has_top, top_frame, inherited)
                    opened.header_indent = hooks->whole_header && lx.carried.n > 0
                    ? (lx.carried_indent < indent ? lx.carried_indent : indent)
                    : statement_start_indent(&lx, index, line)
                    opened.body_indent = indent
                    opened.semi_on_close = shape.semi_on_close
                    opened.value_semi = shape.value_semi
                    opened.comma_child = shape.comma_child
                    opened.kotlin_enum_const = shape.enum_const
                    opened.exact_comma = line_offside_comma(line)
                    fk = shape.kind
                    wants = shape.wants_tail
                    opened.name = (pwords != NULL && words_has(pwords, nw, "case") && nw > 0 && strcmp(pwords[nw - 1u], "of") == 0)
                    ? "case" : header_name(arena, style_source, style_n)
                    opened.kind = fk
                    opened.wants_tail = wants
                    opened.line = line->no
                    opened.opener = style.open || style.present ? style.opener : OP_LBRACE
                    opened.closer = style.open || style.present ? style.closer : CL_RBRACE
                    if (!(style.open || style.present)):
                        opened.opener = OP_LBRACE
                        opened.closer = CL_RBRACE
                    else:
                        opened.opener = style.opener
                        opened.closer = style.closer
                    opened.delayed_begin = style.delayed
                    opened.dot = style.dot
                    opened.asm_frame = style.asm_frame
                    opened.assembler = pwords != NULL && words_has(pwords, nw, "assembler")
                    opened.keep_open = style.keep_open
                    opened.hides_init = next.hid_init
                    if (next.hid_init):
                        opened.comma_child = true
                    opened.arm = ""
                    lx.pending = opened
                    lx.has_pending = true
                    free(pwords)
                if (hooks->whole_header):
                    int at = lx.carried.n > 0 && lx.carried_indent < indent ? lx.carried_indent : indent
                    bool open_line = !opens && (line_hanging || join_string || (cont && view.open && term[0] == '\0') || eff > 0 || next.bracket > 0)
                    if (resumed && next.nbraces <= lx.outer[lx.nouter - 1u].depth):
                        at = lx.outer[lx.nouter - 1u].indent
                        lx.nouter--
                    if (open_line):
                        lx.carried_indent = at
                        lx.carried = statement.t == here.t ? span_copy(arena, here) : statement
                    else:
                        lx.carried.n = 0
                        if (!opens && next.nbraces > lx.state.nbraces && next.braces[next.nbraces - 1u] == BR_STMT && statement.n > 1):
                            Outer saved
                            saved.depth = lx.state.nbraces
                            saved.tokens = statement.t == here.t ? span_copy(arena, here) : statement
                            saved.indent = at
                            if (lx.nouter == lx.outercap):
                                lx.outer = grow_to(lx.outer, &lx.outercap, lx.nouter + 1u, sizeof(Outer))
                            lx.outer[lx.nouter++] = saved
                adopt_state(&lx, &next)
                lx.hanging = line_hanging
                lx.hang_indent = indent
                lx.hang_text = line_hanging && code_n > 0 ? code[code_n - 1u].text : ""
                if (lang == LANG_CPP):
                    size_t ti
                    const char *prev = ""
                    for (ti = 0; ti < code_n; ti++):
                        if (code[ti].kind == TOK_KEYWORD && tok_is(&code[ti], "enum") && strcmp(prev, "(") != 0 && strcmp(prev, ",") != 0 && strcmp(prev, "<") != 0):
                            lx.pending_enum = true
                        else if (tok_is(&code[ti], "{")):
                            if (lx.enum_brace_n == lx.enum_brace_cap):
                                lx.enum_braces = grow_to(lx.enum_braces, &lx.enum_brace_cap, lx.enum_brace_n + 1u, sizeof(bool))
                            lx.enum_braces[lx.enum_brace_n++] = lx.pending_enum || (lx.enum_brace_n > 0 && lx.enum_braces[lx.enum_brace_n - 1u])
                            lx.pending_enum = false
                        else if (tok_is(&code[ti], "}") && lx.enum_brace_n > 0):
                            lx.enum_brace_n--
                        else if (tok_is(&code[ti], ";") || tok_is(&code[ti], ")")):
                            lx.pending_enum = false
                        prev = code[ti].text
                if (hooks->begin_end && style_source != code):
                    free(style_source)
                free(ahead_code)
                free(after_code)
                free(code)
                code = NULL
            }
        }
    while (lx.nheld > 0 && line_kind(&lx.held[lx.nheld - 1u]) == LK_BLANK):
        lx.nheld--
    if (lx.has_pending):
        LogicalLine *inner = NULL
        LogicalLine *outer = NULL
        size_t ni = 0
        size_t no = 0
        int src = lx.nlogical == 0 ? lx.pending.line : lx.logical[lx.nlogical - 1u].no
        partition_held(&lx, lx.pending.header_indent, true, &inner, &ni, &outer, &no)
        if (ni > 0 && lx.pending.delayed_begin && !lx.pending.body_started && lx.pending.opener == OP_BEGIN):
            OutSeg seg
            size_t pad_n = lx.pending.header_indent > 0 ? (size_t)(lx.pending.header_indent - 1) : 0
            seg.text = arena_printf(arena, "%sbegin", arena_repeat(arena, ' ', pad_n))
            seg.inserted = true
            explode_into(&lx, &seg, 1, lx.pending.line)
            lx.pending.body_started = true
        held_set(&lx, inner, ni)
        flush_closing(&lx, &lx.pending)
        close_statement(&lx, &lx.pending, src, false)
        note_push(&lx.notes, lx.pending.line, arena_printf(arena, "%s has no indented body.", lx.pending.name))
        lx.has_pending = false
        held_set(&lx, outer, no)
        free(inner)
        free(outer)
    while (lx.nstack > 0):
        Frame frame = lx.stack[lx.nstack - 1u]
        LogicalLine *inner = NULL
        LogicalLine *outer = NULL
        size_t ni = 0
        size_t no = 0
        int src = lx.nlogical == 0 ? 1 : lx.logical[lx.nlogical - 1u].no
        partition_held(&lx, frame.body_indent, false, &inner, &ni, &outer, &no)
        held_set(&lx, inner, ni)
        flush_closing(&lx, &frame)
        held_set(&lx, outer, no)
        drop_frame(&lx)
        close_statement(&lx, &frame, src, false)
        free(inner)
        free(outer)
    flush_held(&lx)
    if (lx.state.nbraces > 0):
        note_push(&lx.notes, 1, "Unclosed { in the source.")
    if (lx.state.paren > 0):
        note_push(&lx.notes, 1, "Unclosed ( in the source.")
    {
        Buf buf
        size_t i
        buf_init(&buf)
        for (i = 0; i < lx.nout; i++):
            if (i > 0):
                buf_putc(&buf, '\n')
            buf_puts(&buf, text_of_line(arena, &lx.out[i]))
        if (lx.nout > 0):
            buf_putc(&buf, '\n')
        result.code = buf_arena(&buf, arena)
        buf_free(&buf)
    }
    {
        OutLine *copied = NULL
        if (lx.nout > 0):
            copied = arena_alloc(arena, lx.nout * sizeof(OutLine), sizeof(void *))
            memcpy(copied, lx.out, lx.nout * sizeof(OutLine))
        result.lines = copied
        result.nlines = lx.nout
    }
    result.arena = arena
    result.language = lang
    result.notes = lx.notes.items
    result.nnotes = lx.notes.len
    free_logical(lx.logical, lx.nlogical)
    free(lx.out)
    free(lx.stack)
    free(lx.pp_brace)
    free(lx.dead_if0)
    free(lx.dead_flag)
    free(lx.held)
    free(lx.outer)
    free(lx.enum_braces)
    state_free(&lx.state)
    return result
