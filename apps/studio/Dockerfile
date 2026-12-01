FROM node:20-alpine AS base
WORKDIR /app
RUN npm install -g pnpm

FROM base AS builder
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
COPY packages/graph-ir/package.json packages/graph-ir/
COPY apps/studio/package.json apps/studio/
RUN pnpm install --frozen-lockfile
COPY tsconfig.base.json ./
COPY packages/graph-ir/src packages/graph-ir/src
COPY packages/graph-ir/tsconfig.json packages/graph-ir/
COPY apps/studio apps/studio/
RUN pnpm --filter @livewire/graph-ir build
RUN pnpm --filter @livewire/studio build

FROM node:20-alpine AS runner
WORKDIR /app
RUN npm install -g pnpm
ENV NODE_ENV=production
COPY --from=builder /app .
EXPOSE 3000
CMD ["pnpm", "--filter", "@livewire/studio", "start"]
