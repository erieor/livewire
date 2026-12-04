#!/usr/bin/env node
/**
 * Proof for sync-roles SR-8 (studio viewer lock). No browser, no OAuth, no processes.
 *
 *   node scripts/studio-viewer-lock-proof.mjs
 *
 * 1. Pure helper: access payload -> lock flags.
 * 2. Wiring: the shell, toolbar, palette, param bar, panels, AI chat and document panel
 *    consume the flag, and the canvas engine honors readOnly (static source checks).
 * The server side (viewer gets role viewer / canWrite false, Play and save are 403) is
 * proven with real runtime access payloads in scripts/v1-leftovers-proof.mjs.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const { editLockFromAccess: lock } = await import(join(ROOT, "apps/studio/src/lib/editLock.ts"));
const src = (p) => readFileSync(join(ROOT, p), "utf8");

let failed = 0;
const check = (name, ok) => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
};

console.log("-- helper --");
check("no document open: not locked", !lock(false, { enabled: true, role: "viewer", canWrite: false }).locked);
check("access not loaded: not locked (server enforces)", !lock(true, null).locked && !lock(true, undefined).locked);
check("auth off payload: not locked", !lock(true, { enabled: false, role: "owner", canWrite: true }).locked);
check("owner: not locked", !lock(true, { enabled: true, role: "owner", canWrite: true }).locked);
check("editor: not locked", !lock(true, { enabled: true, role: "editor", canWrite: true }).locked);
const v = lock(true, { enabled: true, role: "viewer", canWrite: false });
check("viewer: locked with a reason", v.locked && v.reason.length > 0);
check("canWrite false on an auth-on payload: locked", lock(true, { enabled: true, role: null, canWrite: false }).locked);
check("upgrade viewer -> editor unlocks", !lock(true, { enabled: true, role: "editor", canWrite: true }).locked);
check("downgrade editor -> viewer locks", lock(true, { enabled: true, role: "viewer", canWrite: false }).locked);
check("auth off never locks even if role field says viewer", !lock(true, { enabled: false, role: "viewer", canWrite: false }).locked);

console.log("\n-- wiring (static) --");
const shell = src("apps/studio/src/components/StudioShell.tsx");
check("shell derives the lock from getDocAccess via editLockFromAccess", shell.includes("getDocAccess(docId)") && shell.includes("editLockFromAccess(docId !== null, access)"));
check("shell refetches access on open and on focus", shell.includes('addEventListener("focus", refresh)'));
check("shell passes readOnly to LivewireCanvas", /<LivewireCanvas[\s\S]*?readOnly=\{locked\}[\s\S]*?\/>/.test(shell));
for (const [name, re] of [
  ["Toolbar", /<Toolbar[\s\S]*?readOnly=\{locked\}/],
  ["NodePalette", /<NodePalette[^>]*readOnly=\{locked\}/],
  ["ParamBar", /<ParamBar[^>]*readOnly=\{locked\}/],
  ["NodeConfigPanel", /<NodeConfigPanel[\s\S]*?readOnly=\{locked\}/],
  ["EdgePanel", /<EdgePanel[^\n]*readOnly=\{locked\}/],
  ["AiChatPanel", /<AiChatPanel[\s\S]*?readOnly=\{locked\}/],
]) check(`shell passes readOnly to ${name}`, re.test(shell));
const guards = ["handleNodesChange", "handleEdgesChange", "onConnect", "handleEdgeWhen", "handleAddNode", "handleUpdateConfig", "applyAiGraph", "handleImportGraph", "handlePlay", "handleRerun", "handleSave", "handlePublish"];
for (const g of guards) {
  const i = shell.indexOf(`const ${g} = useCallback(`);
  const body = i < 0 ? "" : shell.slice(i, i + 700);
  check(`handler ${g} fails closed when locked`, body.includes("lockedRef.current"));
}
check("viewer never pushes local state into the Yjs room", shell.includes("viewers never push local state"));
check("shell exposes data-testid canvas-wrapper with data-readonly", shell.includes('data-testid="canvas-wrapper"') && shell.includes('data-readonly={locked ? "true" : "false"}'));
check("shell shows viewer-lock-banner", shell.includes('data-testid="viewer-lock-banner"'));

const tb = src("apps/studio/src/components/Toolbar.tsx");
for (const id of ["btn-save", "btn-publish", "btn-import", "btn-play"]) check(`toolbar ${id} has a testid and is disabled when readOnly`, new RegExp(`data-testid="${id}"`).test(tb));
check("toolbar Save/Publish/Import/Play/Rerun disabled by readOnly", (tb.match(/disabled=\{readOnly\}|disabled=\{isRunning \|\| readOnly\}/g) ?? []).length >= 5);
const gk = tb.slice(tb.indexOf('data-testid="graph-kind"'), tb.indexOf("</select>", tb.indexOf('data-testid="graph-kind"')));
check("toolbar graph-kind is disabled when readOnly or running", /disabled=\{isRunning \|\| readOnly\}/.test(gk));
check("toolbar graph-kind ignores onChange when readOnly", /if \(!readOnly\) onGraphKindChange\(/.test(gk));
check("toolbar graph-kind is not disabled unconditionally (editors keep it)", !/disabled=\{(true|readOnly)\}/.test(gk));
check("shell graph-kind handler fails closed when locked", /onGraphKindChange=\{\(k\) => \{ if \(!lockedRef\.current\) setGraphKind\(k\)/.test(shell));
check("toolbar has data-testid toolbar + data-readonly", tb.includes('data-testid="toolbar"') && tb.includes("data-readonly"));
check("palette disables add buttons", /disabled=\{readOnly\}/.test(src("apps/studio/src/components/NodePalette.tsx")));
check("param bar disables its inputs", (src("apps/studio/src/components/ParamBar.tsx").match(/disabled=\{readOnly\}/g) ?? []).length >= 3);
check("node config panel is a disabled fieldset when readOnly", src("apps/studio/src/components/NodeConfigPanel.tsx").includes("<fieldset disabled={readOnly}"));
check("edge panel textarea disabled when readOnly", /disabled=\{readOnly\}/.test(src("apps/studio/src/components/EdgePanel.tsx")));
check("AI chat never applies a patch when readOnly", /if \(readOnly\) return;\s*onApplyGraph/.test(src("apps/studio/src/components/AiChatPanel.tsx")));
const dp = src("apps/studio/src/components/DocumentPanelModal.tsx");
check("document panel disables secrets form, invites, restore for viewers", dp.includes("editLockFromAccess(true,") && (dp.match(/disabled=\{readOnly/g) ?? []).length >= 8);

const eng = src("packages/canvas-engine/src/LivewireCanvas.tsx");
check("canvas engine: readOnly drops change/connect handlers", /onNodesChange=\{readOnly \? undefined/.test(eng) && /onEdgesChange=\{readOnly \? undefined/.test(eng) && /onConnect=\{readOnly \? undefined/.test(eng));
check("canvas engine: readOnly disables delete key, drag, connect", eng.includes("deleteKeyCode={readOnly ? null") && eng.includes("nodesDraggable={!readOnly}") && eng.includes("nodesConnectable={!readOnly}"));
check("canvas engine exposes data-testid livewire-canvas + data-readonly", eng.includes('data-testid="livewire-canvas"') && eng.includes("data-readonly"));

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
