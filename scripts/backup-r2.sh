#!/usr/bin/env bash
# scripts/backup-r2.sh — Automated Daily Encrypted PostgreSQL Backup to Cloudflare R2 (AES-256-GCM + SHA-256)
set -euo pipefail
umask 077

: "${BACKUP_ENC_KEY:?BACKUP_ENC_KEY must be set (passphrase for AES-256-GCM key derivation)}"
: "${R2_BUCKET:?R2_BUCKET must be set}"
: "${R2_ENDPOINT:?R2_ENDPOINT must be set}"

TMPDIR_SAFE="$(mktemp -d)"
trap 'rm -rf "$TMPDIR_SAFE"' EXIT

STAMP="$(date -u +"%Y-%m-%d_%H%M")"
PLAIN_GZ="${TMPDIR_SAFE}/cadence_${STAMP}.sql.gz"
ENC_FILE="${TMPDIR_SAFE}/cadence_${STAMP}.sql.gz.gcm"
SHA_FILE="${TMPDIR_SAFE}/cadence_${STAMP}.sha256"

# Hosted database (for Supabase, the non-pooling URL) when given, else the Compose container.
if [ -n "${BACKUP_DATABASE_URL:-}" ]; then
  pg_dump -Fc "$BACKUP_DATABASE_URL" | gzip -9 > "$PLAIN_GZ"
else
  docker exec cadence-postgres pg_dump -U "${POSTGRES_USER:-cadence}" -Fc "${POSTGRES_DB:-cadence}" \
    | gzip -9 > "$PLAIN_GZ"
fi

python3 - "$PLAIN_GZ" "$ENC_FILE" << 'PYEOF'
import hashlib, os, sys
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

src, dst = sys.argv[1], sys.argv[2]
salt = os.urandom(16)
nonce = os.urandom(12)
key = hashlib.scrypt(os.environ["BACKUP_ENC_KEY"].encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32)
aesgcm = AESGCM(key)
with open(src, "rb") as f:
    pt = f.read()
ct = aesgcm.encrypt(nonce, pt, b"cadence-pg-backup-v1")
with open(dst, "wb") as f:
    f.write(b"CADG1" + salt + nonce + ct)
PYEOF

sha256sum "$ENC_FILE" | awk '{print $1 "  cadence_'"${STAMP}"'.sql.gz.gcm"}' > "$SHA_FILE"

aws s3 cp "$ENC_FILE" "s3://${R2_BUCKET}/pg-backups/" --endpoint-url "$R2_ENDPOINT"
aws s3 cp "$SHA_FILE" "s3://${R2_BUCKET}/pg-backups/" --endpoint-url "$R2_ENDPOINT"

echo "Uploaded encrypted backup cadence_${STAMP}.sql.gz.gcm + SHA-256 checksum to R2."
