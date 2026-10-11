
@echo off
setlocal

REM PostgreSQL installation folder
set "PG_BIN=C:\Program Files\PostgreSQL\18\bin"

REM Local backup folder
set "BACKUP_DIR=C:\Users\HP\SecureLoginSystem\backups"

REM Google Drive backup folder
set "RCLONE=C:\rclone\rclone.exe"
set "CLOUD_REMOTE=gdrive:SecureLoginSystemBackups"

REM Create the local backup folder if needed
if not exist "%BACKUP_DIR%" mkdir "%BACKUP_DIR%"

REM Generate timestamp
for /f %%I in ('powershell -NoProfile -Command "Get-Date -Format yyyy-MM-dd_HH-mm-ss"') do set "STAMP=%%I"

REM Create PostgreSQL backup
"%PG_BIN%\pg_dump.exe" -h localhost -p 5432 -U postgres -d secure_login -F c -f "%BACKUP_DIR%\secure_login_%STAMP%.backup"

REM Stop if the database backup failed
if errorlevel 1 (
    echo BACKUP FAILED!
    exit /b 1
)

echo LOCAL BACKUP COMPLETED SUCCESSFULLY.

REM Upload the new backup to Google Drive
"%RCLONE%" copy "%BACKUP_DIR%\secure_login_%STAMP%.backup" "%CLOUD_REMOTE%" --log-level INFO

REM Stop if cloud upload failed
if errorlevel 1 (
    echo CLOUD UPLOAD FAILED!
    echo Local backup is still available.
    exit /b 2
)

echo CLOUD BACKUP COMPLETED SUCCESSFULLY.
echo Local file: %BACKUP_DIR%\secure_login_%STAMP%.backup
echo Cloud folder: %CLOUD_REMOTE%

endlocal
exit /b 0
