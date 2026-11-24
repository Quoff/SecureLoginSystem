# Dymonite Library Windows backup worker

This worker is separate from the Vercel application. It creates PostgreSQL custom-format archives on a specifically identified Windows volume, validates each archive, encrypts it with AES-256-GCM, publishes it without overwriting, writes a manifest, and applies the configured retention policy. It does not upload to Google Drive and does not restore databases.

## Prerequisites

- Windows PowerShell 5.1 or later, Node.js, and PostgreSQL client tools (`psql.exe`, `pg_dump.exe`, `pg_restore.exe`).
- A dedicated Windows account for scheduled runs. Initialize the key and run the scheduled task under the same account because the local key uses Windows DPAPI `CurrentUser` protection.
- A local or external NTFS/ReFS volume. Publication requires same-volume hard links; filesystems without hard-link support fail closed.
- Network access to the expected PostgreSQL endpoint and a database role permitted to read the database for `pg_dump`.

## Configure without putting credentials in the repository

1. Copy `worker.config.example.json` to a private configuration location outside source control. Fill in the Supabase project endpoint hostname and port, expected database name, non-secret database identity label, and the path to the trusted Supabase PostgreSQL CA certificate obtained from the project’s official dashboard. The worker pins host, port and database name, enforces PostgreSQL `verify-full` TLS against the hostname and CA, and checks the live database name before dumping. It does not treat a database name alone as proof of identity.
2. Use an independently provisioned worker environment file for `DATABASE_URL`, or for `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD`. `DATABASE_URL` takes precedence, matching the application convention. The worker never prints these values and never puts the password in a command-line argument. Do not copy the Vercel environment into source control. Restrict the env file to the designated Windows account, for example with `icacls <file> /inheritance:r /grant:r <account>:(R)` from an elevated or appropriately authorized PowerShell session.
3. Set `storage.root` to the exact root of the selected internal or external drive and `storage.directory` to a child directory. Set `paths.stagingDirectory` to an explicit local working directory outside the backup destination and outside Windows temporary storage. Set PostgreSQL tools and worker state paths explicitly. There are no fallback directories.
4. With the final config path, inspect the volume identity:

   ```powershell
   node .\backup-worker\worker.js inspect-volume --config "C:\Path\worker.config.json"
   ```

   Copy the reported volume identity to `storage.expectedVolumeId`. The worker checks the drive is mounted, ready, rooted where expected, and has that exact volume identity before creating a backup directory or writing a backup. Reformatting or replacing the drive requires deliberate reconfiguration.

## Encryption key setup and recovery

Run once in an interactive terminal as the dedicated Windows account:

```powershell
node .\backup-worker\worker.js init-key --config "C:\Path\worker.config.json"
```

The worker generates a random 256-bit master key. It stores only a DPAPI `CurrentUser`-protected copy locally. It also creates a recovery envelope containing the master key wrapped with AES-256-GCM using a key derived from a minimum 16-character recovery passphrase via scrypt. The passphrase is entered without terminal echo and is never stored in the repository or in the recovery file.

**PC failure recovery:** copy the encrypted `backup-key.recovery.json` envelope to an off-PC location protected by the relevant account (for example, offline removable media kept separately from the backup drive). Keep the recovery passphrase separately in an approved password manager or sealed offline record. Losing the DPAPI profile alone is recoverable only if both that envelope and its separate passphrase remain available. Never store the passphrase beside the recovery envelope or backups.

On a replacement Windows PC, place the recovery envelope at the configured recovery path, run `recover-key` interactively as the new scheduled-task account, then run the separately approved restore procedure when available. Recovery only provisions the key; this Phase 2 worker deliberately does not restore a database.

```powershell
node .\backup-worker\worker.js recover-key --config "C:\Path\worker.config.json"
```

## Run and inspect

Run a non-production setup only after configuring a safe test PostgreSQL target that has its own expected host/name pins and backup directory:

```powershell
node .\backup-worker\worker.js run --config "C:\Path\worker.config.json"
```

Do not test by pointing the worker at production. The encrypted file and its JSON manifest are created only after `pg_restore --list`, checksum verification, and AES-GCM authentication all pass. An existing final filename is never replaced. Atomic publication uses a hard link; if the destination filesystem does not support that operation, the backup fails rather than falling back to a non-atomic copy.

The JSONL log contains operation outcome, duration, backup ID, validation, cleanup and retention results, and a constrained error code. It does not log connection strings, passwords, keys, subprocess output, or decrypted data. Review log access permissions because logs still reveal backup timing and IDs. Each manifest also has an HMAC-SHA-256 using the protected master key so retention rejects edited metadata.

Retention considers only worker manifests with the expected ownership marker, filename/ID relationship, format and validation fields, matching encrypted-file size and SHA-256, and a valid AES-GCM authentication tag. It leaves malformed/unrecognized files alone and preserves the newest authenticated backup even when it is older than the retention window. Retention is performed only after a new backup has been published successfully. Missing or changed destination volumes stop the run before retention.

## Daily Task Scheduler setup (manual only)

No scheduled task is created by this package. In **Task Scheduler**:

1. Select **Create Task** and use a descriptive task name.
2. Set the designated Windows account as the task user. Choose the logon mode appropriate to that PC; if selecting “Run whether user is logged on or not,” enter credentials in Task Scheduler’s protected prompt, never in a script or task argument.
3. Add a **Daily** trigger at the configured `scheduleTime`.
4. Add an action with the installed `node.exe` as Program, `"<project>\backup-worker\worker.js" run --config "<private config path>"` as arguments, and the project directory as **Start in**.
5. Set the task to stop overlapping instances (for example, “Do not start a new instance”). The worker also uses an exclusive lock file and fails closed if a previous process left a lock behind.
6. Run once against a disposable non-production test database, then inspect Task Scheduler’s Last Run Result and the worker JSONL log.

Inspect a task with `Get-ScheduledTask -TaskName "DymoniteLibraryBackup"` and `Get-ScheduledTaskInfo -TaskName "DymoniteLibraryBackup"`. Remove it only when intended with `Unregister-ScheduledTask -TaskName "DymoniteLibraryBackup" -Confirm`. These commands are instructions only; the worker does not register, execute, or remove tasks automatically.

If a prior process crashed and the lock remains, first confirm no worker process is active. Only then remove the configured lock file manually. The worker never removes a lock it did not acquire.

## Configuration and safety notes

- The config file is non-secret, but should still be access-controlled because it names the production endpoint and backup volume.
- The environment file, Windows account, DPAPI profile, PostgreSQL permissions, drive health, and offline recovery-envelope procedure remain operator responsibilities.
- AES-GCM provides confidentiality and authentication, while SHA-256 detects accidental or unexpected file changes. Key loss without the off-PC recovery envelope and passphrase makes backups unrecoverable.
- This worker intentionally does not upload to Google Drive, change Vercel, run production backups, or restore data. Those require later phases and separate approval.
