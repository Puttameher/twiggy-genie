FROM node:22-alpine AS builder
WORKDIR /app

# Copy workspace manifests
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/server/package.json ./apps/server/

RUN npm ci --workspace=@twiggy/shared --workspace=@twiggy/server --include-workspace-root

# Copy source and dataset (used by seed script)
COPY packages/shared ./packages/shared
COPY apps/server ./apps/server
COPY data/twiggy_genie_v1 ./data/twiggy_genie_v1

RUN npm run build -w @twiggy/shared && npm run build -w @twiggy/server

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/package.json /app/package-lock.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/apps/server/package.json ./apps/server/
COPY --from=builder /app/apps/server/dist ./apps/server/dist
COPY --from=builder /app/apps/server/drizzle ./apps/server/drizzle
COPY --from=builder /app/data/twiggy_genie_v1 ./data/twiggy_genie_v1

EXPOSE 4000
CMD ["node", "apps/server/dist/index.js"]
