/* C++ rules. Translation of src/lib/layout/langs/cpp.ts. */
#include "hooks.h"

#include <string.h>

static const char *const OPERATORS[] = {
  "<=>", "->*", ">>=", "<<=", "...", "==", "!=", "<=", ">=", "&&", "||", "++", "--",
  "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<", ">>", "->", "::", ".*",
}

static const char *const ACCESS[] = { "public", "private", "protected", NULL }
static const char *const AGGREGATE[] = { "class", "struct", "union", "enum", NULL }
static const char *const CONTROL[] = { "if", "while", "for", "switch", "catch", NULL }
static const char *const SUFFIX[] = {
  "const", "volatile", "noexcept", "override", "final", "mutable", "constexpr", "consteval", "static", "throw", "&", "&&", "try", NULL,
}
static const char *const ATTR[] = { "__attribute__", "__attribute", "__declspec", "alignas", NULL }
static const char *const TYPE_WORDS[] = {
  "int", "char", "short", "long", "float", "double", "bool", "unsigned", "signed", "auto", "wchar_t", "char8_t", "char16_t", "char32_t", NULL,
}
static const char *const LAMBDA_LEAD[] = {
  "=", "(", ",", "return", "{", ";", ":", "?", "co_return", "co_await", "co_yield", "&&", "||", "=>", NULL,
}
static const char *const SPECIFIERS[] = {
  "const", "constexpr", "consteval", "constinit", "static", "inline", "virtual", "explicit", "extern",
  "friend", "mutable", "thread_local", "typename", "volatile", "unsigned", "signed", "long", "short", NULL,
}
static const char *const LEADING[] = {
  "export", "inline", "typedef", "static", "friend", "const", "constexpr", "thread_local", "extern", NULL,
}
static const char *const NOT_FUNCTION[] = { "requires", "return", "co_return", "using", "throw", "delete", "new", NULL }
static const char *const CALLED_TYPES[] = { "decltype", "noexcept", "typeof", "__typeof__", NULL }
static const char *const JOINERS[] = { ",", "&&", "||", "requires", NULL }
static const char *const NEXT_SUFFIX[] = { "noexcept", "override", "final", "mutable", NULL }
static const char *const AFTER_CONST[] = { "->", "noexcept", "override", ":", NULL }
static const char *const DECLARATOR[] = { "(", "::", "=", "<", NULL }
static const char *const REF[] = { "*", "&", "&&", NULL }
static const char *const REF_BEFORE[] = { ")", "const", "noexcept", NULL }
static const char *const TYPE_TAIL[] = { "*", "&", "&&", "const", NULL }
static const char *const NOT_PLAIN[] = { "(", "=", "{", "*", "&", "[", NULL }
static const char *const FOLLOWS_BRACE[] = { ";", ",", ")", ".", "->", "(", "[", "{", "else", "catch", NULL }
static const char *const STMT_EDGE[] = { ";", "{", "}", ":", NULL }

#define IS(s, i, x) span_is((s), (i), (x))
#define IN(s, i, set) span_in((s), (i), (set))

static bool kind_is(TokSpan s, int i, TokenKind kind):
    const Tok *tok = span_at(s, i)
    return tok != NULL && tok->kind == kind

static bool word_ch(char ch):
    return rt_is_alnum(ch) || ch == '_'

static bool upper(char ch):
    return ch >= 'A' && ch <= 'Z'

static bool starts_upper(const Tok *tok):
    return tok != NULL && tok->len > 0 && upper(tok->text[0])

/* String and character literals with an encoding prefix, raw strings, and literal suffixes. */
static bool cpp_literal(Lexer *lx):
    const char *src = lexer_source(lx)
    size_t len = lexer_length(lx)
    size_t start = lexer_pos(lx)
    size_t k = start
    int line = lexer_line(lx)
    int col = lexer_col(lx)
    bool raw
    char quote
    if (lexer_at(lx, k) == 'u' && lexer_at(lx, k + 1u) == '8'):
        k += 2u
    else if (lexer_at(lx, k) == 'u' || lexer_at(lx, k) == 'U' || lexer_at(lx, k) == 'L'):
        k++
    raw = lexer_at(lx, k) == 'R' && lexer_at(lx, k + 1u) == '"'
    if (raw):
        k++
    quote = lexer_at(lx, k)
    if (quote != '"' && quote != '\''):
        return false
    if (raw):
        size_t open = k + 1u
        size_t delim
        size_t d
        size_t end
        bool found = false
        while (open < len && src[open] != '('):
            open++
        if (open >= len || open - k - 1u > 16u):
            return false
        delim = open - k - 1u
        for (d = k + 1u; d < open; d++):
            if (rt_is_space(src[d]) || src[d] == '\\' || src[d] == ')' || src[d] == '"'):
                return false
        for (end = open + 1u; end + delim + 1u < len; end++):
            if (src[end] == ')' && memcmp(src + end + 1u, src + k + 1u, delim) == 0 && src[end + 1u + delim] == '"'):
                found = true
                break
        if (!found):
            lexer_note(lx, line, "Unclosed string")
            lexer_bump(lx, len - start)
        else:
            lexer_bump(lx, end + delim + 2u - start)
            while (word_ch(lexer_at(lx, lexer_pos(lx)))):
                lexer_bump(lx, 1u)
        lexer_push(lx, TOK_STRING, line, col, start)
        return true
    lexer_bump(lx, k - start + 1u)
    while (lexer_pos(lx) < len):
        char c = lexer_at(lx, lexer_pos(lx))
        if (c == '\\'):
            lexer_bump(lx, 2u)
            continue
        if (c == '\n'):
            break
        lexer_bump(lx, 1u)
        if (c == quote):
            while (word_ch(lexer_at(lx, lexer_pos(lx)))):
                lexer_bump(lx, 1u)
            lexer_push(lx, quote == '\'' ? TOK_CHAR : TOK_STRING, line, col, start)
            return true
    lexer_note(lx, line, "Unclosed string")
    lexer_push(lx, quote == '\'' ? TOK_CHAR : TOK_STRING, line, col, start)
    return true

static int close_of(TokSpan code, int i, const char *left, const char *right):
    int depth = 0
    int k
    for (k = i; k < code.n; k++):
        if (IS(code, k, left)):
            depth++
        else if (IS(code, k, right) && --depth == 0):
            return k
    return -1

