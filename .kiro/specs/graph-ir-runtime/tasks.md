# Graph IR & Runtime — Tasks

## Task List

### packages/graph-ir
- [x] GIR-1: Scaffold `packages/graph-ir` with `package.json`, `tsconfig.json`
- [x] GIR-2: Implement `GraphIR` types and Zod schema (`src/index.ts`)
- [x] GIR-3: Implement `compileGraph(doc)` validator/parser
- [x] GIR-4: Export demo graph factory `makeDemoGraph(): GraphIR`
- [x] GIR-5: Write unit-testable pure exports (no side effects)

### apps/runtime
- [x] RT-1: Scaffold `apps/runtime` with Hono + Node adapter
- [x] RT-2: Implement `GET /health`
- [x] RT-3: Implement `runStore.ts` (in-memory Map, pub/sub)
- [x] RT-4: Implement `POST /runs` route
- [x] RT-5: Implement `GET /runs/:id/events` SSE route
- [x] RT-6: Implement `evalWhen.ts` safe expression evaluator
- [x] RT-7: Implement `nodeHandlers.ts` for all node types
- [x] RT-8: Implement `executor.ts` graph walk + event emission
- [x] RT-9: Integrate SandboxDriver from `@livewire/sandbox`
- [x] RT-10: Configure CORS for `http://localhost:3000`
- [x] RT-11: Error handling and 400/404 responses
