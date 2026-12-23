#!/usr/bin/env bash
# DISABLED BY DEFAULT and NOT installed anywhere (T03 draft; mode 0644 on purpose so it cannot be run by accident).
#
# Forced command for a SECOND, separate deploy key (not the API deploy key):
#   command="/opt/hudhudnest/scripts/web-deploy.sh",restrict ssh-ed25519 AAAA... gha-web-deploy
# `restrict` turns off pty, forwarding and agent use. The key can run only the three commands below; there is no shell.
# Nothing happens unless the owner has created the marker file  /opt/hudhudnest/.web-deploy-enabled  (exit 70 otherwise).
#
# Accepted commands (SSH_ORIGINAL_COMMAND), nothing else:
#   init <staging|production>                                    create the folders and empty placeholders so Caddy can load the web site file
#   release <staging|production> <40-hex sha> <64-hex sha256>   the release package arrives on stdin
#   rollback <staging|production> [<40-hex sha>]                switch back to a release that was healthy here before
#
# Package layout (tar.gz): public/  headers.caddy  redirects.caddy     (public/ must not contain _headers or _redirects)
# On the server:  <env root>/releases/<sha>/{public,headers.caddy,redirects.caddy,.package.sha256}   <env root>/current -> releases/<sha>
#                 <env root>/headers.active.caddy and redirects.active.caddy are what Caddy imports; they change only through this script.
# Switching releases is atomic (rename(2) of a symlink on one filesystem). When the generated snippets differ, Caddy is validated and
# reloaded (never restarted); if validation, reload or the smoke check fails, the previous release and snippets are restored.
set -euo pipefail
umask 027

BASE=/opt/hudhudnest
CADDY_EXEC=(docker compose -f docker-compose.yml -f docker-compose.web.yml exec -T caddy)
if [ "${HN_TEST_MODE:-}" = "1" ]; then            # test hooks: honoured only in test mode, which an SSH client cannot switch on (no AcceptEnv)
  BASE="${HN_BASE:?}"; CADDY_EXEC=("${HN_EXEC:?}")
fi
cd "$BASE"

[ -f "$BASE/.web-deploy-enabled" ] || { echo "web deploy is disabled (no $BASE/.web-deploy-enabled)" >&2; exit 70; }

CMD="${SSH_ORIGINAL_COMMAND:-}"
SHA='[0-9a-f]{40}'; HEX='[0-9a-f]{64}'
MAX_BYTES=200000000; MAX_FILES=20000; MAX_UNPACKED_KB=400000
PROD_API='https://api.hudhudnest.com/api'; STAGING_API='https://staging-api.hudhudnest.com/api'

root_for() { case "$1" in production) echo "$BASE/frontend" ;; staging) echo "$BASE/frontend-staging" ;; *) exit 2 ;; esac; }
port_for() { case "$1" in production) echo 8081 ;; staging) echo 8082 ;; esac; }
lock() { exec 9>"$BASE/.web-deploy-$1.lock"; flock -n 9 || { echo "another web deploy is running" >&2; exit 3; }; }
die() { echo "$*" >&2; exit "${2:-4}"; }
swap() { ln -sfn "releases/$2" "$1/current.new" && mv -T "$1/current.new" "$1/current"; }   # readers see the old or the new release, never neither
install_snippets() {  # $1 root, $2 source dir (a release): copy both snippets into place atomically
  local f; for f in headers redirects; do cp "$2/$f.caddy" "$1/$f.active.caddy.new" && mv -T "$1/$f.active.caddy.new" "$1/$f.active.caddy"; done
}
snippets_differ() { ! cmp -s "$1/headers.caddy" "$2/headers.active.caddy" || ! cmp -s "$1/redirects.caddy" "$2/redirects.active.caddy"; }
caddy_validate_reload() {
  "${CADDY_EXEC[@]}" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null &&
    "${CADDY_EXEC[@]}" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
}
smoke() {  # the internal listener must serve the intended commit
  "${CADDY_EXEC[@]}" wget -q -O - "http://127.0.0.1:$(port_for "$1")/build-info.json" 2>/dev/null | grep -Eq "\"commit\": *\"$2\""
}

