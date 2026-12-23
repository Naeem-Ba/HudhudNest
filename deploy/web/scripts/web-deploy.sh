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
#   recover <staging|production>                                 finish an activation that a kill/crash interrupted (also done by release/rollback first)
#
# Package layout (tar.gz): public/  headers.caddy  redirects.caddy     (public/ must not contain _headers or _redirects)
# On the server:  <env root>/releases/<sha>/{public,headers.caddy,redirects.caddy,.package.sha256}   <env root>/current -> releases/<sha>
#                 <env root>/headers.active.caddy and redirects.active.caddy are what Caddy imports; they change only through this script.
# Switching releases is atomic (rename(2) of a symlink on one filesystem). When the generated snippets differ, Caddy is validated and
# reloaded (never restarted); if validation, reload or the smoke check fails, the previous release and snippets are restored.
#
# Safety notes (T04 findings):
#  - No security check may sit in a pipeline that ends in `grep -q`: with `set -o pipefail` grep exits at the first hit, the writer dies of SIGPIPE
#    and the pipeline reports 141, so `... | grep -q ... && die` silently passed for big packages (T04-01). Every check reads a FILE through has_match.
#  - The decompressed size is measured before anything is unpacked (T04-02).
#  - A `.pending` marker (previous release + its snippets) exists from just before the first switch until the new release is proven. Any exit path
#    (error, TERM/HUP/INT/PIPE, SSH drop) puts the previous release back; after SIGKILL or a crash the next command does it first (T04-03).
#  - Only releases that passed their smoke check are logged as healthy, and only those count for pruning and for rollback (T04-04).
set -euo pipefail
umask 027
export LC_ALL=C

BASE=/opt/hudhudnest
CADDY_EXEC=(docker compose -f docker-compose.yml -f docker-compose.web.yml exec -T caddy)
if [ "${HN_TEST_MODE:-}" = "1" ]; then            # test hooks: honoured only in test mode, which an SSH client cannot switch on (no AcceptEnv)
  BASE="${HN_BASE:?}"; CADDY_EXEC=("${HN_EXEC:?}")
  TEST_MAX_UNPACKED_BYTES="${HN_MAX_UNPACKED_BYTES:-}"
fi
cd "$BASE"

[ -f "$BASE/.web-deploy-enabled" ] || { echo "web deploy is disabled (no $BASE/.web-deploy-enabled)" >&2; exit 70; }

CMD="${SSH_ORIGINAL_COMMAND:-}"
SHA='[0-9a-f]{40}'; HEX='[0-9a-f]{64}'
MAX_BYTES=200000000; MAX_FILES=20000
MAX_UNPACKED_BYTES=409600000   # decompressed tar stream (file data + headers), measured BEFORE unpacking
MAX_UNPACKED_KB=400000         # disk use after unpacking (many small files round up to blocks), checked as a second line
KEEP_RELEASES=5                # newest HEALTHY releases kept besides the live one
[ -z "${TEST_MAX_UNPACKED_BYTES:-}" ] || MAX_UNPACKED_BYTES="$TEST_MAX_UNPACKED_BYTES"   # set only in test mode (see top)
PROD_API='https://api.hudhudnest.com/api'; STAGING_API='https://staging-api.hudhudnest.com/api'

root_for() { case "$1" in production) echo "$BASE/frontend" ;; staging) echo "$BASE/frontend-staging" ;; *) exit 2 ;; esac; }
port_for() { case "$1" in production) echo 8081 ;; staging) echo 8082 ;; esac; }
lock() { exec 9>"$BASE/.web-deploy-$1.lock"; flock -n 9 || { echo "another web deploy is running" >&2; exit 3; }; }
die() { echo "$*" >&2; exit "${2:-4}"; }
# grep on a FILE (never on a pipe). 0 = a line matched, 1 = none; any other status means the check itself failed, which refuses the package.
has_match() { local rc=0; grep "$@" >/dev/null 2>&1 || rc=$?; case "$rc" in 0) return 0 ;; 1) return 1 ;; *) die "internal error: grep failed with status $rc" 4 ;; esac; }
swap() { ln -sfn "releases/$2" "$1/current.new" && mv -T "$1/current.new" "$1/current"; }   # readers see the old or the new release, never neither
install_snippets() {  # $1 root, $2 source dir (a release): copy both snippets into place atomically
  local f; for f in headers redirects; do cp "$2/$f.caddy" "$1/$f.active.caddy.new" && mv -T "$1/$f.active.caddy.new" "$1/$f.active.caddy"; done
}
snippets_differ() { ! cmp -s "$1/headers.caddy" "$2/headers.active.caddy" || ! cmp -s "$1/redirects.caddy" "$2/redirects.active.caddy"; }
caddy_validate_reload() {
  "${CADDY_EXEC[@]}" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null &&
    "${CADDY_EXEC[@]}" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
}
smoke() {  # the internal listener must serve the intended commit (output is captured first: no pipe, no SIGPIPE)
  local body; body="$("${CADDY_EXEC[@]}" wget -q -O - "http://127.0.0.1:$(port_for "$1")/build-info.json" 2>/dev/null)" || return 1
  grep -Eq "\"commit\": *\"$2\"" <<<"$body"
}

