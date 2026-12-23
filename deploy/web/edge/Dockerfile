# Image for the web edge service (see deploy/web/README.md). Build context = the repository root:
#   docker build -f deploy/web/edge/Dockerfile --build-arg BUILD_COMMIT_SHA=<40-hex> -t hudhudnest-web-edge:<sha> .
# The base image is a build argument so that CI can pass an APPROVED digest (node:22-alpine@sha256:...). The default tag is for
# local builds only; a release build must not rely on it (the CI draft refuses a build without a digest).
ARG NODE_IMAGE=node:22-alpine

FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY deploy/web/edge/package.json deploy/web/edge/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM ${NODE_IMAGE}
ARG BUILD_COMMIT_SHA=unknown
LABEL org.opencontainers.image.source="https://github.com/Naeem-Ba/HudhudNest" \
      org.opencontainers.image.revision="${BUILD_COMMIT_SHA}" \
      org.opencontainers.image.title="hudhudnest-web-edge"
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY deploy/web/edge/server.mjs ./server.mjs
# The functions are copied unchanged. The auth-proxy ENTRY is not needed (Caddy proxies those paths itself) but its helper module stays: the SEO snapshot imports it. Tests are not shipped.
COPY netlify/edge-functions/*.mjs ./edge-functions/
COPY netlify/edge-functions/lib/ ./edge-functions/lib/
RUN rm -f ./edge-functions/auth-proxy.mjs ./edge-functions/lib/*.test.mjs
ENV NODE_ENV=production EDGE_DIR=/app/edge-functions EDGE_SKIP=auth-proxy PORT=3000
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/__health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
