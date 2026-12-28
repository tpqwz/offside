import type { Hooks } from "./hooks.ts";
import { C_HOOKS } from "./langs/c.ts";
import { CPP_HOOKS } from "./langs/cpp.ts";
import { OBJC_HOOKS } from "./langs/objc.ts";
import { RUST_HOOKS } from "./langs/rust.ts";
import { JAVA_HOOKS } from "./langs/java.ts";
import { JAVASCRIPT_HOOKS } from "./langs/javascript.ts";
import { KOTLIN_HOOKS } from "./langs/kotlin.ts";
import { PASCAL_HOOKS } from "./langs/pascal.ts";
import { ZIG_HOOKS } from "./langs/zig.ts";
import type { LangId, Profile } from "./types.ts";

const C_KEYWORDS = [
  "auto", "break", "case", "char", "const", "continue", "default", "do",
  "double", "else", "enum", "extern", "float", "for", "goto", "if", "inline",
  "int", "long", "register", "restrict", "return", "short", "signed", "sizeof",
  "static", "struct", "switch", "typedef", "union", "unsigned", "void",
  "volatile", "while", "_Bool", "_Complex", "_Imaginary",
  // C11
  "_Alignas", "_Alignof", "_Atomic", "_Generic", "_Noreturn", "_Static_assert", "_Thread_local",
  // C23 keywords, plus the header spellings compilers accept as macros or keywords
  "alignas", "alignof", "bool", "constexpr", "false", "nullptr", "static_assert",
  "thread_local", "true", "typeof", "typeof_unqual", "_BitInt",
  // GNU / MSVC spellings that show up in real headers
  "asm", "__asm__", "__attribute__", "__attribute", "__declspec", "__typeof__",
  "__typeof_unqual__", "__auto_type", "__volatile__", "__inline__", "__restrict__",
  "__extension__", "__label__", "__thread", "__alignof__", "__alignof", "__complex__",
  "__real__", "__imag__", "__int128", "__signed__", "__unsigned__",
];

const PASCAL_KEYWORDS = [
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
];

const JAVA_KEYWORDS = [
  "abstract", "assert", "boolean", "break", "byte", "case", "catch", "char",
  "class", "const", "continue", "default", "do", "double", "else", "enum",
  "extends", "final", "finally", "float", "for", "goto", "if", "implements",
  "import", "instanceof", "int", "interface", "long", "native", "new",
  "package", "private", "protected", "public", "return", "short", "static",
  "strictfp", "super", "switch", "synchronized", "this", "throw", "throws",
  "transient", "try", "void", "volatile", "while", "record", "var", "yield",
  "sealed", "permits", "when",
];

const JS_KEYWORDS = [
  "break", "case", "catch", "class", "const", "continue", "debugger",
  "default", "delete", "do", "else", "export", "extends", "finally", "for",
  "function", "if", "import", "in", "instanceof", "let", "new", "return",
  "super", "switch", "this", "throw", "try", "typeof", "var", "void", "while",
  "with", "yield", "async", "await", "of",
];

const ZIG_KEYWORDS = [
  "addrspace", "align", "allowzero", "and", "anyframe", "anytype", "asm",
  "break", "callconv", "catch", "comptime", "const", "continue", "defer",
  "else", "enum", "errdefer", "error", "export", "extern", "fn", "for", "if",
  "inline", "linksection", "noalias", "noinline", "nosuspend", "opaque", "or",
  "orelse", "packed", "pub", "resume", "return", "struct", "suspend", "switch",
  "test", "threadlocal", "try", "union", "unreachable", "usingnamespace", "var", "volatile", "while",
];

const C_PROGRAM = `#include <stdio.h>

struct Point:
    int x
    int y

int dist2(struct Point p):
    return p.x * p.x + p.y * p.y

int main(void):
    struct Point p = {1, 2}
    int n = dist2(p)

    if (n > 0):
        printf("n = %d\\n", n)
    else:
        printf("zero\\n")

    for (int i = 0; i < n && i < 3; i++):
        printf("i=%d\\n", i)

    switch (n):
        case 5:
            puts("five")
            break
        default:
            puts("other")

    int flag = n > 1 ? 1 : 0
    printf("flag %d\\n", flag)
    return 0
`;

