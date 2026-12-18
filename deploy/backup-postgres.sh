#!/bin/sh
# Nightly logical backup of the MediConnect database, uploaded to a private Spaces bucket.
# Install with cron, for example: 30 2 * * * /opt/mediconnect/backup-postgres.sh >> /var/log/mediconnect-backup.log 2>&1
set -eu

cd "$(dirname "$0")"
. ./.env

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DUMP="/tmp/mediconnect-$STAMP.dump"

trap 'rm -f "$DUMP"' EXIT

docker compose exec -T db pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc > "$DUMP"

docker run --rm \
  -v "$DUMP:/backup.dump:ro" \
  -e AWS_ACCESS_KEY_ID="$AWS_ACCESS_KEY_ID" \
  -e AWS_SECRET_ACCESS_KEY="$AWS_SECRET_ACCESS_KEY" \
  -e AWS_DEFAULT_REGION="$AWS_S3_REGION_NAME" \
  amazon/aws-cli s3 cp /backup.dump "s3://$BACKUP_BUCKET/postgres/mediconnect-$STAMP.dump" \
  --endpoint-url "$AWS_S3_ENDPOINT_URL"

echo "Backup uploaded: mediconnect-$STAMP.dump"