# Put back what was live before an activation. $1 root  $2 previous release sha (empty = nothing was live)  $3 dir holding the previous *.active.caddy
# Returns non-zero when Caddy could not be reloaded afterwards (the release link and snippet files are restored either way).
restore_previous() {
  local root="$1" prev="$2" saved="$3" f rc=0
  if [ -n "$prev" ]; then swap "$root" "$prev" || return 1; else rm -f "$root/current"; fi   # nothing was live before: leave nothing live
  for f in headers redirects; do
    if [ -f "$saved/$f.active.caddy" ]; then cp "$saved/$f.active.caddy" "$root/$f.active.caddy.new" && mv -T "$root/$f.active.caddy.new" "$root/$f.active.caddy" || return 1; fi
  done
  caddy_validate_reload || { echo "WARNING: Caddy reload after restore failed; check Caddy by hand" >&2; rc=1; }
  return "$rc"
}

# ---- pending marker: from just before the first switch until the new release is proven ----
PENDING_ROOT=""
pending_begin() {  # $1 root $2 env $3 previous sha (may be empty) $4 new sha $5 dir with the previous *.active.caddy
  local root="$1" p="$1/.pending" t="$1/.pending.new"
  rm -rf "$p" "$t"; mkdir "$t"
  cp "$5"/*.active.caddy "$t"/ 2>/dev/null || true
  printf 'prev=%s\nnew=%s\nenv=%s\n' "$3" "$4" "$2" > "$t/state"
  mv -T "$t" "$p"
  PENDING_ROOT="$root"
}
pending_clear() { rm -rf "$1/.pending"; PENDING_ROOT=""; }
recover_pending() {  # $1 root. Puts the previous release back when an activation never finished; 0 when there is nothing (left) to recover
  local root="$1" p="$1/.pending" prev
  [ -d "$p" ] || return 0
  [ -f "$p/state" ] && has_match -E '^prev=([0-9a-f]{40})?$' "$p/state" || { echo "pending marker in $root is unreadable: restore by hand" >&2; return 1; }
  prev="$(awk -F= '$1=="prev" { print $2; exit }' "$p/state")"
  if [ -n "$prev" ] && [ ! -d "$root/releases/$prev" ]; then echo "previous release $prev is gone: restore by hand" >&2; return 1; fi
  echo "an activation did not finish: restoring ${prev:-nothing}" >&2
  if restore_previous "$root" "$prev" "$p"; then pending_clear "$root"; return 0; fi
  return 1
}
# Leftovers of runs that were killed: the deploy lock is held by us, so no other run can own an .incoming.* folder.
sweep_incoming() { local d; for d in "$1"/.incoming.*; do [ -e "$d" ] && rm -rf "$d" || true; done; }

tmp=""; CREATED_DEST=""
cleanup() {
  local rc=$?
  trap '' HUP INT TERM PIPE; trap - EXIT          # nothing may interrupt the recovery itself
  if [ -n "$PENDING_ROOT" ]; then recover_pending "$PENDING_ROOT" || rc=1; fi
  # a release folder this run created and never proved must not occupy a slot (T04-04); kept when the previous release could not be restored
  if [ -n "$CREATED_DEST" ] && [ -z "$PENDING_ROOT" ]; then rm -rf "$CREATED_DEST"; fi
  if [ -n "$tmp" ]; then rm -rf "$tmp"; fi
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 143' TERM; trap 'exit 129' HUP; trap 'exit 130' INT; trap 'exit 141' PIPE

# Healthy = logged in .deployed-web after its smoke check passed. Failed or interrupted releases never appear there.
healthy_log() { echo "$1/.deployed-web"; }
was_healthy() { [ -f "$(healthy_log "$1")" ] && awk -v t="$2" '$3 == t { f = 1 } END { exit !f }' "$(healthy_log "$1")"; }
# Newest healthy release that is not $2 (the live one) and was never rolled back FROM; a release redeployed after a rollback counts again.
default_rollback_target() {
  [ -f "$(healthy_log "$1")" ] || return 0
  awk -v cur="$2" '
    { s = $3; last[s] = NR; bad[s] = 0
      if (match($0, /rollback from [0-9a-f]+/)) { x = substr($0, RSTART + 14, RLENGTH - 14); bad[x] = 1 } }
    END { best = ""; n = 0; for (s in last) if (s != cur && !bad[s] && last[s] > n) { n = last[s]; best = s } print best }' "$(healthy_log "$1")"
}
prune_releases() {  # $1 root $2 live sha: keep the live release and the newest KEEP_RELEASES healthy ones; everything else (failed/unproven too) goes
  local root="$1" live="$2" log keepset=" $2 " n=0 s d b
  log="$(healthy_log "$root")"; [ -s "$log" ] || return 0
  while read -r s; do
    [[ "$s" =~ ^[0-9a-f]{40}$ ]] && [ -d "$root/releases/$s" ] || continue
    if [ "$n" -lt "$KEEP_RELEASES" ]; then keepset+="$s "; n=$((n + 1)); fi
  done < <(tac "$log" | awk '!seen[$3]++ { print $3 }')
  for d in "$root"/releases/*/; do
    [ -d "$d" ] || continue
    b="$(basename "$d")"
    [[ "$b" =~ ^[0-9a-f]{40}$ ]] || continue
    case "$keepset" in *" $b "*) ;; *) rm -rf "$d" ;; esac
  done
}

