# Database backup, restore, and migration recovery

Container rollback and database rollback are separate operations. Oblidog runs
Alembic migrations from the `prestart` service before the backend starts. A
failed deployment can therefore leave the database at the new schema revision
even when the deployment helper restores the previous image tag.

## Responsibilities and prerequisites

For an externally managed PostgreSQL service, the provider is responsible only
for the availability, snapshots, point-in-time recovery, and retention that its
contract explicitly includes. The Oblidog operator must verify those features,
keep independent backups when the recovery objective requires them, protect
database credentials, encrypt backup storage, restrict access, define retention,
and periodically prove that a backup can be restored.

For the standalone Compose variant, the operator owns all of the above. The
`postgres-data` volume is persistent storage, not a backup. Keep backup copies
off the Docker host.

The supplied helpers require Docker. The source PostgreSQL server must accept a
connection from the Docker host, and its user needs permission to read all
application objects. For external databases the backup helper defaults to the PostgreSQL 19 client,
which can also dump a PostgreSQL 18 server. Set `POSTGRES_IMAGE` explicitly when
that archive must be restored to an older major version. Standalone backups
use the client inside the running database container and record its image.

## Create a backup

Run from the deployment directory before every release that may migrate the
schema:

```bash
ENV_FILE=.env BACKUP_DIR=/secure/oblidog-backups \
  ./scripts/db-backup.sh
```

The installer records `standalone` or `external` in
`.oblidog-deployment-variant`, which the helper detects automatically. In a
source checkout without that marker it defaults to `external`; set
`DEPLOYMENT_VARIANT=standalone` (and `COMPOSE_FILE` if it is not `compose.yml`)
when backing up the bundled PostgreSQL service.

The helper creates a custom-format `pg_dump` with no ownership or ACL commands
and publishes the mode-`0600` metadata before atomically moving the completed
dump into place. Failed or interrupted attempts remove their temporary files,
so a final dump name never identifies a partial backup. The metadata records the
UTC timestamp, application image tag, Alembic revision, database name, and
PostgreSQL client image. Copy both files together. Encrypt them at rest and
apply the locally defined retention policy. A successful `pg_dump` is not proof
of recoverability; run the drill below.

Before a deployment, record and retain together:

- the dump and its metadata file;
- the immutable backend/frontend image tag;
- the `.env` configuration, stored separately from the dump with secrets
  protected;
- the Compose file and reverse-proxy configuration used by that release.

## Isolated restore and upgrade drill

The drill creates a new internal Docker network and disposable PostgreSQL
container. It publishes no port and never reads `.env`, so it cannot select the
production database. It restores the dump, checks the schema and representative
users/access configuration, obligations, components, and category data, then
runs `alembic upgrade head` using the chosen backend image and repeats the
checks.

Use the image being evaluated for the next deployment:

```bash
./scripts/db-restore-drill.sh \
  --dump /secure/oblidog-backups/oblidog-findog_ledger-20260921T120000Z.dump \
  --backend-image ghcr.io/oblidog/oblidog-ledger-backend:v0.16.0
```

The drill defaults to PostgreSQL 19. Set `POSTGRES_IMAGE=postgres:18` to test a
PostgreSQL 18 backup against the original server major version.

The backup must contain representative rows in `user`, `ledger`, `obligation`,
`obligation_component`, and `category_data`; otherwise the drill fails. The
`ledger_membership` table and a non-empty `alembic_version` are also required.
This deliberately rejects an empty smoke-test database that cannot demonstrate
the acceptance path.

Run the drill at least after a migration-bearing release is built and on the
regular recovery schedule chosen by the operator. It proves logical restore and
upgrade compatibility, not provider snapshot recovery, DNS/network recovery,
secret availability, available disk capacity, or an application-level login.
Those remain separate operational tests.

## Upgrade standalone PostgreSQL 18 to 19

Allow downtime from the final dump through cutover. This procedure is for the
bundled standalone database and the standard single application database and
role. Migrate custom roles, grants, other databases and extensions separately.
External database operators use their provider's upgrade process.

1. In the existing deployment directory, keep the same Compose project name.
   Pause incoming traffic, external integrations and automated deploys. Keep
   the PostgreSQL 18 `db` running, and make private copies of `.env`, the
   existing Compose configuration and any overrides. Pull the application
   images for the new release before taking the stack down if possible.
2. Download `compose.standalone.yml`, `scripts/db-backup.sh` and
   `scripts/db-upgrade-18-to-19.sh` from the new **published release tag**.
   Save the new Compose file alongside `compose.yml` as `compose.pg19.yml`.
   Put both scripts in `scripts/` and make them executable. Run:

   ```bash
   ./scripts/db-upgrade-18-to-19.sh --prepare
   ```

   The script checks the source major version, stops the app and scheduler,
   creates a final dump, and restores it into an isolated PostgreSQL 19
   container on a new named volume. It checks the Alembic revision and row
   counts before printing the volume name. It leaves the original volume and
   deployment files in place. Copy the protected dump and metadata off-host.
3. Set `OBLIDOG_POSTGRES_VOLUME` in `.env` to the exact name printed by the
   script and verify it exists with `docker volume inspect`. Set `TAG` to the
   new release. Replace `compose.yml` with `compose.pg19.yml`, reapplying local
   overrides as needed. Check the `postgres-data` volume name in the rendered Compose configuration and run:

   ```bash
   docker compose pull
   docker compose up -d --wait db backend frontend
   docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SHOW server_version"'
   ```

   Confirm PostgreSQL 19, check `prestart` and backend readiness, then log in
   and verify representative ledger data while incoming traffic is paused.
   Start the scheduler with `docker compose up -d scheduler`, resume writers
   and take a new backup. Keep the original PostgreSQL 18 volume until the
   upgrade and backup have been verified.
4. If preparation fails, the original Compose file and `.env` can start the
   original stack with `docker compose up -d`. A retry uses a new dump and
   volume. To roll back a cutover before resuming writes, stop the candidate
   stack with `docker compose down` (without `-v`), restore the saved files
   and start the original stack. Once writes resume, a rollback to the old
   volume would omit them. Preserve the PostgreSQL 19 data and use the
   recovery decision procedure below.

## Failed deployment decision procedure

1. Stop automated deployment attempts and prevent traffic from reaching an
   unhealthy backend. Do not run `alembic downgrade` as a reflex.
2. Inspect the `prestart` logs and query `SELECT version_num FROM
   alembic_version;`. Compare it with the backup metadata and both image tags.
3. If migration did not start, restore the previous immutable tag and restart
   the containers.
4. If migration completed and the old application is explicitly compatible
   with the new schema, the previous containers may be used temporarily. Verify
   readiness and critical reads/writes before restoring traffic.
5. If the old application is not compatible with the migrated schema, prefer a
   forward fix with a new image. This preserves data written after deployment.
6. If a forward fix is unsafe or unavailable, stop writers, preserve a forensic
   dump of the failed state, provision a clean database, restore the pre-deploy
   backup, and start the matching previous image and configuration. Validate it
   before switching traffic. Restoring a backup loses changes made after that
   backup.

Never restore over the live database. Restore into a new database or server,
validate it, then switch the application connection during a controlled outage.
Provider point-in-time recovery should likewise target a new instance when the
provider supports that workflow.

## Post-recovery checks

- `alembic_version` matches the image being run.
- Backend readiness is healthy and logs contain no schema errors.
- A known user can authenticate and access the expected ledger.
- Representative obligations, components, and category data are present.
- Integrations and the scheduler are resumed only after the data checks pass.
- A new backup is taken after the incident is resolved.
