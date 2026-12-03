// Bundles src/panel.ts (and @livewire/traffic-import) into build/panel.js.
// MV3 extension pages cannot resolve bare module specifiers, so we bundle.
import { build } from "esbuild";

await build({
  entryPoints: ["src/panel.ts"],
  bundle: true,
  format: "iife",
  target: "chrome110",
  outfile: "build/panel.js",
  logLevel: "info",
});
