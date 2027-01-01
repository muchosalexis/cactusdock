# syntax=docker/dockerfile:1
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY web ./web
RUN npm run build

# Runtime dependencies use JS fallbacks for optional native SSH acceleration.
FROM --platform=$BUILDPLATFORM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional --ignore-scripts

# Install target packages with the builder's apk, so ARM builds need no host emulation.
FROM node:22-alpine AS target
FROM --platform=$BUILDPLATFORM node:22-alpine AS rootfs
ARG TARGETARCH
COPY --from=target / /rootfs/
RUN case "$TARGETARCH" in amd64) arch=x86_64;; arm64) arch=aarch64;; *) exit 1;; esac && \
    apk --root /rootfs --arch "$arch" --no-cache --no-scripts add --upgrade busybox busybox-binsh ssl_client zip unzip && \
    rm -r /rootfs/usr/local/lib/node_modules /rootfs/opt/yarn-* && \
    unlink /rootfs/usr/local/bin/npm && unlink /rootfs/usr/local/bin/npx

FROM scratch
COPY --from=rootfs /rootfs/ /
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY --from=build /app/dist ./dist
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1
CMD ["node", "src/server/index.js"]
