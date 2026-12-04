# Encrypted Document Secrets — Design

| File | Role |
|---|---|
| `apps/runtime/src/secrets/crypto.ts` | Key lookup, `secretsStatus`, `encryptSecret`, `decryptSecret` |
| `apps/runtime/src/secrets/secretsStore.ts` | DB access, `loadDecryptedSecrets(docId)`, `redactSecrets` |
| `apps/runtime/src/routes/secrets.ts` | `/secrets/status` and per-document set/list/delete |
| `apps/runtime/src/executor/executor.ts` | Loads secrets at run start, sets `record.secretValues` before the first event |
| `apps/runtime/src/executor/nodeHandlers.ts` | `injectSecrets` for header values only |
| `apps/runtime/src/store/runStore.ts` | `appendEvent` redacts using `record.secretValues`; the field is never persisted |
| `apps/runtime/src/cli/rotateSecrets.ts` | Operator rotation command (`node apps/runtime/dist/cli/rotateSecrets.js` from the repo root) |
| `apps/studio/src/components/DocumentPanelModal.tsx` | Secrets section |

Choices:
- HKDF per record rather than scrypt: the master key is operator-generated high-entropy material (`openssl rand -base64 32`), not a password, so a slow KDF adds cost without benefit.
- Rotation is an operator CLI, not an HTTP route (see "Key rotation"). A row that no configured key can decrypt is skipped at run time and the node fails with "not available".
- Secrets are not allowed in URL or body, to keep the redaction surface to what is sent as a header.

## Key rotation (DS-8)

Env names (values only in the operator's environment or key files, never in the repo, request bodies or logs):
- Current: `LIVEWIRE_MASTER_KEY` or `LIVEWIRE_MASTER_KEY_FILE`.
- Previous: `LIVEWIRE_PREVIOUS_MASTER_KEY` or `LIVEWIRE_PREVIOUS_MASTER_KEY_FILE`. Same 32-character minimum. A previous key never enables the feature; without a current key everything stays OFF.

Behavior:
- `loadDecryptedSecrets` tries the current key, then the previous key. A restart mid-migration therefore still injects secrets whose rows are not yet re-encrypted.
- `rotateSecrets()` (store helper, used by the CLI): per row, decrypt with the current key (`alreadyCurrent`) or the previous key; re-encrypt under the current key with a fresh salt and IV (v1 format, AAD = doc id + name), verify the new ciphertext decrypts to the same value, then `UPDATE ... WHERE ciphertext = <old>` (compare-and-set) and set `updated_at`. `created_at` and names are unchanged.
- A row no key can decrypt is left byte-for-byte untouched and reported as `failed` (doc id + name only). Nothing is deleted or blanked. A lost compare-and-set counts as `skipped`; run again.
- Output is `{ rotated, alreadyCurrent, failed, skipped, failedNames }`. Exit code 0 (no failures), 1 (some failed), 2 (feature off or error). Idempotent: a second run reports `rotated: 0`.
- No HTTP route. Keys must not travel in request bodies (request logs), and an unauthenticated public rotate would be an abuse surface while auth is off. The operator runs the CLI on the runtime host.

## Redaction (REQ-DS7)

`redactSecrets` replaces, for each injected value: the exact value (any length); and, when the value is at least `MIN_DERIVED_LENGTH` (8) characters, its trimmed copy and these encodings: standard base64 (with and without padding), base64url (with and without padding), `encodeURIComponent` (upper and lower hex), form encoding (`+` for space), JSON string escapes, and `\uXXXX` escapes of non-alphanumerics. Matches are replaced in place, so surrounding quotes, commas, newlines and padding do not hide a value. Longest forms are replaced first.

Not covered: hashes, split or reassembled halves, compression, other ciphers, base64 of a longer string that contains the value at an unaligned offset, values shorter than 8 characters in any encoded form. Anyone who can run a graph can still exfiltrate a secret by transforming it.
