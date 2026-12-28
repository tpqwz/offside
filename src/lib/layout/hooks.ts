import type { LayoutNote, Tok, TokenKind } from "./types.ts";

/** Cursor the lexer hands to a language's own token rules. */
export interface Lexer {
  readonly source: string;
  readonly atBol: boolean;
  pos(): number;
  at(offset?: number): string;
  starts(text: string): boolean;
  bump(count?: number): void;
  /** Consume one token that starts here. `body` advances the cursor past it. */
  take(kind: TokenKind, body: () => void, text?: string): void;
  note(message: string): void;
  previous(): Tok | undefined;
  lineComment(): void;
}

export interface LexHooks {
  blockComments: boolean;
  nestedComments: boolean;
  digitSeparator: "" | "_" | "'";
  numberSuffix: "c" | "cpp" | "plain" | "none";
  /** `%:` may start a directive. */
  digraphDirective: boolean;
  unicodeIdentStart: boolean;
  unicodeEscape: boolean;
  foldCase: boolean;
  operators?: readonly string[];
  /** Tried before the shared rules. True when it consumed a token. */
  token?: (lx: Lexer) => boolean;
  /** Tried where a `"` starts. */
  string?: (lx: Lexer) => boolean;
  /** Tried before the shared punctuation. */
  punct?: (lx: Lexer) => boolean;
}

export type BraceKind = "init" | "stmt";
export type FrameKind = "enum" | "struct" | "union" | "block" | "opaque" | "error" | "switch";
export type Term = ";" | "," | "";

export interface FrameView {
  kind: FrameKind;
  headerIndent: number;
  bodyIndent: number;
  valueSemi: boolean;
  commaChild: boolean;
  enumConst?: boolean;
}

export interface FrameShape {
  kind: FrameKind;
  wantsTail: boolean;
  semiOnClose: boolean;
  valueSemi: boolean;
  commaChild: boolean;
  enumConst: boolean;
}

export interface LineView {
  code: Tok[];
  ahead: Tok[];
  indent: number;
  aheadIndent: number;
  top: FrameKind | undefined;
  opens: boolean;
  /** The engine would have ended this line with a semicolon. */
  open: boolean;
  /** The lines carried into this one, followed by this line. */
  statement: Tok[];
}

export interface LayoutHooks {
  /** The begin/end engine used by Pascal. */
  beginEnd: boolean;
  /** A directive's indent opens and closes blocks. */
  directiveIndent: boolean;
  ternary: boolean;
  opens(code: Tok[], labelColon: boolean): boolean;
  braceKind(code: Tok[], index: number, hangText: string): BraceKind;
  /** A trailing colon inside an initializer still opens a block. */
  colonInInit?(code: Tok[], index: number): boolean;
  beforeClose?(frame: FrameView, parent: FrameView | undefined, indent: number, code: Tok[]): void;
  /** The line after a block is a suffix of that block. */
  suffix?(frame: FrameView, code: Tok[]): boolean;
  noGlue?(code: Tok[], head: string, top: FrameKind | undefined): boolean;
  commaBody(top: FrameKind | undefined, code: Tok[]): boolean;
  /** The colon stays and the brace follows it. */
  keepsColon?(code: Tok[]): boolean;
  forceOpen?(code: Tok[], top: FrameKind | undefined, statement: Tok[]): boolean;
  /** A trailing colon that the next line shows is not a block. */
  notBlock?(code: Tok[], ahead: Tok[]): boolean;
  /** The next line continues this one. `statement` holds the lines carried into this one. */
  continues?(code: Tok[], ahead: Tok[], statement: Tok[]): boolean;
  /** A trailing operator here does not leave the line open. */
  finished?(code: Tok[], statement: Tok[], ahead: Tok[]): boolean;
  terminator?(term: Term, line: LineView): Term;
  /** The semicolon goes on a line of its own. */
  termBelow?(code: Tok[]): boolean;
  /** Replace a trailing comma with a semicolon. */
  commaToSemi?(line: LineView): boolean;
  /** Read the whole statement, not only its last line, when shaping a frame. */
  wholeHeader?: boolean;
  frame?(code: Tok[], shape: FrameShape, top: FrameKind | undefined, inherited: boolean): void;
  /** A block opened inside an initializer. */
  hidesInit?(code: Tok[]): boolean;
  /** This header opens a frame that closes with `@end` and no brace. */
  endFrame?(code: Tok[]): boolean;
  /** The next line starts a new statement even if it begins with `-` or `+`. */
  breaks?(code: Tok[], ahead: Tok[], statement: Tok[]): boolean;
}

export type BraceRole = "init" | "expr" | "colon" | "keep";

export interface HostView {
  readonly code: Tok[];
  match(open: number, left: string, right: string): number;
  matchBack(close: number, right: string, left: string): number;
  hasKeyword(from: number, to: number, word: string): boolean;
  hasAggregate(from: number, brace: number): boolean;
  /** A preprocessor line sits between two source offsets. */
  directiveBetween?(from: number, to: number): boolean;
}

export interface SpacedHooks {
  /** A whole reverse pass of its own. */
  convert?: (source: string) => { code: string; notes: LayoutNote[] };
  /** Treat this statement start as a general statement. */
  general?(code: Tok[], index: number): boolean;
  /** A control keyword at depth zero ends the statement before it. */
  controlBreaks: boolean;
  /** This control keyword belongs to the statement before it. */
  controlJoins?(view: HostView, index: number, start: number): boolean;
  lineBreak?(view: HostView, index: number, start: number): boolean;
  statementExpr: boolean;
  krBody: boolean;
  krDecl: boolean;
  commaEnds?(view: HostView, index: number): boolean;
  keepSemi?(view: HostView, index: number): boolean;
  header?(text: string): string;
  enumBody?(view: HostView, start: number, brace: number): boolean;
  /** Drop the `,` or `;` after the closing brace. */
  dropAfter?(view: HostView, start: number, brace: number, next: Tok | undefined): boolean;
  aggregate?(view: HostView, start: number, brace: number): boolean;
  listBreak?(view: HostView, index: number): boolean;
  brace?(view: HostView, index: number): BraceRole | null;
  inlineColon: boolean;
  label(code: Tok[], index: number): boolean;
  /** `case` or `default` here is not a switch label. */
  notCase?(code: Tok[], index: number): boolean;
  /** Keep multi-line string bodies at their own columns. */
  keepStrings?: boolean;
  /** Rewrite a statement's text before it is indented. */
  statement?(text: string): string;
  /** Keep the later lines of this statement at their own relative columns. */
  flatStatement?(text: string): boolean;
  /** Leave an unbraced control body in its host form. */
  bareBody?: boolean;
  /** Keep a bare `;` statement. */
  keepEmpty?: boolean;
  /** Mark a statement the host left without a semicolon. */
  openMark?: string;
  /** Map a host keyword onto the shared statement kind (`@try` → `try`). */
  stmtKind?(text: string): string;
  /** This token starts an `@interface`, `@implementation`, or `@protocol` frame. */
  endFrame?(code: Tok[], index: number): boolean;
}

export interface Hooks {
  lex: LexHooks;
  layout: LayoutHooks;
  spaced: SpacedHooks;
}
