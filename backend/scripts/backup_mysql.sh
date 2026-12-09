#!/bin/sh
# Dump MySQL compressé et chiffré, rotation 14 jours (RGPD art. 32).
# - Le mot de passe passe par MYSQL_PWD (jamais visible dans `ps`).
# - BACKUP_PASSPHRASE (obligatoire) chiffre le dump en AES-256 (openssl).
#   Restauration : openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE \
#                  -in devis_ai-XXX.sql.gz.enc | gunzip | mysql ...
# - Copier ensuite /backups hors du serveur (stockage UE), et tester la restauration.
set -e

: "${MYSQL_HOST:=db}"
: "${MYSQL_USER:=devis}"
: "${MYSQL_PASSWORD:?MYSQL_PASSWORD requis}"
: "${MYSQL_DATABASE:=devis_ai}"
: "${BACKUP_DIR:=/backups}"
: "${BACKUP_RETENTION_DAYS:=14}"
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE requis (chiffrement des sauvegardes)}"

STAMP=$(date +%Y%m%d-%H%M%S)
OUT="$BACKUP_DIR/devis_ai-$STAMP.sql.gz.enc"
mkdir -p "$BACKUP_DIR"
umask 077

MYSQL_PWD="$MYSQL_PASSWORD" mysqldump \
  -h "$MYSQL_HOST" -u "$MYSQL_USER" \
  --single-transaction --routines --no-tablespaces \
  "$MYSQL_DATABASE" | gzip \
  | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_PASSPHRASE -out "$OUT"

find "$BACKUP_DIR" -name 'devis_ai-*.sql.gz*' -mtime "+$BACKUP_RETENTION_DAYS" -delete

echo "backup OK : $(basename "$OUT") (chiffré, rotation ${BACKUP_RETENTION_DAYS} j)"
