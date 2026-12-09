# Build from the repository root: docker build -f showcase/worker/Dockerfile .
FROM node:24.23.0-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY showcase/shared/package.json showcase/shared/package.json
COPY showcase/worker/package.json showcase/worker/package.json
RUN npm ci --ignore-scripts -w @rfp-park/worker -w @rfp-park/shared --include-workspace-root
COPY tsconfig.json ./
COPY showcase/shared showcase/shared
COPY showcase/worker showcase/worker
RUN npm run build -w @rfp-park/worker

FROM node:24.23.0-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54
ENV NODE_ENV=production
# The probe server must be reachable on the pod/container IP (default is loopback).
ENV HOST=0.0.0.0
WORKDIR /app
COPY package.json package-lock.json ./
COPY showcase/shared/package.json showcase/shared/package.json
COPY showcase/worker/package.json showcase/worker/package.json
RUN npm ci --omit=dev --ignore-scripts -w @rfp-park/worker -w @rfp-park/shared && npm cache clean --force
# The runtime never needs npm/corepack; removing them drops bundled tar and other vulnerable deps.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
COPY --from=build /app/showcase/shared/dist showcase/shared/dist
COPY --from=build /app/showcase/worker/dist showcase/worker/dist
USER node
EXPOSE 9090
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.HEALTH_PORT||9090)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "showcase/worker/dist/index.js"]
