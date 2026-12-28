# offside

Version 0.3.0.

offside is a spaced dialect of C and Pascal. A colon and an indent stand where the host language wants braces or `begin`/`end`. The same tool reads host source into that dialect and writes the dialect back out. The host compiler is the test that it worked.

Semicolons stay. `offside` is the command.

## Before 1.0

0.3.0 is not a frozen dialect. A new body of real source can still move a placement. What is below is what this version has compiled, not a promise about the next unit.

## What 0.3.0 has compiled

Pascal, with Free Pascal 3.2.2:

- Lazarus LCL, `alllclunits`, round-tripped and compiled. 232198 lines, 0 errors. GTK, Qt, Cocoa, Win32, and the other widgetset bindings are not in that round trip. JPEG, TIFF, and GIF stay disabled.
- IDEIntf, already in host form, compiled against that LCL. 279174 lines, 0 errors. That is the interface package, not the IDE.

C, with gcc `-std=gnu2x`:

- The SQLite amalgamation 3.54.1 round-trips with 0 errors and 0 warnings. The C target is ISO C89 through C23, plus the GNU dialect that gcc and clang share. MSVC and embedded compilers are not targets. C++ and Objective-C are their own languages, described below.
- Lua 5.4.7, all 34 C translation units. Each file round-trips and compiles with gcc `-std=gnu2x -Wall -Wextra -Werror`. A comment on a closing brace, including `/* FALLTHROUGH */`, stays outside that brace so gcc still sees the fall-through.

`examples/probe` holds one program for each of the nine languages. Each round-trips. C, C++, Objective-C, Rust, Java, JavaScript, Zig, Kotlin, and Pascal compile with the host compiler and print `ok`. Those probes are not a corpus.

Java, JavaScript, Zig, and Kotlin use the same layout engine. They are not the proof. Zig is `.zig` and `.szig`. Kotlin is `.kt` and `.skt`. A trailing colon opens a block. For Zig, container fields and switch prongs take commas, and `blk:` stays a label. For Kotlin, semicolons are inserted, `?:` stays elvis, string templates stay inside the string, and a lambda stays in braces. `offside run` calls `zig run` or `kotlinc` when that compiler is on the path. That call is not a corpus.

C++ is `.cpp` (or `.cc`, `.cxx`) and `.scpp`. A header `.hpp`, `.hh`, or `.hxx` pairs with a spaced name such as `foo.hpp.scpp`. `template<...>` lines stay open for the declaration under them. Signatures may end in `const`, `noexcept`, `override`, or `-> T`. `public:`, `private:`, and `protected:` stay labels. `class`, `struct`, `union`, `enum`, and lambdas close with `};`, and `namespace` and `extern "C"` close with `}`. Raw strings and digit separators stay intact. `offside run` calls `g++` or `clang++` with `-std=c++20`. `OFFSIDE_CXX`, `CXX`, or `--cc` picks the compiler.

Objective-C is `.m` (or `.mm`) and `.sm`. A `.mm` file pairs with `foo.mm.sm`. `@interface`, `@implementation`, and `@protocol` close with `@end`. Method headers start with `-` or `+`. Colons inside `[message sends]` stay inside the brackets. `@"…"`, `@[…]`, `@{…}`, and `@(…)` stay whole. A block whose `]` follows the closing brace stays braced. Instance-variable lists stay braced. C++-only syntax in a `.mm` file stays in host form. `offside run` calls `clang`. `OFFSIDE_OBJC` or `--cc` picks the compiler.

Rust is `.rs` and `.srs`. A trailing colon opens a block. `fn`, `impl`, `struct`, `if`/`else`, and `match` use it. A tail expression keeps no semicolon. Struct fields and match arms take commas. Lifetimes such as `'a` stay lifetimes. `vec![...]` and `macro_rules!` bodies stay untouched. Closures passed as arguments stay braced. Struct literals stay braced. `offside run` calls `rustc`. `OFFSIDE_RUSTC` or `--cc` picks the compiler.

Each language keeps its own rules in profile hooks. The TypeScript hooks are in `src/lib/layout/langs/`, and the native hooks are declared in `c/src/hooks.h`.

