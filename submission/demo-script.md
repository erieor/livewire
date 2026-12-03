# Livewire demo script (YouTube, under 3:00)

**Purpose:** Public demonstration video for Kiroween 2026 (Frankenstein). Official rules: under three minutes, show the project actually running, no third-party trademarks, no copyrighted music or other material you do not have permission to use. All spoken and on-screen text is in English.

**Do not upload this video from the agent environment.** YouTube phone 2FA is still blocked. Record locally, then the owner uploads a public unlisted-or-public YouTube link.

Target length: **2:30–2:50**. Judges are not required to watch past 3:00.

## Before you hit record (not in the video)

These setup steps exist so the first seconds are the product running, with no signup or loading wait.

1. From the repo root, with packages already built:
   - `sg docker -c 'node apps/runtime/dist/index.js'`
   - `node apps/sync/dist/index.js`
   - `pnpm --filter @livewire/studio dev`
2. Open `http://localhost:3000` and wait until the **demo graph is already on the canvas**: `HTTP Request` → `Branch: kind?` → `Handle OK` / `Handle Error` → `Response`. Trigger payload is `{"kind":"ok"}`.
3. Publish once before recording (toolbar **Publish**), and keep the playable URL (`http://localhost:3000/p/<slug>`) ready in a second tab, already loaded, or in the clipboard. The opening shot should not wait on a spinner.
4. In a second window, open the repo in a file tree already expanded to `.kiro/steering/`, `.kiro/specs/`, and `.kiro/hooks/`. No splash screens.
5. Close other apps. **No music.** Use your own voice (or on-screen captions only). Do not show third-party product logos, stock footage, or brand splash screens. The Livewire studio UI, the Event Log, and the project’s own `.kiro` files are what should be on camera.
6. Do not open a login or OAuth screen. Auth and AI stay off for this video; they are optional and not required for Play.

## Shot list

### 0:00–0:15 — The running product (must be first)

**On screen:** Full-screen Livewire studio. The demo graph is already visible: one HTTP request node, a branch, two handlers, a response. No intro title card that delays this.

**Action:**
1. Point to the four node types (one beat).
2. Click **Play**.
3. Watch the request enter, the `kind === "ok"` branch fire, **Handle OK** run, and **Response** return (Event Log: `node_entered` / `edge_fired` / `run_finished`; canvas nodes light up).
4. Immediately switch to the already-open playable page (`/p/<slug>`) or paste/show the share link in the address bar so the audience sees a shareable run URL.

**Say (tight, ~14s):**
> This is Livewire. The canvas is the runtime. An HTTP request hits a branch, one of two handlers runs, and a response comes back. I press Play — the drawing itself executes on the server. Here is the shareable link; anyone can run the same graph.

If 15 seconds is tight, skip extra mouse wandering. Play and the share URL are the priority. Do not start with a logo sting.

### 0:15–0:50 — What just happened

**On screen:** Stay on the studio or the playable page. Optionally change the payload to `{"kind":"error"}`, press Play again, and show the error handler path. Then return to the studio Event Log and the yellow/green sandbox badge (`Sandbox: ready` if Docker was started with `sg docker`).

**Say:**
> The browser never runs the graph. It only streams events from a Hono runtime. Untrusted code can run in a Docker sandbox — isolated, no network, no Docker socket. If Docker is missing, Livewire says so honestly and still executes the rest of the graph on the server.

### 0:50–1:25 — Built for developers

**On screen (quick cuts, already prepared):**
- Save / Open a named document (optional, 5 seconds).
- Two cursors only if a second window is already on the same saved document; otherwise skip — do not wait for a second browser to load.
- Toolbar **Import** briefly: mention HAR / OpenAPI / a traffic-capture DevTools panel can land a runnable graph, credentials redacted by default. Do not install the Chrome extension during the video.

**Say:**
> You can save documents, publish a playable page, and collaborate on the same graph in real time. You can also import selected HTTP, HAR, or OpenAPI traffic onto the canvas. Secrets are redacted unless you explicitly include them. This is traffic into a runnable protocol, not design-to-code.

### 1:25–2:10 — Official Kiro artifacts

**On screen:** The repo file tree, not a marketing slide.

Show, in this order, slowly enough to read the names:
1. `.kiro/steering/product.md` — vision and non-goals (“the canvas is the runtime”).
2. `.kiro/steering/tech.md` and `structure.md`.
3. `.kiro/specs/` — at least `livewire-studio`, `graph-ir-runtime`, `sandbox-container`, plus later specs (`persist-and-publish`, `realtime-collab`, `auth-optional`, `ai-graph-patch`, `traffic-import`). Open one `requirements.md` / `tasks.md` briefly.
4. `.kiro/hooks/` — `secret-scan`, `check-gitignore-kiro`, `typecheck-graph-ir`.

**Say:**
> The whole project was specified and implemented with official Kiro. Steering describes the product. Each feature has requirements, design, and tasks under `.kiro/specs`. Hooks keep secrets out of the repo, keep `.kiro` out of gitignore, and type-check the graph IR. That directory is committed at the root, which is what the official rules ask for.

### 2:10–2:35 — How to run it

**On screen:** README “Quick start” or the three commands and URLs. Then a last look at Play or the published page.

**Say:**
> Clone the public GitHub repo, install with pnpm, build the packages, and start sync, the runtime, and the studio. The studio is localhost:3000. Optional GitHub sign-in and multi-model chat stay off until you supply your own keys. The license is MIT.

### 2:35–2:50 — Close

**On screen:** Canvas at rest with the demo graph, plus the repo URL if you type it yourself: `https://github.com/erieor/livewire`.

**Say:**
> Livewire — the canvas is the runtime. Thanks for watching.

## Timing budget

| Segment | Time |
|---|---|
| Running Play path + share link | 0:00–0:15 |
| Runtime / sandbox explanation | 0:15–0:50 |
| Save, publish, import (no waits) | 0:50–1:25 |
| `.kiro` steering, specs, hooks | 1:25–2:10 |
| How to run + close | 2:10–2:50 |

## What not to include

- Copyrighted music, meme audio, or other people’s trailers.
- Third-party trademarks or logo bumpers (browser-vendor, cloud, or social-network stings).
- Signup, captcha, or OAuth screens; “waiting for install” or empty loading states.
- Invented credentials, real API keys, or a live paid model call.
- A hosted production URL unless the owner has already approved and deployed one.
- Content past 3:00 — stop talking.

## After recording

1. Watch the first 15 seconds: Play must already be visible, and the share link must appear in that window.
2. Confirm total duration is under 3:00.
3. Owner uploads to YouTube (public or unlisted-but-accessible as required) and pastes the URL into the Devpost draft. Do not submit the form until that link is real.
