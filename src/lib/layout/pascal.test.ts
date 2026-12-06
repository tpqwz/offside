import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { layoutSource } from "./layout.ts";
import { lex } from "./lex.ts";
import { PROFILES } from "./languages.ts";
import { toSpaced } from "./spaced.ts";

const FPC = process.env.FPC ?? "/workspace/.tools/fpc/bin/ppcx64";
const FU = process.env.FPC_UNITS ?? "/workspace/.tools/fpc/lib/fpc/3.2.2/units/x86_64-linux/rtl";

function fpc(code: string, fileName: string, run: boolean): void {
  const dir = mkdtempSync(join(tmpdir(), "offside-pas-"));
  const file = join(dir, fileName);
  writeFileSync(file, code);
  const binary = join(dir, "prog");
  const compiled = spawnSync(FPC, [`-Fu${FU}`, file, ...(run ? [`-o${binary}`] : [])], {
    encoding: "utf8",
    cwd: dir,
  });
  if (compiled.status !== 0) {
    assert.fail(`fpc status ${compiled.status}\n${compiled.stdout}\n${compiled.stderr}\n${code}`);
  }
  if (!run) return;
  const exec = spawnSync(binary, [], { encoding: "utf8" });
  if (exec.status !== 0 || !exec.stdout.includes("ok")) {
    assert.fail(`run ${exec.status}\n${exec.stdout}\n${exec.stderr}\n${code}`);
  }
}

function codeWords(source: string): string[] {
  return lex(source, PROFILES.pascal).tokens
    .filter((tok) => tok.kind !== "comment" && tok.kind !== "directive")
    .map((tok) => tok.text.toLowerCase());
}

function spacedProgram(mode: string, body: string, header = "program P:"): string {
  return `{$mode ${mode}}\n\n${header}\n${body}`;
}

const OBJ = `{$mode objfpc}{$H+}

program Demo:

    uses SysUtils

    type
        TPoint = record:
            X: Integer
            Y: Integer

    function Sign(N: Integer): Integer:
        if N < 0 then:
            Sign := -1
        else:
            Sign := 1

    function Nested: Integer:
        function Inner: Integer:
            Inner := 5
        Nested := Inner

    procedure UseTry:
        var
            N: Integer
        try:
            try:
                N := 1
            except:
                on E: Exception do:
                    N := 2
        finally:
            if N = 0 then:
                N := 3
        if N <> 1 then:
            Halt(1)

    procedure UseAsm:
        asm:
            nop

    var
        P: TPoint
        I: Integer
        N: Integer

    P.X := 3
    P.Y := Sign(-P.X)
    for I := 1 to 3 do:
        N := I
    N := 0
    repeat:
        N := N + 1
    until N = 2
    case N of:
        1:
            Halt(1)
        2:
            N := Nested
        else:
            Halt(1)
    while N > 0 do:
        N := N - 1
    UseTry
    UseAsm
    if P.Y <> -1 then:
        Halt(1)
    WriteLn('ok')
`;

