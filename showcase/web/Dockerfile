# Build from the repository root: docker build -f showcase/web/Dockerfile .
FROM node:26.14.0-alpine@sha256:454d0b047f8c94058fee4e5c4c05c6ff84eb61989321c334cbb6f343f295a9eb AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY showcase/shared/package.json showcase/shared/package.json
COPY showcase/web/package.json showcase/web/package.json
RUN npm ci --ignore-scripts -w @rfp-park/web -w @rfp-park/shared --include-workspace-root
COPY tsconfig.json ./
COPY showcase/shared showcase/shared
COPY showcase/web showcase/web
RUN npm run build -w @rfp-park/web

# Rebuild Caddy with a patched golang.org/x/net (CVE-2026-78661); upstream v2.11.9 ships v0.60.0.
FROM golang:1.27.5-alpine@sha256:373193bcdbf03ded14f4fce730caddd5fd877bebf719d7829c50a75589e45c8d AS caddy
ENV CGO_ENABLED=0
RUN go install github.com/caddyserver/xcaddy/cmd/xcaddy@v0.4.7
RUN XCADDY_GO_BUILD_FLAGS='-trimpath -ldflags "-s -w"' \
    xcaddy build v2.11.9 --replace golang.org/x/net=golang.org/x/net@v0.62.0 --output /caddy

FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
# Pull in fixed Alpine packages (openssl, busybox) that the upstream image has not rebuilt with yet.
RUN apk upgrade --no-cache
COPY --from=caddy /caddy /usr/bin/caddy
COPY showcase/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/showcase/web/dist /srv
# Caddy needs a writable HOME/XDG dir even with admin off; mount tmpfs on /tmp when read-only.
ENV XDG_DATA_HOME=/tmp/caddy-data XDG_CONFIG_HOME=/tmp/caddy-config
USER 65532:65532
EXPOSE 8080
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
