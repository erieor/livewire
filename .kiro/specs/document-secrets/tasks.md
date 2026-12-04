# Encrypted Document Secrets — Tasks

- [x] DS-1: `document_secrets` table
- [x] DS-2: AES-256-GCM + HKDF helpers, key from env or dev key file only
- [x] DS-3: Status / set / list / delete routes with honest 503 when off
- [x] DS-4: Header injection and event redaction
- [x] DS-5: Studio Secrets section
- [x] DS-6: Proof, key off: 503, no row, no plaintext in the DB, published JSON clean
- [x] DS-7: Proof, key on (ephemeral key in a child runtime and temp DB): ciphertext in DB, names only, injection reaches an echo host, no raw value in events, `/runs/:id`, or the persisted run
- [x] DS-8: Master key rotation (operator CLI `apps/runtime/dist/cli/rotateSecrets.js`, previous-key env, idempotent, failure-safe). Proof: `scripts/v1-share-secrets-proof.mjs --secrets-on`
- [x] DS-7b: Tighter redaction: base64, base64url, percent/form encoding, JSON escapes, trimmed copies (min length 8 for derived forms)
- [ ] DS-9: Secrets in `tool_call` code tools (sandbox) are intentionally not supported
