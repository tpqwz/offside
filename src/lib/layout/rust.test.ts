import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { PROFILES } from "./languages.ts";
import { layoutSource } from "./layout.ts";
import { lex } from "./lex.ts";
import { toSpaced } from "./spaced.ts";

const RUSTC = process.env.OFFSIDE_RUSTC ?? "rustc";
const OFFSIDE = process.env.OFFSIDE_BIN ?? "/agent/repos/offside/c/build/offside";

const HOSTS = [
  {
    name: "point",
    source: `#[derive(Debug)]
struct Point {
    x: i32,
    y: i32,
}

impl Point {
    fn sum(&self) -> i32 {
        self.x + self.y
    }
}

fn longest<'a>(a: &'a str, b: &'a str) -> &'a str {
    if a.len() >= b.len() {
        a
    } else {
        b
    }
}

fn main() {
    let p = Point { x: 1, y: 2 };
    let label = match p.sum() {
        0 => "zero",
        1..=5 => "small",
        _ => {
            println!("big");
            "large"
        }
    };
    println!("{} {}", label, longest("a", "bc"));
}
`,
  },
  {
    name: "macros",
    source: `macro_rules! greet {
    ($name:expr) => {
        println!("hi {}", $name);
    };
}

fn main() {
    let xs = vec![1, 2, 3];
    let ys: Vec<i32> = xs.iter().map(|x| { x + 1 }).collect();
    let c = 'a';
    let life: &'static str = "ok";
    greet!("ada");
    println!("{} {} {}", ys.len(), c, life);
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

function rustCompile(code: string, name: string, run: boolean): void {
  const dir = mkdtempSync(join(tmpdir(), "offside-rust-"));
  const file = join(dir, `${name}.rs`);
  writeFileSync(file, code);
  const bin = join(dir, name);
  const compiled = spawnSync(RUSTC, [file, "-o", bin], { encoding: "utf8" });
  if (compiled.status !== 0) assert.fail(`${RUSTC} ${compiled.status}\n${compiled.stderr}\n${code}`);
  if (!run) return;
  const ran = spawnSync(bin, [], { encoding: "utf8" });
  assert.equal(ran.status, 0, `${name}\n${code}\n${ran.stderr}`);
}

describe("rust", () => {
  it("lays the sample out as Rust", () => {
    const { code, notes } = layoutSource(PROFILES.rust.examples[0]?.source ?? "", "rust");
    assert.deepEqual(notes, []);
    assert.match(code, /struct Point \{/);
    assert.match(code, /fn sum\(&self\) -> i32 \{/);
    assert.match(code, /self\.x \+ self\.y\n/);
    assert.doesNotMatch(code, /self\.x \+ self\.y;/);
    assert.match(code, /if a\.len\(\) >= b\.len\(\) \{/);
    assert.match(code, /_ => \{/);
  });

  it("keeps lifetimes, chars, macros, and argument closures", () => {
    const lexed = lex(`fn longest<'a>(a: &'a str) { let c = 'a'; let v = vec![1, 2]; }`, PROFILES.rust);
    assert.deepEqual(lexed.notes, []);
    assert.deepEqual(
      lexed.tokens.map((tok) => tok.text),
      ["fn", "longest", "<", "'a", ">", "(", "a", ":", "&", "'a", "str", ")", "{", "let", "c", "=", "'a'", ";", "let", "v", "=", "vec", "!", "[", "1", ",", "2", "]", ";", "}"],
    );
    const spaced = toSpaced(HOSTS[1]!.source, "rust").code;
    assert.match(spaced, /vec!\[1, 2, 3\]/);
    assert.match(spaced, /macro_rules! greet \{/);
    assert.match(spaced, /map\(\|x\| \{ x \+ 1 \}\)/);
    assert.match(spaced, /'a'/);
    assert.match(spaced, /'static/);
  });

  it("round-trips the spaced samples", () => {
    for (const example of PROFILES.rust.examples) {
      const laid = layoutSource(example.source, "rust");
      assert.deepEqual(laid.notes, [], example.source);
      const again = layoutSource(toSpaced(laid.code, "rust").code, "rust");
      assert.equal(again.code, laid.code);
    }
  });

  it("reads host Rust back into a form that lays out stably", () => {
    for (const sample of HOSTS) {
      const spaced = toSpaced(sample.source, "rust");
      assert.deepEqual(spaced.notes, [], sample.name);
      const laid = layoutSource(spaced.code, "rust");
      const again = layoutSource(toSpaced(laid.code, "rust").code, "rust");
      assert.equal(again.code, laid.code, sample.name);
    }
    const point = toSpaced(HOSTS[0]!.source, "rust").code;
    assert.match(point, /struct Point:/);
    assert.match(point, /fn sum\(&self\) -> i32:/);
    assert.match(point, /if a\.len\(\) >= b\.len\(\):/);
    assert.match(toSpaced("fn f(n: i32) -> i32 {\n    if n > 0 {\n        1\n    } else {\n        0\n    }\n}\n", "rust").code, /if n > 0:/);
    assert.match(point, /_ =>:/);
    assert.match(point, /Point \{ x: 1, y: 2 \}/);
    assert.doesNotMatch(point, /self\.x \+ self\.y;/);
  });

  it("compiles the laid-out samples", (t) => {
    if (spawnSync(RUSTC, ["--version"], { encoding: "utf8" }).status !== 0) {
      t.skip("rustc is not installed");
      return;
    }
    rustCompile(layoutSource(PROFILES.rust.examples[0]!.source, "rust").code, "program", true);
    rustCompile(layoutSource(PROFILES.rust.examples[1]!.source, "rust").code, "edges", true);
    for (const sample of HOSTS) {
      const host = layoutSource(toSpaced(sample.source, "rust").code, "rust").code;
      rustCompile(host, sample.name, true);
    }
  });

  it("matches the C port", (t) => {
    if (!existsSync(OFFSIDE)) {
      t.skip("native offside is not built");
      return;
    }
    for (const example of PROFILES.rust.examples) {
      const laid = layoutSource(example.source, "rust");
      assert.equal(cStdout(["emit", "--plain"], "in.srs", example.source), laid.code);
      assert.equal(cStdout(["space"], "in.rs", laid.code), toSpaced(laid.code, "rust").code);
    }
    for (const sample of HOSTS) {
      const spacedHost = toSpaced(sample.source, "rust").code;
      assert.equal(cStdout(["space"], "in.rs", sample.source), spacedHost);
      assert.equal(cStdout(["emit", "--plain"], "in.srs", spacedHost), layoutSource(spacedHost, "rust").code);
    }
  });
});
