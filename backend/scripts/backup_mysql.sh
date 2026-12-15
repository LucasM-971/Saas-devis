#!/bin/bash
# Seule la clé publique est présente sur le serveur de sauvegarde.
set -euo pipefail
umask 077
: "${MYSQL_HOST:=db}" "${MYSQL_USER:?}" "${MYSQL_PASSWORD:?}" "${MYSQL_DATABASE:?}"
: "${BACKUP_DIR:=/backups}" "${BACKUP_RETENTION_DAYS:=14}" "${BACKUP_AGE_RECIPIENT:?}"
[[ "$MYSQL_PASSWORD" != *CHANGER-MOI* && "$BACKUP_RETENTION_DAYS" =~ ^[1-9][0-9]*$ ]]
mkdir -p "$BACKUP_DIR"
stamp=$(date -u +%Y%m%d-%H%M%S)
out="$BACKUP_DIR/devis_ai-$stamp.sql.gz.age"
tmp=$(mktemp "$BACKUP_DIR/.devis_ai-$stamp.XXXXXX")
trap 'rm -f -- "$tmp"' EXIT
trap 'exit 1' HUP INT TERM
MYSQL_PWD="$MYSQL_PASSWORD" mysqldump -h "$MYSQL_HOST" -u "$MYSQL_USER" \
  --single-transaction --set-gtid-purged=OFF --no-tablespaces --hex-blob \
  --skip-triggers --skip-lock-tables "$MYSQL_DATABASE" | gzip | age -r "$BACKUP_AGE_RECIPIENT" >"$tmp"
test -s "$tmp"
ln -- "$tmp" "$out"
find "$BACKUP_DIR" -type f -name 'devis_ai-*.sql.gz.age' -mtime "+$BACKUP_RETENTION_DAYS" -delete
echo "backup OK $(basename "$out")"
