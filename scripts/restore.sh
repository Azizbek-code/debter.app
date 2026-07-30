#!/bin/bash
# Restore from backup
BACKUP_FILE=$1
DB_URL="${DATABASE_URL:-postgresql://postgres:password@localhost:5432/debter_db}"

if [ -z "$BACKUP_FILE" ]; then
  echo "Usage: ./restore.sh <backup-file.sql.gz>"
  exit 1
fi

gunzip -c "$BACKUP_FILE" | psql "$DB_URL"
echo "Restore completed from: $BACKUP_FILE"
