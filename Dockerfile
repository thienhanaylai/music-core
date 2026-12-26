# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS frontend-build
WORKDIR /web
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY --chown=node:node src ./src
COPY --from=frontend-build --chown=node:node /web/dist ./public
RUN mkdir -p /data && chown -R node:node /data
USER node
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8090
EXPOSE 8090
CMD ["node", "src/index.js"]
