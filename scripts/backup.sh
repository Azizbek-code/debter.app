#!/bin/bash
# PostgreSQL backup script
# Run via cron: 0 2 * * * /path/to/backup.sh

TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_DIR="/var/backups/debter"
DB_URL="${DATABASE_URL:-postgresql://postgres:password@localhost:5432/debter_db}"

mkdir -p $BACKUP_DIR

# Full backup
pg_dump "$DB_URL" | gzip > "$BACKUP_DIR/debter_${TIMESTAMP}.sql.gz"

# Keep only last 30 days
find $BACKUP_DIR -name "*.sql.gz" -mtime +30 -delete

echo "Backup completed: debter_${TIMESTAMP}.sql.gz"
