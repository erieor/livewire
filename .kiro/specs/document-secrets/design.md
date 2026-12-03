# Encrypted Document Secrets — Design

| File | Role |
|---|---|
| `apps/runtime/src/secrets/crypto.ts` | Key lookup, `secretsStatus`, `encryptSecret`, `decryptSecret` |
| `apps/runtime/src/secrets/secretsStore.ts` | DB access, `loadDecryptedSecrets(docId)`, `redactSecrets` |
| `apps/runtime/src/routes/secrets.ts` | `/secrets/status` and per-document set/list/delete |
| `apps/runtime/src/executor/executor.ts` | Loads secrets at run start, sets `record.secretValues` before the first event |
| `apps/runtime/src/executor/nodeHandlers.ts` | `injectSecrets` for header values only |
| `apps/runtime/src/store/runStore.ts` | `appendEvent` redacts using `record.secretValues`; the field is never persisted |
| `apps/studio/src/components/DocumentPanelModal.tsx` | Secrets section |

Choices:
- HKDF per record rather than scrypt: the master key is operator-generated high-entropy material (`openssl rand -base64 32`), not a password, so a slow KDF adds cost without benefit.
- Key rotation is not implemented. A changed key makes old rows undecryptable; they are skipped at run time and the node fails with "not available".
- Secrets are not allowed in URL or body, to keep the redaction surface to what is sent as a header.
