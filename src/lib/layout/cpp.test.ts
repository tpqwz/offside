import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { renderHost } from "./host.ts";
import { PROFILES } from "./languages.ts";
import { layoutSource } from "./layout.ts";
import { lex } from "./lex.ts";
import { toSpaced } from "./spaced.ts";

const CXX = process.env.OFFSIDE_CXX ?? "g++";
const OFFSIDE = process.env.OFFSIDE_BIN ?? "/workspace/c/build/offside";

const MORE = [
  {
    name: "templates",
    source: `#include <vector>
#include <map>

template <typename K,
          typename V>
struct Table:
    std::map<K, std::vector<V>> rows
    template <typename F>
    void each(F f) const:
        for (const auto& [k, v] : rows):
            f(k, v)

template <>
struct Table<int, int>:
    int n = 0

int main():
    Table<int, int> t
    return t.n
`,
  },
  {
    name: "signatures",
    source: `#include <utility>

struct Base:
    virtual ~Base():
        n = 0
    virtual int get() const:
        return n
    int n = 1

struct Child : public Base:
    Child(int a, int b)
    : a_(a), b_{b}:
        n = a_ + b_
    int get() const override:
        return a_
    Child& operator+=(int v):
        a_ += v
        return *this
    int operator()(int v) const noexcept:
        return a_ + v
    int a_
    int b_

int main():
    Child c(1, 2)
    c += 1
    return c(0) - 2
`,
  },
  {
    name: "concepts",
    source: `template <typename T>
concept Addable = requires(T a) { a + a; }

template <typename T>
requires Addable<T>
T add(T a, T b):
    return a + b

template <typename T>
T sub(T a, T b) requires Addable<T>:
    return a - b

int main():
    return sub(add(1, 2), 3)
`,
  },
  {
    name: "namespaces",
    source: `namespace outer::inner:
    int value = 1

namespace:
    int hidden = 2

extern "C":
    int linked(int x):
        return x

int main():
    return outer::inner::value + hidden - linked(3)
`,
  },
  {
    name: "lambdas",
    source: `#include <algorithm>
#include <vector>

int main():
    std::vector<int> v{3, 1, 2}
    std::sort(v.begin(), v.end(), [](int a, int b) { return a < b; })
    auto first = [&]():
        return v.front()
    auto zero = []:
        return 0
    return first() - 1 + zero()
`,
  },
  {
    name: "literals",
    source: `#include <string>
using namespace std::string_literals;

int main():
    const char* raw = R"x(one
  two "quoted"
)x"
    auto s = "abc"s
    char c = 'a'
    double d = 2.
    long big = 1'000'000
    return raw[0] == 'o' && s.size() == 3 && c == 'a' && d == 2.0 && big > 0 ? 0 : 1
`,
  },
  {
    name: "control",
    source: `#include <stdexcept>

int main():
    int n = 0
    do:
        n++
    while (n < 3)
    if constexpr (sizeof(int) >= 2):
        n++
    else:
        n--
    switch (n):
        case 4:
            n = 0
            break
        default:
            return 1
    try:
        throw std::runtime_error("x")
    catch (const std::exception&):
        return n
    return 1
`,
  },
];