describe("Lazarus Pascal modes", () => {
  it("compiles the spaced objfpc program", () => {
    const laid = layoutSource(OBJ, "pascal");
    fpc(laid.code, "demo.pas", true);
  });

  it("compiles the playground program and unit", () => {
    fpc(layoutSource(PROFILES.pascal.examples[0]?.source ?? "", "pascal").code, "demo.pas", true);
    fpc(layoutSource(PROFILES.pascal.examples[1]?.source ?? "", "pascal").code, "Boxes.pas", false);
  });

  it("compiles a small program in every Lazarus mode", () => {
    const modes = ["objfpc", "delphi", "delphiunicode", "fpc", "tp", "macpas", "iso", "extendedpascal"];
    for (const mode of modes) {
      const source = spacedProgram(
        mode,
        `    WriteLn('ok')\n`,
        mode === "iso" || mode === "extendedpascal" ? "program P(output):" : "program P:",
      );
      fpc(layoutSource(source, "pascal").code, "p.pas", true);
    }
  });

  it("compiles macpas otherwise and delphi generics from spaced source", () => {
    const mac = spacedProgram(
      "macpas",
      `    var
        N: Integer
    N := 2
    case N of:
        1:
            N := 1
        otherwise:
            N := 9
    if N <> 9 then:
        Halt(1)
    WriteLn('ok')
`,
    );
    fpc(layoutSource(mac, "pascal").code, "mac.pas", true);

    const delphi = `{$mode delphi}

program Gen:

    type
        TBox<T> = class:
            Value: T
            procedure SetValue(V: T)

    procedure TBox<T>.SetValue(V: T):
        Value := V

    var
        B: TBox<Integer>

    B := TBox<Integer>.Create
    B.SetValue(3)
    if B.Value <> 3 then:
        Halt(1)
    WriteLn('ok')
`;
    fpc(layoutSource(delphi, "pascal").code, "gen.pas", true);

    const generic = `{$mode objfpc}

program Gen:

    type
        generic TBox<T> = class:
            Value: T

    var
        B: specialize TBox<Integer>

    B := specialize TBox<Integer>.Create
    B.Value := 4
    if B.Value <> 4 then:
        Halt(1)
    WriteLn('ok')
`;
    fpc(layoutSource(generic, "pascal").code, "gen.pas", true);
  });

  it("round-trips host Pascal through the spaced dialect", () => {
    const hosts = [
      `{$mode objfpc}
program P;
procedure Work(var S: ansistring); {$IF FPC_FULLVERSION > 030300} noinline; {$ENDIF}
begin
  S := 'ok';
end;
var
  S: ansistring;
begin
  Work(S);
  if S <> 'ok' then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
type
  TObj = class
    procedure Work; virtual; overload;
  end;
procedure TObj.Work;
begin
end;
function Twice(N: Integer): Integer; inline;
begin
  Twice := N * 2;
end;
function Missing: Integer; cdecl; external name 'missing';
begin
  if Twice(3) <> 6 then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
type
  TObj = class
    procedure Enter; {$IFDEF CPUX86_64}virtual;{$ELSE}overload;{$ENDIF}
  end;
procedure TObj.Enter;
begin
end;
function Q(constref G: Pointer; out Obj): LongInt; {$IFDEF WINDOWS}stdcall{$ELSE}cdecl{$ENDIF};
begin
  Result := 0;
end;
function Align(const P: Pointer): Pointer; inline;
begin
{$IFDEF CPUX86_64}
  Result := P;
{$ELSE}
  Result := P;
{$ENDIF}
end;
begin
  if Align(nil) <> nil then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
function Pick(const Env: string): string;
begin
  if Env = 'GNOME' then
    Result := 'nautilus'
  else if Env = 'KDE' then
    Result := 'dolphin'
  else if Env = 'XFCE' then
    Result := 'thunar' // trailing note
  else if Env = 'NEMO' then
    // sitting between the arms
    Result := 'nemo'
  else
    Result := 'xdg';
end;
begin
  if Pick('GNOME') <> 'nautilus' then Halt(1);
  if Pick('KDE') <> 'dolphin' then Halt(1);
  if Pick('NEMO') <> 'nemo' then Halt(1);
  if Pick('other') <> 'xdg' then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}{$modeswitch typehelpers}
program P;
type
  TKind = (One, Two);
  TKindHelper = type helper for TKind
    function Name: string;
  end;
function TKindHelper.Name: string;
begin
  if Self = One then Result := 'one' else Result := 'two';
end;
var
  K: TKind;
begin
  K := One;
  if K.Name <> 'one' then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
type
  TRef = object
    FRef: record
      case Byte of
        0: (Ptr: Pointer);
        1: (Handle: PtrUInt);
    end;
  end;
  TBox = class
  private const
    Marker = 1;
  public
    function Value: Integer;
  end;
function TBox.Value: Integer;
begin
  Result := Marker;
end;
procedure Outer;
var
  Cmp: function(A, B: Integer): Integer of object;
  N: Integer;
  procedure Inner;
  begin
    N := 3;
  end;
begin
  N := 0;
  Inner;
  if N <> 3 then Halt(1);
end;
var
  B: TBox;
begin
  Outer;
  B := TBox.Create;
  if B.Value <> 1 then Halt(1);
  B.Free;
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
function Sign(N: Integer): Integer;
begin
  if N < 0 then
    Sign := -1
  else
    Sign := 1;
end;
begin
  if Sign(-2) <> -1 then Halt(1);
  writeln('ok');
end.
`,
      `{$mode delphi}
program P;
type
  TBox<T> = class
    Value: T;
    procedure SetValue(V: T);
  end;
procedure TBox<T>.SetValue(V: T);
begin
  Value := V;
end;
var
  B: TBox<Integer>;
begin
  B := TBox<Integer>.Create;
  B.SetValue(3);
  if B.Value <> 3 then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}{$H+}
program P;
type
  generic TBox<T> = class
  protected
    type
      TNode = class
      public
        Data: T;
      end;
    function Make: TNode;
  public
    Value: T;
  end;
function TBox.Make: TNode;
var
  continue: boolean;
begin
  continue := False;
  if continue then Halt(1);
  Result := TNode.Create;
  Result.Data := Default(T);
end;
begin
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
var
  N: Integer;
begin
  N := 1;
  case N of
    1: begin end;
    2: N := 0;
    4: begin
      N := 7;
    end;
  end;
  if N <> 1 then Halt(1);
  N := 4;
  case N of
    4: begin
      N := 7;
    end;
  end;
  if N <> 7 then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
var
  K, N: Integer;
begin
  K := 0;
  N := 0;
  case K of
    0: begin
      N := 1;
      case N of
        1: N := 5;
        2: N := 9;
      end;
    end;
    1: N := 4;
  end;
  if N <> 5 then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
const
  Fonts: array[0..1] of record
    Value: Integer;
    Name: string;
  end = (
    (Value: 1; Name: 'a'),
    (Value: 2; Name: 'b')
  );
begin
  if Fonts[1].Value <> 2 then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
var
  C: Char;
  N: Integer;
begin
  C := ' ';
  N := 0;
  case C of
    ' ', #9: ;
    'a': N := 1;
  else
    N := 2;
  end;
  if N <> 0 then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
begin
  if ('ok ' + {$I %FPCVERSION%}) = '' then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
type
  TRec = record
    case Integer of
      0: (A: Byte);
      1: (B: Word);
  end;
var
  R: TRec;
begin
  R.A := 1;
  if R.A <> 1 then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
function Compare(const A, B: Integer): Integer;
begin
  if A > B then
    Result := 1
  else if A < B then
    Result := -1
  else
    Result := 0;
end;
begin
  if Compare(2, 1) <> 1 then Halt(1);
  if Compare(1, 2) <> -1 then Halt(1);
  if Compare(2, 2) <> 0 then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
procedure Outer;
  procedure Inner;
  begin
  end;
begin
end;
var N: Integer;
begin
  N := 0;
  repeat
    N := N + 1
  until N = 2;
  try
    try
      N := 1;
    except
      N := 0;
    end;
  finally
    if N <> 1 then Halt(1);
  end;
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
procedure Alpha;
begin
end;

 procedure Beta;
begin
  writeln('ok');
end;

function Kind(N: Integer): Integer;
begin
  case Abs(N) of
    0: Kind := 0;
  else
  end;
  { outer { inner Halt(9); } still a comment }
  Kind := 1;
end;

begin
  Beta;
  if Kind(0) <> 1 then Halt(1);
end.
`,
      `{$mode objfpc}
program P;
function Pick(ReadBackslash: boolean): string;
begin
  if ReadBackslash then
    begin
    if false then
    begin
      Result := 'a';
    end else begin
      // next character is already a normal character
    end;
  end else begin
    Result := '\\';
  end;
  if false then
    // comment only
  else
    Result := Result;
end;
begin
  if Pick(false) <> '\\' then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
const
  S: array[0..1] of string = (#194#128, 'a'#10'b');
begin
  if S[0] <> #194#128 then Halt(1);
  if S[1] <> 'a'#10'b' then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
type
  PInt = ^Integer;
const
  S = 'MaskEdit Internal Error'^m'Range';
var
  N: integer;
  Ptr: PInt;
function Kind(K: char): integer;
begin
  case K of
    ^C: Kind := 1;
    ^H, #32..#126: Kind := 2;
  else
    Kind := 0;
  end;
end;
begin
  if Pos(#13, S) <> 24 then Halt(1);
  if Pos('Range', S) <> 25 then Halt(1);
  if Kind(^C) <> 1 then Halt(1);
  if Kind(^H) <> 2 then Halt(1);
  if Kind('A') <> 2 then Halt(1);
  N := 4;
  Ptr := @N;
  if Ptr^ <> 4 then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
type
  TRec = class
  public
    A: Integer;
    {$IFDEF NEVER}
    B: Integer;
    {$ENDIF}
  end;
var
  R: TRec;
begin
  R := TRec.Create;
  R.A := 1;
  if R.A <> 1 then Halt(1);
  R.Free;
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
type
  TGraphicsColor = {$ifdef UseSystemUITypes}System.UITypes.TColor{$else}-$7FFFFFFF-1..$7FFFFFFF{$endif};
var
  C: TGraphicsColor;
begin
  C := 1;
  if C <> 1 then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
function Check(p: char): boolean;
begin
  if {$IFDEF UseWideString}
     (p = 'A')
     {$ELSE}
     (p = 'B')
     {$ENDIF}
     or (p = 'C') then
  begin
    Result := True;
  end
  {$IFDEF UseWideString}
  else if p = 'D' then
  begin
    Result := True;
  end
  {$ENDIF}
  else
  begin
    Result := False;
  end;
end;
begin
  if not Check('B') then Halt(1);
  if not Check('C') then Halt(1);
  if Check('A') then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
function Find(Kind: integer): integer;
var
  I: integer;
begin
  case Kind of
    1:
      for I := 1 to 1 do
      begin
        Find := 2;
      end;
  else
    Find := 3;
  end;
end;
begin
  if Find(1) <> 2 then Halt(1);
  if Find(9) <> 3 then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
type
  TOld = object
  end deprecated;
var
  O: TOld;
begin
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
{$IFDEF NEVER}
procedure OnlyDummy;
begin
end;
{$ELSE}
function Pick(g1, g2: boolean): boolean;
begin
  if g1 then
    Pick := g2
  else
    Pick := not g2;
end;
{$ENDIF}
begin
  if Pick(false, true) then Halt(1);
  if not Pick(true, true) then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
function CodePointSize(p: char): integer;
begin
  {$IFDEF ReallyUseUTF16}
  if p = 'A' then
    CodePointSize := 2
  else
    CodePointSize := 1
  {$ELSE}
  CodePointSize := 3;
  {$ENDIF}
end;
begin
  if CodePointSize('B') <> 3 then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
function AbsPath(const Filename, Base: string): string;
begin
  if Filename = '' then
    Result := Filename
  {$IFDEF Windows}
  else if Filename = '\\' then
    Result := Base + Filename
  {$ENDIF}
  else
    Result := Base + Filename;
end;
begin
  if AbsPath('a', '/tmp/') <> '/tmp/a' then Halt(1);
  if AbsPath('', '/tmp/') <> '' then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
function Threads: integer;
{$IF defined(windows)}
begin
  Threads := 2;
end;
{$ELSEIF defined(linux)}
begin
  Threads := 4;
end;
{$ELSE}
begin
  Threads := 1;
end;
{$ENDIF}
begin
  if Threads <> 4 then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
{$DEFINE UseWideString}
function Decode(var OutCnt: integer): integer; stdcall;
{$IFDEF UseUTF8}
var
  cnt: integer;
begin
  cnt := OutCnt;
  Decode := cnt;
end;
{$ENDIF}
{$IFDEF UseWideString}
begin
  Decode := OutCnt + 1;
end;
{$ENDIF}
var
  n: integer;
begin
  n := 3;
  if Decode(n) <> 4 then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
procedure Paint(p: pointer);
{$IFDEF CPUI386} assembler; {$ASMMODE INTEL}
asm
  nop
end;
{$ELSE}
begin
  if p = nil then Halt(1);
end;
{$ENDIF}
begin
  Paint(pointer(1));
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
function Resolve(const Name: string): string;
{$ifdef windows}
  function Drive(const Path: string): boolean; inline;
  begin
    Drive := false;
  end;
{$endif}
begin
  Resolve := Name;
end;
begin
  if Resolve('a') <> 'a' then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
function Conv(x: integer): integer;
{$IFDEF windows}
stdcall;
{$ELSE}
cdecl;
{$ENDIF}
begin
  Conv := x + 1;
end;
begin
  if Conv(1) <> 2 then Halt(1);
  writeln('ok');
end.
`,
    ];
    for (const host of hosts) {
      const spaced = toSpaced(host, "pascal");
      const again = layoutSource(spaced.code, "pascal");
      const back = toSpaced(again.code, "pascal");
      assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
      fpc(again.code, "back.pas", true);
    }
  });

  it("keeps an else statement outside the ifdef that ends before it", () => {
    const hosts = [
      `{$mode objfpc}
program P;
function Adjust(Source: integer): integer;
begin
  if Source <> 0 then
    begin
{$ifdef storevariant}
    if Source < 0 then
      Source := 0
    else
{$endif}
      Source := Source;
    if Source = -5 then Halt(1);
    end;
  Adjust := Source;
end;
begin
  if Adjust(1) <> 1 then Halt(1);
{$ifdef storevariant}
  if Adjust(-3) <> 0 then Halt(1);
{$else}
  if Adjust(-3) <> -3 then Halt(1);
{$endif}
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
function Pick(N: integer): integer;
begin
{$ifdef darwin}
  if N < 0 then
    N := 1
  else
{$endif}
    N := N + 1;
  Pick := N;
end;
begin
{$ifdef darwin}
  if Pick(-4) <> 1 then Halt(1);
{$endif}
  if Pick(2) <> 3 then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
function IndexOf(Color: integer): integer;
begin
  if Color <> 0 then
  begin
{$ifdef DefineCLXColors}
    case Color of
      1: IndexOf := 10;
    else
{$endif}
      IndexOf := Color;
{$ifdef DefineCLXColors}
    end;
{$endif}
  end else
    IndexOf := -1;
end;
begin
  if IndexOf(0) <> -1 then Halt(1);
{$ifdef DefineCLXColors}
  if IndexOf(1) <> 10 then Halt(1);
{$endif}
  if IndexOf(5) <> 5 then Halt(1);
  writeln('ok');
end.
`,
      `{$mode objfpc}
program P;
function Adjust(Source: integer): integer;
begin
  if Source <> 0 then
  begin
{$ifdef storevariant}
    if Source < 0 then
      Source := 0
    else
{$endif}
    begin
      Source := Source;
      if Source = 0 then Halt(1);
    end;
  end;
  Adjust := Source;
end;
begin
  if Adjust(1) <> 1 then Halt(1);
{$ifdef storevariant}
  if Adjust(-3) <> 0 then Halt(1);
{$else}
  if Adjust(-3) <> -3 then Halt(1);
{$endif}
  writeln('ok');
end.
`,
    ];
    for (const host of hosts) {
      const spaced = toSpaced(host, "pascal");
      const again = layoutSource(spaced.code, "pascal");
      const back = toSpaced(again.code, "pascal");
      assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
      assert.match(again.code, /else\s*\{\$endif\}/i, again.code);
      assert.doesNotMatch(again.code, /else\s+begin\s*\{\$endif\}/i, again.code);
      fpc(again.code, "off.pas", true);
      fpc(`{$define storevariant}{$define darwin}{$define DefineCLXColors}\n${again.code}`, "on.pas", true);
    }
  });

  it("keeps both arms of a then-statement that is split by ifdef", () => {
    const host = `{$mode objfpc}
program P;
function Pick(NilValue: boolean): string;
begin
  if NilValue then
{$ifdef storevariant}
    Result := 'N'
{$else}
    Result := 'E'
{$endif}
  else
    Result := 'V';
end;
begin
{$ifdef storevariant}
  if Pick(true) <> 'N' then Halt(1);
{$else}
  if Pick(true) <> 'E' then Halt(1);
{$endif}
  if Pick(false) <> 'V' then Halt(1);
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.match(again.code, /then begin\s*\{\$ifdef storevariant\}\s*Result := 'N';\s*\{\$else\}\s*Result := 'E';\s*\{\$endif\}/i, again.code);
    assert.doesNotMatch(again.code, /Result := 'N' Result/, again.code);
    fpc(again.code, "off.pas", true);
    fpc(`{$define storevariant}\n${again.code}`, "on.pas", true);
  });

  it("keeps a semicolon-terminated then arm and its else arm in one if", () => {
    const host = `{$mode objfpc}
program P;
function Shift(Meta: boolean): string;
begin
  Result := '';
  if Meta then
    {$IFDEF LCLcarbon}
    Result := 'cmd';
    {$ELSE}
    Result := 'meta';
    {$ENDIF}
  if not Meta then Result := Result + 'x';
end;
begin
{$ifdef LCLcarbon}
  if Shift(true) <> 'cmd' then Halt(1);
{$else}
  if Shift(true) <> 'meta' then Halt(1);
{$endif}
  if Shift(false) <> 'x' then Halt(1);
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.match(again.code, /\{\$endif\}\s*end;/i, again.code);
    assert.doesNotMatch(again.code, /end;\s*\{\$else\}\s*Result := 'meta'/i, again.code);
    fpc(again.code, "off.pas", true);
    fpc(`{$define LCLcarbon}\n${again.code}`, "on.pas", true);
  });

  it("keeps an extdecl calling convention on the routine that has the body", () => {
    const host = `{$mode objfpc}{$macro on}
{$define extdecl := cdecl}
program P;
function Add(A, B: integer): integer; extdecl;
begin
  Add := A + B;
end;
begin
  if Add(1, 2) <> 3 then Halt(1);
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    assert.match(again.code, /extdecl;\s*begin/i, again.code);
    assert.match(spaced.code, /extdecl:/i, spaced.code);
    fpc(again.code, "extdecl.pas", true);
  });

  it("stops a const at an outer endif instead of swallowing the next section", () => {
    const host = `{$ifdef HEADER}
const
  Str_NSAutoreleasePool = 'NSAutoreleasePool'
{$endif}
{$ifdef CLASSES}
NSAutoreleasePool = class
public
  class function getClass: pointer;
end;
{$endif}
{$ifdef IMPLEMENTATION}
class function NSAutoreleasePool.getClass: pointer;
begin
  Result := nil;
end;
{$endif}
`;
    const spaced = toSpaced(host, "pascal");
    assert.match(spaced.code, /Str_NSAutoreleasePool = 'NSAutoreleasePool'/, spaced.code);
    const constLine = spaced.code.split("\n").find((line) => line.includes("Str_NSAutoreleasePool"));
    assert.ok(constLine && !constLine.includes("class"), spaced.code);
    assert.match(spaced.code, /class function NSAutoreleasePool \. getClass : pointer:\s*Result := nil/i, spaced.code);
    assert.match(spaced.code, /\{offside:open\}/);
    const again = layoutSource(spaced.code, "pascal");
    assert.equal(again.code.includes("offside:open"), false, again.code);
    assert.deepEqual(codeWords(again.code), codeWords(host), again.code);
    assert.match(again.code, /begin\s*Result := nil;\s*end;/i, again.code);
  });

  it("keeps a semicolon that was already before an outer endif", () => {
    const host = `{$ifdef HEADER}
const
  A = 1;
{$endif}
`;
    const spaced = toSpaced(host, "pascal");
    assert.equal(spaced.code.includes("offside:open"), false, spaced.code);
    const again = layoutSource(spaced.code, "pascal");
    assert.deepEqual(codeWords(again.code), codeWords(host), again.code);
  });

  it("keeps a comment between a bare const and the next section", () => {
    const host = `const
  NSOKButton = 1
  NSCancelButton = 0

  //  Panel specific styleMask
type
  T = Integer
`;
    const spaced = toSpaced(host, "pascal");
    assert.equal(spaced.code.includes("NSCancelButton = 0 type"), false, spaced.code);
    assert.equal(spaced.code.includes("NSCancelButton = 0 const"), false, spaced.code);
    const again = layoutSource(spaced.code, "pascal");
    assert.equal(again.code.includes("offside:open"), false, again.code);
    const cancel = again.code.indexOf("NSCancelButton");
    const note = again.code.indexOf("Panel specific");
    const typeAt = again.code.indexOf("type");
    assert.ok(cancel >= 0 && cancel < note && note < typeAt, again.code);
    assert.deepEqual(codeWords(again.code), codeWords(host), again.code);
  });

  it("keeps a comment between external and the next cvar name", () => {
    const host = `var
  A: Integer
  cvar
  external
  // Shows the color panel.
  B: Integer
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    assert.equal(again.code.includes("offside:open"), false, again.code);
    const a = again.code.indexOf("A");
    const cvar = again.code.indexOf("cvar");
    const ext = again.code.indexOf("external");
    const note = again.code.indexOf("color panel");
    const b = again.code.indexOf("B");
    assert.ok(a >= 0 && a < cvar && cvar < ext && ext < note && note < b, again.code);
    assert.deepEqual(codeWords(again.code), codeWords(host), again.code);
  });

  it("keeps a distinct type introducer with its declaration", () => {
    const host = `type
  T = type Integer;
`;
    const spaced = toSpaced(host, "pascal");
    assert.equal(spaced.code.includes("T = type Integer"), true, spaced.code);
    const again = layoutSource(spaced.code, "pascal");
    assert.deepEqual(codeWords(again.code), codeWords(host), again.code);
  });

  it("leaves a semicolon-terminated then-statement unwrapped", () => {
    const host = `{$mode objfpc}
program P;
procedure Touch;
var
  Handle: Pointer;
begin
  Handle := nil;
  if Handle <> nil then Halt(1);
end;
begin
  Touch;
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    assert.doesNotMatch(again.code, /then\s+begin/i, again.code);
    assert.match(again.code, /then\s+Halt\s*\(\s*1\s*\)\s*;/);
    assert.deepEqual(codeWords(again.code), codeWords(host), again.code);
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    fpc(again.code, "onethen.pas", true);
  });

  it("keeps sibling consts apart when they have no semicolon", () => {
    const host = `const
  A = 1
  B = 2
`;
    const spaced = toSpaced(host, "pascal");
    const lines = spaced.code.split("\n").filter((line) => line.includes(" = "));
    assert.equal(lines.length, 2, spaced.code);
    const again = layoutSource(spaced.code, "pascal");
    assert.equal(again.code.includes("offside:open"), false, again.code);
    assert.deepEqual(codeWords(again.code), codeWords(host), again.code);
  });

  it("keeps an else-body endif inside the else, and an outer endif outside it", () => {
    const warn = `{$mode objfpc}
program P;
procedure Touch(Updating: boolean);
begin
  if not Updating then begin
    {$ifdef dbgDBGrid}writeln('start');{$endif}
    writeln('lock');
  end
  else
    {$ifdef dbgDBGrid}writeln('warn');{$endif}
end;
begin
  Touch(false);
  Touch(true);
  writeln('ok');
end.
`;
    const arms = `{$mode objfpc}
program P;
function Home(Skip: boolean): string;
begin
  if Skip then
    Home := 'missing'
  else
{$ifdef unix}
    Home := 'home'
            + '/app';
{$else}
    Home := 'app.json';
{$endif}
end;
begin
{$ifdef unix}
  if Home(false) <> 'home/app' then Halt(1);
{$else}
  if Home(false) <> 'app.json' then Halt(1);
{$endif}
  if Home(true) <> 'missing' then Halt(1);
  writeln('ok');
end.
`;
    const outer = `{$mode objfpc}
program P;
begin
{$ifdef OUTER}
  if false then
    writeln('no')
  else
    {$ifdef INNER}writeln('in');{$endif}
{$endif}
  writeln('ok');
end.
`;
    const warnSpaced = toSpaced(warn, "pascal");
    const warnAgain = layoutSource(warnSpaced.code, "pascal");
    assert.deepEqual(codeWords(toSpaced(warnAgain.code, "pascal").code), codeWords(warnSpaced.code), warnSpaced.code + "\n---\n" + warnAgain.code);
    assert.match(warnAgain.code, /else begin\s*\{\$ifdef dbgDBGrid\}\s*writeln\s*\(\s*'warn'\s*\);\s*\{\$endif\}\s*end;/i, warnAgain.code);
    assert.doesNotMatch(warnAgain.code, /writeln\s*\(\s*'warn'\s*\);\s*end;\s*\{\$endif\}/i, warnAgain.code);
    fpc(warnAgain.code, "off.pas", true);
    fpc(`{$define dbgDBGrid}\n${warnAgain.code}`, "on.pas", true);

    const armsSpaced = toSpaced(arms, "pascal");
    const armsAgain = layoutSource(armsSpaced.code, "pascal");
    assert.deepEqual(codeWords(toSpaced(armsAgain.code, "pascal").code), codeWords(armsSpaced.code), armsSpaced.code + "\n---\n" + armsAgain.code);
    assert.match(armsAgain.code, /else begin[\s\S]*\{\$ifdef unix\}[\s\S]*\{\$else\}[\s\S]*\{\$endif\}\s*end;/i, armsAgain.code);
    fpc(armsAgain.code, "off.pas", true);
    fpc(`{$define unix}\n${armsAgain.code}`, "on.pas", true);

    const outerSpaced = toSpaced(outer, "pascal");
    const outerAgain = layoutSource(outerSpaced.code, "pascal");
    assert.deepEqual(codeWords(toSpaced(outerAgain.code, "pascal").code), codeWords(outerSpaced.code), outerSpaced.code + "\n---\n" + outerAgain.code);
    assert.match(outerAgain.code, /\{\$endif\}\s*end\s*\{\$endif\};/i, outerAgain.code);
    assert.doesNotMatch(outerAgain.code, /writeln\s*\(\s*'in'\s*\);\s*\{\$endif\}\s*\{\$endif\}/i, outerAgain.code);
    fpc(outerAgain.code, "off.pas", true);
    fpc(`{$define OUTER}{$define INNER}\n${outerAgain.code}`, "on.pas", true);
  });

  it("keeps a case arm's endif inside that arm", () => {
    const host = `{$mode objfpc}
program P;
function Cell(Id: integer): string;
begin
  case Id of
    1:
      Cell := 'name';
    2:
      {$if defined(USE_UNIX)}
      Cell := 'unix';
      {$else}
      Cell := 'other';
      {$endif}
    3:
      Cell := 'date';
  end;
end;
function Last(Id: integer): string;
begin
  case Id of
    1:
      Last := 'name';
    2:
      {$if defined(USE_UNIX)}
      Last := 'unix';
      {$else}
      Last := 'other';
      {$endif}
  end;
end;
begin
{$if defined(USE_UNIX)}
  if Cell(2) <> 'unix' then Halt(1);
  if Last(2) <> 'unix' then Halt(1);
{$else}
  if Cell(2) <> 'other' then Halt(1);
  if Last(2) <> 'other' then Halt(1);
{$endif}
  if Cell(1) <> 'name' then Halt(1);
  if Cell(3) <> 'date' then Halt(1);
  if Last(1) <> 'name' then Halt(1);
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.match(again.code, /2:\s*begin\s*\{\$if defined\(USE_UNIX\)\}[\s\S]*?\{\$endif\}\s*end;\s*3:/i, again.code);
    assert.doesNotMatch(again.code, /end;\s*\{\$endif\}\s*3:/i, again.code);
    assert.match(again.code, /Last := 'other';\s*\{\$endif\}\s*end;/i, again.code);
    fpc(again.code, "off.pas", true);
    fpc(`{$define USE_UNIX}\n${again.code}`, "on.pas", true);
  });

  it("keeps an include's interface declarations out of implementation", () => {
    const inc = `{%MainUnit process.pp}
type
  TFoo = class
    procedure Bar;
  end;
procedure Run;

implementation

procedure TFoo.Bar;
begin
  Run;
end;

procedure Run;
begin
end;
`;
    const spaced = toSpaced(inc, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.match(again.code, /procedure Run;\s*implementation/i, again.code);
    assert.doesNotMatch(again.code, /begin\s*end;\s*begin\s*end;\s*implementation/i, again.code);
    const unit = `{$mode objfpc}{$H+}
unit u;
interface
${again.code}
end.
`;
    fpc(unit, "u.pas", false);
  });

  it("keeps an exception handler body inside its try", () => {
    const host = `{$mode objfpc}
program P;
uses SysUtils;
procedure Run;
begin
  try
    try
      if False then Halt(1);
    except
      on E: Exception do begin
        {$IFDEF VerboseCheckLFM}
        writeln(E.Message);
        {$ENDIF}
      end;
    end;
  finally
  end;
  writeln('ok');
end;
begin
  Run;
end.
`;
    const spaced = toSpaced(host, "pascal");
    assert.match(spaced.code, /on E : Exception do:/, spaced.code);
    assert.match(spaced.code, /finally:/, spaced.code);
    const again = layoutSource(spaced.code, "pascal");
    assert.match(again.code, /on E : Exception do begin/, again.code);
    assert.match(again.code, /finally/, again.code);
    assert.doesNotMatch(again.code, /finally\s+Params/, again.code);
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    fpc(again.code, "onhand.pas", true);
  });

  it("keeps an except else beside the handler", () => {
    const host = `{$mode objfpc}
program P;
uses SysUtils;
begin
  try
    raise Exception.Create('x');
  except
    on E: EConvertError do Halt(1)
    else writeln('ok');
  end;
end.
`;
    const spaced = toSpaced(host, "pascal");
    assert.match(spaced.code, /on E : EConvertError do:\s*Halt \( 1 \)/, spaced.code);
    assert.match(spaced.code, /else:\s*writeln \( 'ok' \)/, spaced.code);
    const again = layoutSource(spaced.code, "pascal");
    fpc(again.code, "onelse.pas", true);
  });

  it("keeps an include on the assignment it finishes", () => {
    const host = `{$mode objfpc}
program P;
function Ver: string;
begin
  if True then Result := {$I %FPCVERSION%} else Result := '';
end;
begin
  if Ver = '' then Halt(1);
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    assert.match(spaced.code, /Result\s*:=\s*\{\$I %FPCVERSION%\}/i, spaced.code);
    const again = layoutSource(spaced.code, "pascal");
    assert.match(again.code, /Result\s*:=\s*\{\$I %FPCVERSION%\}/i, again.code);
    assert.doesNotMatch(again.code, /Result\s*:=\s*;/, again.code);
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    fpc(again.code, "incver.pas", true);
  });

  it("leaves an io-check switch before else outside the statement", () => {
    const host = `{$mode objfpc}
program P;
var
  N: Integer;
begin
  if False then
    N := 1
  {$I+}
  else
    N := 2;
  if N <> 2 then Halt(1);
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    assert.doesNotMatch(again.code, /N\s*:=\s*1\s*\{\$I\+\}/i, again.code);
    assert.match(again.code, /\{\$I\+\}/, again.code);
    fpc(again.code, "iocheck.pas", true);
  });

  it("keeps a version check inside the expression it guards", () => {
    const host = `{$mode objfpc}
program P;
function OpenIt: integer;
begin
  Result := Pos('a', 'ab' {$IF FPC_FULLVERSION >= 30301} + Missing {$ENDIF});
end;
begin
  if OpenIt <> 1 then Halt(1);
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.match(again.code, /'ab'\s*\{\$IF FPC_FULLVERSION >= 30301\}\s*\+\s*Missing\s*\{\$ENDIF\}/i, again.code);
    fpc(again.code, "ver.pas", true);
  });

  it("keeps both semicolons of a conditional const inside the declaration", () => {
    const host = `{$mode objfpc}
program P;
function Pick: longint;
const
  cBreak = {$IFDEF UNICODE} $000D000A; {$ELSE} $0D0A; {$ENDIF}
begin
  Result := cBreak;
end;
type
  PtrPair = {$IFDEF UNICODE} ^LongInt; {$ELSE} ^Word; {$ENDIF}
begin
{$IFDEF UNICODE}
  if Pick <> $000D000A then Halt(1);
{$ELSE}
  if Pick <> $0D0A then Halt(1);
{$ENDIF}
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.match(again.code, /\{\$ENDIF\}\s*begin/i, again.code);
    assert.doesNotMatch(again.code, /\{\$ELSE\}\s*begin/i, again.code);
    fpc(again.code, "off.pas", true);
    fpc(`{$define UNICODE}\n${again.code}`, "on.pas", true);
  });

  it("keeps the if semicolon after an endif that wraps only the else", () => {
    const host = `{$mode objfpc}
program P;
procedure DebugLn(const S: string);
begin
  if S = '' then Halt(1);
end;
function NextToken: Boolean;
var
  FDeepest: Integer;
begin
  Result := False;
  if not Result then
    FDeepest := 1
  {$IFDEF TMATE_MATCHING} else DebugLn('advance') {$ENDIF}
  ;
  Result := True;
  NextToken := Result;
end;
begin
  if not NextToken then Halt(1);
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.match(again.code, /end\s*\{\$ENDIF\};/i, again.code);
    assert.doesNotMatch(again.code, /end;\s*\{\$ENDIF\}/i, again.code);
    fpc(again.code, "off.pas", true);
    fpc(`{$define TMATE_MATCHING}\n${again.code}`, "on.pas", true);
  });

  it("does not leave a semicolon in a case when the else arm is compiled out", () => {
    const host = `{$mode objfpc}
program P;
function Cell(Kind: integer): integer;
begin
  case Kind of
    1:
      Cell := 1;
    {$IFDEF WITH_REGEX_ASSERT}
    else
      Cell := 9;
    {$ENDIF}
  end;
end;
begin
  if Cell(1) <> 1 then Halt(1);
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.doesNotMatch(again.code, /\{\$ENDIF\};/i, again.code);
    fpc(again.code, "off.pas", true);
    fpc(`{$define WITH_REGEX_ASSERT}\n${again.code}`, "on.pas", true);
  });

  it("keeps a multi-statement case else beside the endif that wraps it", () => {
    const host = `{$mode objfpc}
program P;
function Cell(Kind: integer): integer;
begin
  Cell := 0;
  case Kind of
    1:
      Cell := 1;
    {$IFDEF WITH_REGEX_ASSERT}
    else
      Cell := 9;
      Cell := 8;
    {$ENDIF}
  end;
end;
begin
{$IFDEF WITH_REGEX_ASSERT}
  if Cell(2) <> 8 then Halt(1);
{$ELSE}
  if Cell(2) <> 0 then Halt(1);
{$ENDIF}
  if Cell(1) <> 1 then Halt(1);
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const elseLines = spaced.code.split("\n");
    const elseIdx = elseLines.findIndex((line) => /^\s*else:/.test(line));
    const endifIdx = elseLines.findIndex((line, index) => index > elseIdx && /\{\$ENDIF\}/i.test(line));
    assert.ok(elseIdx >= 0 && endifIdx > elseIdx, spaced.code);
    assert.equal(elseLines[elseIdx]?.search(/\S/), elseLines[endifIdx]?.search(/\S/), spaced.code);
    assert.match(again.code, /Cell := 8;\s*end\s*\{\$ENDIF\}/i, again.code);
    assert.doesNotMatch(again.code, /Cell := 8;\s*\{\$ENDIF\}/i, again.code);
    fpc(again.code, "off.pas", true);
    fpc(`{$define WITH_REGEX_ASSERT}\n${again.code}`, "on.pas", true);
  });

  it("puts the semicolon after an endif that wraps else-if", () => {
    const host = `{$mode objfpc}
program P;
function Marked(P: Pointer): Boolean;
begin
  Marked := True;
end;
procedure Check(AHeight: integer; Expect: integer);
var
  Seen: integer;
begin
  Seen := 0;
  if AHeight > 1 then
    Seen := 1
  {$IFDEF GTK3DEBUGHEIGHTZERO}
  else if (AHeight <= 1) and Marked(nil) then
    Seen := 2
  {$ENDIF}
  ;
  if Seen = 0 then
    Seen := 3;
  if Seen <> Expect then Halt(1);
end;
begin
{$IFDEF GTK3DEBUGHEIGHTZERO}
  Check(4, 1);
  Check(0, 2);
{$ELSE}
  Check(4, 1);
  Check(0, 3);
{$ENDIF}
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.match(again.code, /end\s*\{\$ENDIF\};/i, again.code);
    assert.doesNotMatch(again.code, /end;\s*\{\$ENDIF\}/i, again.code);
    fpc(again.code, "off.pas", true);
    fpc(`{$define GTK3DEBUGHEIGHTZERO}\n${again.code}`, "on.pas", true);
  });

  it("keeps a long array constructor off a single line", () => {
    const values = Array.from({ length: 39 }, (_, i) => `${i + 1}, // n${i}`);
    const host = `{$mode objfpc}
program P;
const
  A: array[0..39] of Byte = (
    ${values.join("\n    ")}
    40
  );
begin
  if A[0] <> 1 then Halt(1);
  if A[39] <> 40 then Halt(1);
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.ok(!again.code.split("\n").some((line) => line.length > 200), again.code.slice(0, 400));
    fpc(again.code, "arr.pas", true);
  });

  it("glues an if else that follows an exception handler", () => {
    const host = `{$mode objfpc}
program P;
uses SysUtils;
function Name(SearchInCleanSrc: boolean): string;
begin
  if SearchInCleanSrc then
  try
    Name := 'a';
  except
    on E: Exception do Name := 'b';
  end
  else
    Name := 'c';
end;
begin
  if Name(true) <> 'a' then Halt(1);
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    assert.doesNotMatch(again.code, /end;\s*else\b/i, again.code);
    assert.match(again.code, /end\s+else\b/i, again.code);
    fpc(again.code, "ifelse.pas", true);
  });

  it("keeps a begin around an asm branch and a statement branch", () => {
    const host = `{$mode objfpc}
program P;
function MulDiv(a, b, c: integer): integer;
begin
  {$ifdef CPUI386}
  asm
    nop
  end;
  {$else}
  MulDiv := a + b + c;
  {$endif}
end;
begin
  if MulDiv(1, 2, 3) <> 6 then Halt(1);
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    assert.match(again.code, /begin\s*\n\s*\{\$ifdef CPUI386\}/i, again.code);
    assert.match(again.code, /MulDiv := a \+ b \+ c;/, again.code);
    fpc(again.code, "muldiv.pas", true);
  });

  it("keeps a label name ahead of begin", () => {
    const host = `{$mode objfpc}
program P;
procedure Use;
label
  Fail;
begin
  if False then goto Fail;
  writeln('ok');
  exit;
Fail:
  Halt(1);
end;
begin
  Use;
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    assert.match(again.code, /label\s+Fail;/, again.code);
    assert.doesNotMatch(again.code, /label\s+begin/i, again.code);
    fpc(again.code, "label.pas", true);
  });

  it("keeps a comma-separated label list ahead of begin", () => {
    const host = `{$mode objfpc}
program P;
procedure Use;
label
  Fail, SimpleExit;
begin
  if False then goto Fail;
  if False then goto SimpleExit;
  writeln('ok');
  exit;
Fail:
  Halt(1);
SimpleExit:
  Halt(2);
end;
begin
  Use;
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    assert.match(again.code, /label\s+Fail\s*,\s*SimpleExit;/, again.code);
    assert.doesNotMatch(again.code, /label\s+begin/i, again.code);
    fpc(again.code, "labels.pas", true);
  });

  it("keeps a statement label off the following if", () => {
    const host = `{$mode objfpc}
program P;
procedure Use;
label
  SuiteLabel, No_Error;
var
  IP, codeSize, callTop: integer;
begin
  IP := 1; codeSize := 1; callTop := 0;
  repeat
SuiteLabel:
    if (IP >= codeSize) then
      if callTop > 0 then
      begin
        Halt(1);
      end
      else
        goto No_Error;
  until false;
No_Error:
  writeln('ok');
end;
begin
  Use;
end.
`;
    const spaced = toSpaced(host, "pascal");
    assert.match(spaced.code, /SuiteLabel:\n[ \t]+if\b/, spaced.code);
    assert.doesNotMatch(spaced.code, /SuiteLabel[^\n]*if\b/, spaced.code);
    const again = layoutSource(spaced.code, "pascal");
    assert.doesNotMatch(again.code, /end;\s*else\b/i, again.code);
    assert.match(again.code, /else\b/, again.code);
    fpc(again.code, "suite.pas", true);
  });

  it("does not open begin inside a parenthesized const", () => {
    const spaced = `{$mode objfpc}

program P:

    function Name: string:
        const
            Targets : array [ 0 .. 2 ] of string [ 18 ] = (
                'none', { 0 }
                'GO32V2', { 1 }
                'Linux-i386' { 2 }
            )
        Name := Targets [ 0 ]

    if Name <> 'none' then:
        Halt ( 1 )
    writeln ( 'ok' )
`;
    const again = layoutSource(spaced, "pascal");
    assert.doesNotMatch(again.code, /=\s*\(\s*\nbegin\b/);
    assert.match(again.code, /=\s*\(\s*\n\s*'none'/);
    assert.match(again.code, /\)\s*;\s*\n\s*begin\s*\n\s*Name\s*:=/);
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced), spaced + "\n---\n" + again.code);
    fpc(again.code, "arr.pas", true);
  });

  it("closes an abstract object nested in a class type section", () => {
    const host = `{$mode objfpc}{$H+}
program P;
uses fgl;
type
  TFile = class
  end;
  TList = class(specialize TFPGList<TFile>)
  public type
    TEnum = object abstract
    protected
      FList: TList;
      function GetCurrent: TFile; virtual; abstract;
    public
      function MoveNext: Boolean; virtual; abstract;
      property Current: TFile read GetCurrent;
    end;
    TEnum2 = class abstract
    public
      function Done: Boolean; virtual; abstract;
    end;
  public
    function Count: integer; virtual; abstract;
  end;
begin
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.match(again.code, /object abstract\s+protected/i, again.code);
    assert.match(again.code, /class abstract\s+public/i, again.code);
    assert.doesNotMatch(again.code, /abstract\s*:/i, again.code);
    fpc(again.code, "abs.pas", true);
  });

  it("keeps an enum comment between the items it marks", () => {
    const host = `{$mode objfpc}
program P;
type
  TKind = (
    A, // one
    B); // two
begin
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.deepEqual(codeWords(again.code), codeWords(host), again.code);
    const a = again.code.search(/\bA\b/);
    const one = again.code.search(/\/\/ one/);
    const b = again.code.search(/\bB\b/);
    const two = again.code.search(/\/\/ two/);
    assert.ok(a >= 0 && one > a && b > one && two > b, again.code);
    fpc(again.code, "enum.pas", true);
  });

  it("keeps a trailing comment after static", () => {
    const host = `{$mode objfpc}
program P;
type
  TRec = record
  public
    class function Create(N: Integer): TRec; static; // note
  end;
begin
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.deepEqual(codeWords(again.code), codeWords(host), again.code);
    const stat = again.code.search(/\bstatic\b/);
    const note = again.code.search(/\/\/ note/);
    const next = again.code.search(/\bend\b/);
    assert.ok(stat >= 0 && note > stat && next > note, again.code);
  });

  it("keeps a comment inside uses beside the units it marks", () => {
    const host = `{$mode objfpc}
program P;
// lead
uses
  // RTL
  SysUtils,
  // LCL
  Classes;
begin
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.deepEqual(codeWords(again.code), codeWords(host), again.code);
    assert.match(spaced.code, /\/\/ lead\n\s*uses\n\s*\/\/ RTL\n\s*SysUtils ,\n\s*\/\/ LCL\n\s*Classes/, spaced.code);
    assert.doesNotMatch(again.code, /\buses\s*;/);
    const usesAt = again.code.search(/\buses\b/);
    const rtlAt = again.code.search(/\/\/ RTL/);
    const sysAt = again.code.search(/\bSysUtils\b/);
    const lclAt = again.code.search(/\/\/ LCL/);
    const clsAt = again.code.search(/\bClasses\b/);
    const beginAt = again.code.search(/\bbegin\b/);
    assert.ok(usesAt >= 0 && rtlAt > usesAt && sysAt > rtlAt && lclAt > sysAt && clsAt > lclAt && beginAt > clsAt, again.code);
    fpc(again.code, "usesnote.pas", true);
  });

  it("keeps uses comments in a unit interface", () => {
    const host = `{$mode objfpc}
unit U;
interface
uses
  // RTL + FCL
  SysUtils, Classes,
  // LCL
  Types;
implementation
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.deepEqual(codeWords(again.code), codeWords(host), again.code);
    assert.match(spaced.code, /uses\n\s*\/\/ RTL \+ FCL\n\s*SysUtils , Classes ,\n\s*\/\/ LCL\n\s*Types/, spaced.code);
    assert.doesNotMatch(again.code, /\buses\s*;/);
    const usesAt = again.code.search(/\buses\b/);
    const noteAt = again.code.search(/\/\/ RTL \+ FCL/);
    const sysAt = again.code.search(/\bSysUtils\b/);
    const lclAt = again.code.search(/\/\/ LCL/);
    const typesAt = again.code.indexOf("Types");
    assert.ok(usesAt >= 0 && noteAt > usesAt && sysAt > noteAt && lclAt > sysAt && typesAt > lclAt, again.code);
    assert.match(again.code, /Types\s*;/);
    fpc(again.code, "u.pas", false);
  });

  it("keeps a uses semicolon after an endif that only adds a unit", () => {
    const host = `{$mode objfpc}
program P;
uses
  SysUtils
  {$IFDEF EXTRA}, Math {$ENDIF};
begin
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.match(again.code, /\{\$ENDIF\};/i, again.code);
    fpc(again.code, "off.pas", true);
    fpc(`{$define EXTRA}\n${again.code}`, "on.pas", true);
  });

  it("keeps an endif that wraps the last then-statement inside the if", () => {
    const host = `{$mode objfpc}
program P;
function Visual(AllEqual: boolean): string;
begin
  if AllEqual then
  begin
    Result := 'v';
    {$IFDEF LCLCarbon}
    Result := Result + 'c'
    {$ENDIF}
  end
  else
    Result := '';
  Visual := Result;
end;
begin
  if Visual(false) <> '' then Halt(1);
  if (Visual(true) <> 'v') and (Visual(true) <> 'vc') then Halt(1);
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.match(again.code, /\{\$ENDIF\}\s*end\s+else\b/i, again.code);
    assert.doesNotMatch(again.code, /end\s*\{\$ENDIF\}/i, again.code);
    fpc(again.code, "off.pas", true);
    fpc(`{$define LCLCarbon}\n${again.code}`, "on.pas", true);
  });

  it("puts an outer endif after an if whose nested if took the body endif", () => {
    const spaced = `{$mode objfpc}

program P:

    procedure Insert:
        var
            N: Integer
        N := 0
        if False then:
            N := 1
        else:
            {$IFDEF USE_PageIndex}
            N := 2
            {$ELSE}
            if True then:
                {$IFDEF Verbose}
                if True then:
                    N := 3
                {$ENDIF}
                N := N + 4
            {$ENDIF}
        N := N + 5
        {$IFDEF USE_PageIndex}
        if N <> 7 then:
            Halt(1)
        {$ELSE}
        {$IFDEF Verbose}
        if N <> 12 then:
            Halt(1)
        {$ELSE}
        if N <> 9 then:
            Halt(1)
        {$ENDIF}
        {$ENDIF}
        WriteLn('ok')

    Insert
`;
    const again = layoutSource(spaced, "pascal");
    assert.match(again.code, /N := N \+ 4;\s*end\s*\{\$ENDIF\}/i, again.code);
    assert.doesNotMatch(again.code, /N := N \+ 4;\s*\{\$ENDIF\}/i, again.code);
    fpc(again.code, "off.pas", true);
    fpc(`{$define USE_PageIndex}\n${again.code}`, "page.pas", true);
    fpc(`{$define Verbose}\n${again.code}`, "verb.pas", true);
  });

  it("keeps an except-end before the outer finally", () => {
    const host = `{$mode objfpc}
program P;
procedure Restore;
begin
  try
    with TObject.Create do
      try
        try
          if False then Halt(1);
        except
          { ignore any exceptions }
          // still fine
        end;
      finally
        Free;
      end;
  except
    Halt(1);
  end;
  writeln('ok');
end;
begin
  Restore;
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.match(again.code, /except[\s\S]*\{\s*ignore any exceptions\s*\}[\s\S]*end;\s*finally/i, again.code);
    assert.doesNotMatch(again.code, /except[\s\S]*finally[\s\S]*end;\s*Free/i, again.code);
    fpc(again.code, "try.pas", true);
  });

  it("keeps a for-loop end outside an endian else that has no semicolon", () => {
    const host = `{$mode objfpc}
program P;
procedure ReadData;
var
  I, J: integer;
begin
  for I := 0 to 0 do
  begin
    for J := 0 to 0 do
    begin
      {$ifndef FPC_BIG_ENDIAN}
        if J = 0 then Write('');
      {$else}
        if J = 0 then Write('')
      {$endif FPC_BIG_ENDIAN}
    end;
  end;
  for I := 0 to 0 do
    if I = 0 then writeln('ok');
end;
begin
  ReadData;
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.match(again.code, /\{\$endif FPC_BIG_ENDIAN\};\s*end;\s*end;/i, again.code);
    assert.doesNotMatch(again.code, /end;\s*end\s*\{\$endif FPC_BIG_ENDIAN\}/i, again.code);
    fpc(again.code, "le.pas", true);
    fpc(`{$define FPC_BIG_ENDIAN}\n${again.code}`, "be.pas", true);
  });

  it("keeps a case else off an if that already ended", () => {
    const host = `{$mode objfpc}
program P;
function Pick(Kind: integer): integer;
begin
  case Kind of
    1:
      if Kind = 1 then
      begin
        Pick := 1;
      end;
    else
      if Kind < 0 then
        Pick := 2
      else
        Pick := 3;
      if Kind = 0 then
        Pick := 4;
  end;
end;
begin
  if Pick(1) <> 1 then Halt(1);
  if Pick(0) <> 4 then Halt(1);
  if Pick(-1) <> 2 then Halt(1);
  if Pick(5) <> 3 then Halt(1);
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    const again = layoutSource(spaced.code, "pascal");
    const back = toSpaced(again.code, "pascal");
    assert.deepEqual(codeWords(back.code), codeWords(spaced.code), spaced.code + "\n---\n" + again.code);
    assert.match(again.code, /Pick := 1;\s*end;\s*end\s+else\b/i, again.code);
    assert.match(again.code, /else begin[\s\S]*Pick := 4/i, again.code);
    fpc(again.code, "caseelse.pas", true);
  });

  it("keeps a set symmetric difference as one operator", () => {
    const host = `{$mode objfpc}
program P;
var
  A, B: set of 0..3;
begin
  A := [1];
  B := [1, 2];
  if (A >< B) <> [2] then Halt(1);
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    assert.match(spaced.code, /A >< B/, spaced.code);
    assert.doesNotMatch(spaced.code, /> </, spaced.code);
    const again = layoutSource(spaced.code, "pascal");
    assert.match(again.code, /A >< B/, again.code);
    assert.doesNotMatch(again.code, /> </, again.code);
    assert.ok(codeWords(again.code).includes("><"), again.code);
    fpc(again.code, "symdiff.pas", true);
  });

  it("keeps spaces inside a string literal", () => {
    const host = `{$mode objfpc}
program P;
const
  Space = '  ';
begin
  if Space[1] <> ' ' then Halt(1);
  if Length(Space) <> 2 then Halt(1);
  writeln('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    assert.match(spaced.code, /Space = '  '/, spaced.code);
    const again = layoutSource(spaced.code, "pascal");
    assert.match(again.code, /Space = '  '/, again.code);
    fpc(again.code, "spaces.pas", true);
  });

  it("keeps else on the ifdef side of an endif before the next if", () => {
    const host = `{$mode objfpc}
program P;
begin
{$IFDEF NEVER}
  if False then
    Halt(1)
  else
{$ENDIF}
  if True then
    WriteLn('ok')
  else
    Halt(1);
end.
`;
    const spaced = toSpaced(host, "pascal");
    assert.match(spaced.code, /else:\s*\{\$ENDIF\}\s*if True then:/i, spaced.code);
    assert.doesNotMatch(spaced.code, /\{\$ENDIF\}\s*else if/i, spaced.code);
    const again = layoutSource(spaced.code, "pascal");
    assert.match(again.code, /end else\s*\{\$ENDIF\}\s*if True then begin/i, again.code);
    fpc(again.code, "elseendif.pas", true);
    fpc(`{$define NEVER}\n${again.code}`, "elseendifon.pas", true);
  });

  it("keeps an ifdef type cast as one expression", () => {
    const spaced = `{$mode objfpc}

program P:

    type
        tbtu32 = LongWord
        tbts32 = LongInt

    procedure Use(Src: LongWord):
        var
            Dest: LongWord
        Dest := {$IFDEF DELPHI6UP} tbtu32
        {$ELSE}
        tbts32 {$ENDIF} ( Src )
        if Dest <> 7 then:
            Halt(1)

    Use(7)
    WriteLn('ok')
`;
    const again = layoutSource(spaced, "pascal");
    assert.match(again.code, /tbtu32\s*\{\$ELSE\}\s*tbts32 \{\$ENDIF\} \( Src \);/i, again.code);
    assert.doesNotMatch(again.code, /tbtu32;/, again.code);
    fpc(again.code, "cast.pas", true);
    fpc(`{$define DELPHI6UP}\n${again.code}`, "caston.pas", true);
  });

  it("keeps a semicolon on a finished ifdef value", () => {
    const spaced = `{$mode objfpc}

program P:

    var
        N: Integer
    N := {$IFDEF NEVER} 1
    {$ELSE}
    2 {$ENDIF}
    {$IFDEF NEVER}
    if N <> 1 then:
        Halt(1)
    {$ELSE}
    if N <> 2 then:
        Halt(1)
    {$ENDIF}
    WriteLn('ok')
`;
    const again = layoutSource(spaced, "pascal");
    assert.match(again.code, /\{\$IFDEF NEVER\} 1;/i, again.code);
    fpc(again.code, "arm.pas", true);
    fpc(`{$define NEVER}\n${again.code}`, "armon.pas", true);
  });

  it("emits asm directly for an assembler routine", () => {
    const spaced = `{$mode objfpc}

program P:

    procedure Touch; assembler; nostackframe:
        asm:
            ret

    procedure Plain:
        if 1 <> 1 then:
            Halt(1)

    Touch
    Plain
    WriteLn('ok')
`;
    const again = layoutSource(spaced, "pascal");
    assert.match(again.code, /assembler;\s*nostackframe;\s*asm\b/i, again.code);
    assert.doesNotMatch(again.code, /nostackframe;\s*begin/i, again.code);
    assert.match(again.code, /procedure Plain;\s*begin/i, again.code);
    fpc(again.code, "asmproc.pas", true);
  });

  it("closes a wrapped case before the endif when an arm has an inline endif", () => {
    const spaced = `{$mode objfpc}

program P:

    function Pick(res: integer): integer:
        if res <> 0 then:
            {$IFNDEF WRAP}
            case res of:
                {$IFDEF INNER}
                1 , {$ENDIF} 2:
                    Pick := 1
            {$ENDIF}
            Pick := 2
        else:
            Pick := 3

    if Pick(1) <> 2 then:
        Halt(1)
    WriteLn('ok')
`;
    const again = layoutSource(spaced, "pascal");
    assert.match(again.code, /Pick := 1;\s*end;\s*end\s*\{\$ENDIF\}/i, again.code);
    assert.doesNotMatch(again.code, /\{\$ENDIF\}\s*\n\s*end\b/i, again.code);
    fpc(again.code, "wrapcase.pas", true);
    fpc(`{$define WRAP}\n${again.code}`, "wrapcaseon.pas", true);
  });

  it("keeps then begin ahead of an indented endif", () => {
    const spaced = `{$mode objfpc}

program P:

    function Pick(classLike: boolean): integer:
        Pick := 0
        {$IFNDEF NO_CLASS}
        if classLike then:
            {$ENDIF}
            if false then:
                Pick := 9
            {$IFNDEF NO_CLASS}
        else:
            Pick := 2
        {$ENDIF}
        if classLike then:
            Pick := 1

    if Pick(true) <> 1 then:
        Halt(1)
    {$IFNDEF NO_CLASS}
    if Pick(false) <> 2 then:
        Halt(1)
    {$ELSE}
    if Pick(false) <> 0 then:
        Halt(1)
    {$ENDIF}
    WriteLn('ok')
`;
    const again = layoutSource(spaced, "pascal");
    assert.match(again.code, /then begin\s*\{\$ENDIF\}/i, again.code);
    assert.match(again.code, /\{\$IFNDEF NO_CLASS\}\s*end else begin/i, again.code);
    assert.doesNotMatch(again.code, /end;\s*\{\$IFNDEF NO_CLASS\}\s*else\b/i, again.code);
    fpc(again.code, "thenendif.pas", true);
    fpc(`{$define NO_CLASS}\n${again.code}`, "thenendifon.pas", true);
  });

  it("lets two if headers share the begin after an indented else", () => {
    const spaced = `{$mode objfpc}

program P:

    var
        N: integer
    N := 0
    {$IFDEF WINDOWS}
    if true then:
        {$ELSE}
        if true then:
            {$ENDIF}
            begin:
                N := 1
    if N <> 1 then:
        Halt(1)
    WriteLn('ok')
`;
    const again = layoutSource(spaced, "pascal");
    assert.doesNotMatch(again.code, /then begin\s*\{\$ELSE\}/i, again.code);
    assert.match(again.code, /\{\$ENDIF\}\s*begin/i, again.code);
    fpc(again.code, "sharebegin.pas", true);
    fpc(`{$define WINDOWS}\n${again.code}`, "sharebeginon.pas", true);
  });

  it("keeps begin around an else whose only statement is ifdef'd", () => {
    const spaced = `{$mode objfpc}

program P:

    procedure Go:
        var
            Flag: boolean
        Flag := false
        try:
            if false then:
                Flag := true
            else:
                {$IFDEF VERBOSE}
                Flag := false
                {$ENDIF}
        finally:
            Flag := true
        if not Flag then:
            Halt(1)
        WriteLn('ok')

    Go
`;
    const again = layoutSource(spaced, "pascal");
    assert.match(again.code, /end else begin\s*\{\$IFDEF VERBOSE\}/i, again.code);
    assert.match(again.code, /\{\$ENDIF\}\s*end;\s*finally/i, again.code);
    assert.doesNotMatch(again.code, /end else\s*\{\$IFDEF VERBOSE\}/i, again.code);
    fpc(again.code, "elseifdef.pas", true);
    fpc(`{$define VERBOSE}\n${again.code}`, "elseifdefon.pas", true);
  });

  it("keeps a directive between a then-statement and its else", () => {
    const spaced = `{$mode objfpc}

program P:

    function SignText(i: integer): string:
        Result := ''
        {$IFnDEF USED_BY_LAZLOGGER_DUMMY}
        if i < 0 then:
            {$PUSH}
            {$R-}
            {$Q-}
            Result := 'neg'
        {$POP}
        else:
            Result := 'non'
        {$ENDIF}
        SignText := Result

    {$IFnDEF USED_BY_LAZLOGGER_DUMMY}
    if SignText(-1) <> 'neg' then:
        Halt(1)
    if SignText(1) <> 'non' then:
        Halt(1)
    {$ELSE}
    if SignText(-1) <> '' then:
        Halt(1)
    {$ENDIF}
    WriteLn('ok')
`;
    const again = layoutSource(spaced, "pascal");
    assert.match(again.code, /Result := 'neg'\s*\{\$POP\}\s*else/i, again.code);
    assert.doesNotMatch(again.code, /Result := 'neg';\s*\{\$POP\}/i, again.code);
    fpc(again.code, "popelse.pas", true);
    fpc(`{$define USED_BY_LAZLOGGER_DUMMY}\n${again.code}`, "popelseon.pas", true);
  });

  it("drops the semicolon when else follows a directive inside the then", () => {
    const spaced = `{$mode objfpc}

program P:

    function Pick(Ok: boolean): string:
        Result := ''
        if true then:
            {$PUSH}
            {$Q-}
            {$R-}
            if not Ok then:
                {$POP}
                Result := 'err'
            else:
                Result := 'wide'
        else:
            Result := 'narrow'
        Pick := Result

    if Pick(true) <> 'wide' then:
        Halt(1)
    if Pick(false) <> 'err' then:
        Halt(1)
    WriteLn('ok')
`;
    const again = layoutSource(spaced, "pascal");
    assert.match(again.code, /Result := 'err'\s*else/i, again.code);
    assert.doesNotMatch(again.code, /Result := 'err';\s*else/i, again.code);
    fpc(again.code, "popthenelse.pas", true);
  });

  it("drops the semicolon before an else-if when the arm ends on a directive", () => {
    const spaced = `{$mode objfpc}

program P:

    procedure Go:
        var
            AVal: int64
            Which: string
        Which := 'ip'
        if Which = 'bp' then:
            if false then:
                exit
            {$PUSH}
            {$R-}
            {$Q-}
            AVal := 1
            {$POP}
        else if Which = 'sp' then:
            {$PUSH}
            {$R-}
            {$Q-}
            AVal := 2
            {$POP}
        else if Which = 'ip' then:
            {$PUSH}
            {$R-}
            {$Q-}
            AVal := 3
            {$POP}
        else:
            AVal := 4
        if AVal <> 3 then:
            Halt(1)
        WriteLn('ok')

    Go
`;
    const again = layoutSource(spaced, "pascal");
    assert.match(again.code, /AVal := 2\s*\{\$POP\}\s*else/i, again.code);
    assert.doesNotMatch(again.code, /AVal := 2;\s*\{\$POP\}/i, again.code);
    fpc(again.code, "popelseif.pas", true);
  });

  it("does not treat a dotted Operator field as a routine", () => {
    const spaced = `{$mode delphi}

program P:

    type
        TBox = class:
            FOp: integer
            property Operator: integer read FOp write FOp

    function Pick(B: TBox): integer:
        if B . Operator = 1 then:
            Result := 2
        else:
            Result := 3
        Pick := Result

    var
        B: TBox
    B := TBox . Create
    B . Operator := 1
    if Pick(B) <> 2 then:
        Halt(1)
    B . Free
    WriteLn('ok')
`;
    const again = layoutSource(spaced, "pascal");
    assert.doesNotMatch(again.code, /then;/i, again.code);
    assert.match(again.code, /if B \. Operator = 1 then begin/i, again.code);
    fpc(again.code, "opfield.pas", true);
  });

  it("keeps begin after a var that follows an ifdef closed on a forward declaration", () => {
    const spaced = `{$mode delphi}

program P:

    function Outer: integer:
        {$IFDEF EXTRA}
        function Hidden: integer; forward; {$ENDIF}
        function Inner: integer:
            Result := 1

        var
            N: integer
        N := 2
        Result := N + Inner

    if Outer <> 3 then:
        Halt(1)
    WriteLn('ok')
`;
    const again = layoutSource(spaced, "pascal");
    assert.match(again.code, /N: integer;\s*begin/i, again.code);
    fpc(again.code, "latevar.pas", true);
  });

  it("keeps begin after a record whose endian fields are ifdef'd", () => {
    const spaced = `{$mode objfpc}

program P:

    function Convert(p: pointer): double:
        type
            TRec = packed record {$IFDEF FPC_BIG_ENDIAN}:
                A: word; B: qword; {$ELSE} B: qword; A: word
                {$ENDIF}
        var
            e: TRec
        Move(p^, e, 10)
        Result := 0

    var
        Buf: array[0..15] of byte
    if Convert(@Buf) <> 0 then:
        Halt(1)
    WriteLn('ok')
`;
    const again = layoutSource(spaced, "pascal");
    assert.match(again.code, /e: TRec;\s*begin/i, again.code);
    fpc(again.code, "endianrec.pas", true);
  });

  it("closes a unit initialization with end.", () => {
    const spaced = `{$mode objfpc}
{$H+}

unit uinit;

interface

var
    N: integer

implementation

procedure SetN:
    N := 1

begin:
    SetN
`;
    const again = layoutSource(spaced, "pascal");
    assert.match(again.code, /procedure SetN;\s*begin\s*N := 1;\s*end;\s*begin\s*SetN;\s*end\./i, again.code);
    fpc(again.code, "uinit.pas", false);
  });

  it("keeps end; on a column-0 begin that is a procedure body", () => {
    const spaced = `{$mode objfpc}
{$H+}

unit ubody;

interface

var
    N: integer

implementation

procedure First
begin:
    N := 1

procedure Second:
    N := N + 1

end.
`;
    const again = layoutSource(spaced, "pascal");
    assert.match(again.code, /procedure First;\s*begin\s*N := 1;\s*end;/i, again.code);
    assert.match(again.code, /procedure Second;\s*begin\s*N := N \+ 1;\s*end;\s*end\./i, again.code);
    fpc(again.code, "ubody.pas", false);
  });

  it("keeps end; on a begin nested in a program", () => {
    const spaced = `{$mode objfpc}

program P:

    begin:
        WriteLn('ok')
`;
    const again = layoutSource(spaced, "pascal");
    assert.match(again.code, /begin\s*WriteLn\('ok'\);\s*end;\s*end\./i, again.code);
    fpc(again.code, "nestedbegin.pas", true);
  });

  it("wraps a for-in whose variable is a dotted helper", () => {
    const spaced = `{$mode objfpc}

program P:

    type
        TEnum = ( a , b )
        THelper = record:
            FStep: TEnum

    var
        helper: THelper
        Steps: set of TEnum
        N: integer

    Steps := [ a , b ]
    N := 0
    for helper . FStep in Steps do:
        N := N + 1
        N := N + 0
    if N <> 2 then:
        Halt(1)
    WriteLn('ok')
`;
    const again = layoutSource(spaced, "pascal");
    assert.match(again.code, /for helper \. FStep in Steps do begin/i, again.code);
    fpc(again.code, "forhelper.pas", true);
  });

  it("keeps a semicolon off an endif that wraps the whole routine", () => {
    const spaced = `{$mode objfpc}
{$H+}

unit outendif;

interface

var
    N: integer

procedure After

implementation

{$ifdef EXTRA}
procedure Wrapped

begin:
    if true then:
        N := 1

    {$endif}

    procedure After

    begin:
        N := 2

    initialization
        N := 2
        if N <> 2 then:
            Halt(1)
`;
    const again = layoutSource(spaced, "pascal");
    assert.match(again.code, /end;\s*\{\$endif\}/i, again.code);
    assert.doesNotMatch(again.code, /\{\$endif\};/i);
    fpc(again.code, "outendif.pas", false);
  });

  it("does not glue else to the if in the other {$ELSE} branch", () => {
    const host = `{$mode objfpc}
program P;
var
  A: integer;
begin
  A := 0;
  if True then begin
    {$IFDEF GIF}
    if False then begin
      A := 1;
    end else
    {$ELSE}
    if False then begin
      A := 2;
    end else
    begin
    {$ENDIF}
      A := A + 3;
    end;
  end;
  {$IFDEF GIF}
  if A <> 3 then Halt(1);
  {$ELSE}
  if A <> 3 then Halt(1);
  {$ENDIF}
  WriteLn('ok');
end.
`;
    const spaced = toSpaced(host, "pascal");
    assert.match(spaced.code, /else:\s*\{\$ELSE\}/i, spaced.code);
    assert.doesNotMatch(spaced.code, /else if False then:/i);
    const again = layoutSource(spaced.code, "pascal");
    fpc(again.code, "off.pas", true);
    fpc(`{$define GIF}\n${again.code}`, "on.pas", true);
  });

  it("keeps else across endif inside the outer then", () => {
    const hostOf = (theme: string, expect: number, windows: boolean): string => `{$mode objfpc}
${windows ? "{$define Windows}" : ""}
program P;
var
  N: integer;
  Empty: boolean;
begin
  N := 0;
  Empty := False;
  if not Empty then
    {$ifdef Windows}
    if ${theme} then
      N := 1
    else
    {$endif}
    if True then
      N := 2
    else
      N := 3;
  if N <> ${expect} then Halt(1);
  WriteLn('ok');
end.
`;
    const spaced = toSpaced(hostOf("False", 2, false), "pascal");
    assert.match(spaced.code, /else:\s*\{\$endif\}/i, spaced.code);
    assert.doesNotMatch(spaced.code, /else if True then:/i);
    const run = (theme: string, expect: number, windows: boolean, file: string): void => {
      const again = layoutSource(toSpaced(hostOf(theme, expect, windows), "pascal").code, "pascal");
      assert.match(again.code, /end else\s*\{\$endif\}/i, again.code);
      assert.match(again.code, /if not Empty then begin[\s\S]*if True then begin/i, again.code);
      fpc(again.code, file, true);
    };
    run("False", 2, false, "off.pas");
    run("False", 2, true, "onfalse.pas");
    run("True", 1, true, "ontrue.pas");
    const two = `{$mode objfpc}
program P;
var
  N: integer;
begin
  N := 0;
  if True then
    {$ifdef ThemeSupport}
    {$ifdef Windows}
    if False then
      N := 1
    else
    {$endif}
    {$endif}
    if True then
      N := 2
    else
      N := 3;
  if N <> 2 then Halt(1);
  WriteLn('ok');
end.
`;
    const twoSpaced = toSpaced(two, "pascal");
    assert.match(twoSpaced.code, /else:\s*\{\$endif\}\s*\{\$endif\}/i, twoSpaced.code);
    const twoHost = layoutSource(twoSpaced.code, "pascal");
    assert.match(twoHost.code, /end else\s*\{\$endif\}\s*\{\$endif\}/i, twoHost.code);
    fpc(twoHost.code, "two.pas", true);
    fpc(`{$define ThemeSupport}{$define Windows}\n${twoHost.code}`, "twoon.pas", true);
  });

  it("keeps begin around a with whose body is an include", () => {
    const spaced = `{$mode objfpc}

program P:

    type
        TRules = record:
            N: integer

    var
        Rules: TRules

    procedure Init:
        with Rules do:
            {$I rules.inc}
        if Rules . N <> 1 then:
            Halt(1)
        WriteLn('ok')

    Init
`;
    const again = layoutSource(spaced, "pascal");
    assert.match(again.code, /with Rules do begin\s*\{\$I rules\.inc\}\s*end;/i, again.code);
    const dir = mkdtempSync(join(tmpdir(), "offside-inc-"));
    writeFileSync(join(dir, "rules.inc"), "N := 1;\n");
    const file = join(dir, "withinc.pas");
    writeFileSync(file, again.code);
    const binary = join(dir, "prog");
    const compiled = spawnSync(FPC, [`-Fu${FU}`, file, `-o${binary}`], { encoding: "utf8", cwd: dir });
    if (compiled.status !== 0) {
      assert.fail(`fpc status ${compiled.status}\n${compiled.stdout}\n${compiled.stderr}\n${again.code}`);
    }
    const exec = spawnSync(binary, [], { encoding: "utf8" });
    if (exec.status !== 0 || !exec.stdout.includes("ok")) {
      assert.fail(`run ${exec.status}\n${exec.stdout}\n${exec.stderr}`);
    }
  });

  it("keeps the statement after an ifdef else outside that else's end", () => {
    const spaced = `{$mode objfpc}

program P:

    function Pick(usePretty: boolean): string:
        Result := ''
        if true then:
            {$IFDEF TEMPLATES}
            if usePretty then:
                Result := 'pretty'
            else:
                {$ENDIF}
                Result := 'plain'
        Pick := Result

    {$IFDEF TEMPLATES}
    if Pick(true) <> 'pretty' then:
        Halt(1)
    if Pick(false) <> 'plain' then:
        Halt(1)
    {$ELSE}
    if Pick(true) <> 'plain' then:
        Halt(1)
    {$ENDIF}
    WriteLn('ok')
`;
    const again = layoutSource(spaced, "pascal");
    assert.match(again.code, /else\s*\{\$ENDIF\}/i, again.code);
    assert.doesNotMatch(again.code, /else\s+begin\s*\{\$ENDIF\}/i, again.code);
    fpc(again.code, "ifelseoff.pas", true);
    fpc(`{$define TEMPLATES}\n${again.code}`, "ifelseon.pas", true);
  });
});