const C_EDGES = `#include <stdio.h>

int main(void):
    printf("a:b %s\\n",
        "still one call")

    char c = ':'
    int t = 1 > 0 ?
        2 :
        3

    error:
        /* label, not a block */
        return c == ':' ? t : 0
`;

const JAVA_PROGRAM = `class Greeter:
    String hello(String name):
        if (name == null || name.isEmpty()):
            return "hello"
        return "hello, " + name

    public static void main(String[] args):
        Greeter g = new Greeter()
        for (String s : args):
            System.out.println(g.hello(s))
        if (args.length == 0):
            System.out.println(g.hello("world"))
`;

const JAVA_EDGES = `record Pair(int a, int b):
    int sum():
        return a + b

class App:
    static int pick(boolean flag):
        return flag ?
            1 :
            0
`;

const JS_PROGRAM = `function greet(name):
    if (!name):
        return "hello"
    return \`hello, \${name}\`

const summarize = (items) =>:
    let n = 0
    for (const item of items):
        n += item.length
    return n

console.log(greet("ada"))
console.log(summarize(["layout", "tokens"]))
`;

const JS_EDGES = `function poem():
    const text = \`line one
line two
line \${1 + 1}\`
    return text

const bump = (x) =>:
    return x + 1
`;

const ZIG_PROGRAM = `const std = @import("std")

const Point = struct:
    x: i32,
    y: i32,

    pub fn manhattan(self: Point) i32:
        var ax: i32 = self.x
        if (ax < 0):
            ax = -ax
        return ax + self.y

pub fn add(a: i32, b: i32) i32:
    return a + b

pub fn main() void:
    const p = Point{ .x = 1, .y = 2 }
    var i: i32 = 0
    while (i < 3) : (i += 1):
        if (i == 1):
            continue
    const message =
        \\\\hello
        \\\\zig
    _ = message
    _ = p.manhattan()
    _ = add(1, 2)
    _ = std

test "add":
    try std.testing.expect(add(2, 2) == 4)
`;

const ZIG_EDGES = `pub fn pick(n: i32) i32:
    const x = blk:
        break :blk n
    return switch (n):
        0 => 0,
        1 => x,
        else => n
`;

const KOTLIN_KEYWORDS = [
  "abstract", "actual", "annotation", "as", "break", "by", "catch", "class",
  "companion", "const", "constructor", "continue", "crossinline", "data", "do",
  "else", "enum", "expect", "external", "false", "finally", "for", "fun", "get",
  "if", "import", "in", "infix", "init", "inline", "inner", "interface",
  "internal", "is", "lateinit", "noinline", "null", "object", "open", "operator",
  "out", "override", "package", "private", "protected", "public", "reified",
  "return", "sealed", "set", "super", "suspend", "tailrec", "this", "throw",
  "true", "try", "typealias", "val", "value", "var", "vararg", "when", "where",
  "while",
];

const KOTLIN_PROGRAM = `fun greet(name: String?): String:
    if (name == null || name.isEmpty()):
        return "hello"
    return "hello, $name"

fun main():
    println(greet("ada"))
    val items = listOf("layout", "tokens")
    val n = items.map { it.length }.sum()
    val label = when (items.size):
        0 -> "empty"
        1 -> "one"
        else -> "many"
    println(n)
    println(label)
`;

const KOTLIN_EDGES = `class Box:
    var n: Int = 0
    fun bump(): Int:
        n += 1
        return n

fun pick(flag: Boolean?): Int:
    val on = flag ?: false
    val word = "sum is \${1 + 1}"
    return if (on) word.length else 0

fun counter(): Int:
    val box = object:
        var n = 0
        fun bump(): Int:
            n += 1
            return n
    return box.bump()
`;

const PASCAL_PROGRAM = `{$mode objfpc}{$H+}

program Demo:

    function Sign(N: Integer): Integer:
        if N < 0 then:
            Sign := -1
        else:
            Sign := 1

    if Sign(2) <> 1 then Halt(1)
    WriteLn('ok')
`;

const PASCAL_UNIT = `{$mode objfpc}{$H+}

unit Boxes

interface

type
    TBox = class:
        public
            N: Integer
            procedure Bump

implementation

procedure TBox.Bump:
    N := N + 1

end.
`;

const CPP_KEYWORDS = [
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
];

