# Backup verification guide

Use a test-only process environment for local verification. Do not run the
application from the project directory when the project `.env` contains
production settings: `dotenv.config()` loads `.env` from the current working
directory.

## Isolated application variables

Set these values in a temporary, test-only launch environment. Keep passwords,
session secrets, and remote configuration out of source control and terminal
output.

```text
NODE_ENV=development
PORT=3000
DB_HOST=127.0.0.1
DB_PORT=55432
DB_NAME=dymonite_backup_test
DB_USER=<isolated-role>
DB_PASSWORD=<isolated-password>
SESSION_SECRET=<test-only-secret>
PASSWORD_PEPPER=<test-only-pepper>
BACKUP_PG_BIN=C:\Program Files\PostgreSQL\18\bin
BACKUP_DIR=%LOCALAPPDATA%\DymoniteBackupVerification\local
BACKUP_ISOLATED_ONLY=true
BACKUP_ALLOWED_REMOTE=gdrive:<approved-verification-folder>
RCLONE_PATH=C:\rclone\rclone.exe
BACKUP_CLOUD_REMOTE=gdrive:<approved-verification-folder>
```

The application startup creates or repairs the local `user_sessions` table.
Inspect the schema and confirm the database target before starting the server.
Do not run this process against Supabase, Vercel, Render, or port 5432.

## Verification sequence

1. Confirm PostgreSQL is listening only on `127.0.0.1:55432`.
2. Confirm the test database and required test account are available.
3. Launch the server from a temporary working directory with the variables above.
4. Sign in as an isolated administrator and open `/admin-backup.html`.
5. Click **Create Local Backup** and record the returned filename, size, timestamp,
   and SHA-256 value.
6. Validate the generated custom-format archive with PostgreSQL 18.6
   `pg_restore --list`.
7. Separately verify the approved remote folder is empty before clicking
   **Cloud Backup**.
8. Confirm the cloud response reports remote size and SHA-256 matching the local
   artifact.

The cloud route refuses isolated-mode destinations other than
`BACKUP_ALLOWED_REMOTE`, rejects the production backup directory, refuses an
existing remote filename, and verifies the uploaded artifact before reporting
success.
