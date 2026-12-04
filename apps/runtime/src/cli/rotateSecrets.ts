/**
 * Operator command: re-encrypt document secrets under the current master key.
 *
 *   LIVEWIRE_MASTER_KEY(_FILE)=<new>  LIVEWIRE_PREVIOUS_MASTER_KEY(_FILE)=<old> \
 *     node apps/runtime/dist/cli/rotateSecrets.js
 *
 * Keys come only from the environment (or key files). Output is counts and
 * secret names only. Exit code 0 = no failures, 1 = some rows undecryptable,
 * 2 = feature off / error.
 */
import { secretsStatus } from "../secrets/crypto.js";
import { rotateSecrets } from "../secrets/secretsStore.js";

async function main(): Promise<number> {
  const st = secretsStatus();
  if (!st.enabled) {
    console.error(`Secrets are disabled: ${st.reason ?? "no master key"}. Nothing rotated.`);
    return 2;
  }
  const r = await rotateSecrets();
  console.log(
    JSON.stringify({
      rotated: r.rotated,
      alreadyCurrent: r.alreadyCurrent,
      failed: r.failed,
      skipped: r.skipped,
      failedNames: r.failedNames,
    })
  );
  return r.failed > 0 ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  () => {
    console.error("Rotation failed.");
    process.exit(2);
  }
);