const CPP_PROGRAM = `#include <cstdio>
#include <vector>

namespace geo:
    template <typename T>
    class Stack:
        public:
        void push(const T& v):
            items_.push_back(v)
        auto size() const -> std::size_t:
            return items_.size()
        private:
        std::vector<T> items_

int main():
    geo::Stack<int> s
    for (int i : {1, 2, 3}):
        s.push(i)
    auto twice = [](int x):
        return x * 2
    std::printf("%d\\n", twice(static_cast<int>(s.size())))
    return 0
`;

const CPP_EDGES = `#include <string>

enum class Mode : int:
    Off
    On = 2

struct Box:
    int n
    Box(int v) : n(v):
        n += 1
    bool operator==(const Box& o) const noexcept:
        return n == o.n

extern "C":
    int twice(int x):
        return x * 2

int main():
    Box b{1}
    const char* raw = R"x(a "quoted" { brace })x"
    int big = 1'000
    try:
        if (b.n < big):
            throw std::string(raw)
    catch (const std::string&):
        return twice(0)
    return 1
`;

const OBJC_KEYWORDS = [
  ...C_KEYWORDS,
  "id", "Class", "SEL", "IMP", "BOOL", "YES", "NO", "nil", "Nil", "self", "super",
  "in", "out", "inout", "bycopy", "byref", "oneway", "instancetype",
  "@interface", "@implementation", "@protocol", "@end", "@class", "@property",
  "@optional", "@required", "@public", "@private", "@protected", "@package",
  "@try", "@catch", "@finally", "@throw", "@synchronized", "@autoreleasepool",
  "@selector", "@encode", "@defs", "@YES", "@NO", "@true", "@false", "@import",
];

const OBJC_PROGRAM = `#include <stdio.h>
#include <objc/runtime.h>

__attribute__((objc_root_class))
@interface Counter:
    + (id)new
    - (int)add:(int)amount
    - (int)sumWith:(int)a and:(int)b

@implementation Counter:
    + (id)new:
        return class_createInstance(self, 0)

    - (int)add:(int)amount:
        return amount

    - (int)sumWith:(int)a and:(int)b:
        return a + b

int main(void):
    Counter *c = [Counter new]
    [c add:2]
    int n = [c sumWith:1 and:2]
    if (n > 0):
        printf("%d\\n", n)
    puts("ok")
    return n == 3 ? 0 : 1
`;

const RUST_KEYWORDS = [
  "as", "async", "await", "break", "const", "continue", "crate", "dyn", "else", "enum",
  "extern", "false", "fn", "for", "if", "impl", "in", "let", "loop", "match", "mod",
  "move", "mut", "pub", "ref", "return", "self", "Self", "static", "struct", "super",
  "trait", "true", "type", "unsafe", "use", "where", "while", "async", "await", "dyn",
  "abstract", "become", "box", "do", "final", "macro", "override", "priv", "typeof",
  "unsized", "virtual", "yield", "try", "union",
];

const RUST_PROGRAM = `#[derive(Debug)]
struct Point:
    x: i32,
    y: i32,

impl Point:
    fn sum(&self) -> i32:
        self.x + self.y

fn longest<'a>(a: &'a str, b: &'a str) -> &'a str:
    if a.len() >= b.len():
        a
    else:
        b

fn main():
    let p = Point { x: 1, y: 2 }
    let label = match p.sum():
        0 => "zero",
        1..=5 => "small",
        _ =>:
            println!("big")
            "large"
    println!("{} {}", label, longest("a", "bc"))
`;

const RUST_EDGES = `macro_rules! greet {
    ($name:expr) => {
        println!("hi {}", $name);
    };
}

fn apply(n: i32) -> i32:
    let xs = vec![1, 2, 3]
    let ys: Vec<i32> = xs.iter().map(|x| { x + 1 }).collect()
    let c = 'a'
    let raw = r#"a { brace }"#
    let _ = (c, raw)
    if n > 0:
        ys.len() as i32
    else:
        n

fn main():
    greet!("ada")
    println!("{}", apply(1))
`;