/* Index of the `>` that closes the `<` at `i`, or -1 when this is not a template list. */
static int angle_close(TokSpan code, int i):
    int depth = 0
    int paren = 0
    int k
    for (k = i; k < code.n; k++):
        if (IS(code, k, "(") || IS(code, k, "[")):
            paren++
        else if (IS(code, k, ")") || IS(code, k, "]")):
            if (paren == 0):
                return -1
            paren--
        else if (IS(code, k, ";") || (paren == 0 && (IS(code, k, "{") || IS(code, k, "}")))):
            return -1
        else if (paren == 0):
            if (IS(code, k, "<")):
                depth++
            else if (IS(code, k, ">")):
                depth--
            else if (IS(code, k, ">>")):
                depth -= 2
            if (depth <= 0):
                return depth == 0 ? k : -1
    return -1

static int skip_attrs(TokSpan code, int i):
    for (;;):
        int end
        if (IS(code, i, "[") && IS(code, i + 1, "[")):
            end = close_of(code, i, "[", "]")
        else if (IN(code, i, ATTR) && IS(code, i + 1, "(")):
            end = close_of(code, i + 1, "(", ")")
        else:
            return i
        if (end < 0):
            return i
        i = end + 1

static int skip_templates(TokSpan code, int i):
    for (;;):
        int end
        i = skip_attrs(code, i)
        if (IS(code, i, "export") && IS(code, i + 1, "template")):
            i++
        if (!IS(code, i, "template") || !IS(code, i + 1, "<")):
            return i
        end = angle_close(code, i + 1)
        if (end < 0):
            return i
        i = end + 1

static bool macro_ch(char ch):
    return upper(ch) || rt_is_digit(ch)

/* ^_*[A-Z][A-Z0-9]*(_[A-Z0-9]+)+_*$ */
static bool is_macro(const Tok *tok):
    size_t i = 0
    int parts = 0
    if (tok == NULL || tok->kind != TOK_IDENT):
        return false
    while (i < tok->len && tok->text[i] == '_'):
        i++
    if (i >= tok->len || !upper(tok->text[i])):
        return false
    while (i < tok->len && macro_ch(tok->text[i])):
        i++
    while (i + 1u < tok->len && tok->text[i] == '_' && macro_ch(tok->text[i + 1u])):
        i++
        parts++
        while (i < tok->len && macro_ch(tok->text[i])):
            i++
    while (i < tok->len && tok->text[i] == '_'):
        i++
    return parts > 0 && i == tok->len

static int skip_macros(TokSpan code, int i):
    while (is_macro(span_at(code, i))):
        if (!kind_is(code, i + 1, TOK_KEYWORD) && !kind_is(code, i + 1, TOK_IDENT)):
            return i
        i = skip_attrs(code, i + 1)
    return i

static int skip_requires(TokSpan code, int i):
    int k = i + 1
    if (!IS(code, i, "requires")):
        return i
    for (;;):
        if (IS(code, k, "(")):
            int end = close_of(code, k, "(", ")")
            if (end < 0):
                return i
            k = end + 1
        else if (kind_is(code, k, TOK_IDENT) || IS(code, k, "::")):
            if (IS(code, k, "::")):
                k++
            while (kind_is(code, k, TOK_IDENT)):
                k++
                if (IS(code, k, "<")):
                    int end = angle_close(code, k)
                    if (end < 0):
                        return i
                    k = end + 1
                if (!IS(code, k, "::")):
                    break
                k++
        else:
            return i
        if (IS(code, k, "&&") || IS(code, k, "||")):
            k++
            continue
        return k < code.n ? k : i

static TokSpan header_body(TokSpan code):
    TokSpan body = code.n > 0 && IS(code, code.n - 1, ":") ? span_slice(code, 0, code.n - 1) : code
    int i = skip_macros(body, 0)
    i = skip_templates(body, i)
    i = skip_requires(body, i)
    i = skip_macros(body, i)
    return span_slice(body, i, body.n)

typedef enum:
    SH_OTHER = 0
    SH_NAMESPACE
    SH_LINKAGE
    SH_AGGREGATE
    SH_LAMBDA
    SH_FUNCTION
    SH_CONTROL
Shape

typedef struct Header:
    Shape shape
    FrameKind aggregate
Header

static bool suffix_only(TokSpan code, int i):
    while (i < code.n):
        bool calls
        i = skip_attrs(code, i)
        if (i >= code.n):
            return true
        if (IS(code, i, "->") || IS(code, i, "requires")):
            return true
        if (!IN(code, i, SUFFIX)):
            return false
        calls = IS(code, i, "noexcept") || IS(code, i, "throw")
        i++
        if (calls && IS(code, i, "(")):
            int end = close_of(code, i, "(", ")")
            if (end < 0):
                return false
            i = end + 1
    return true

static bool lambda_tail(TokSpan code, int i):
    if (IS(code, i, "<")):
        int end = angle_close(code, i)
        if (end < 0):
            return false
        i = end + 1
    i = skip_attrs(code, i)
    if (IS(code, i, "(")):
        int end = close_of(code, i, "(", ")")
        if (end < 0):
            return false
        i = end + 1
    return suffix_only(code, i)

static int lambda_at(TokSpan code):
    int i
    for (i = 0; i < code.n; i++):
        int end
        if (IS(code, i, "(")):
            end = close_of(code, i, "(", ")")
            if (end < 0):
                return -1
            i = end
            continue
        if (!IS(code, i, "[")):
            continue
        end = close_of(code, i, "[", "]")
        if (end < 0):
            return -1
        if ((i == 0 || IN(code, i - 1, LAMBDA_LEAD)) && lambda_tail(code, end + 1)):
            return i
        i = end
    return -1

static int skip_macro_calls(TokSpan code, int i):
    for (;;):
        int end
        i = skip_attrs(code, i)
        if (!is_macro(span_at(code, i)) || !IS(code, i + 1, "(")):
            return i
        end = close_of(code, i + 1, "(", ")")
        if (end < 0):
            return i
        i = end + 1

static bool macro_tail(TokSpan code, int i):
    bool saw = false
    while (i < code.n):
        int next
        bool calls
        i = skip_attrs(code, i)
        if (i >= code.n):
            return saw
        if (IN(code, i, SUFFIX)):
            calls = IS(code, i, "noexcept") || IS(code, i, "throw")
            i++
            if (calls && IS(code, i, "(")):
                int end = close_of(code, i, "(", ")")
                if (end < 0):
                    return false
                i = end + 1
            continue
        next = skip_macro_calls(code, i)
        if (next == i):
            return false
        saw = true
        i = next
    return saw

