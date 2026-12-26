#!/bin/sh
json=false
for arg do
  if [ "$arg" = --json ]; then json=true; fi
done
fail() {
  if "$json"; then
    printf '{"success":false,"error":"%s"}\n' "$1"
  else
    printf '%s\n' "$1" >&2
  fi
  exit 1
}

case "$0" in
  */*) dir=${0%/*} ;;
  *) dir=. ;;
esac
root=$(CDPATH='' cd -P -- "${dir:-/}" && pwd -P) || fail "Cannot locate Heap package"
node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 18 || (major === 18 && minor >= 17) ? 0 : 1)' 2>/dev/null ||
  fail "Node.js >=18.17.0 is required"

# Verify before loading any payload module. The embedded checker cannot
# authenticate the source of the archive.
node --input-type=module - "$root" 2>/dev/null <<'CHECK' || fail "Heap package integrity check failed"
# EMBED_CHECKSUMS
verify(process.argv[2]);
CHECK

case "$0" in
  */uninstall.sh|uninstall.sh) set -- "$@" --uninstall ;;
esac
exec node "$root/payload/dist/installer/index.js" "$@"