const OBJC_EDGES = `#include <stdio.h>

@protocol Drawable:
    - (void)draw

__attribute__((objc_root_class))
@interface Shape:
    {
        int sides
    }
    - (void)draw

@implementation Shape:
    - (void)draw:
        return

int main(void):
    const char *name = "ada"
    void (^show)(int) = ^(int x):
        printf("%s %d\\n", name, x)
    show(1)
    id items = 0
    [items enumerateObjectsUsingBlock:^(id o, unsigned n, int *stop) { (void)o; (void)n; (void)stop; }]
    return 0
`;

function profile(
  id: LangId,
  label: string,
  filename: string,
  keywords: string[],
  flags: { preprocessor: boolean; templates: boolean; regex: boolean; semiClose: string[] },
  policy: Profile["policy"],
  examples: Profile["examples"],
  hooks: Hooks,
): Profile {
  return {
    id,
    label,
    filename,
    keywords: new Set(keywords),
    preprocessor: flags.preprocessor,
    templates: flags.templates,
    regex: flags.regex,
    semiClose: new Set(flags.semiClose),
    policy,
    examples,
    hooks,
  };
}

export const PROFILES: Record<LangId, Profile> = {
  c: profile(
    "c",
    "C",
    "out.c",
    C_KEYWORDS,
    { preprocessor: true, templates: false, regex: false, semiClose: ["struct", "union", "enum"] },
    {
      cue: "Header colon after ), else, do, struct, union, or enum. A colon on the next line works too. C11, C17, C23, and GNU attributes, _Generic, and asm stay intact",
      terminator: "Semicolon on a finished line. Open parens, operators, attributes, and split types stay open. Enums and { } initializers get commas",
      semiClose: "struct, union, enum close with }; a typedef name or __attribute__ can follow",
      transparent: "Preprocessor lines, including #elifdef and #embed, pass through",
    },
    [
      { id: "program", label: "Program", source: C_PROGRAM },
      { id: "edges", label: "Edges", source: C_EDGES },
    ],
    C_HOOKS,
  ),
  java: profile(
    "java",
    "Java",
    "Out.java",
    JAVA_KEYWORDS,
    { preprocessor: false, templates: false, regex: false, semiClose: [] },
    {
      cue: "Same colon rule. for (T x : xs) keeps its colon",
      terminator: "Semicolon at paren depth zero",
      semiClose: "class, interface, and record close with }",
      transparent: "No preprocessor",
    },
    [
      { id: "program", label: "Program", source: JAVA_PROGRAM },
      { id: "edges", label: "Edges", source: JAVA_EDGES },
    ],
    JAVA_HOOKS,
  ),
  javascript: profile(
    "javascript",
    "JavaScript",
    "out.js",
    JS_KEYWORDS,
    { preprocessor: false, templates: true, regex: true, semiClose: [] },
    {
      cue: "Trailing colon. Arrow blocks are written =>:",
      terminator: "Semicolon inserted, so ASI is not in charge",
      semiClose: "Blocks close with }",
      transparent: "No preprocessor",
    },
    [
      { id: "program", label: "Program", source: JS_PROGRAM },
      { id: "edges", label: "Edges", source: JS_EDGES },
    ],
    JAVASCRIPT_HOOKS,
  ),
  pascal: profile(
    "pascal",
    "Pascal",
    "out.pas",
    PASCAL_KEYWORDS,
    { preprocessor: false, templates: false, regex: false, semiClose: [] },
    {
      cue: "A trailing colon replaces begin/end. Routines, if/then, for/do, repeat, try/except or try/finally, case/of, record, and class use it. Nest a second try when you need both except and finally. Lazarus modes objfpc, delphi, delphiunicode, fpc, tp, macpas, iso, and extendedpascal share this profile",
      terminator: "Semicolon after a statement or declaration. var/type/const headings and except/finally stay bare",
      semiClose: "Blocks close with end; a program or library closes with end.",
      transparent: "{$...} and (*$...*) directives pass through",
    },
    [
      { id: "program", label: "Program", source: PASCAL_PROGRAM },
      { id: "unit", label: "Unit", source: PASCAL_UNIT },
    ],
    PASCAL_HOOKS,
  ),
  zig: profile(
    "zig",
    "Zig",
    "out.zig",
    ZIG_KEYWORDS,
    { preprocessor: false, templates: false, regex: false, semiClose: ["struct", "union", "enum", "opaque", "error"] },
    {
      cue: "A trailing colon opens a block. Payloads stay as |x|. A bare name colon is a label: blk:",
      terminator: "Semicolon on a finished statement. Container fields and switch prongs take commas",
      semiClose: "struct, union, enum, opaque, and error close with }; a value switch or label does too",
      transparent: "No preprocessor. // comments and \\\\ lines pass through. // and block comments are not the same: Zig has no /* */",
    },
    [
      { id: "program", label: "Program", source: ZIG_PROGRAM },
      { id: "edges", label: "Edges", source: ZIG_EDGES },
    ],
    ZIG_HOOKS,
  ),
  kotlin: profile(
    "kotlin",
    "Kotlin",
    "out.kt",
    KOTLIN_KEYWORDS,
    { preprocessor: false, templates: false, regex: false, semiClose: [] },
    {
      cue: "A trailing colon opens a block. fun, class, when, if, and object use it. A line that ends in -> can too",
      terminator: "Semicolon on a finished line. Kotlin treats that semicolon as optional, so the compiler still accepts it",
      semiClose: "Blocks close with }. A when, object, or other value block closes with };",
      transparent: "No preprocessor. \" and \"\"\" strings keep $ templates inside the string. ?: is elvis, not a ternary. Lambdas and trailing lambdas stay in braces",
    },
    [
      { id: "program", label: "Program", source: KOTLIN_PROGRAM },
      { id: "edges", label: "Edges", source: KOTLIN_EDGES },
    ],
    KOTLIN_HOOKS,
  ),
  cpp: profile(
    "cpp",
    "C++",
    "out.cpp",
    CPP_KEYWORDS,
    { preprocessor: true, templates: false, regex: false, semiClose: ["class", "struct", "union", "enum"] },
    {
      cue: "A trailing colon opens a block. Signatures may end in const, noexcept, override, or -> T. public:, private:, and protected: stay labels",
      terminator: "Semicolon on a finished line. A template<...> line stays open for the declaration under it. Enums and { } initializers get commas",
      semiClose: "class, struct, union, and enum close with }; a lambda does too. namespace and extern \"C\" close with }",
      transparent: "Preprocessor lines pass through. Raw strings and digit separators stay whole. Lambdas inside a call stay braced",
    },
    [
      { id: "program", label: "Program", source: CPP_PROGRAM },
      { id: "edges", label: "Edges", source: CPP_EDGES },
    ],
    CPP_HOOKS,
  ),
  objc: profile(
    "objc",
    "Objective-C",
    "out.m",
    OBJC_KEYWORDS,
    { preprocessor: true, templates: false, regex: false, semiClose: ["struct", "union", "enum"] },
    {
      cue: "A trailing colon opens a block. Method headers start with - or +. @interface, @implementation, and @protocol close with @end",
      terminator: "Semicolon on a finished line. Colons inside [message sends] stay inside the brackets",
      semiClose: "struct, union, and enum close with }; @end frames close with @end",
      transparent: "Preprocessor lines pass through. @\"…\", @[…], @{…}, and @(…) stay whole. A block whose ] follows the closing brace stays braced",
    },
    [
      { id: "program", label: "Program", source: OBJC_PROGRAM },
      { id: "edges", label: "Edges", source: OBJC_EDGES },
    ],
    OBJC_HOOKS,
  ),
  rust: profile(
    "rust",
    "Rust",
    "out.rs",
    RUST_KEYWORDS,
    { preprocessor: false, templates: false, regex: false, semiClose: [] },
    {
      cue: "A trailing colon opens a block. fn, impl, struct, if, else, and match use it. Match arms that are blocks use =>:",
      terminator: "Semicolon on a finished statement. A tail expression keeps no semicolon. Struct fields and match arms take commas",
      semiClose: "Blocks close with }. A value if or match closes with };",
      transparent: "No preprocessor. Lifetimes stay 'a. vec![...] and macro_rules! bodies stay untouched. Closures passed as arguments stay braced",
    },
    [
      { id: "program", label: "Program", source: RUST_PROGRAM },
      { id: "edges", label: "Edges", source: RUST_EDGES },
    ],
    RUST_HOOKS,
  ),
};

export const LANGS: LangId[] = ["c", "cpp", "objc", "java", "javascript", "pascal", "zig", "kotlin", "rust"];
