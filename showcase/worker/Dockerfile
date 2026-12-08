# Build from the repository root: docker build -f showcase/worker/Dockerfile .
FROM node:24.23.0-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY showcase/worker/package.json showcase/worker/package.json
RUN npm ci --ignore-scripts -w @rfp-park/worker --include-workspace-root
COPY tsconfig.json ./
COPY showcase/worker showcase/worker
RUN npm run build -w @rfp-park/worker

FROM node:24.23.0-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY showcase/worker/package.json showcase/worker/package.json
RUN npm ci --omit=dev --ignore-scripts -w @rfp-park/worker && npm cache clean --force
# The runtime never needs npm/corepack; removing them drops bundled tar and other vulnerable deps.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
COPY --from=build /app/showcase/worker/dist showcase/worker/dist
USER node
CMD ["node", "showcase/worker/dist/index.js"]
