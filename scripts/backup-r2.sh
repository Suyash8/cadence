#!/usr/bin/env bash
# scripts/backup-r2.sh — AES-256-CBC encrypted PostgreSQL backup uploader for Cloudflare R2
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must be set}"
: "${BACKUP_ENCRYPTION_PASSPHRASE:?BACKUP_ENCRYPTION_PASSPHRASE must be set}"
: "${R2_BUCKET:?R2_BUCKET must be set}"
: "${R2_ENDPOINT_URL:?R2_ENDPOINT_URL must be set}"

STAMP="$(date -u +"%Y%m%dT%H%M%SZ")"
OUT_FILE="/tmp/cadence-pg-${STAMP}.sql.gz.enc"

trap 'rm -f "$OUT_FILE"' EXIT

pg_dump --no-owner --no-acl "$DATABASE_URL" \
  | gzip -9 \
  | openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_ENCRYPTION_PASSPHRASE -out "$OUT_FILE"

aws s3 cp "$OUT_FILE" "s3://${R2_BUCKET}/postgres/cadence-pg-${STAMP}.sql.gz.enc" \
  --endpoint-url "$R2_ENDPOINT_URL"

echo "Uploaded encrypted backup: postgres/cadence-pg-${STAMP}.sql.gz.enc"