const HOSTS = [
  {
    name: "class",
    source: `#include <string>

class Greeter {
public:
  explicit Greeter(std::string name) : name_(std::move(name)) { count_++; }
  const std::string& name() const { return name_; }
  static int count() noexcept { return count_; }
private:
  std::string name_;
  static inline int count_ = 0;
};

int main() {
  Greeter g("ada");
  return Greeter::count() == 1 && g.name() == "ada" ? 0 : 1;
}
`,
  },
  {
    name: "allman",
    source: `namespace demo
{
template <typename T>
T twice(T v)
{
  if (v > 0)
  {
    return v * 2;
  }
  return v;
}
}

int main()
{
  return demo::twice(2) - 4;
}
`,
  },
  {
    name: "braces",
    source: `#include <vector>

struct P {
  int x;
  int y;
};

P make() {
  return {1, 2};
}

int main() {
  std::vector<P> ps{{1, 2}, {3, 4}};
  auto f = [](P p) {
    return p.x + p.y;
  };
  P q{.x = 1, .y = 1};
  return f(make()) + f(q) + f(ps[1]) - 12;
}
`,
  },
  {
    name: "enums",
    source: `enum class Color : unsigned char { Red, Green, Blue };

enum Plain {
  A,
  B = 3,
};

int main() {
  return static_cast<int>(Color::Blue) + B - 5;
}
`,
  },
  {
    name: "raw",
    source: `int main() {
  const char* text = R"(first
    second
)";
  return text[0] == 'f' ? 0 : 1;
}
`,
  },
  {
    name: "try-block",
    source: `struct A {
  int n;
  A(int v) try : n(v) {
    n++;
  } catch (...) {
    throw;
  }
};

int main() {
  A a(1);
  return a.n - 2;
}
`,
  },
  {
    name: "boundaries",
    source: `#include <vector>

namespace lib {
struct Box {
  int n;
  Box();
  ~Box();
  ::std::size_t size() const;
  auto text() const -> const
      char* {
    return "box";
  }
};
typedef ::std::vector<
    int>::size_type
    Count;
Box::Box() : n(1) {}
Box::~Box() {}
::std::size_t Box::size() const { return 1; }
}

int main() {
  lib::Box box;
  int total = 0;
  try {
    total += static_cast<int>(box.size());
  } catch (...) {
    return 1;
  }
  {
    total += box.n;
  }
  auto run = [](auto f) { return f(); };
  total += run([&]() {
    int k = 0;
    for (int i = 0; i < 3; ++i)
      k++;
    return k;
  });
  lib::Count c = 0;
  return total == 5 && c == 0 && box.text()[0] == 'b' ? 0 : 1;
}
`,
  },
];

function cStdout(args: string[], fileName: string, text: string): string {
  const dir = mkdtempSync(join(tmpdir(), "offside-c-"));
  const file = join(dir, fileName);
  writeFileSync(file, text);
  const run = spawnSync(OFFSIDE, [...args, file], { encoding: "utf8" });
  assert.equal(run.status, 0, `${run.stderr}\n${text}`);
  return run.stdout;
}

function cppCompile(code: string, name: string): void {
  const dir = mkdtempSync(join(tmpdir(), "offside-cpp-"));
  const file = join(dir, `${name}.cpp`);
  writeFileSync(file, code);
  const bin = join(dir, name);
  const compiled = spawnSync(CXX, ["-std=c++20", file, "-o", bin], { encoding: "utf8" });
  if (compiled.status !== 0) assert.fail(`${CXX} ${compiled.status}\n${compiled.stderr}\n${code}`);
  const run = spawnSync(bin, [], { encoding: "utf8" });
  assert.equal(run.status, 0, `${name}\n${code}`);
}

function spacedSources(): string[] {
  return [...PROFILES.cpp.examples.map((example) => example.source), ...MORE.map((sample) => sample.source)];
}