check_snippet_shapes() {  # only these line shapes may ever reach Caddy; everything else in a package is refused (files, not pipes: T04-01)
  local h="$1/headers.caddy" r="$1/redirects.caddy"
  has_match -Ev '^$' "$h" || die "headers.caddy is empty"
  if has_match -Ev '^(#.*|header Content-Security-Policy-Report-Only "([^"\\]|\\.)*"|header X-Robots-Tag "noindex, nofollow"|@noindex path (/[A-Za-z0-9._~*/-]*)( /[A-Za-z0-9._~*/-]*)*|header @noindex X-Robots-Tag "noindex, nofollow")?$' "$h"; then die "headers.caddy contains a line outside the allowed shapes"; fi
  if has_match -Ev '^(#.*|redir /download/android (/download|https://github\.com/Naeem-Ba/HudhudNest-Releases/releases/download/[A-Za-z0-9._-]+/[A-Za-z0-9._-]+\.apk) 302)?$' "$r"; then die "redirects.caddy contains a line outside the allowed shapes"; fi
}

if [[ "$CMD" =~ ^init\ (production|staging)$ ]]; then
  env="${BASH_REMATCH[1]}"; root="$(root_for "$env")"; lock "$env"
  mkdir -p "$root/releases"
  for f in headers redirects; do [ -e "$root/$f.active.caddy" ] || echo "# placeholder until the first release" > "$root/$f.active.caddy"; done
  echo "initialised $root"; exit 0

elif [[ "$CMD" =~ ^recover\ (production|staging)$ ]]; then
  env="${BASH_REMATCH[1]}"; root="$(root_for "$env")"; lock "$env"
  [ -d "$root/releases" ] || die "run init $env first" 5
  recover_pending "$root" || die "the interrupted activation could not be rolled back" 6
  sweep_incoming "$root"
  echo "nothing pending"; exit 0

