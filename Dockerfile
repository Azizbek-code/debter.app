FROM node:20-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src

RUN npm run build

# Build TMA frontend
FROM node:20-alpine AS tma-builder

WORKDIR /app/tma

COPY tma/package.json tma/package-lock.json ./
RUN npm ci

COPY tma/ ./
RUN npm run build

# Production runner
FROM node:20-alpine AS runner

WORKDIR /app

RUN apk add --no-cache dumb-init && \
    addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 debter

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./
COPY --from=tma-builder /app/tma/dist ./tma/dist
COPY src/db/migrations ./dist/db/migrations

RUN mkdir -p uploads logs && chown -R debter:nodejs uploads logs

USER debter

EXPOSE 3000

ENV NODE_ENV=production

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3000/api/health || exit 1

ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "dist/server.js"]
