#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${OBLIDOG_INSTALL_BASE_URL:-https://raw.githubusercontent.com/oblidog/oblidog-ledger/main}"
variant="${1:-standalone}"
variant_file=".oblidog-deployment-variant"

if [[ -f "$variant_file" ]]; then
  installed_variant="$(<"$variant_file")"
  if [[ "$installed_variant" != "$variant" ]]; then
    echo "This directory contains an '$installed_variant' deployment." >&2
    echo "Refusing to replace it with '$variant'. Use a new directory to change variants." >&2
    exit 1
  fi
elif [[ $# -eq 0 && ( -f .env || -f compose.yml ) ]]; then
  echo "Existing deployment files found, but their variant is unknown." >&2
  echo "Re-run with an explicit matching variant: standalone or external." >&2
  exit 1
fi

case "$variant" in
  standalone)
    compose_source="compose.standalone.yml"
    env_source=".env.standalone.example"
    ;;
  external)
    compose_source="compose.production.yml"
    env_source=".env.production.example"
    ;;
  *)
    echo "Usage: install.sh [standalone|external]" >&2
    exit 2
    ;;
esac

compose_download="$(mktemp ./compose.download.XXXXXXXX)"
trap 'rm -f "$compose_download"' EXIT
curl -fsSL "$BASE_URL/$compose_source" -o "$compose_download"
if [[ "$variant" == standalone && -f compose.yml ]] && ! cmp -s compose.yml "$compose_download"; then
  current_db_image="$(docker compose -f compose.yml config --images db)"
  next_db_image="$(docker compose -f "$compose_download" config --images db)"
  if [[ "$current_db_image" =~ (^|/)postgres:18([.-]|$) && "$next_db_image" =~ (^|/)postgres:19([.-]|$) ]]; then
    echo 'Standalone PostgreSQL 18 needs a data migration before installing the PostgreSQL 19 Compose file.' >&2
    echo 'Follow https://github.com/oblidog/oblidog-ledger/blob/main/docs/operations/database-recovery.md#upgrade-standalone-postgresql-18-to-19' >&2
    exit 1
  fi
fi
mv "$compose_download" compose.yml
curl -fsSL "$BASE_URL/scripts/validate-deployment.sh" -o validate-deployment.sh
chmod +x validate-deployment.sh
mkdir -p scripts docs/operations
curl -fsSL "$BASE_URL/scripts/db-backup.sh" -o scripts/db-backup.sh
curl -fsSL "$BASE_URL/scripts/db-restore-drill.sh" -o scripts/db-restore-drill.sh
curl -fsSL "$BASE_URL/docs/operations/database-recovery.md" \
  -o docs/operations/database-recovery.md
chmod +x scripts/db-backup.sh scripts/db-restore-drill.sh
if [[ "$variant" == standalone ]]; then
  curl -fsSL "$BASE_URL/scripts/db-upgrade-18-to-19.sh" -o scripts/db-upgrade-18-to-19.sh
  chmod +x scripts/db-upgrade-18-to-19.sh
fi
printf '%s\n' "$variant" > "$variant_file"

if [ ! -f .env ]; then
  curl -fsSL "$BASE_URL/$env_source" -o .env
  echo "Created .env from $variant template."
else
  echo ".env already exists; leaving it unchanged."
fi

echo
printf '%s\n' \
  "Oblidog Ledger deployment files are ready." \
  "" \
  "Next steps:" \
  "  1. Edit .env" \
  "  2. ./validate-deployment.sh $variant" \
  "  3. docker compose pull" \
  "  4. docker compose up -d"