static bool function_header(TokSpan body):
    int k = 0
    int params = -1
    int rest
    int c
    while (k < body.n):
        if (IS(body, k, "operator")):
            k++
            if (IS(body, k, "(") && IS(body, k + 1, ")")):
                k += 2
            else if (IS(body, k, "[") && IS(body, k + 1, "]")):
                k += 2
            else if (kind_is(body, k, TOK_PUNCT)):
                k++
            continue
        if (IS(body, k, "<")):
            int end = angle_close(body, k)
            if (end > 0):
                k = end + 1
                continue
        if (IS(body, k, "=") || IS(body, k, "{") || IS(body, k, ";") || IS(body, k, "return") || IS(body, k, "throw") || IS(body, k, ".")):
            return false
        if (IS(body, k, "[")):
            int end = close_of(body, k, "[", "]")
            if (end < 0):
                return false
            k = end + 1
            continue
        if (IS(body, k, "(")):
            int end = close_of(body, k, "(", ")")
            if (end < 0 || k == 0):
                return false
            if (IN(body, k - 1, ATTR) || IN(body, k - 1, CALLED_TYPES)):
                k = end + 1
                continue
            params = end
            break
        k++
    if (params < 0):
        return false
    rest = params + 1
    for (;;):
        int skipped = skip_macro_calls(body, rest)
        if (skipped == rest):
            break
        rest = skipped
    if (suffix_only(body, rest)):
        return true
    if (macro_tail(body, rest)):
        return true
    c = rest
    while (c < body.n && (IN(body, c, SUFFIX) || IS(body, c, "("))):
        if (IS(body, c, "(")):
            int end = close_of(body, c, "(", ")")
            if (end < 0):
                return false
            c = end + 1
        else:
            c++
    if (IS(body, c, ":")):
        return IS(body, body.n - 1, ")") || IS(body, body.n - 1, "}") || IS(body, body.n - 1, "...")
    if (IS(body, rest, "(") || IS(body, rest, "[")):
        int d = rest
        while (IS(body, d, "(") || IS(body, d, "[")):
            int end = IS(body, d, "(") ? close_of(body, d, "(", ")") : close_of(body, d, "[", "]")
            if (end < 0):
                return false
            d = end + 1
        return suffix_only(body, d)
    return false

static Header shaped(Shape shape):
    Header h
    h.shape = shape
    h.aggregate = FK_BLOCK
    return h

static Header header(TokSpan code):
    TokSpan body = header_body(code)
    int i = 0
    if (body.n == 0):
        return shaped(SH_OTHER)
    while (i < body.n && IN(body, i, LEADING)):
        if (IS(body, i, "extern") && kind_is(body, i + 1, TOK_STRING)):
            if (i + 2 == body.n):
                return shaped(SH_LINKAGE)
            i += 2
            continue
        i++
    if (IS(body, i, "namespace")):
        return shaped(SH_NAMESPACE)
    if (IN(body, i, CONTROL) || IS(body, i, "else") || IS(body, i, "do") || IS(body, i, "try")):
        return shaped(SH_CONTROL)
    if (IN(body, i, AGGREGATE)):
        FrameKind kind = IS(body, i, "enum") ? FK_ENUM : IS(body, i, "union") ? FK_UNION : FK_STRUCT
        int k = i + 1
        bool plain = true
        while (k < body.n):
            k = skip_attrs(body, k)
            if (k >= body.n):
                break
            if (IS(body, k, "<")):
                int end = angle_close(body, k)
                if (end < 0):
                    plain = false
                    break
                k = end + 1
                continue
            if (IN(body, k, NOT_PLAIN)):
                plain = false
                break
            k++
        if (plain):
            Header h = shaped(SH_AGGREGATE)
            h.aggregate = kind
            return h
    if (lambda_at(body) >= 0):
        return shaped(SH_LAMBDA)
    if (IN(body, i, NOT_FUNCTION)):
        return shaped(SH_OTHER)
    return shaped(function_header(body) ? SH_FUNCTION : SH_OTHER)

static bool label_line(TokSpan code):
    if (IS(code, 0, "case") || IS(code, 0, "default")):
        return true
    return code.n == 2 && kind_is(code, 0, TOK_IDENT) && IS(code, 1, ":")

static bool cpp_opens(TokSpan code, bool label_colon):
    if (label_line(code)):
        return false
    if (code.n == 1 && IS(code, 0, ":")):
        return !label_colon
    if (code.n == 2 && IN(code, 0, ACCESS)):
        return false
    return true

static bool split_bitfield(TokSpan code, TokSpan ahead):
    return kind_is(ahead, 0, TOK_NUMBER) && !span_has(code, "(") && header(code).shape == SH_OTHER

static BraceKind cpp_brace_kind(TokSpan code, int index, const char *hang):
    int p = index - 1
    int from = 0
    int k
    if (index <= 0):
        return hang != NULL && (strcmp(hang, "=") == 0 || strcmp(hang, ",") == 0 || strcmp(hang, "return") == 0) ? BR_INIT : BR_STMT
    if (IS(code, p, "else") || IS(code, p, "do") || IS(code, p, "try") || IS(code, p, "__try") || IS(code, p, "__except") || IS(code, p, "__finally") || IS(code, p, ";") || IS(code, p, "}")):
        return BR_STMT
    if (IS(code, p, "]")):
        int depth = 0
        for (k = p; k >= 0; k--):
            if (IS(code, k, "]")):
                depth++
            else if (IS(code, k, "[") && --depth == 0):
                return k == 0 || IN(code, k - 1, LAMBDA_LEAD) ? BR_STMT : BR_INIT
        return BR_INIT
    if (IS(code, p, ")")):
        int depth = 0
        for (k = p; k >= 0; k--):
            if (IS(code, k, ")")):
                depth++
            else if (IS(code, k, "(") && --depth == 0):
                if (IS(code, k - 1, "requires")):
                    return BR_STMT
                if (IN(code, k - 1, TYPE_WORDS) && !IS(code, k - 2, "operator")):
                    return BR_INIT
                return BR_STMT
        return BR_STMT
    if (IN(code, p, SUFFIX) && !IS(code, p, "&") && !IS(code, p, "&&")):
        TokSpan before = span_slice(code, 0, index)
        if (span_has(before, ")") || span_has(before, "]")):
            return BR_STMT
    if (IS(code, p, "requires") || is_macro(span_at(code, p))):
        return BR_STMT
    for (k = 0; k < index; k++):
        if (IS(code, k, ";") || IS(code, k, "else") || IS(code, k, "do")):
            from = k + 1
        else if (IN(code, k, CONTROL)):
            int open = k + 1
            if (IS(code, open, "constexpr")):
                open++
            if (IS(code, open, "(")):
                int end = close_of(code, open, "(", ")")
                if (end > 0 && end < index - 1):
                    from = end + 1
                    k = end
    return header(span_slice(code, from, index)).shape != SH_OTHER ? BR_STMT : BR_INIT

