#!/bin/bash
set -e

APP_DIR="/opt/debter"
REPO_URL="https://github.com/Azizbek-code/debter.app.git"

echo "=== Debter.app Deployment ==="
echo "Date: $(date)"

cd "$APP_DIR"

# Pull latest code
echo "[1/5] Pulling latest code..."
git pull origin main

# Build and restart containers
echo "[2/5] Building Docker images..."
docker compose build --no-cache

echo "[3/5] Running database migrations..."
docker compose run --rm app node dist/db/migrate.js

echo "[4/5] Starting services..."
docker compose up -d

echo "[5/5] Cleaning up old images..."
docker image prune -f

echo ""
echo "=== Deployment complete ==="
docker compose ps
echo ""
echo "Health check:"
sleep 5
curl -s http://localhost:3000/api/health || echo "Waiting for startup..."
