#!/bin/bash
# Uploads the product page (site/) to eurodigitalpartners.com/apps/saveeverything.
# Dry run by default; add --go to really upload.
#   SSH_TARGET=user@host  REMOTE_DIR=/path/to/public_html/apps/saveeverything  ./deploy.sh [--go]
set -euo pipefail
cd "$(dirname "$0")"
: "${SSH_TARGET:?Set SSH_TARGET, e.g. user@host}"
: "${REMOTE_DIR:?Set REMOTE_DIR, e.g. /home/user/public_html/apps/saveeverything}"
OPTS=(-avz --delete --exclude '*.md' --exclude '.DS_Store')
if [ "${1:-}" != "--go" ]; then OPTS+=(-n); echo "DRY RUN (nothing uploaded). Add --go to upload."; fi
rsync "${OPTS[@]}" site/ "$SSH_TARGET:$REMOTE_DIR/"
