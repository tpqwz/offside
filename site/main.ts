import { highlight, type Hue } from "../src/lib/layout/highlight.ts";
import { layoutSource } from "../src/lib/layout/layout.ts";
import { LANGS, PROFILES } from "../src/lib/layout/languages.ts";
import { baseName, classifyName, outputName, spacedExampleName } from "../src/lib/layout/names.ts";
import { toSpaced } from "../src/lib/layout/spaced.ts";
import type { LangId, LayoutEvent, LayoutNote, OutLine } from "../src/lib/layout/types.ts";

declare const __HELLO__: string;
declare const __POINT__: string;
declare const __FIZZBUZZ__: string;
declare const __LIST__: string;
declare const __CLASSIFY__: string;

type Direction = "to-host" | "to-spaced";
type Panel = "source" | "result" | "decisions";

const sourceEl = document.querySelector<HTMLTextAreaElement>("#source")!;
const sourcePaint = document.querySelector<HTMLElement>("#source-paint")!;
const sourceGutter = document.querySelector<HTMLElement>("#source-gutter")!;
const outputEl = document.querySelector<HTMLElement>("#output")!;
const outGutter = document.querySelector<HTMLElement>("#out-gutter")!;
const notesEl = document.querySelector<HTMLElement>("#notes")!;
const eventsEl = document.querySelector<HTMLElement>("#events")!;
const langsEl = document.querySelector<HTMLElement>("#langs")!;
const examplesEl = document.querySelector<HTMLElement>("#examples")!;
const sourceLabel = document.querySelector<HTMLElement>("#source-label")!;
const outName = document.querySelector<HTMLElement>("#out-name")!;
const lineCount = document.querySelector<HTMLElement>("#line-count")!;
const outMeta = document.querySelector<HTMLElement>("#out-meta")!;
const copyBtn = document.querySelector<HTMLButtonElement>("#copy")!;
const saveBtn = document.querySelector<HTMLButtonElement>("#save")!;
const openBtn = document.querySelector<HTMLButtonElement>("#open")!;
const fileInput = document.querySelector<HTMLInputElement>("#file")!;
const sourcePane = document.querySelector<HTMLElement>("#source-pane")!;
const resultPane = document.querySelector<HTMLElement>("#result-pane")!;

let lang: LangId = "c";
let direction: Direction = "to-host";
let resultText = "";
let sourceName = "program.sc";
let downloadName = "program.c";
let banner = "";

/** The page lays the whole buffer out in the browser. Larger files belong on the command. */
const OPEN_LIMIT = 1_500_000;

const C_PROGRAMS = [
  { id: "hello", label: "Hello", source: __HELLO__ },
  { id: "point", label: "Point", source: __POINT__ },
  { id: "fizzbuzz", label: "Fizzbuzz", source: __FIZZBUZZ__ },
  { id: "list", label: "List", source: __LIST__ },
  { id: "classify", label: "Classify", source: __CLASSIFY__ },
];

function examplesFor(id: LangId) {
  return id === "c" ? [...C_PROGRAMS, ...PROFILES.c.examples] : PROFILES[id].examples;
}

function paintPressed(root: ParentNode, attr: string, value: string): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>(`button[${attr}]`)) {
    const on = button.getAttribute(attr) === value;
    button.setAttribute(attr === "data-panel" ? "aria-selected" : "aria-pressed", on ? "true" : "false");
  }
}

function insertionRanges(lines: OutLine[]): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let offset = 0;
  for (const line of lines) {
    for (const segment of line.segments) {
      if (segment.inserted && segment.text.length > 0) ranges.push([offset, offset + segment.text.length]);
      offset += segment.text.length;
    }
    offset += 1;
  }
  return ranges;
}

function hueNode(hue: Hue): Node {
  if (!hue.cls && !hue.inserted) return document.createTextNode(hue.text);
  const span = document.createElement("span");
  if (hue.inserted) span.classList.add("code-mark");
  if (hue.cls) span.classList.add(hue.cls);
  span.textContent = hue.text;
  return span;
}

function paintSource(text: string): void {
  const hues = highlight(text, PROFILES[lang]);
  // A textarea shows a blank line after a final newline. A pre does not.
  if (text.endsWith("\n")) hues.push({ text: "\n" });
  sourcePaint.replaceChildren(...hues.map(hueNode));
  sourcePaint.scrollTop = sourceEl.scrollTop;
  sourcePaint.scrollLeft = sourceEl.scrollLeft;
}

function paintResult(text: string, lines: OutLine[]): void {
  const rows: Hue[][] = [[]];
  for (const hue of highlight(text, PROFILES[lang], insertionRanges(lines))) {
    if (hue.text === "\n") {
      rows.push([]);
      continue;
    }
    rows[rows.length - 1]!.push(hue);
  }
  if (rows.length > 1 && rows[rows.length - 1]!.length === 0) rows.pop();
  outputEl.replaceChildren(
    ...rows.map((row) => {
      const line = document.createElement("span");
      line.className = "code-line";
      if (row.length === 0) line.textContent = " ";
      else line.append(...row.map(hueNode));
      return line;
    }),
  );
}

