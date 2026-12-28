import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { layoutSource } from "./layout.ts";
import { lex } from "./lex.ts";
import { PROFILES } from "./languages.ts";
import { toSpaced } from "./spaced.ts";
import type { LangId } from "./types.ts";

const ROOT = new URL("../../../examples/probe/", import.meta.url);

const PROBES: { lang: LangId; file: string }[] = [
  { lang: "c", file: "c.sc" },
  { lang: "cpp", file: "cpp.scpp" },
  { lang: "objc", file: "objc.sm" },
  { lang: "pascal", file: "pascal.spas" },
  { lang: "pascal", file: "boxes.spas" },
  { lang: "java", file: "java.sjava" },
  { lang: "javascript", file: "js.sjs" },
  { lang: "zig", file: "zig.szig" },
  { lang: "kotlin", file: "kotlin.skt" },
  { lang: "rust", file: "rust.srs" },
];

function significant(source: string, lang: LangId): string[] {
  return lex(source, PROFILES[lang]).tokens
    .filter((tok) => tok.kind !== "comment")
    .map((tok) => tok.text.replace(/\s+/g, " ").trim());
}

function roundTrip(source: string, lang: LangId): { host: string; spaced: string } {
  const host = layoutSource(source, lang).code;
  const spaced = toSpaced(host, lang).code;
  const again = toSpaced(layoutSource(spaced, lang).code, lang).code;
  assert.deepEqual(significant(again, lang), significant(spaced, lang));
  return { host, spaced };
}

