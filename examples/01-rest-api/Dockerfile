FROM node:26.15.0-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY examples/01-rest-api/package.json examples/01-rest-api/package.json
RUN npm ci --ignore-scripts
COPY tsconfig.json ./
COPY examples/01-rest-api examples/01-rest-api
RUN npm run build --workspace=@production-nodejs/rest-api

FROM node:26.15.0-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY examples/01-rest-api/package.json examples/01-rest-api/package.json
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/examples/01-rest-api/dist examples/01-rest-api/dist
USER node
EXPOSE 3000
CMD ["node", "examples/01-rest-api/dist/server.js"]
