#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

ENV_FILE="${ENV_FILE:-.env}"
COMPOSE_FILE="${COMPOSE_FILE:-compose.yml}"
BACKUP_DIR="${BACKUP_DIR:-backups}"
TARGET_IMAGE=postgres:19.0
PGDATA=/var/lib/postgresql/data/pgdata

fail() {
  printf '[db-upgrade] ERROR: %s\n' "$*" >&2
  exit 1
}

compose() {
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

if [[ $# -ne 1 || "$1" != --prepare ]]; then
  echo 'Usage: db-upgrade-18-to-19.sh --prepare' >&2
  echo 'Stops standalone writers and restores PostgreSQL 18 into a new PostgreSQL 19 volume.' >&2
  echo 'See docs/operations/database-recovery.md for cutover and recovery.' >&2
  exit 2
fi

command -v docker >/dev/null 2>&1 || fail 'Docker is required'
command -v flock >/dev/null 2>&1 || fail 'flock is required'
[[ -f "$ENV_FILE" && -f "$COMPOSE_FILE" ]] || fail 'Run from the existing standalone deployment directory'
if [[ -f .oblidog-deployment-variant && $(<.oblidog-deployment-variant) != standalone ]]; then
  fail 'This command is only for the bundled standalone PostgreSQL service'
fi

exec 9>.oblidog-db-upgrade.lock
flock -n 9 || fail 'A database upgrade is already running in this directory'

source_container=$(compose ps -q db)
[[ -n "$source_container" ]] || fail 'Start only the original PostgreSQL 18 db service first'
source_sql() {
  compose exec -T db psql -X -At --set ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" "$@"
}
POSTGRES_USER=$(compose exec -T db printenv POSTGRES_USER)
POSTGRES_DB=$(compose exec -T db printenv POSTGRES_DB)
POSTGRES_PASSWORD=$(compose exec -T db printenv POSTGRES_PASSWORD)
export POSTGRES_PASSWORD
source_version=$(source_sql -c 'SHOW server_version_num')
[[ "$source_version" =~ ^18[0-9]{4}$ ]] || fail 'The source database must run PostgreSQL 18'

source_project=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$source_container")
[[ -n "$source_project" ]] || fail 'Could not identify the source Compose project'
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
[[ -x "$script_dir/db-backup.sh" ]] || fail 'Place the executable db-backup.sh next to this script'
mkdir -p "$BACKUP_DIR"
upgrade_dir=$(mktemp -d "${BACKUP_DIR%/}/pg18-to-pg19.XXXXXXXX")
suffix=${upgrade_dir##*.}
target_volume="${source_project}-postgres19-${suffix}"
target_container="${target_volume}-restore"

# Pull ahead of the outage. Every attempt gets a separate dump and target volume.
docker pull "$TARGET_IMAGE" >/dev/null
started=false
cleanup() {
  if [[ "$started" == true ]]; then
    docker rm -f "$target_container" >/dev/null || \
      printf '[db-upgrade] Remove temporary container %s before mounting its volume.\n' "$target_container" >&2
  fi
}
trap cleanup EXIT

printf '[db-upgrade] Stopping writers. Keep external jobs and traffic paused through cutover.\n'
compose stop frontend backend scheduler prestart
ENV_FILE="$ENV_FILE" COMPOSE_FILE="$COMPOSE_FILE" BACKUP_DIR="$upgrade_dir" \
  DEPLOYMENT_VARIANT=standalone "$script_dir/db-backup.sh"
shopt -s nullglob
dumps=("$upgrade_dir"/*.dump)
[[ ${#dumps[@]} == 1 && -s "${dumps[0]}" ]] || fail 'Could not locate a complete pre-upgrade dump'

# An isolated container restores the data without exposing a port or joining
# the application network. The original database and volume stay available.
docker volume create --label "com.docker.compose.project=$source_project" \
  --label com.docker.compose.volume=postgres-data "$target_volume" >/dev/null
docker run -d --name "$target_container" --network none \
  --mount "type=volume,source=$target_volume,target=/var/lib/postgresql/data" \
  --env "PGDATA=$PGDATA" --env "POSTGRES_USER=$POSTGRES_USER" \
  --env "POSTGRES_DB=$POSTGRES_DB" --env POSTGRES_PASSWORD \
  "$TARGET_IMAGE" >/dev/null
started=true

ready=false
for _ in {1..60}; do
  if docker exec "$target_container" pg_isready -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 1
done
[[ "$ready" == true ]] || fail 'The isolated PostgreSQL 19 instance did not become ready'

docker exec -i "$target_container" pg_restore --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  --no-owner --no-acl --exit-on-error --single-transaction <"${dumps[0]}"

target_sql() {
  docker exec "$target_container" psql -X -At --set ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" "$@"
}
validation_sql='SELECT version_num FROM alembic_version ORDER BY version_num;
SELECT count(*) FROM "user";
SELECT count(*) FROM ledger;
SELECT count(*) FROM obligation;
SELECT count(*) FROM obligation_component;
SELECT count(*) FROM category_data;'
source_summary=$(source_sql -c "$validation_sql")
target_summary=$(target_sql -c "$validation_sql")
[[ "$source_summary" == "$target_summary" ]] || fail 'Restored schema revision or row counts differ from the source'

docker rm -f "$target_container" >/dev/null
started=false
printf '%s\n' "$target_volume" >"$upgrade_dir/target-volume"
printf '[db-upgrade] Restore verified. Backup directory: %s\n' "$upgrade_dir"
printf '[db-upgrade] Set OBLIDOG_POSTGRES_VOLUME=%s at cutover.\n' "$target_volume"
printf '[db-upgrade] Source untouched and application writers stopped. Follow the cutover runbook.\n'