describe("language probes", () => {
  for (const probe of PROBES) {
    it(`round-trips the ${probe.lang} probe`, () => {
      const source = readFileSync(new URL(probe.file, ROOT), "utf8");
      roundTrip(source, probe.lang);
    });
  }

  it("compiles the C probe", () => {
    const { host } = roundTrip(readFileSync(new URL("c.sc", ROOT), "utf8"), "c");
    const dir = mkdtempSync(join(tmpdir(), "probe-c-"));
    const file = join(dir, "probe.c");
    writeFileSync(file, host);
    const bin = join(dir, "probe");
    const compiled = spawnSync("gcc", ["-std=gnu2x", "-Wall", "-Wextra", "-Werror", file, "-o", bin], { encoding: "utf8" });
    assert.equal(compiled.status, 0, compiled.stderr);
    const run = spawnSync(bin, [], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /ok/);
  });

  it("compiles the C++ probe", (t) => {
    const cxx = process.env.OFFSIDE_CXX ?? "g++";
    if (spawnSync(cxx, ["--version"], { encoding: "utf8" }).status !== 0) {
      t.skip("a C++ compiler is not installed");
      return;
    }
    const { host } = roundTrip(readFileSync(new URL("cpp.scpp", ROOT), "utf8"), "cpp");
    const dir = mkdtempSync(join(tmpdir(), "probe-cpp-"));
    const file = join(dir, "probe.cpp");
    writeFileSync(file, host);
    const bin = join(dir, "probe");
    const compiled = spawnSync(cxx, ["-std=c++20", "-Wall", "-Wextra", "-Werror", file, "-o", bin], { encoding: "utf8" });
    assert.equal(compiled.status, 0, compiled.stderr);
    const run = spawnSync(bin, [], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /ok/);
  });

  it("compiles the Objective-C probe", (t) => {
    const clang = process.env.OFFSIDE_OBJC ?? "clang";
    if (spawnSync(clang, ["--version"], { encoding: "utf8" }).status !== 0) {
      t.skip("clang is not installed");
      return;
    }
    const { host } = roundTrip(readFileSync(new URL("objc.sm", ROOT), "utf8"), "objc");
    const dir = mkdtempSync(join(tmpdir(), "probe-objc-"));
    const file = join(dir, "probe.m");
    writeFileSync(file, host);
    const inc = "/usr/lib/gcc/x86_64-linux-gnu/13/include";
    const syntaxArgs = ["-fsyntax-only", "-fblocks", "-fobjc-runtime=gcc", "-x", "objective-c", file];
    if (existsSync(inc)) syntaxArgs.splice(4, 0, "-I", inc);
    const syntax = spawnSync(clang, syntaxArgs, { encoding: "utf8" });
    if (syntax.status !== 0 && /Objective-C/.test(syntax.stderr)) {
      t.skip("clang cannot compile Objective-C");
      return;
    }
    const lib = "/usr/lib/gcc/x86_64-linux-gnu/13";
    const args = ["-fblocks", "-fobjc-runtime=gcc"];
    if (existsSync(inc)) args.push("-I", inc);
    args.push("-x", "objective-c", file, "-o", join(dir, "probe"));
    if (existsSync(lib)) args.push("-L", lib);
    args.push("-lobjc");
    const compiled = spawnSync(clang, args, { encoding: "utf8" });
    if (compiled.status !== 0 && /BlocksRuntime|_NSConcrete/.test(compiled.stderr)) {
      assert.equal(syntax.status, 0, syntax.stderr);
      return;
    }
    assert.equal(compiled.status, 0, compiled.stderr);
    const run = spawnSync(join(dir, "probe"), [], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /ok/);
  });

  it("compiles the Java probe", () => {
    const { host } = roundTrip(readFileSync(new URL("java.sjava", ROOT), "utf8"), "java");
    const dir = mkdtempSync(join(tmpdir(), "probe-java-"));
    writeFileSync(join(dir, "Probe.java"), host);
    const compiled = spawnSync("javac", ["-d", dir, join(dir, "Probe.java")], { encoding: "utf8" });
    assert.equal(compiled.status, 0, compiled.stderr);
    const run = spawnSync("java", ["-cp", dir, "Probe"], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /ok/);
  });

  it("runs the JavaScript probe", () => {
    const { host } = roundTrip(readFileSync(new URL("js.sjs", ROOT), "utf8"), "javascript");
    const dir = mkdtempSync(join(tmpdir(), "probe-js-"));
    const file = join(dir, "probe.js");
    writeFileSync(file, host);
    const run = spawnSync("node", [file], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /ok/);
  });

  it("compiles the Zig probe", (t) => {
    const zig = process.env.OFFSIDE_ZIG ?? "zig";
    if (spawnSync(zig, ["version"], { encoding: "utf8" }).status !== 0) {
      t.skip("zig is not installed");
      return;
    }
    const { host } = roundTrip(readFileSync(new URL("zig.szig", ROOT), "utf8"), "zig");
    const dir = mkdtempSync(join(tmpdir(), "probe-zig-"));
    const file = join(dir, "probe.zig");
    writeFileSync(file, host);
    const tested = spawnSync(zig, ["test", file], { encoding: "utf8" });
    assert.equal(tested.status, 0, tested.stderr);
    const run = spawnSync(zig, ["run", file], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout + run.stderr, /ok/);
  });

  it("compiles the Kotlin probe", (t) => {
    const kotlinc = process.env.OFFSIDE_KOTLIN ?? "kotlinc";
    if (spawnSync(kotlinc, ["-version"], { encoding: "utf8" }).status !== 0) {
      t.skip("kotlinc is not installed");
      return;
    }
    const { host } = roundTrip(readFileSync(new URL("kotlin.skt", ROOT), "utf8"), "kotlin");
    const dir = mkdtempSync(join(tmpdir(), "probe-kt-"));
    const file = join(dir, "probe.kt");
    const jar = join(dir, "probe.jar");
    writeFileSync(file, host);
    const compiled = spawnSync(kotlinc, ["-include-runtime", "-d", jar, file], { encoding: "utf8" });
    assert.equal(compiled.status, 0, compiled.stderr || compiled.stdout);
    const run = spawnSync("java", ["-jar", jar], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /ok/);
  });

  it("compiles the Rust probe", (t) => {
    const rustc = process.env.OFFSIDE_RUSTC ?? "rustc";
    if (spawnSync(rustc, ["--version"], { encoding: "utf8" }).status !== 0) {
      t.skip("rustc is not installed");
      return;
    }
    const { host } = roundTrip(readFileSync(new URL("rust.srs", ROOT), "utf8"), "rust");
    const dir = mkdtempSync(join(tmpdir(), "probe-rust-"));
    const file = join(dir, "probe.rs");
    writeFileSync(file, host);
    const bin = join(dir, "probe");
    const compiled = spawnSync(rustc, [file, "-o", bin], { encoding: "utf8" });
    assert.equal(compiled.status, 0, compiled.stderr);
    const run = spawnSync(bin, [], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /ok/);
  });

  it("compiles the Pascal probe when fpc is present", (t) => {
    const fpc = [process.env.FPC, join(homedir(), ".local/fpc-3.2.2/bin/fpc"), "fpc"].find((path) => path && existsSync(path));
    if (!fpc) {
      t.skip("fpc is not installed");
      return;
    }
    const dir = mkdtempSync(join(tmpdir(), "probe-pas-"));
    const unit = roundTrip(readFileSync(new URL("boxes.spas", ROOT), "utf8"), "pascal").host;
    const host = roundTrip(readFileSync(new URL("pascal.spas", ROOT), "utf8"), "pascal").host;
    writeFileSync(join(dir, "boxes.pas"), unit);
    const file = join(dir, "probe.pas");
    writeFileSync(file, host);
    const unitCompiled = spawnSync(fpc, ["-Mobjfpc", "-FU" + dir, join(dir, "boxes.pas")], { encoding: "utf8", cwd: dir });
    assert.equal(unitCompiled.status, 0, unitCompiled.stdout + unitCompiled.stderr);
    const compiled = spawnSync(fpc, ["-Mobjfpc", "-FU" + dir, "-o" + join(dir, "probe"), file], { encoding: "utf8", cwd: dir });
    assert.equal(compiled.status, 0, compiled.stdout + compiled.stderr);
    const run = spawnSync(join(dir, "probe"), [], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /ok/);
  });
});
