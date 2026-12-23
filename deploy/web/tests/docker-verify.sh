#!/usr/bin/env bash
# Docker evidence for the web frontend move. Run it from the repository root on a machine with Docker; it changes nothing outside Docker and this
# checkout (an image, two containers it removes again, and ./.docker-verify/). It talks to no server and needs no secret.
#   bash deploy/web/tests/docker-verify.sh
# Output: one PASS/FAIL line per step; exit status 0 only when every step passed. Paste the output into the readiness report.
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"
SHA="$(git rev-parse HEAD)"; OUT=.docker-verify; mkdir -p "$OUT"; FAIL=0
ok() { echo "PASS  $*"; }; bad() { echo "FAIL  $*"; FAIL=1; }

echo "== commit $SHA; docker $(docker version --format '{{.Server.Version}}' 2>/dev/null || echo unavailable)"
docker info >/dev/null 2>&1 || { echo "FAIL  Docker daemon is not running"; exit 2; }

# 1. the edge image builds from the repository root exactly as the release workflow will
if docker build -q -f deploy/web/edge/Dockerfile --build-arg BUILD_COMMIT_SHA="$SHA" -t hudhudnest-web-edge:verify . >"$OUT/build.log" 2>&1; then ok "edge image builds (node:22-alpine, npm ci --omit=dev)"; else bad "edge image build (see $OUT/build.log)"; fi

# 2. the container runs as the Compose file will run it: non-root, read-only, no capabilities, healthy, answers
docker rm -f hn-edge-verify >/dev/null 2>&1
docker run -d --name hn-edge-verify --read-only --cap-drop ALL --security-opt no-new-privileges -p 127.0.0.1:13000:3000 \
  -e STATIC_ORIGIN=http://127.0.0.1:9 -e ALLOWED_HOSTS=hudhudnest.com -e API_URL=http://127.0.0.1:9/api -e SITE_URL=https://hudhudnest.com hudhudnest-web-edge:verify >/dev/null
for i in $(seq 1 30); do [ "$(docker inspect -f '{{.State.Health.Status}}' hn-edge-verify 2>/dev/null)" = healthy ] && break; sleep 2; done
[ "$(docker inspect -f '{{.State.Health.Status}}' hn-edge-verify)" = healthy ] && ok "container healthy under --read-only --cap-drop ALL" || bad "container health: $(docker inspect -f '{{.State.Health.Status}}' hn-edge-verify)"
[ "$(docker exec hn-edge-verify id -u)" != 0 ] && ok "runs as a non-root user" || bad "runs as root"
[ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:13000/__health)" = 200 ] && ok "/__health answers 200" || bad "/__health"
curl -s --max-time 5 http://127.0.0.1:13000/geo | grep -q '"country"' && ok "/geo answers JSON without a country database (country:null fallback)" || bad "/geo"
docker logs hn-edge-verify 2>&1 | grep -q 'edge functions loaded' && ok "edge functions loaded" || bad "edge functions not loaded"
docker rm -f hn-edge-verify >/dev/null 2>&1

# 3. the whole web-deploy test suite on Linux inside Docker with the OFFICIAL Caddy binary (including the real Chromium test, skipped if Chromium is absent)
docker rm -f hn-caddy-verify >/dev/null 2>&1; docker create --name hn-caddy-verify caddy:2.10.2 >/dev/null && docker cp hn-caddy-verify:/usr/bin/caddy "$OUT/caddy" >/dev/null && docker rm -f hn-caddy-verify >/dev/null
chmod +x "$OUT/caddy"; "$OUT/caddy" version >/dev/null 2>&1 || true
if docker run --rm -v "$PWD":/w -w /w -e CADDY_BIN=/w/$OUT/caddy node:22-bookworm-slim bash -c 'apt-get update -qq >/dev/null && apt-get install -y -qq util-linux >/dev/null && (cd deploy/web/edge && npm ci --omit=dev --ignore-scripts --no-audit --no-fund >/dev/null) && npm run test:web-deploy' >"$OUT/tests.log" 2>&1; then ok "npm run test:web-deploy inside node:22-bookworm-slim with caddy:2.10.2 ($(grep -E '^# pass' "$OUT/tests.log"))"; else bad "web-deploy tests (see $OUT/tests.log)"; fi
grep -E '^# (tests|pass|fail|skipped)' "$OUT/tests.log" || true
[ "$FAIL" = 0 ] && echo "ALL PASS" || echo "SOME FAILED"; exit "$FAIL"
