#!/bin/bash
set -e

# Oracle Ubuntu VPS initial setup script
# Run this ONCE on a fresh server

echo "=== Debter.app Server Setup ==="
echo "This script sets up Docker, firewall, and the app on Oracle Ubuntu VPS"
echo ""

# Update system
echo "[1/7] Updating system..."
sudo apt update && sudo apt upgrade -y

# Install Docker
echo "[2/7] Installing Docker..."
sudo apt install -y ca-certificates curl gnupg
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Add current user to docker group
sudo usermod -aG docker $USER

# Install git
echo "[3/7] Installing git..."
sudo apt install -y git

# Configure firewall (Oracle iptables)
echo "[4/7] Configuring firewall..."
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save

# Clone repository
echo "[5/7] Cloning repository..."
sudo mkdir -p /opt/debter
sudo chown $USER:$USER /opt/debter
git clone https://github.com/Azizbek-code/debter.app.git /opt/debter

# Setup environment
echo "[6/7] Setting up environment..."
cd /opt/debter
cp .env.example .env
echo ""
echo "!!! IMPORTANT: Edit /opt/debter/.env with your production values !!!"
echo ""

# Create certbot directories
mkdir -p certbot/conf certbot/www

# Make scripts executable
chmod +x deploy.sh setup-ssl.sh

echo "[7/7] Done!"
echo ""
echo "=== Next steps ==="
echo "1. Edit /opt/debter/.env with production values"
echo "2. Run: cd /opt/debter && docker compose up -d"
echo "3. When you have a domain, run: ./setup-ssl.sh YOUR_DOMAIN"
echo ""
echo "NOTE: Log out and back in for docker group to take effect"
