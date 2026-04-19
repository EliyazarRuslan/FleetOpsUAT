# ── Stage 1: Install production dependencies only ─────────
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# ── Stage 2: Build the Next.js application ────────────────
FROM node:24-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx prisma generate
RUN npm run build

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

# mssql native dependency (used by Fabric sync)
COPY --from=deps /app/node_modules/mssql ./node_modules/mssql
COPY --from=deps /app/node_modules/tedious ./node_modules/tedious

USER nextjs

EXPOSE 4000 3002

CMD ["node", "server.js"]
