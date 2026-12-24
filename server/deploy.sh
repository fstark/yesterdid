#!/usr/bin/env bash
# Puts the server and the app online: ./server/deploy.sh   (run the tests first; ./release.py if the app has changed)
# The previous server code comes back if the new one doesn't answer.
set -euo pipefail
cd "$(dirname "$0")/.."
HOST=yesterdid@www.stark.fr
SSH="ssh -i ${YESTERDID_SSH_KEY:-$HOME/.ssh/yesterdid} -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=10"
APP=(index.html style.css manifest.webmanifest sw.js js lang icons mockups)

die() { echo "deploy: $*" >&2; exit 1; }
[ -z "$(git status --porcelain)" ] || die "there are uncommitted changes"
./release.py --check || die "make a release first"

HEALTH='for i in 1 2 3 4 5 6; do sleep 1; python3 -c "import urllib.request as u; u.urlopen(\"http://127.0.0.1:8790/api/health\", timeout=3)" 2>/dev/null && exit 0; done; exit 1'
$SSH "$HOST" 'cd /srv/yesterdid && rm -rf server.new www.new && mkdir server.new www.new'
git archive HEAD:server server.py | $SSH "$HOST" 'tar -x -C /srv/yesterdid/server.new'
git archive HEAD "${APP[@]}" | $SSH "$HOST" 'tar -x -C /srv/yesterdid/www.new'

# The new code must at least start here, with this machine's Python, before it replaces the old one
$SSH "$HOST" 'cd /srv/yesterdid && T=$(mktemp -d) && python3 server.new/server.py --db "$T/try.db" people; R=$?; rm -rf "$T"; exit $R' \
    || die "the new server doesn't start; nothing was changed"
$SSH "$HOST" 'cd /srv/yesterdid && rm -rf server.old && mv server server.old && mv server.new server && sudo -n /bin/systemctl restart yesterdid'
if ! $SSH "$HOST" "$HEALTH"; then
    $SSH "$HOST" 'cd /srv/yesterdid && rm -rf server.bad && mv server server.bad && mv server.old server && sudo -n /bin/systemctl restart yesterdid'
    die "the new server doesn't answer; the previous one is back. Its log: $SSH $HOST sudo /bin/journalctl -u yesterdid -n 200 --no-pager"
fi
$SSH "$HOST" 'cd /srv/yesterdid && rm -rf www.old && mv www www.old && mv www.new www'
echo "Deployed $(sed -n "s/.*APP_VERSION = '\(.*\)'.*/\1/p" js/version.js)"