static bool template_only(TokSpan code):
    int start = skip_attrs(code, skip_macros(code, 0))
    int end
    if (!IS(code, start, "template") || !IS(code, start + 1, "<")):
        return false
    end = skip_templates(code, start)
    return end == code.n || IS(code, end, "requires")

static bool macro_only(TokSpan code):
    return code.n == 1 && is_macro(span_at(code, 0))

/* ^_*[A-Z][A-Z0-9_]+$ followed by one or two argument lists. */
static bool macro_call(TokSpan code):
    const Tok *name = span_at(code, 0)
    size_t i = 0
    int end
    if (name == NULL || name->kind != TOK_IDENT || !IS(code, 1, "(")):
        return false
    while (i < name->len && name->text[i] == '_'):
        i++
    if (i + 1u >= name->len || !upper(name->text[i])):
        return false
    for (i++; i < name->len; i++):
        if (!macro_ch(name->text[i]) && name->text[i] != '_'):
            return false
    end = close_of(code, 1, "(", ")")
    if (end > 0 && IS(code, end + 1, "(")):
        end = close_of(code, end + 1, "(", ")")
    return end == code.n - 1

/* The tokens after the last ; or unclosed { in code. */
static TokSpan innermost(TokSpan code):
    int depth = 0
    int k
    for (k = code.n - 1; k >= 0; k--):
        if (IS(code, k, "}") || IS(code, k, ")")):
            depth++
        else if (IS(code, k, "{") || IS(code, k, "(")):
            if (depth == 0):
                return span_slice(code, k + 1, code.n)
            depth--
        else if (IS(code, k, ";") && depth == 0):
            return span_slice(code, k + 1, code.n)
    return code

static bool open_control(TokSpan code):
    int i = IS(code, 0, "}") ? 1 : 0
    if (IS(code, i, "else") || IS(code, i, "do")):
        i++
        if (i == code.n):
            return true
    if (!IN(code, i, CONTROL) || IS(code, i, "catch")):
        return false
    i++
    if (IS(code, i, "constexpr")):
        i++
    return IS(code, i, "(") && close_of(code, i, "(", ")") == code.n - 1

/* A declaration-like function header, as opposed to a call. */
static bool declares(TokSpan statement):
    TokSpan body = header_body(statement)
    int open = 0
    const Tok *name
    while (open < body.n && !IS(body, open, "(")):
        open++
    if (open == 0 || open >= body.n):
        return false
    name = span_at(body, open - 1)
    if (is_macro(name)):
        return false
    return open > 1 || (name->kind == TOK_IDENT && starts_upper(name))

static bool type_only(TokSpan code):
    int i = skip_templates(code, skip_macros(code, 0))
    bool saw_spec = false
    bool complete_type = false
    bool named = false
    bool templ = false
    bool qualified = false
    while (i < code.n && IN(code, i, SPECIFIERS)):
        saw_spec = true
        if (IN(code, i, TYPE_WORDS)):
            complete_type = true
        i++
    if (i >= code.n):
        return saw_spec
    while (i < code.n):
        const Tok *tok = span_at(code, i)
        if (kind_is(code, i, TOK_IDENT) || IN(code, i, TYPE_WORDS) || IS(code, i, "void")):
            if (!qualified && tok != NULL && tok->kind == TOK_IDENT && !IN(code, i, TYPE_WORDS) && (complete_type || (named && tok->kind == TOK_IDENT))):
                return false
            if (IN(code, i, TYPE_WORDS)):
                complete_type = true
            named = true
            qualified = false
            i++
            if (IS(code, i, "<")):
                int end = angle_close(code, i)
                if (end < 0):
                    return false
                templ = true
                i = end + 1
            if (IS(code, i, "::")):
                i++
                qualified = true
                continue
            break
        if (IS(code, i, "::")):
            i++
            qualified = true
            continue
        return false
    while (i < code.n && IN(code, i, TYPE_TAIL)):
        i++
    return named && i == code.n && (saw_spec || templ || span_has(code, "::"))

static bool whole_decl(TokSpan code):
    TokSpan body = header_body(code)
    if (body.n <= 1):
        return false
    if (IS(body, 0, "typedef")):
        return !type_only(span_slice(body, 1, body.n))
    return IS(body, 0, "friend") || IS(body, 0, "using")

static bool header_ends(TokSpan statement):
    int i = 0
    if (IS(statement, 0, "else")):
        i = 1
    if (!IN(statement, i, CONTROL) && !IS(statement, i, "catch")):
        return false
    i++
    if (IS(statement, i, "constexpr")):
        i++
    if (!IS(statement, i, "(")):
        return false
    return close_of(statement, i, "(", ")") == statement.n - 1

static bool declarator_header(TokSpan statement):
    TokSpan body
    int open = -1
    int i
    const Tok *name
    if (header(statement).shape != SH_FUNCTION):
        return false
    body = header_body(statement)
    if (!function_header(body)):
        return false
    for (i = 0; i < body.n; i++):
        if (IS(body, i, "(")):
            open = i
            break
        if (IS(body, i, "<")):
            int end = angle_close(body, i)
            if (end > 0):
                i = end
    name = span_at(body, open - 1)
    return open > 1 && name != NULL && name->kind == TOK_IDENT && !is_macro(name)

