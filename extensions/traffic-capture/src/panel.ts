import {
  buildGraph,
  detect,
  harEntriesToItems,
  listItems,
  type ImportOptions,
  type TrafficItem,
} from "@livewire/traffic-import";

type HarEntryLike = Record<string, unknown>;

// Raw captured entries are kept in memory only. Redaction is applied each time items are
// derived, so the "Include credentials" checkbox (default off) controls what is exposed.
let captured: HarEntryLike[] = [];
let fileDoc: ReturnType<typeof detect> | null = null;
const selected = new Set<string>();

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const credsBox = $<HTMLInputElement>("creds");

function opts(): ImportOptions {
  return { includeCredentials: credsBox.checked };
}

function currentItems(): TrafficItem[] {
  if (fileDoc && fileDoc.kind !== "graph") return listItems(fileDoc, opts());
  return harEntriesToItems(captured, opts());
}

function message(text: string): void {
  $("msg").textContent = text;
}

function render(): void {
  const items = currentItems();
  const list = $("list");
  list.textContent = "";
  for (const it of items) {
    const row = document.createElement("label");
    row.className = "row";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = selected.has(it.id);
    cb.addEventListener("change", () => {
      if (cb.checked) selected.add(it.id);
      else selected.delete(it.id);
      refreshButtons();
    });
    const m = document.createElement("span");
    m.className = "m";
    m.textContent = it.method;
    const s = document.createElement("span");
    s.className = "s";
    s.textContent = String(it.status);
    const u = document.createElement("span");
    u.textContent = it.url;
    row.append(cb, m, s, u);
    list.append(row);
  }
  refreshButtons();
}

function refreshButtons(): void {
  ($("download") as HTMLButtonElement).disabled = selected.size === 0;
  $("creds-note").hidden = !credsBox.checked;
}

function download(): void {
  const items = currentItems().filter((i) => selected.has(i.id));
  try {
    const { graph, payload } = buildGraph(items, "Captured traffic");
    const blob = new Blob([JSON.stringify({ graph, payload }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "livewire-graph.json";
    a.click();
    URL.revokeObjectURL(a.href);
    message(
      `Saved ${items.length} route(s). Credentials ${credsBox.checked ? "INCLUDED" : "redacted"}. In the studio click Import and choose the file.`
    );
  } catch (err) {
    message(String(err));
  }
}

credsBox.addEventListener("change", render);
$("download").addEventListener("click", download);
$("all").addEventListener("click", () => {
  currentItems().forEach((i) => selected.add(i.id));
  render();
});
$("none").addEventListener("click", () => {
  selected.clear();
  render();
});
$("clear").addEventListener("click", () => {
  captured = [];
  fileDoc = null;
  selected.clear();
  render();
});

$<HTMLInputElement>("file").addEventListener("change", async (ev) => {
  const f = (ev.target as HTMLInputElement).files?.[0];
  if (!f) return;
  try {
    const d = detect(await f.text());
    if (d.kind === "graph") {
      message("That file is already Livewire graph JSON. Use Import in the studio.");
      return;
    }
    fileDoc = d;
    selected.clear();
    message(`Loaded ${d.kind.toUpperCase()} file. Select entries to import.`);
    render();
  } catch (err) {
    message(String(err));
  }
});

// Live capture. HAR entries from chrome.devtools.network carry request/response metadata.
if (typeof chrome !== "undefined" && chrome.devtools?.network) {
  chrome.devtools.network.onRequestFinished.addListener((req) => {
    const entry = req as unknown as HarEntryLike & {
      getContent?: (cb: (content: string, encoding: string) => void) => void;
    };
    const finish = (content?: string, encoding?: string) => {
      const copy = JSON.parse(JSON.stringify(entry)) as {
        response?: { content?: { text?: string; encoding?: string } };
      };
      if (content !== undefined) {
        copy.response ??= {};
        copy.response.content = { ...(copy.response.content ?? {}), text: content, encoding };
      }
      captured.push(copy);
      if (captured.length > 500) captured.shift();
      if (!fileDoc) render();
    };
    if (typeof entry.getContent === "function") entry.getContent((c, e) => finish(c, e));
    else finish();
  });
}
render();
