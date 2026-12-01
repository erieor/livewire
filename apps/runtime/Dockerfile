FROM node:20-alpine AS base
WORKDIR /app
RUN npm install -g pnpm

FROM base AS builder
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
COPY packages/graph-ir/package.json packages/graph-ir/
COPY packages/sandbox/package.json packages/sandbox/
COPY apps/runtime/package.json apps/runtime/
RUN pnpm install --frozen-lockfile
COPY tsconfig.base.json ./
COPY packages/graph-ir/src packages/graph-ir/src
COPY packages/graph-ir/tsconfig.json packages/graph-ir/
COPY packages/sandbox/src packages/sandbox/src
COPY packages/sandbox/tsconfig.json packages/sandbox/
COPY apps/runtime/src apps/runtime/src
COPY apps/runtime/tsconfig.json apps/runtime/
RUN pnpm --filter @livewire/graph-ir build
RUN pnpm --filter @livewire/sandbox build
RUN pnpm --filter @livewire/runtime build

FROM node:20-alpine AS runner
WORKDIR /app
RUN npm install -g pnpm
COPY --from=builder /app .
CMD ["node", "apps/runtime/dist/index.js"]
