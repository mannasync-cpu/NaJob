# Encrypted Backup & Restore Tooling

Zero-dependency Node.js (`node:crypto`, `node:zlib`, `node:child_process`) backup, integrity-verification, and restore tooling for the BVODAC Ltd recruitment platform (`@xjobs/db`).

## Security Design

- **Authenticated Encryption**: `AES-256-GCM` with per-archive random 16-byte salt, random 12-byte IV, and 16-byte GCM authentication tag (`XJBAK1\0\0` envelope).
- **Key Derivation**: `scrypt` (`N=16384`, `r=8`, `p=1`, 32-byte derived key). Minimum passphrase length is 16 characters (`32+` recommended in staging and production).
- **Integrity Manifest**: Sidecar `.manifest.json` recording `plaintextSha256`, `ciphertextSha256`, `cipher`, `kdf`, `compression`, per-table row counts, and `totalRows`.
- **Fail-Closed Restore**: Decryption, GCM authentication, and SHA-256 checks run completely in memory **before** touching or mutating any target database. Zero unencrypted temp SQL files are written to disk during `pg_dump` / `psql` operations.
- **Explicit CLI Confirmation Guard**: Invoking `restore.ts` from the CLI requires `--yes`, `--confirm`, or `CONFIRM_RESTORE=true`; otherwise it aborts with exit code `1` before touching the target database or upload directory.

## CLI Usage

### Logical Snapshot (`pglite` or `postgres` via `@xjobs/db`)

```bash
# Backup PGlite or PostgreSQL + optional UPLOAD_DIR
pnpm exec tsx infra/backup-restore/backup.ts \
  --engine logical-snapshot \
  --db-mode postgres \
  --database-url "$DATABASE_URL" \
  --uploads-dir ./storage/uploads \
  --output ./backups/db-2026-11-27.xjbak \
  --key "$BACKUP_ENCRYPTION_KEY"

# Restore (requires --yes, --confirm, or CONFIRM_RESTORE=true)
pnpm exec tsx infra/backup-restore/restore.ts \
  --archive ./backups/db-2026-11-27.xjbak \
  --db-mode postgres \
  --database-url "$DATABASE_URL" \
  --uploads-archive ./backups/db-2026-11-27.uploads.xjbak \
  --uploads-dir ./storage/uploads \
  --key "$BACKUP_ENCRYPTION_KEY" \
  --yes
```

### Production PostgreSQL Native Dump (`pg_dump` / `psql`)

```bash
# Backup via pg_dump piped in memory (no plaintext SQL written to disk)
pnpm exec tsx infra/backup-restore/backup.ts \
  --engine pg_dump \
  --database-url "$DATABASE_URL" \
  --uploads-dir /var/lib/xjobs/uploads \
  --output /var/backups/xjobs/prod-2026-11-27.xjbak \
  --key "$BACKUP_ENCRYPTION_KEY"

# Restore via psql --single-transaction (requires --yes, --confirm, or CONFIRM_RESTORE=true)
pnpm exec tsx infra/backup-restore/restore.ts \
  --archive /var/backups/xjobs/prod-2026-11-27.xjbak \
  --database-url "$DATABASE_URL" \
  --uploads-archive /var/backups/xjobs/prod-2026-11-27.uploads.xjbak \
  --uploads-dir /var/lib/xjobs/uploads \
  --key "$BACKUP_ENCRYPTION_KEY" \
  --yes
```

## Automated Recovery Drill

```bash
pnpm exec vitest run --config infra/backup-restore/vitest.config.ts
```

This test seeds all 26 PostgreSQL schema tables (via `@xjobs/db` PGlite) plus a sample CV upload file, creates an encrypted `.xjbak` + `.manifest.json`, asserts ciphertext confidentiality, verifies 1-byte tamper and wrong-key rejection without mutating the database, wipes all 26 tables and uploads, restores from the encrypted archive, and asserts 100% row-count and deep data equality.
