FROM node:24-bookworm-slim AS web
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci --include=dev --no-audit
COPY frontend/ ./
RUN npm run build

FROM node:24-bookworm-slim AS api
WORKDIR /app/backend
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++
COPY backend/package*.json ./
RUN npm ci --include=dev --no-audit
COPY backend/ ./
RUN npm run build && npm prune --omit=dev --no-audit && find dist -name '*.map' -delete

FROM node:24-bookworm-slim
WORKDIR /app/backend
RUN apt-get update && apt-get install -y --no-install-recommends gosu util-linux && rm -rf /var/lib/apt/lists/*
COPY --from=api /app/backend/node_modules ./node_modules
COPY --from=api /app/backend/dist ./dist
COPY --from=web /app/frontend/dist /app/frontend/dist
RUN node -e "require('better-sqlite3')(':memory:').close()" && test -f dist/db/migrations/001_initial_schema.sql
ENV NODE_ENV=production BIND_HOST=0.0.0.0 WEB_CONCURRENCY=1 DATABASE_PATH=/app/backend/data/cloud-demo.sqlite
ENV LLM_PROVIDER=disabled LLM_MODEL=gemini-3.5-flash-lite GEMINI_FREE_ONLY=YES LLM_MAX_RETRIES=0 TMS_POLL_ENABLED=false OUTBOUND_MESSAGING=disabled
CMD ["sh","-ec","test \"$DATABASE_PATH\" = /app/backend/data/cloud-demo.sqlite && mountpoint -q /app/backend/data || exit 1; chown node:node /app/backend/data; chmod 700 /app/backend/data; exec gosu node node dist/cloud.js"]
