# Shared npm fetch settings — make ECONNRESET / 5xx transient registry
# blips survivable inside the Docker build sandbox.
ARG NPM_FETCH_FLAGS="--fetch-retries=5 --fetch-retry-factor=2 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000"

# ── Stage 1: Install production dependencies only ─────────
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
ARG NPM_FETCH_FLAGS
RUN npm ci --omit=dev $NPM_FETCH_FLAGS

# ── Stage 2: Build the Next.js application ────────────────
FROM node:24-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
ARG NPM_FETCH_FLAGS
RUN npm ci $NPM_FETCH_FLAGS
COPY . .

# prisma.config.ts reads DATABASE_URL at generate time. The build never
# connects — the runtime URL is injected by the deployer.
ENV DATABASE_URL="sqlserver://localhost:1433;database=placeholder;encrypt=false"
ENV OPENAI_API_KEY="sk-build-placeholder"
ENV JWT_SECRET="build-placeholder-jwt-secret-min-32-chars-long-xxxxx"
ENV MOBILE_JWT_SECRET="build-placeholder-mobile-jwt-secret-min-32-chars-xxxxx"

RUN npx prisma generate
# next build's type-check no longer fits Node's default heap (it died with
# "JavaScript heap out of memory"). Set for this command only, so the runtime
# stage keeps Node's defaults.
RUN NODE_OPTIONS=--max-old-space-size=5120 npm run build

# ── Stage 3: Production runtime ───────────────────────────
FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# Standalone output from Next.js
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

# Prisma client + schema (needed at runtime for DB access)
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=builder /app/prisma ./prisma

# Socket.io server and its server-side source
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/src/server ./src/server

# tsx runs the TypeScript socket server in production (mirrors `npm run dev:all`).
# Self-contained tarball install so we don't need a full npm tree at runtime.
COPY --from=builder /app/node_modules/tsx ./node_modules/tsx
COPY --from=builder /app/node_modules/.bin/tsx ./node_modules/.bin/tsx
COPY --from=builder /app/node_modules/esbuild ./node_modules/esbuild
COPY --from=builder /app/node_modules/get-tsconfig ./node_modules/get-tsconfig

# mssql native dependency (used by Fabric sync)
COPY --from=deps /app/node_modules/mssql ./node_modules/mssql
COPY --from=deps /app/node_modules/tedious ./node_modules/tedious

USER nextjs

EXPOSE 4010 3002

# Start the Socket.IO bootstrap (port 3002) in the background, then the Next.js
# standalone server (port 4010) in the foreground. Mirrors `npm run dev:all`.
# If either dies the container exits, allowing the orchestrator to restart it.
CMD ["sh", "-c", "node ./node_modules/tsx/dist/cli.mjs server.ts & SOCKET_PID=$!; node server.js & NEXT_PID=$!; wait -n $SOCKET_PID $NEXT_PID; EXIT=$?; kill $SOCKET_PID $NEXT_PID 2>/dev/null; exit $EXIT"]