function gutter(el: HTMLElement, numbers: number[]): void {
  el.replaceChildren(
    ...numbers.map((n) => {
      const span = document.createElement("span");
      span.className = "code-num";
      span.textContent = String(n);
      return span;
    }),
  );
}

function plainLines(code: string): OutLine[] {
  const parts = code.length === 0 ? [""] : code.split("\n");
  if (parts.length > 1 && parts[parts.length - 1] === "") parts.pop();
  return parts.map((text, index) => ({ segments: [{ text, inserted: false }], sourceLine: index + 1 }));
}

function convert(text: string): { code: string; notes: LayoutNote[]; events: LayoutEvent[]; lines: OutLine[] } {
  try {
    if (direction === "to-host") return layoutSource(text, lang);
    const spaced = toSpaced(text, lang);
    return { code: spaced.code, notes: spaced.notes, events: [], lines: plainLines(spaced.code) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { code: "", notes: [{ line: 1, message }], events: [], lines: [] };
  }
}

function render(): void {
  const result = convert(sourceEl.value);
  resultText = result.code;
  const sourceLines = sourceEl.value.length === 0 ? [""] : sourceEl.value.split("\n");
  if (sourceLines.length > 1 && sourceLines[sourceLines.length - 1] === "") sourceLines.pop();
  gutter(sourceGutter, sourceLines.map((_, index) => index + 1));
  paintSource(sourceEl.value);
  const sourceTitle = direction === "to-host" ? "Spaced source" : "Host source";
  sourceLabel.textContent = sourceTitle;
  sourcePane.setAttribute("aria-label", sourceTitle);
  lineCount.textContent = `${sourceName} · ${sourceLines.length} line${sourceLines.length === 1 ? "" : "s"}`;

  const lines = result.lines.length > 0 ? result.lines : plainLines(result.code);
  const empty = result.code.length === 0;
  paintResult(result.code, lines);
  gutter(outGutter, lines.map((line) => line.sourceLine || 1));
  const insertions = lines.reduce((sum, line) => sum + line.segments.filter((segment) => segment.inserted && segment.text !== "").length, 0);
  const resultTitle = direction === "to-host" ? "Host result" : "Spaced result";
  outName.textContent = resultTitle;
  resultPane.setAttribute("aria-label", resultTitle);
  const hostCode = direction === "to-host" ? result.code : sourceEl.value;
  downloadName = outputName(sourceName, lang, direction === "to-host", hostCode);
  outMeta.replaceChildren();
  if (empty) {
    outMeta.textContent = "Empty";
  } else if (direction === "to-host") {
    outMeta.append(
      document.createTextNode(
        `${downloadName} · ${lines.length} line${lines.length === 1 ? "" : "s"} · ${insertions} insertion${insertions === 1 ? "" : "s"}`,
      ),
    );
    const oxide = document.createElement("span");
    oxide.className = "oxide";
    oxide.textContent = " · oxide is new";
    outMeta.append(oxide);
  } else {
    outMeta.textContent = `${downloadName} · ${lines.length} line${lines.length === 1 ? "" : "s"} · colons replace braces`;
  }

  notesEl.replaceChildren();
  if (banner) {
    const item = document.createElement("p");
    item.textContent = banner;
    notesEl.append(item);
  }
  if (result.notes.length === 0 && !banner) {
    const none = document.createElement("p");
    none.textContent = direction === "to-host"
      ? "None. Labels, ternaries, and preprocessor lines were left alone."
      : "None. Statement braces became colons. Initializers kept theirs.";
    notesEl.append(none);
  } else {
    for (const note of result.notes) {
      const item = document.createElement("li");
      const where = document.createElement("span");
      where.textContent = `Line ${note.line}. `;
      item.append(where, note.message);
      notesEl.append(item);
    }
  }
  if (result.events.length === 0) {
    const none = document.createElement("p");
    none.textContent = direction === "to-host" ? "No blocks opened." : "The reverse pass does not record events.";
    eventsEl.replaceChildren(none);
  } else eventsEl.replaceChildren(
    ...result.events.map((event) => {
      const item = document.createElement("li");
      const line = document.createElement("span");
      line.className = "ln";
      line.textContent = String(event.line);
      const message = document.createElement("span");
      message.textContent = event.message;
      item.append(line, message);
      return item;
    }),
  );

  const policy = PROFILES[lang].policy;
  document.querySelector("#policy-cue")!.textContent = policy.cue;
  document.querySelector("#policy-terminator")!.textContent = policy.terminator;
  document.querySelector("#policy-close")!.textContent = policy.semiClose;
  document.querySelector("#policy-through")!.textContent = policy.transparent;
}

function loadExample(id: string): void {
  const example = examplesFor(lang).find((item) => item.id === id) ?? examplesFor(lang)[0];
  if (!example) return;
  banner = "";
  direction = "to-host";
  sourceName = spacedExampleName(example.id, lang);
  sourceEl.value = example.source;
  paintPressed(document, "data-direction", direction);
  paintPressed(examplesEl, "data-example", example.id);
  render();
}

function drawExamples(): void {
  examplesEl.replaceChildren(
    ...examplesFor(lang).map((example) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "plaque";
      button.dataset.example = example.id;
      button.textContent = example.label;
      button.addEventListener("click", () => loadExample(example.id));
      return button;
    }),
  );
}

