# Encrypted Document Secrets — Requirements

### REQ-DS1: Off by default
The feature is ON only when the runtime has a master key of at least 32 characters from `LIVEWIRE_MASTER_KEY`, or from the file named by `LIVEWIRE_MASTER_KEY_FILE` (local development only, kept under gitignored `data/`). No key is ever generated, defaulted or committed. `GET /secrets/status` returns `{ enabled, reason? }` and never key material.

### REQ-DS2: Key off behaviour
`PUT /documents/:id/secrets/:name`, `GET /documents/:id/secrets` and `DELETE` return `503 { enabled:false, error }`. The PUT is refused before the body is read, so no plaintext is parsed or persisted. The app keeps running.

### REQ-DS3: Storage
Table `document_secrets (doc_id, name, ciphertext, created_at, updated_at)`. Only ciphertext is stored. Names match `[A-Za-z_][A-Za-z0-9_]{0,63}`; values are 1 to 8192 bytes.

### REQ-DS4: Encryption
AES-256-GCM. Data key = HKDF-SHA256(master key, random 16-byte salt, info `livewire-doc-secret-v1`). Random 12-byte IV. AAD = `docId \0 name`, so a ciphertext cannot be moved to another document or name. Format: `v1.<salt>.<iv>.<tag>.<ciphertext>` (base64url).

### REQ-DS5: No plaintext out
No endpoint returns a value. List returns names and timestamps. Published pages, `GET /documents/:id`, and playable-page props carry no secret names or values.

### REQ-DS6: Server-side injection
For a run with a `docId`, when the key is present, `{{secrets.NAME}}` in `http_call` / HTTP `tool_call` **header values** is replaced inside the runtime just before the request. A missing or disabled secret fails the node with a message that names the secret but not its value. Published and webhook runs have no `docId`, so they receive no secrets.

### REQ-DS7: Redaction
Every decrypted value injected into a run is registered on the run record and replaced with `[REDACTED]` in every event before it is stored, persisted or streamed (`appendEvent`). Besides the exact value, derived forms are scrubbed for values of at least 8 characters: trimmed copy, base64 and base64url, percent and form encoding, JSON string escapes and `\uXXXX` escapes (shorter values: exact match only). Limits: hashes, split or reassembled pieces, compression and other transforms are not detected, and anyone who can run a graph on a document can send its secrets to a public host, so write access to a document means access to its secrets.

### REQ-DS8: Studio
The History panel has a Secrets section: names list, write-only add form (password input), delete. When the key is off it says so and offers no form.

### REQ-DS9: Key rotation
An operator can rotate the master key with a CLI that reads the current key (`LIVEWIRE_MASTER_KEY(_FILE)`) and the previous key (`LIVEWIRE_PREVIOUS_MASTER_KEY(_FILE)`) from the environment only. It re-encrypts each row under the current key, reports counts (`rotated`, `alreadyCurrent`, `failed`, `skipped`) and names of failed rows, never prints keys or values, leaves undecryptable rows untouched, and is idempotent. While both keys are set, run injection decrypts rows on either key. No HTTP endpoint accepts or returns keys. Rotation is OFF when no current key is configured.