static bool cpp_continues(TokSpan code, TokSpan ahead, TokSpan statement):
    int last = code.n - 1
    TokSpan body
    if (macro_only(code)):
        return true
    if (ahead.n == 0):
        return false
    if (template_only(statement)):
        return true
    if (IS(ahead, 0, "{")):
        Shape shape = header(statement).shape
        if (shape == SH_CONTROL || shape == SH_NAMESPACE || shape == SH_LINKAGE || shape == SH_AGGREGATE):
            return true
        if ((shape == SH_FUNCTION || shape == SH_LAMBDA) && statement.n > 0 && ahead.t[0].col == statement.t[0].col):
            int i
            for (i = 0; i < statement.n; i++):
                if (statement.t[i].kind == TOK_KEYWORD || IS(statement, i, "::") || IS(statement, i, "[")):
                    return true
    if (macro_call(code) && statement.n > code.n && !declarator_header(statement)):
        return true
    if (IN(ahead, 0, JOINERS)):
        return true
    if (IS(code, last, "||")):
        return true
    if (IS(code, last, "&&")):
        bool ref = IN(code, last - 1, REF_BEFORE) && declarator_header(statement)
        if (!ref):
            return true
    if (ahead.n > 0 && statement.n > 0 && ahead.t[0].col > statement.t[0].col):
        if (kind_is(ahead, 0, TOK_STRING) && (kind_is(code, last, TOK_STRING) || is_macro(span_at(code, last)))):
            return true
        if (kind_is(code, last, TOK_STRING) && is_macro(span_at(ahead, 0))):
            return true
    if (IS(ahead, 0, "[") && !IS(ahead, 1, "[")):
        return true
    if (IS(ahead, 0, "(") && IS(code, 0, "[") && IS(code, last, "]")):
        return true
    if (IS(ahead, 0, "::") && ahead.t[0].col > (statement.n > 0 ? statement.t[0].col : 0)):
        return true
    if (ahead.t[0].col > (code.n > 0 ? code.t[0].col : 0) && !IS(ahead, 0, ";") && !IS(ahead, 0, "}") && (open_control(code) || macro_call(code))):
        return true
    if (IN(code, last, SPECIFIERS) && span_has(statement, "->") && function_header(header_body(statement))):
        return true
    if (IS(code, last, ")") && ahead.n > 0 && ahead.t[0].col > (statement.n > 0 ? statement.t[0].col : 0)
          && !IS(ahead, 0, ";") && !IS(ahead, 0, "{") && !IS(ahead, 0, "else")
          && (header_ends(statement) || header_ends(code) || span_has(code, "("))):
              return true
    if (IS(code, last, ")") && IN(ahead, 0, NEXT_SUFFIX)):
        return function_header(header_body(statement))
    if (IS(code, last, ")") && (IS(ahead, 0, "const") || IS(ahead, 0, "volatile")) && (ahead.n <= 2 || IN(ahead, 1, AFTER_CONST))):
        return function_header(header_body(statement))
    if ((IS(code, last, ")") || IN(code, last, SUFFIX)) && ahead.n > 0 && is_macro(span_at(ahead, 0)) && IS(ahead, 1, "(")
          && declarator_header(statement)
          && (ahead.t[0].col > (statement.n > 0 ? statement.t[0].col : 0) || IS(ahead, ahead.n - 1, ":"))):
              return true
    if (IS(code, last, ")") && IS(ahead, 0, "try") && IS(ahead, 1, ":") && ahead.n > 2 && declares(statement) && function_header(header_body(statement))):
        return true
    if (code.n == 2 && IS(code, 0, "extern") && kind_is(code, 1, TOK_STRING)):
        return true
    if (IS(code, last, "operator")):
        return true
    if (IS(code, last, ":") && split_bitfield(code, ahead)):
        return true
    body = header_body(statement)
    if ((kind_is(ahead, 0, TOK_IDENT) || IS(ahead, 0, "operator") || IS(ahead, 0, "~")) && !whole_decl(statement)
          && type_only(IS(body, 0, "typedef") ? span_slice(body, 1, body.n) : statement)):
              return true
    {
        int lead = 0
        TokSpan typed
        while (lead < statement.n && is_macro(span_at(statement, lead))):
            lead++
        typed = span_slice(statement, lead, statement.n)
        if (lead > 0 && (kind_is(ahead, 0, TOK_IDENT) || IS(ahead, 0, "operator"))
                && (type_only(typed) || (typed.n == 1 && kind_is(typed, 0, TOK_IDENT) && (IS(ahead, 1, "(") || IS(ahead, 1, ";"))))):
                    return true
    }
    if (body.n == 1 && code.n == 1 && kind_is(body, 0, TOK_IDENT) && kind_is(ahead, 0, TOK_IDENT)
          && (IN(ahead, 1, DECLARATOR) || IS(ahead, 1, ";") || IS(ahead, 1, "[") || ahead.n == 1)):
              return true
    return false

static bool cpp_finished(TokSpan code, TokSpan statement, TokSpan ahead):
    int last = code.n - 1
    if (code.n == 0):
        return false
    if (IS(code, last, "||") || IS(code, last, ",")):
        return false
    if (IS(code, last, "&&")):
        TokSpan body = header_body(statement)
        int open = 0
        bool named
        while (open < body.n && !IS(body, open, "(")):
            open++
        named = open > 1 && function_header(body)
        if (!named):
            return false
        if (ahead.n > 0 && !IS(ahead, 0, "{") && !IS(ahead, 0, ":") && !IS(ahead, 0, ";") && ahead.t[0].col > (code.n > 0 ? code.t[0].col : 0)):
            return false
        return true
    if (IS(code, last, ":") && !cpp_opens(code, false)):
        return true
    if (IS(code, last, "...")):
        return true
    if (IN(code, last, REF)):
        if (IN(code, last - 1, REF_BEFORE)):
            int start = statement.n > 0 ? statement.t[0].col : 0
            TokSpan body
            int open
            if (ahead.n > 0 && ahead.t[0].col > start):
                return false
            body = header_body(statement)
            open = 0
            while (open < body.n && !IS(body, open, "(")):
                open++
            if (open > 0 && open < body.n):
                const Tok *name = span_at(body, open - 1)
                if (name != NULL && name->kind == TOK_IDENT && !is_macro(name) && (open > 1 || starts_upper(name)) && function_header(body)):
                    return true
        if (!IS(code, last, "&&") && (IS(statement, 0, "using") || IS(statement, 0, "typedef") || span_has(statement, "->"))):
            return true
    if (IS(code, last - 1, "operator") && kind_is(code, last, TOK_PUNCT)):
        return true
    if (IS(code, last, ">") || IS(code, last, ">>")):
        int k
        for (k = 0; k < statement.n; k++):
            int end
            if (!IS(statement, k, "<")):
                continue
            end = angle_close(statement, k)
            if (end == statement.n - 1):
                return true
            if (end > 0):
                k = end
        return false
    return false