elif [[ "$CMD" =~ ^release\ (production|staging)\ (${SHA})\ (${HEX})$ ]]; then
  env="${BASH_REMATCH[1]}"; sha="${BASH_REMATCH[2]}"; want="${BASH_REMATCH[3]}"; root="$(root_for "$env")"; lock "$env"
  [ -d "$root/releases" ] || die "run init $env first" 5
  recover_pending "$root" || die "an earlier activation could not be rolled back; fix by hand first" 6
  sweep_incoming "$root"
  tmp="$(mktemp -d "$root/.incoming.XXXXXX")"
  head -c $((MAX_BYTES + 1)) > "$tmp/release.tar.gz"
  [ "$(stat -c %s "$tmp/release.tar.gz")" -le "$MAX_BYTES" ] || die "package larger than $MAX_BYTES bytes"
  got="$(sha256sum "$tmp/release.tar.gz" | cut -d' ' -f1)"; [ "$got" = "$want" ] || die "package sha256 mismatch"

  # 1. size first: read at most MAX_UNPACKED_BYTES+1 bytes of the decompressed stream; nothing is written to disk (T04-02). pipefail is off for
  #    this one measurement because `head` closing the pipe early is the point.
  unpacked="$( set +o pipefail; gzip -dc < "$tmp/release.tar.gz" 2>/dev/null | head -c $((MAX_UNPACKED_BYTES + 1)) | wc -c )"
  [ "$unpacked" -le "$MAX_UNPACKED_BYTES" ] || die "unpacked package larger than $MAX_UNPACKED_BYTES bytes"

  # 2. list first, extract second: only plain files and folders under public/ plus the two snippets; no links, devices, absolute or parent paths.
  #    Every check reads a file (T04-01).
  tar -tzf "$tmp/release.tar.gz" > "$tmp/names" 2>/dev/null || die "not a gzip tar package"
  tar -tvzf "$tmp/release.tar.gz" > "$tmp/listing" 2>/dev/null || die "not a gzip tar package"
  if has_match -v '^[-d]' "$tmp/listing"; then die "package contains links or special files"; fi
  [ "$(wc -l < "$tmp/names")" -le "$MAX_FILES" ] || die "package has too many entries"
  if has_match -E '(^|/)\.\.(/|$)|^/' "$tmp/names"; then die "package contains unsafe paths"; fi
  if has_match -Ev '^(public(/.*)?|headers\.caddy|redirects\.caddy)$' "$tmp/names"; then die "package contains files outside public/ and the two snippets"; fi
  mkdir "$tmp/x"; tar -xzf "$tmp/release.tar.gz" -C "$tmp/x" --no-same-owner --no-same-permissions || die "could not unpack the package"
  [ "$(du -sk "$tmp/x" | cut -f1)" -le "$MAX_UNPACKED_KB" ] || die "unpacked package too large"

  [ -f "$tmp/x/public/index.html" ] && [ -f "$tmp/x/public/404.html" ] && [ -f "$tmp/x/public/build-info.json" ] || die "not a frontend release"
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
    echo "$want" > "$tmp/x/.package.sha256"; mv "$tmp/x" "$dest"; CREATED_DEST="$dest"
  fi

  cur="$(readlink "$root/current" 2>/dev/null || true)"; prev="${cur#releases/}"
  saved="$tmp/previous"; mkdir "$saved"; cp "$root"/*.active.caddy "$saved"/ 2>/dev/null || true
  changed=0; snippets_differ "$dest" "$root" && changed=1
  pending_begin "$root" "$env" "$prev" "$sha" "$saved"      # from here on every exit path puts the previous release back until the new one is proven
  swap "$root" "$sha"; install_snippets "$root" "$dest"
  failed=""
  if [ "$changed" = 1 ] && ! caddy_validate_reload; then failed="CADDY VALIDATION/RELOAD FAILED"
  elif ! smoke "$env" "$sha"; then failed="SMOKE FAILED"; fi
  if [ -n "$failed" ]; then
    echo "$failed: restoring ${prev:-nothing}" >&2
    recover_pending "$root" || true
    exit 1
  fi
  echo "$(date -u +%FT%TZ) $env $sha" >> "$root/.deployed-web"
  pending_clear "$root"; CREATED_DEST=""
  prune_releases "$root" "$sha"
  echo "released $sha"; exit 0

elif [[ "$CMD" =~ ^rollback\ (production|staging)(\ (${SHA}))?$ ]]; then
  env="${BASH_REMATCH[1]}"; target="${BASH_REMATCH[3]:-}"; root="$(root_for "$env")"; lock "$env"
  [ -d "$root/releases" ] || die "run init $env first" 5
  recover_pending "$root" || die "an earlier activation could not be rolled back; fix by hand first" 6
  sweep_incoming "$root"
  cur="$(readlink "$root/current" 2>/dev/null || true)"; cur="${cur#releases/}"
  [ -n "$cur" ] || die "nothing is live: there is no current release to roll back from" 1
  [ -n "$target" ] || target="$(default_rollback_target "$root" "$cur")"
  [ -n "$target" ] && was_healthy "$root" "$target" && [ -d "$root/releases/$target" ] || die "no healthy earlier release to go back to" 1
  dest="$root/releases/$target"; tmp="$(mktemp -d "$root/.incoming.XXXXXX")"; saved="$tmp/previous"; mkdir "$saved"; cp "$root"/*.active.caddy "$saved"/ 2>/dev/null || true
  changed=0; snippets_differ "$dest" "$root" && changed=1
  pending_begin "$root" "$env" "$cur" "$target" "$saved"
  swap "$root" "$target"; install_snippets "$root" "$dest"
  failed=""
  if [ "$changed" = 1 ] && ! caddy_validate_reload; then failed="CADDY VALIDATION/RELOAD FAILED"
  elif ! smoke "$env" "$target"; then failed="SMOKE FAILED"; fi
  if [ -n "$failed" ]; then echo "$failed: restoring $cur" >&2; recover_pending "$root" || true; exit 1; fi
  echo "$(date -u +%FT%TZ) $env $target (rollback from $cur)" >> "$root/.deployed-web"
  pending_clear "$root"
  echo "rolled back to $target"; exit 0
fi
echo "refused" >&2; exit 2
