#!/usr/bin/env bash
# Prepares the server for yesterdid, once, as root: sudo bash setup.sh
# Safe to run again. It touches nothing but what is listed here:
#   the account yesterdid, which only the key below can log in to, without a password
#   /srv/yesterdid                                     the app (www), the server's code (server) and the hours (data)
#   /etc/systemd/system/yesterdid.service              the server, on 127.0.0.1:8790
#   /etc/sudoers.d/yesterdid                           lets the account restart that service and read its log, nothing else
#   /etc/nginx/sites-available/yesterdid.stark.fr      the web address, linked from sites-enabled
set -euo pipefail
KEY='ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOl5FrDbhiLH2QpXAvswV8HOv0xnj29uw3Q1GibcNby1 yesterdid-deploy'
HOST=yesterdid.stark.fr
HOME_DIR=/srv/yesterdid
LOG=$(mktemp)
SITE=/etc/nginx/sites-available/$HOST

[ "$(id -u)" = 0 ] || { echo "Run it as root: sudo bash $0" >&2; exit 1; }
if ss -ltnH 'sport = :8790' | grep -q . && ! systemctl is-active --quiet yesterdid; then
    echo "Port 8790 is already used by something else." >&2; exit 1
fi

echo "1. The account"
id yesterdid >/dev/null 2>&1 || useradd --create-home --shell /bin/bash yesterdid
install -d -o yesterdid -g yesterdid -m 700 /home/yesterdid/.ssh
AUTHORIZED=/home/yesterdid/.ssh/authorized_keys
# restrict: no terminal and no tunnels, only commands and file copies
grep -qF "$KEY" "$AUTHORIZED" 2>/dev/null || echo "restrict $KEY" >> "$AUTHORIZED"
chown yesterdid:yesterdid "$AUTHORIZED"; chmod 600 "$AUTHORIZED"

echo "2. The folders"
install -d -o yesterdid -g yesterdid -m 755 "$HOME_DIR" "$HOME_DIR/www" "$HOME_DIR/server"
install -d -o yesterdid -g yesterdid -m 700 "$HOME_DIR/data"

echo "3. The service (it starts with the first deployment)"
cat > /etc/systemd/system/yesterdid.service <<'EOF'
[Unit]
Description=yesterdid server
After=network.target

[Service]
User=yesterdid
Group=yesterdid
WorkingDirectory=/srv/yesterdid
ExecStart=/usr/bin/python3 /srv/yesterdid/server/server.py --db /srv/yesterdid/data/yesterdid.db serve --port 8790
Restart=always
RestartSec=5

# It may write only its data
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/srv/yesterdid/data
PrivateTmp=true
PrivateDevices=true
CapabilityBoundingSet=
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
MemoryMax=256M
UMask=0077

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --quiet yesterdid

echo "4. What the account may do as root"
RULES=$(mktemp)
echo 'yesterdid ALL=(root) NOPASSWD: /bin/systemctl restart yesterdid, /bin/journalctl -u yesterdid -n 200 --no-pager' > "$RULES"
visudo -cqf "$RULES"
install -m 440 -o root -g root "$RULES" /etc/sudoers.d/yesterdid
rm -f "$RULES"

echo "5. The web address"
if [ -e "$SITE" ]; then
    echo "   $SITE is already there: left as it is, with what certbot added"
else
    cat > "$SITE" <<'EOF'
# yesterdid: the app, and its server under /api/. certbot adds the HTTPS part.
limit_req_zone $binary_remote_addr zone=yesterdid_api:1m rate=2r/s;

server {
    listen 80;
    listen [::]:80;
    server_name yesterdid.stark.fr;

    access_log off;
    root /srv/yesterdid/www;
    index index.html;

    # Browsers may keep files but must ask whether they changed, or new versions would arrive mixed up
    add_header Cache-Control "no-cache" always;
    add_header X-Content-Type-Options nosniff always;
    add_header Strict-Transport-Security "max-age=31536000" always;
    gzip on;
    gzip_types text/css application/javascript text/javascript image/svg+xml;

    location / {
        try_files $uri $uri/ =404;
    }
    location = /manifest.webmanifest {
        types { }
        default_type application/manifest+json;
    }
    location /api/ {
        limit_req zone=yesterdid_api burst=20 nodelay;
        limit_req_status 429;
        client_max_body_size 5m;
        proxy_pass http://127.0.0.1:8790;
    }
}
EOF
fi
ln -sfn "$SITE" "/etc/nginx/sites-enabled/$HOST"
if ! /usr/sbin/nginx -t 2>"$LOG"; then
    cat "$LOG" >&2
    rm -f "/etc/nginx/sites-enabled/$HOST"
    echo "nginx refuses the new site: it was unlinked again, and the other sites are untouched." >&2
    exit 1
fi
rm -f "$LOG"
systemctl reload nginx
echo
echo "Done. After the first deployment, and once $HOST points to this machine:"
echo "    certbot --nginx -d $HOST"