static int brace_open(TokSpan code):
    int depth = 0
    int k
    for (k = code.n - 1; k >= 0; k--):
        if (IS(code, k, "}")):
            depth++
        else if (IS(code, k, "{") && --depth == 0):
            return k
    return -1

static bool is_type_tail(TokSpan statement):
    TokSpan body = header_body(statement)
    int names = 0
    int i
    if (body.n == 0):
        return true
    for (i = 0; i < body.n; i++):
        if (body.t[i].kind == TOK_IDENT):
            names++
        else if (body.t[i].kind != TOK_KEYWORD && !IS(body, i, "*")):
            return false
    return names <= 1 && (names == 0 || IN(body, 0, AGGREGATE))

static void cpp_frame(TokSpan code, FrameShape *shape, bool has_top, FrameKind top, bool inherited):
    Header h = header(code)
    (void)has_top
    (void)top
    (void)inherited
    shape->kind = h.shape == SH_AGGREGATE ? h.aggregate : FK_BLOCK
    shape->semi_on_close = h.shape == SH_AGGREGATE
    shape->wants_tail = false
    shape->value_semi = h.shape == SH_LAMBDA

static bool cpp_force_open(TokSpan code, bool has_top, FrameKind top, TokSpan statement):
    (void)has_top
    (void)top
    if (statement.n == code.n || !IS(code, code.n - 1, ":") || !label_line(code)):
        return false
    return header(statement).shape != SH_OTHER

static const char *cpp_terminator(const char *term, const LineView *line):
    TokSpan code = line->code
    TokSpan ahead = line->ahead
    TokSpan statement = line->statement
    if (strcmp(term, ";") == 0 && IS(code, code.n - 1, "}")):
        int open = brace_open(statement)
        if (open > 0):
            TokSpan head = innermost(span_slice(statement, 0, open))
            Shape shape = header(head).shape
            if (shape == SH_CONTROL || shape == SH_NAMESPACE || shape == SH_LINKAGE):
                return ""
            if (span_has(head, "__try") || span_has(head, "__except") || span_has(head, "__finally")):
                return ""
            if (shape == SH_FUNCTION):
                bool call = kind_is(head, 0, TOK_IDENT) && IS(head, 1, "(") && !starts_upper(span_at(head, 0))
                int end = call ? close_of(head, 1, "(", ")") : -1
                if (!call || (end > 0 && end < head.n - 1)):
                    return ""
            if (head.n == 1 && is_macro(span_at(head, 0))):
                return ""
    if (strcmp(term, ",") == 0 && IS(ahead, 0, "}")):
        return ""
    if (strcmp(term, ";") == 0 && IS(code, code.n - 1, "}") && span_has(code, "{")):
        int open = brace_open(statement)
        if (open > 0 && header(span_slice(statement, 0, open)).shape == SH_FUNCTION):
            return ""
    if (term[0] != '\0' || !line->open):
        return term
    if (statement.n > code.n && !cpp_continues(code, ahead, statement)):
        if ((kind_is(ahead, 0, TOK_IDENT) || kind_is(ahead, 0, TOK_KEYWORD)) && !IS(ahead, 0, "else") && !IS(ahead, 0, "while")
                && !IS(code, 0, "else") && !span_has(code, "(") && !is_type_tail(statement)):
                    return ";"
    if (code.n == 2 && IN(code, 0, AGGREGATE) && kind_is(code, 1, TOK_IDENT) && ahead.n > 0 && !IS(ahead, 0, "{") && !IS(ahead, 0, ":")):
        return ";"
    if (IS(ahead, 0, "[") && IS(ahead, 1, "[") && skip_attrs(code, 0) < code.n && !template_only(code) && !macro_only(code)):
        return ";"
    if (statement.n > code.n && IS(code, 0, "[") && !IS(code, 1, "[") && close_of(code, 0, "[", "]") == code.n - 1 && ahead.n > 0 && !cpp_continues(code, ahead, statement)):
        return ";"
    return term

static bool case_before(TokSpan code, int colon):
    int k
    if (IS(code, colon - 1, "default")):
        return true
    for (k = colon - 1; k >= 0 && k > colon - 8; k--):
        if (IS(code, k, "case")):
            return true
        if (IS(code, k, ";") || IS(code, k, "{") || IS(code, k, "}")):
            return false
    return false

static bool ctor_list(TokSpan code, int open):
    int depth = 0
    int k
    for (k = open - 1; k >= 0; k--):
        if (IS(code, k, ")") || IS(code, k, "}")):
            depth++
        else if (IS(code, k, "(") || IS(code, k, "{")):
            if (depth == 0):
                return false
            depth--
        else if (depth == 0):
            if (IS(code, k, ";")):
                return false
            if (IS(code, k, ":")):
                return IS(code, k - 1, ")") || IN(code, k - 1, SUFFIX)
    return false

static int statement_start(const HostView *view, int index):
    TokSpan code = view->code
    int k = index - 1
    while (k >= 0):
        if (IS(code, k, ";") || IS(code, k, "{")):
            break
        if (IS(code, k, "}")):
            int open = view->match_back(view->ctx, k, "}", "{")
            const Tok *before
            if (open < 0):
                break
            before = span_at(code, open - 1)
            if (before != NULL && (IS(code, k + 1, ",") || (k + 1 == index && before->kind == TOK_IDENT && ctor_list(code, open)))):
                k = open - 1
                continue
            break
        if (IS(code, k, ")") || IS(code, k, "]")):
            bool paren = IS(code, k, ")")
            int open = view->match_back(view->ctx, k, paren ? ")" : "]", paren ? "(" : "[")
            if (open < 0):
                break
            if (paren && k + 1 < index && (IN(code, open - 1, CONTROL) || (IS(code, open - 1, "constexpr") && IS(code, open - 2, "if")))):
                break
            if (paren && k + 1 < index && macro_call(span_slice(code, open - 1, k + 1))):
                if (!IS(code, k + 1, "(") && !IS(code, k + 1, "[") && !IS(code, k + 1, ".") && !IS(code, k + 1, "->") && !IS(code, k + 1, "::") && !IS(code, k + 1, ",") && !IS(code, k + 1, "{")):
                    break
            k = open - 1
            continue
        if ((IS(code, k, "else") || IS(code, k, "do")) && k + 1 < index):
            break
        if (IS(code, k, ":") && (IN(code, k - 1, ACCESS) || case_before(code, k))):
            break
        k--
    return k + 1

