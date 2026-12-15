#!/bin/bash
# Exécuter uniquement sur l'hôte isolé de restauration, TMPDIR sur volume protégé.
# Aucun octet de SQL sur stdout avant authentification et décompression complètes.
set -euo pipefail
umask 077
: "${BACKUP_IDENTITY:?}" "${1:?archive .age requise}"
tmp=$(mktemp)
trap 'rm -f -- "$tmp"' EXIT
trap 'exit 1' HUP INT TERM
age -d -i "$BACKUP_IDENTITY" "$1" | gzip -dc >"$tmp"
test -s "$tmp"
cat "$tmp"