function drawLangs(): void {
  langsEl.replaceChildren(
    ...LANGS.map((id) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "plaque";
      button.dataset.lang = id;
      button.textContent = PROFILES[id].label;
      button.setAttribute("aria-pressed", id === lang ? "true" : "false");
      button.addEventListener("click", () => {
        lang = id;
        paintPressed(langsEl, "data-lang", lang);
        drawExamples();
        loadExample(examplesFor(lang)[0]?.id ?? "");
      });
      return button;
    }),
  );
}

for (const button of document.querySelectorAll<HTMLButtonElement>("button[data-direction]")) {
  button.addEventListener("click", () => {
    const next = button.dataset.direction as Direction;
    if (next === direction) return;
    const produced = convert(sourceEl.value);
    const hostCode = direction === "to-host" ? produced.code : sourceEl.value;
    sourceName = outputName(sourceName, lang, direction === "to-host", hostCode);
    banner = "";
    sourceEl.value = produced.code;
    direction = next;
    paintPressed(document, "data-direction", direction);
    paintPressed(examplesEl, "data-example", "");
    render();
  });
}

for (const button of document.querySelectorAll<HTMLButtonElement>("button[data-panel]")) {
  button.addEventListener("click", () => {
    const panel = button.dataset.panel as Panel;
    document.body.dataset.panel = panel;
    paintPressed(document.querySelector(".tabs")!, "data-panel", panel);
  });
}

sourceEl.addEventListener("input", () => {
  banner = "";
  paintPressed(examplesEl, "data-example", "");
  render();
});

async function takeFile(file: File): Promise<void> {
  const named = classifyName(file.name);
  if (!named) {
    banner = `Cannot tell the language of ${baseName(file.name)}. Use .c/.h/.sc, .cpp/.hpp/.scpp, .m/.mm/.sm, .rs/.srs, .java/.sjava, .js/.sjs, .pas/.spas, .zig/.szig, or .kt/.skt.`;
    render();
    return;
  }
  if (file.size > OPEN_LIMIT) {
    banner = `${baseName(file.name)} is too large for this page.`;
    render();
    return;
  }
  banner = "";
  lang = named.lang;
  direction = named.host ? "to-spaced" : "to-host";
  sourceName = baseName(file.name);
  sourceEl.value = await file.text();
  paintPressed(document, "data-direction", direction);
  paintPressed(langsEl, "data-lang", lang);
  drawExamples();
  paintPressed(examplesEl, "data-example", "");
  render();
}

openBtn.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  fileInput.value = "";
  if (file) void takeFile(file);
});

let dropTimer = 0;
window.addEventListener("dragover", (event) => {
  if (!event.dataTransfer?.types.includes("Files")) return;
  event.preventDefault();
  document.body.classList.add("is-drop");
  window.clearTimeout(dropTimer);
  dropTimer = window.setTimeout(() => document.body.classList.remove("is-drop"), 120);
});
window.addEventListener("drop", (event) => {
  const file = event.dataTransfer?.files[0];
  if (!file) return;
  event.preventDefault();
  window.clearTimeout(dropTimer);
  document.body.classList.remove("is-drop");
  void takeFile(file);
});
sourceEl.addEventListener("scroll", () => {
  sourceGutter.scrollTop = sourceEl.scrollTop;
  sourcePaint.scrollTop = sourceEl.scrollTop;
  sourcePaint.scrollLeft = sourceEl.scrollLeft;
});
outputEl.addEventListener("scroll", () => {
  outGutter.scrollTop = outputEl.scrollTop;
});

copyBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(resultText);
    copyBtn.textContent = "Copied";
  } catch {
    copyBtn.textContent = "Copy failed";
  }
  window.setTimeout(() => {
    copyBtn.textContent = "Copy";
  }, 1200);
});

saveBtn.addEventListener("click", () => {
  const blob = new Blob([resultText], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = downloadName;
  link.click();
  URL.revokeObjectURL(url);
});

drawLangs();
drawExamples();
loadExample("program");
