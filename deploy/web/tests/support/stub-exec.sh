#!/usr/bin/env bash
# Stands in for `docker compose exec -T caddy ...` in the deploy-script tests: records the call, answers validate/reload, and serves the
# build-info.json of the release that `current` points to (what Caddy's internal listener would serve). STUB_FAIL=validate|reload|smoke breaks one step.
echo "$*" >> "$HN_BASE/.stub-calls"
case "$1" in
  caddy)
    [ "$2" = validate ] && [ "${STUB_FAIL:-}" = validate ] && exit 1
    [ "$2" = reload ] && [ "${STUB_FAIL:-}" = reload ] && exit 1
    exit 0 ;;
  wget)
    [ "${STUB_FAIL:-}" = smoke ] && { echo '{}'; exit 0; }
    case "$*" in *:8082/*) dir=frontend-staging ;; *) dir=frontend ;; esac
    cat "$HN_BASE/$dir/current/public/build-info.json" ;;
esac
