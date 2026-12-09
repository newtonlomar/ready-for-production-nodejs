FROM node:26.14.0-alpine@sha256:454d0b047f8c94058fee4e5c4c05c6ff84eb61989321c334cbb6f343f295a9eb AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY examples/01-rest-api/package.json examples/01-rest-api/package.json
RUN npm ci --ignore-scripts
COPY tsconfig.json ./
COPY examples/01-rest-api examples/01-rest-api
RUN npm run build --workspace=@production-nodejs/rest-api

FROM node:26.14.0-alpine@sha256:454d0b047f8c94058fee4e5c4c05c6ff84eb61989321c334cbb6f343f295a9eb
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY examples/01-rest-api/package.json examples/01-rest-api/package.json
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/examples/01-rest-api/dist examples/01-rest-api/dist
USER node
EXPOSE 3000
CMD ["node", "examples/01-rest-api/dist/server.js"]