## Page

[tpqwz.github.io/offside](https://tpqwz.github.io/offside/) is this repository, bundled and published by GitHub Pages on each push to `main`. The page runs the converter in the browser. It does not compile.

## Releases

A published release compiles standalone `offside` binaries from [`c/`](c/) and attaches them to that release. That C is written to the SEI CERT C Coding Standard (the rules Robert C. Seacord published for CERT, the same rules behind ISO/IEC TS 17961): bounded copies, no `system()`, no `strcpy`. It is not a Bun runtime with the script attached.

| Pack | Machine |
| --- | --- |
| `offside-linux-x64.zip` | Linux x64 |
| `offside-linux-arm64.zip` | Linux arm64 |
| `offside-macos-x64.zip` | macOS Intel |
| `offside-macos-arm64.zip` | macOS Apple silicon |
| `offside-windows-x64.zip` | Windows x64 |

The binary is the command. It still calls Free Pascal, gcc, clang, or tcc. Those are not in the zip. A push to `main` also builds the five binaries as Actions artifacts.

The TypeScript converter stays. The page is built from it, and `./bin/offside` still runs on Node 22. The native command is `make -C c`.

## Use

Node 22 or newer runs the TypeScript command. The native command needs a C11 compiler.

```bash
git clone https://github.com/tpqwz/offside.git
cd offside
make -C c
./c/build/offside --version
./bin/offside --version
```

Pascal needs Free Pascal (`ppcx64`). `FPC` or `OFFSIDE_FPC` picks the compiler. C uses `tcc` (`-std=c99`) or gcc/clang (`-std=gnu2x`). `OFFSIDE_CC`, `TCC`, or `CC` picks the C compiler.

```bash
offside space hello.c          # host to spaced
offside emit hello.sc          # spaced to host
offside run hello.sc -- -O2    # spaced or host, then the compiler
offside run demo.spas -c       # compile and stop
offside run demo.spas -o demo  # name the binary, then run it
offside emit demo.pas --spaced --plain
offside emit demo.pas --spaced --map demo.map
```

`emit --spaced` treats a host extension (`.pas`, `.c`, `.h`) as spaced source. `--map` writes `host-line spaced-line` pairs, one per generated line. `space` and `emit` refuse compiler flags. Put those on `run`, after `--`.

| Extension | Source |
| --- | --- |
| `.sc` `.scpp` `.sm` `.srs` `.sjava` `.sjs` `.spas` `.szig` `.skt` | spaced |
| `.c` `.h` | host C |
| `.cpp` `.cc` `.cxx` `.hpp` `.hh` `.hxx` | host C++ |
| `.m` `.mm` | host Objective-C |
| `.pas` `.pp` `.lpr` `.dpr` `.inc` | host Pascal |
| `.rs` | host Rust |
| `.java` `.js` `.zig` `.kt` | host Java, JavaScript, Zig, Kotlin |

A spaced C fragment:

```c
struct Point:
    int x
    int y

int main(void):
    struct Point p = {1, 2}
    if (p.x > 0):
        return p.y
    else:
        return 0
```

Host C that cannot be written that way stays braced. A trailing comma in a C initializer is kept. Pascal array constructors do not get one.

## Tests

```bash
node --experimental-strip-types --test src/lib/layout/*.test.ts src/cli/offside.test.ts
```

The Pascal tests compile with FPC. The C tests compile with the C compiler on `PATH`. The C++ tests compile with `g++`. The Objective-C tests compile with `clang`. The Rust tests compile with `rustc`. `OFFSIDE_BIN` points the native parity tests at a built `offside`.

`scripts/pascal-corpus.ts` walks a Lazarus tree and checks that a second trip through the dialect does not move tokens (other than `begin`/`end`) or compiler directives.

## Editors

Highlighting grammars for the spaced dialects are in [editors/tree-sitter](editors/tree-sitter). They are for Neovim, Helix, Zed, Emacs, and VS Code. They are not the compiler.

## License

MIT. See [LICENSE](LICENSE).