# Restore what was live before this command touched anything. $1 root $2 env $3 previous release sha (may be empty) $4 dir with the previous snippets
restore_previous() {
  local root="$1" prev="$3" saved="$4" f
  if [ -n "$prev" ]; then swap "$root" "$prev"; else rm -f "$root/current"; fi   # nothing was live before: leave nothing live
  for f in headers redirects; do [ -f "$saved/$f.active.caddy" ] && cp "$saved/$f.active.caddy" "$root/$f.active.caddy.new" && mv -T "$root/$f.active.caddy.new" "$root/$f.active.caddy"; done
  caddy_validate_reload || echo "WARNING: Caddy reload after restore failed; check Caddy by hand" >&2
}

check_snippet_shapes() {  # only these line shapes may ever reach Caddy; everything else in a package is refused
  local h="$1/headers.caddy" r="$1/redirects.caddy"
  grep -Evq '^$' "$h" || die "headers.caddy is empty"
  if grep -Ev '^(#.*|header Content-Security-Policy-Report-Only "([^"\\]|\\.)*"|header X-Robots-Tag "noindex, nofollow"|@noindex path (/[A-Za-z0-9._~*/-]*)( /[A-Za-z0-9._~*/-]*)*|header @noindex X-Robots-Tag "noindex, nofollow")?$' "$h" | grep -q .; then die "headers.caddy contains a line outside the allowed shapes"; fi
  if grep -Ev '^(#.*|redir /download/android (/download|https://github\.com/Naeem-Ba/HudhudNest-Releases/releases/download/[A-Za-z0-9._-]+/[A-Za-z0-9._-]+\.apk) 302)?$' "$r" | grep -q .; then die "redirects.caddy contains a line outside the allowed shapes"; fi
}

if [[ "$CMD" =~ ^init\ (production|staging)$ ]]; then
  env="${BASH_REMATCH[1]}"; root="$(root_for "$env")"; lock "$env"
  mkdir -p "$root/releases"
  for f in headers redirects; do [ -e "$root/$f.active.caddy" ] || echo "# placeholder until the first release" > "$root/$f.active.caddy"; done
  echo "initialised $root"; exit 0

