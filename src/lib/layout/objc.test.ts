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

const CLANG = process.env.OFFSIDE_OBJC ?? "clang";
const OFFSIDE = process.env.OFFSIDE_BIN ?? "/agent/repos/offside/c/build/offside";
const INC = "/usr/lib/gcc/x86_64-linux-gnu/13/include";
const LIBDIR = "/usr/lib/gcc/x86_64-linux-gnu/13";

const HOSTS = [
  {
    name: "class",
    source: `#include <stdio.h>
#include <objc/runtime.h>

__attribute__((objc_root_class))
@interface Counter
+ (id)new;
- (int)add:(int)amount;
- (int)sumWith:(int)a and:(int)b;
@end

@implementation Counter
+ (id)new { return class_createInstance(self, 0); }
- (int)add:(int)amount { return amount; }
- (int)sumWith:(int)a and:(int)b { return a + b; }
@end

int main(void) {
  Counter *c = [Counter new];
  [c add:2];
  return [c sumWith:1 and:2] == 3 ? 0 : 1;
}
`,
  },
  {
    name: "protocol",
    source: `@protocol Drawable
- (void)draw;
@end

@interface Shape {
  int sides;
}
- (void)draw;
@end

@implementation Shape
- (void)draw {
  return;
}
@end

int main(void) {
  return 0;
}
`,
  },
  {
    name: "literals",
    source: `int main(void) {
  id text = @"ada";
  id items = 0;
  [items enumerateObjectsUsingBlock:^(id o, unsigned i, int *stop) { (void)o; (void)i; (void)stop; }];
  return text ? 0 : 1;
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

function objcFlags(file: string): string[] {
  const flags = ["-fblocks", "-fobjc-runtime=gcc", "-x", file.endsWith(".mm") ? "objective-c++" : "objective-c"];
  if (existsSync(INC)) flags.push("-I", INC);
  if (existsSync(LIBDIR)) flags.push("-L", LIBDIR);
  flags.push("-lobjc");
  return flags;
}

function objcCompile(code: string, name: string, run: boolean): void {
  const dir = mkdtempSync(join(tmpdir(), "offside-objc-"));
  const file = join(dir, `${name}.m`);
  writeFileSync(file, code);
  if (!run) {
    const checked = spawnSync(CLANG, ["-fsyntax-only", ...objcFlags(file), file], { encoding: "utf8" });
    if (checked.status !== 0) assert.fail(`${CLANG} ${checked.status}\n${checked.stderr}\n${code}`);
    return;
  }
  const bin = join(dir, name);
  const compiled = spawnSync(CLANG, [...objcFlags(file), file, "-o", bin], { encoding: "utf8" });
  if (compiled.status !== 0) assert.fail(`${CLANG} ${compiled.status}\n${compiled.stderr}\n${code}`);
  const ran = spawnSync(bin, [], { encoding: "utf8" });
  assert.equal(ran.status, 0, `${name}\n${code}\n${ran.stderr}`);
}

describe("objc", () => {
  it("lays the sample out as Objective-C", () => {
    const { code, notes } = layoutSource(PROFILES.objc.examples[0]?.source ?? "", "objc");
    assert.deepEqual(notes, []);
    assert.match(code, /@interface Counter\n/);
    assert.match(code, /- \(int\)add:\(int\)amount;/);
    assert.match(code, /- \(int\)sumWith:\(int\)a and:\(int\)b \{/);
    assert.match(code, /@end\n/);
    assert.match(code, /\[c sumWith:1 and:2\]/);
  });

  it("closes protocol and interface frames with @end", () => {
    const { code, notes } = layoutSource(PROFILES.objc.examples[1]?.source ?? "", "objc");
    assert.deepEqual(notes, []);
    assert.match(code, /@protocol Drawable\n/);
    assert.match(code, /@interface Shape\n/);
    assert.match(code, /@end\n/);
    assert.match(code, /\[\w+ enumerateObjectsUsingBlock:\^\([^)]*\) \{/);
  });

  it("keeps @ literals whole and ignores colons inside message sends", () => {
    const lexed = lex(`@"a:b" @interface Counter [c sumWith:1 and:2] @1`, PROFILES.objc);
    assert.deepEqual(lexed.notes, []);
    assert.deepEqual(
      lexed.tokens.map((tok) => tok.text),
      [`@"a:b"`, "@interface", "Counter", "[", "c", "sumWith", ":", "1", "and", ":", "2", "]", "@1"],
    );
    const laid = layoutSource("int main(void):\n    int n = [c sumWith:1 and:2]\n    return n\n", "objc");
    assert.match(laid.code, /int n = \[c sumWith:1 and:2\];/);
  });

  it("keeps #line out of a spaced Objective-C file", () => {
    const result = layoutSource("int main(void):\n    return 0\n", "objc");
    const host = renderHost(result, "in.sm", true).code;
    assert.match(host, /^#line 1 "in.sm"/);
  });

  it("round-trips the spaced samples", () => {
    for (const example of PROFILES.objc.examples) {
      const laid = layoutSource(example.source, "objc");
      assert.deepEqual(laid.notes, [], example.source);
      const again = layoutSource(toSpaced(laid.code, "objc").code, "objc");
      assert.equal(again.code, laid.code);
    }
  });

  it("reads host Objective-C back into a form that lays out stably", () => {
    for (const sample of HOSTS) {
      const spaced = toSpaced(sample.source, "objc");
      assert.deepEqual(spaced.notes, [], sample.name);
      const laid = layoutSource(spaced.code, "objc");
      const again = layoutSource(toSpaced(laid.code, "objc").code, "objc");
      assert.equal(again.code, laid.code, sample.name);
    }
    const klass = toSpaced(HOSTS[0]!.source, "objc").code;
    assert.match(klass, /@interface Counter:/);
    assert.match(klass, /- \(int\)add:\(int\)amount:/);
    assert.match(toSpaced(HOSTS[1]!.source, "objc").code, /@interface Shape:\n\s+\{/);
    assert.match(toSpaced(HOSTS[2]!.source, "objc").code, /enumerateObjectsUsingBlock:\^\(id o, unsigned i, int \*stop\) \{/);
    assert.match(toSpaced(HOSTS[2]!.source, "objc").code, /@"ada"/);
  });

  it("compiles the laid-out samples", (t) => {
    if (spawnSync(CLANG, ["--version"], { encoding: "utf8" }).status !== 0) {
      t.skip("clang is not installed");
      return;
    }
    const probe = spawnSync(CLANG, ["-fsyntax-only", "-x", "objective-c", "-"], { encoding: "utf8", input: "int main(void){return 0;}\n" });
    if (probe.status !== 0) {
      t.skip("clang cannot compile Objective-C");
      return;
    }
    objcCompile(layoutSource(PROFILES.objc.examples[0]!.source, "objc").code, "program", true);
    objcCompile(layoutSource(PROFILES.objc.examples[1]!.source, "objc").code, "edges", false);
    for (const sample of HOSTS) {
      const host = layoutSource(toSpaced(sample.source, "objc").code, "objc").code;
      objcCompile(host, sample.name, sample.name !== "literals");
    }
  });

  it("matches the C port", (t) => {
    if (!existsSync(OFFSIDE)) {
      t.skip("native offside is not built");
      return;
    }
    for (const example of PROFILES.objc.examples) {
      const laid = layoutSource(example.source, "objc");
      assert.equal(cStdout(["emit", "--plain"], "in.sm", example.source), laid.code);
      assert.equal(cStdout(["space"], "in.m", laid.code), toSpaced(laid.code, "objc").code);
    }
    for (const sample of HOSTS) {
      const spacedHost = toSpaced(sample.source, "objc").code;
      assert.equal(cStdout(["space"], sample.name === "mm" ? "in.mm" : "in.m", sample.source), spacedHost);
      assert.equal(cStdout(["emit", "--plain"], "in.sm", spacedHost), layoutSource(spacedHost, "objc").code);
    }
  });
});
