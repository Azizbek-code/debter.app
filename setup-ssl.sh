#!/bin/bash
set -e

# SSL Certificate setup with Let's Encrypt
# Usage: ./setup-ssl.sh your-domain.com [email@example.com]

DOMAIN=${1:?"Usage: ./setup-ssl.sh DOMAIN [EMAIL]"}
EMAIL=${2:-"admin@$DOMAIN"}
APP_DIR="/opt/debter"

cd "$APP_DIR"

echo "=== Setting up SSL for $DOMAIN ==="

# Step 1: Make sure HTTP is running for ACME challenge
echo "[1/4] Ensuring nginx is running on port 80..."
docker compose up -d nginx

# Step 2: Get certificate
echo "[2/4] Obtaining SSL certificate..."
docker compose run --rm certbot certonly \
  --webroot \
  -w /var/www/certbot \
  -d "$DOMAIN" \
  --email "$EMAIL" \
  --agree-tos \
  --no-eff-email

# Step 3: Switch to SSL nginx config
echo "[3/4] Switching to HTTPS nginx config..."
sed "s/YOUR_DOMAIN/$DOMAIN/g" nginx-ssl.conf > nginx.conf

# Step 4: Restart nginx
echo "[4/4] Restarting nginx with SSL..."
docker compose restart nginx

echo ""
echo "=== SSL setup complete! ==="
echo "Your app is now available at:"
echo "  https://$DOMAIN"
echo "  https://$DOMAIN/api/health"
echo ""
echo "Certificate auto-renews via certbot container."
