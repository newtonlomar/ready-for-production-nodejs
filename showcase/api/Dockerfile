# Build from the repository root: docker build -f showcase/api/Dockerfile .
FROM node:26.14.0-alpine@sha256:454d0b047f8c94058fee4e5c4c05c6ff84eb61989321c334cbb6f343f295a9eb AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY showcase/shared/package.json showcase/shared/package.json
COPY showcase/api/package.json showcase/api/package.json
RUN npm ci --ignore-scripts -w @rfp-park/api -w @rfp-park/shared --include-workspace-root
COPY tsconfig.json ./
COPY showcase/shared showcase/shared
COPY showcase/api showcase/api
RUN npm run build -w @rfp-park/api

FROM node:26.14.0-alpine@sha256:454d0b047f8c94058fee4e5c4c05c6ff84eb61989321c334cbb6f343f295a9eb
ENV NODE_ENV=production
# Inside a container the port is published by the runtime, so listen on all interfaces here (default is loopback).
ENV HOST=0.0.0.0
WORKDIR /app
COPY package.json package-lock.json ./
COPY showcase/shared/package.json showcase/shared/package.json
COPY showcase/api/package.json showcase/api/package.json
RUN npm ci --omit=dev --ignore-scripts -w @rfp-park/api -w @rfp-park/shared && npm cache clean --force
# The runtime never needs npm/corepack; removing them drops bundled tar and other vulnerable deps.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
COPY --from=build /app/showcase/shared/dist showcase/shared/dist
COPY --from=build /app/showcase/api/dist showcase/api/dist
COPY showcase/api/public showcase/api/public
COPY showcase/api/migrations showcase/api/migrations
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "showcase/api/dist/server.js"]