elif [[ "$CMD" =~ ^release\ (production|staging)\ (${SHA})\ (${HEX})$ ]]; then
  env="${BASH_REMATCH[1]}"; sha="${BASH_REMATCH[2]}"; want="${BASH_REMATCH[3]}"; root="$(root_for "$env")"; lock "$env"
  [ -d "$root/releases" ] || die "run init $env first" 5
  tmp="$(mktemp -d "$root/.incoming.XXXXXX")"; trap 'rm -rf "$tmp"' EXIT
  head -c $((MAX_BYTES + 1)) > "$tmp/release.tar.gz"
  [ "$(stat -c %s "$tmp/release.tar.gz")" -le "$MAX_BYTES" ] || die "package larger than $MAX_BYTES bytes"
  got="$(sha256sum "$tmp/release.tar.gz" | cut -d' ' -f1)"; [ "$got" = "$want" ] || die "package sha256 mismatch"

  # list first, extract second: only plain files and folders under public/ plus the two snippets; no links, devices, absolute or parent paths
  tar -tzf "$tmp/release.tar.gz" > "$tmp/names" 2>/dev/null || die "not a gzip tar package"
  tar -tvzf "$tmp/release.tar.gz" 2>/dev/null | cut -c1 | grep -qv '^[-d]$' && die "package contains links or special files"
  [ "$(wc -l < "$tmp/names")" -le "$MAX_FILES" ] || die "package has too many entries"
  grep -Eq '(^|/)\.\.(/|$)|^/' "$tmp/names" && die "package contains unsafe paths"
  grep -Ev '^(public(/.*)?|headers\.caddy|redirects\.caddy)$' "$tmp/names" | grep -q . && die "package contains files outside public/ and the two snippets"
  mkdir "$tmp/x"; tar -xzf "$tmp/release.tar.gz" -C "$tmp/x" --no-same-owner --no-same-permissions
  [ "$(du -sk "$tmp/x" | cut -f1)" -le "$MAX_UNPACKED_KB" ] || die "unpacked package too large"

  [ -f "$tmp/x/public/index.html" ] && [ -f "$tmp/x/public/build-info.json" ] || die "not a frontend release"
  [ -f "$tmp/x/headers.caddy" ] && [ -f "$tmp/x/redirects.caddy" ] || die "snippets missing"
  grep -Eq "\"commit\": *\"$sha\"" "$tmp/x/public/build-info.json" || die "build-info commit does not match $sha"
  case "$env" in
    production) grep -Eq '"branch": *"release"' "$tmp/x/public/build-info.json" || die "a production release must be built from the release branch"
                if grep -Eq '"apiUrl": *"' "$tmp/x/public/build-info.json"; then grep -Eq "\"apiUrl\": *\"$PROD_API/?\"" "$tmp/x/public/build-info.json" || die "this build talks to an API that is not the production API"; fi ;;
    staging)    grep -Eq "\"apiUrl\": *\"$STAGING_API/?\"" "$tmp/x/public/build-info.json" || die "a staging release must be built against the Staging API" ;;
  esac
  [ -z "$(find "$tmp/x" \( -name _headers -o -name _redirects \) -print -quit)" ] || die "Netlify control files must not ship"
  check_snippet_shapes "$tmp/x"

  dest="$root/releases/$sha"
  if [ -e "$dest" ]; then
    [ "$(cat "$dest/.package.sha256" 2>/dev/null)" = "$want" ] || die "release $sha already exists with a different package"
  else
    echo "$want" > "$tmp/x/.package.sha256"; mv "$tmp/x" "$dest"
  fi

  prev="$(readlink "$root/current" 2>/dev/null | sed 's|^releases/||' || true)"
  saved="$tmp/previous"; mkdir "$saved"; cp "$root"/*.active.caddy "$saved"/ 2>/dev/null || true
  changed=0; snippets_differ "$dest" "$root" && changed=1
  swap "$root" "$sha"; install_snippets "$root" "$dest"
  if [ "$changed" = 1 ] && ! caddy_validate_reload; then echo "CADDY VALIDATION/RELOAD FAILED: restoring ${prev:-nothing}" >&2; restore_previous "$root" "$env" "$prev" "$saved"; exit 1; fi
  if ! smoke "$env" "$sha"; then echo "SMOKE FAILED: restoring ${prev:-nothing}" >&2; restore_previous "$root" "$env" "$prev" "$saved"; exit 1; fi
  echo "$(date -u +%FT%TZ) $env $sha" >> "$root/.deployed-web"
  ls -1dt "$root"/releases/* | tail -n +6 | while read -r old; do [ "$(basename "$old")" = "$sha" ] || rm -rf "$old"; done
  echo "released $sha"; exit 0

elif [[ "$CMD" =~ ^rollback\ (production|staging)(\ (${SHA}))?$ ]]; then
  env="${BASH_REMATCH[1]}"; target="${BASH_REMATCH[3]:-}"; root="$(root_for "$env")"; lock "$env"
  cur="$(readlink "$root/current" | sed 's|^releases/||')"
  [ -n "$target" ] || target="$(grep -v " $cur\$" "$root/.deployed-web" | grep -v 'rollback from' | tail -n 1 | awk '{print $3}')"
  [ -n "$target" ] && grep -q " $target\$" "$root/.deployed-web" && [ -d "$root/releases/$target" ] || die "no healthy earlier release to go back to" 1
  dest="$root/releases/$target"; saved="$(mktemp -d "$root/.incoming.XXXXXX")"; trap 'rm -rf "$saved"' EXIT; cp "$root"/*.active.caddy "$saved"/
  changed=0; snippets_differ "$dest" "$root" && changed=1
  swap "$root" "$target"; install_snippets "$root" "$dest"
  if [ "$changed" = 1 ] && ! caddy_validate_reload; then echo "CADDY VALIDATION/RELOAD FAILED: restoring $cur" >&2; restore_previous "$root" "$env" "$cur" "$saved"; exit 1; fi
  if ! smoke "$env" "$target"; then echo "SMOKE FAILED: restoring $cur" >&2; restore_previous "$root" "$env" "$cur" "$saved"; exit 1; fi
  echo "$(date -u +%FT%TZ) $env $target (rollback from $cur)" >> "$root/.deployed-web"
  echo "rolled back to $target"; exit 0
fi
echo "refused" >&2; exit 2
