#!/usr/bin/env bash
# Stands in for `docker compose exec -T caddy ...` in the deploy-script tests: records the call, answers validate/reload, and serves the
# build-info.json of the release that `current` points to (what Caddy's internal listener would serve). STUB_FAIL=validate|reload|smoke breaks one step (reload-once: only the first reload); STUB_HANG=smoke blocks the smoke check (for kill tests).
echo "$*" >> "$HN_BASE/.stub-calls"
case "$1" in
  caddy)
    [ "$2" = validate ] && [ "${STUB_FAIL:-}" = validate ] && exit 1
    [ "$2" = reload ] && [ "${STUB_FAIL:-}" = reload ] && exit 1
    [ "$2" = reload ] && [ "${STUB_FAIL:-}" = reload-once ] && [ ! -e "$HN_BASE/.reload-failed-once" ] && { : > "$HN_BASE/.reload-failed-once"; exit 1; }
    exit 0 ;;
  wget)
    [ "${STUB_HANG:-}" = smoke ] && { : > "$HN_BASE/.hanging"; sleep 30; exit 1; }   # an activation that is stuck after the switch (tests kill it here)
    [ "${STUB_FAIL:-}" = smoke ] && { echo '{}'; exit 0; }
    case "$*" in *:8082/*) dir=frontend-staging ;; *) dir=frontend ;; esac
    cat "$HN_BASE/$dir/current/public/build-info.json" ;;
esac