static BraceRole function_role(TokSpan code, int after, TokSpan head):
    if (IS(code, after, ",") || IS(code, after, "{")):
        return ROLE_INIT
    return IS(code, after, ";") && macro_call(head) ? ROLE_KEEP : ROLE_COLON

static BraceRole cpp_brace(const HostView *view, int index):
    TokSpan code = view->code
    int p = index - 1
    TokSpan head
    int close
    int after
    Header h
    if (span_at(code, p) == NULL):
        return ROLE_KEEP
    if (IS(code, p, ";") || IS(code, p, "{") || (IS(code, p, "}") && !ctor_list(code, view->match_back(view->ctx, p, "}", "{")))):
        return ROLE_KEEP
    if (IS(code, p, ":") && (IN(code, p - 1, ACCESS) || case_before(code, p))):
        return ROLE_KEEP
    head = span_slice(code, statement_start(view, index), index)
    close = view->match(view->ctx, index, "{", "}")
    if (close < 0):
        return ROLE_KEEP
    after = close + 1
    h = header(head)
    switch (h.shape):
        case SH_LAMBDA:
            {
                TokSpan body = header_body(head)
                int at = lambda_at(body)
                return IS(code, after, ";") && (IS(body, at - 1, "=") || IS(body, at - 1, "return")) ? ROLE_COLON : ROLE_KEEP
            }
        case SH_AGGREGATE:
            if (!IS(code, after, ";")):
                return ROLE_KEEP
            if (view->directive_between != NULL && view->directive_between(view->ctx, code.t[p].end, code.t[index].start)):
                return ROLE_KEEP
            return ROLE_COLON
        case SH_NAMESPACE:
        case SH_LINKAGE:
            if (view->directive_between != NULL && view->directive_between(view->ctx, code.t[p].end, code.t[index].start)):
                return ROLE_KEEP
            return ROLE_COLON
        case SH_CONTROL:
            return ROLE_COLON
        case SH_FUNCTION:
            {
                BraceRole role = function_role(code, after, head)
                if (role == ROLE_COLON && view->directive_between != NULL && view->directive_between(view->ctx, code.t[p].end, code.t[index].start)):
                    return ROLE_KEEP
                return role
            }
        case SH_OTHER:
        default:
            break
    if (is_macro(span_at(code, p)) && head.n == 1):
        return ROLE_KEEP
    return ROLE_INIT

static bool blank(char ch):
    return ch == ' ' || ch == '\t'

/* Move a constructor-list colon that ends a line onto the next line. */
static const char *move_colon(Arena *arena, const char *text, size_t n, size_t *out_n):
    Buf buf
    size_t i = 0
    const char *out
    buf_init(&buf)
    while (i < n):
        size_t width = 0
        if (text[i] == ')'):
            width = 1u
        else if (rt_starts(text + i, n - i, "noexcept")):
            width = 8u
        else if (rt_starts(text + i, n - i, "const")):
            width = 5u
        if (width > 0):
            size_t k = i + width
            while (k < n && blank(text[k])):
                k++
            if (k < n && text[k] == ':'):
                k++
                while (k < n && blank(text[k])):
                    k++
                if (k < n && text[k] == '\n'):
                    size_t pad = k + 1u
                    size_t end = pad
                    while (end < n && blank(text[end])):
                        end++
                    buf_append(&buf, text + i, width)
                    buf_putc(&buf, '\n')
                    buf_append(&buf, text + pad, end - pad)
                    buf_puts(&buf, ": ")
                    i = end
                    continue
        buf_putc(&buf, text[i])
        i++
    *out_n = buf.len
    out = buf_arena(&buf, arena)
    buf_free(&buf)
    return out

static bool line_has_text(const char *s, size_t n):
    size_t i
    for (i = 0; i < n; i++):
        if (!rt_is_space(s[i])):
            return true
    return false

static size_t lead_width(const char *s, size_t n):
    size_t i = 0
    while (i < n && blank(s[i])):
        i++
    return i

static size_t line_end(const char *s, size_t n, size_t from):
    while (from < n && s[from] != '\n'):
        from++
    return from

/* Put a multi-line header's later lines relative to its first line. */
static const char *cpp_header_text(Arena *arena, const char *raw, size_t raw_n, size_t *out_n):
    size_t n = 0
    const char *text = move_colon(arena, raw, raw_n, &n)
    size_t first = line_end(text, n, 0)
    size_t at
    size_t base = 0
    bool seen = false
    Buf buf
    const char *out
    if (first >= n):
        *out_n = n
        return text
    for (at = first + 1u;; at = line_end(text, n, at) + 1u):
        size_t end = line_end(text, n, at)
        if (line_has_text(text + at, end - at)):
            size_t w = lead_width(text + at, end - at)
            if (!seen || w < base):
                base = w
            seen = true
        if (end >= n):
            break
    buf_init(&buf)
    buf_append(&buf, text, first)
    for (at = first + 1u;; at = line_end(text, n, at) + 1u):
        size_t end = line_end(text, n, at)
        buf_putc(&buf, '\n')
        if (line_has_text(text + at, end - at)):
            size_t w = lead_width(text + at, end - at)
            size_t body = at
            while (body < end && rt_is_space(text[body])):
                body++
            buf_repeat(&buf, ' ', w - base)
            buf_append(&buf, text + body, end - body)
        else:
            buf_append(&buf, text + at, end - at)
        if (end >= n):
            break
    *out_n = buf.len
    out = buf_arena(&buf, arena)
    buf_free(&buf)
    return out

static Header host_header(const HostView *view, int start, int brace):
    return header(span_slice(view->code, start, brace))

static bool cpp_label(TokSpan code, int i):
    return spaced_base_label(code, i) || (IN(code, i, ACCESS) && IS(code, i + 1, ":"))