describe("cpp", () => {
  it("lays the sample out as C++", () => {
    const { code, notes } = layoutSource(PROFILES.cpp.examples[0]?.source ?? "", "cpp");
    assert.deepEqual(notes, []);
    assert.match(code, /namespace geo \{/);
    assert.match(code, /template <typename T>\n/);
    assert.match(code, /class Stack \{/);
    assert.match(code, /public:\n/);
    assert.match(code, /auto size\(\) const -> std::size_t \{/);
    assert.match(code, /for \(int i : \{1, 2, 3\}\) \{/);
    assert.match(code, /auto twice = \[\]\(int x\) \{\n\s+return x \* 2;\n\s+\};/);
  });

  it("closes aggregates with }; and linkage blocks with }", () => {
    const { code, notes } = layoutSource(PROFILES.cpp.examples[1]?.source ?? "", "cpp");
    assert.deepEqual(notes, []);
    assert.match(code, /enum class Mode : int \{\n\s+Off,\n\s+On = 2,\n\};/);
    assert.match(code, /Box\(int v\) : n\(v\) \{/);
    assert.match(code, /extern "C" \{\n\s+int twice\(int x\) \{\n\s+return x \* 2;\n\s+\}\n\}\n/);
  });

  it("keeps raw strings, digit separators, and literal suffixes whole", () => {
    const lexed = lex(`R"x(a ") b)x" 1'000 "s"s u8'c' a <=> b`, PROFILES.cpp);
    assert.deepEqual(lexed.notes, []);
    assert.deepEqual(
      lexed.tokens.map((tok) => tok.text),
      [`R"x(a ") b)x"`, "1'000", `"s"s`, "u8'c'", "a", "<=>", "b"],
    );
  });

  it("keeps #line out of a multi-line raw string", () => {
    const result = layoutSource('const char* s = R"(a\nb\nc)"\n', "cpp");
    const host = renderHost(result, "in.scpp", true).code;
    assert.match(host, /R"\(a\nb\nc\)"/);
    assert.match(host, /^#line 1 "in.scpp"/);
  });

  it("round-trips the spaced samples", () => {
    for (const source of spacedSources()) {
      const laid = layoutSource(source, "cpp");
      assert.deepEqual(laid.notes, [], source);
      const again = layoutSource(toSpaced(laid.code, "cpp").code, "cpp");
      assert.equal(again.code, laid.code);
    }
  });

  it("reads host C++ back into a form that lays out stably", () => {
    for (const sample of HOSTS) {
      const spaced = toSpaced(sample.source, "cpp");
      assert.deepEqual(spaced.notes, [], sample.name);
      const laid = layoutSource(spaced.code, "cpp");
      const again = layoutSource(toSpaced(laid.code, "cpp").code, "cpp");
      assert.equal(again.code, laid.code, sample.name);
    }
    const greeter = toSpaced(HOSTS[0]!.source, "cpp").code;
    assert.match(greeter, /class Greeter:/);
    assert.match(greeter, /public:\n/);
    assert.match(greeter, /const std::string& name\(\) const:/);
    assert.match(toSpaced(HOSTS[4]!.source, "cpp").code, /R"\(first\n {4}second\n\)"/);
  });

  it("compiles the laid-out samples", (t) => {
    if (spawnSync(CXX, ["--version"], { encoding: "utf8" }).status !== 0) {
      t.skip("a C++ compiler is not installed");
      return;
    }
    for (const example of PROFILES.cpp.examples) cppCompile(layoutSource(example.source, "cpp").code, example.id);
    for (const sample of MORE) cppCompile(layoutSource(sample.source, "cpp").code, sample.name);
    for (const sample of HOSTS) cppCompile(layoutSource(toSpaced(sample.source, "cpp").code, "cpp").code, sample.name);
  });

  it("matches the C port", (t) => {
    if (!existsSync(OFFSIDE)) {
      t.skip("native offside is not built");
      return;
    }
    for (const source of spacedSources()) {
      const laid = layoutSource(source, "cpp");
      assert.equal(cStdout(["emit", "--plain"], "in.scpp", source), laid.code);
      assert.equal(cStdout(["space"], "in.cpp", laid.code), toSpaced(laid.code, "cpp").code);
    }
    for (const sample of HOSTS) {
      const spacedHost = toSpaced(sample.source, "cpp").code;
      assert.equal(cStdout(["space"], "in.cpp", sample.source), spacedHost);
      assert.equal(cStdout(["emit", "--plain"], "in.scpp", spacedHost), layoutSource(spacedHost, "cpp").code);
    }
  });
});