static bool cpp_not_case(TokSpan code, int i):
    return IS(code, i, "default") && !IS(code, i + 1, ":")

static bool cpp_enum_body(const HostView *view, int start, int brace):
    Header h = host_header(view, start, brace)
    return h.shape == SH_AGGREGATE && h.aggregate == FK_ENUM

static bool cpp_aggregate(const HostView *view, int start, int brace):
    return host_header(view, start, brace).shape == SH_AGGREGATE

static bool cpp_drop_after(const HostView *view, int start, int brace, const Tok *next):
    return tok_text_is(next, ";") && host_header(view, start, brace).shape == SH_LAMBDA

static bool cpp_control_joins(const HostView *view, int index, int start):
    TokSpan code = view->code
    TokSpan before
    if (!IS(code, index, "try") || !IS(code, index - 1, ")")):
        return false
    before = span_slice(code, start, index)
    return declares(before) && function_header(header_body(before))

static bool cpp_line_break(const HostView *view, int index, int start):
    TokSpan code = view->code
    TokSpan head
    Shape shape
    int open
    const Tok *here = span_at(code, index)
    const Tok *prev = span_at(code, index - 1)
    if (index > start && here != NULL && prev != NULL && here->line > prev->line):
        bool attribute = IS(code, index, "[") && IS(code, index + 1, "[")
        if (attribute || (!IS(code, index, "(") && !IS(code, index, "[") && !IS(code, index, "{") && !IS(code, index, ".") && !IS(code, index, "->") && !IS(code, index, "::") && !IS(code, index, ",") && !IS(code, index, ";") && !IS(code, index, ")") && !IS(code, index, "]"))):
            TokSpan prior = span_slice(code, start, index)
            if (macro_call(prior) || (prior.n == 1 && is_macro(span_at(prior, 0)))):
                return true
    if (!IS(code, index - 1, "}") || IN(code, index, FOLLOWS_BRACE)):
        return false
    open = view->match_back(view->ctx, index - 1, "}", "{")
    if (open <= start):
        return false
    head = span_slice(code, start, open)
    if (head.n == 1 && is_macro(span_at(head, 0))):
        return true
    shape = header(head).shape
    return shape == SH_FUNCTION || shape == SH_CONTROL || shape == SH_NAMESPACE || shape == SH_LINKAGE

static bool cpp_keep_semi(const HostView *view, int index):
    TokSpan code = view->code
    const Tok *prev = span_at(code, index - 1)
    const Tok *before = span_at(code, index - 2)
    const Tok *next = span_at(code, index + 1)
    int start
    int from
    int end
    if (is_macro(prev) && (before == NULL || before->line < prev->line || IN(code, index - 2, STMT_EDGE))):
        return true
    if (prev == NULL):
        return false
    if (IS(code, index - 1, "}")):
        int open = view->match_back(view->ctx, index - 1, "}", "{")
        if (open > 0 && macro_call(span_slice(code, statement_start(view, open), open))):
            return true
        if (open >= 0 && header(span_slice(code, statement_start(view, open), open)).shape == SH_AGGREGATE):
            return true
    if (next == NULL || IS(code, index + 1, "}")):
        return false
    /* Keep a semicolon that the forward pass would read as a continuation. */
    start = statement_start(view, index)
    from = index - 1
    while (from > start && code.t[from - 1].line == prev->line):
        from--
    end = index + 1
    while (end < code.n && code.t[end].line == next->line && !IS(code, end, ";") && !IS(code, end, "{")):
        end++
    if (end == index + 1):
        end++
    return cpp_continues(span_slice(code, from, index), span_slice(code, index + 1, end), span_slice(code, start, index))

static size_t skip_space(const char *s, size_t n, size_t i):
    while (i < n && rt_is_space(s[i])):
        i++
    return i

static bool cpp_flat_statement(const char *s, size_t n):
    size_t i = skip_space(s, n, 0)
    size_t k
    if (i >= n):
        return false
    if (rt_starts(s + i, n - i, "template")):
        k = skip_space(s, n, i + 8u)
        if (k < n && s[k] == '<'):
            return true
    if (rt_starts(s + i, n - i, "export")):
        k = skip_space(s, n, i + 6u)
        if (k > i + 6u && rt_starts(s + k, n - k, "template")):
            return true
    if (rt_starts(s + i, n - i, "extern")):
        k = skip_space(s, n, i + 6u)
        if (k > i + 6u && k < n && s[k] == '"'):
            return true
    if (rt_starts(s + i, n - i, "[[")):
        return true
    k = i
    while (k < n && s[k] == '_'):
        k++
    if (k >= n || !upper(s[k])):
        return false
    while (k < n && macro_ch(s[k])):
        k++
    if (k >= n || s[k] != '_'):
        return false
    while (k < n && (macro_ch(s[k]) || s[k] == '_')):
        k++
    while (k < n && blank(s[k])):
        k++
    return k < n && s[k] == '\n'

const Hooks CPP_HOOKS = {
  .lex = {
    .block_comments = true,
    .digit_separator = '\'',
    .number_suffix = SUFFIX_CPP,
    .unicode_ident_start = true,
    .unicode_escape = true,
    .operators = OPERATORS,
    .noperators = sizeof OPERATORS / sizeof OPERATORS[0],
    .token = cpp_literal,
  },
  .layout = {
    .directive_indent = true,
    .ternary = true,
    .opens = cpp_opens,
    .brace_kind = cpp_brace_kind,
    .comma_body = layout_base_comma_body,
    .force_open = cpp_force_open,
    .not_block = split_bitfield,
    .continues = cpp_continues,
    .finished = cpp_finished,
    .terminator = cpp_terminator,
    .whole_header = true,
    .frame = cpp_frame,
  },
  .spaced = {
    .control_breaks = true,
    .control_joins = cpp_control_joins,
    .line_break = cpp_line_break,
    .keep_semi = cpp_keep_semi,
    .header = cpp_header_text,
    .enum_body = cpp_enum_body,
    .drop_after = cpp_drop_after,
    .aggregate = cpp_aggregate,
    .brace = cpp_brace,
    .inline_colon = true,
    .label = cpp_label,
    .not_case = cpp_not_case,
    .keep_strings = true,
    .bare_body = true,
    .keep_empty = true,
    .open_mark = "/*offside:open*/",
    .statement = move_colon,
    .flat_statement = cpp_flat_statement,
  },
}
