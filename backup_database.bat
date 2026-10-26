@echo off
setlocal EnableExtensions DisableDelayedExpansion

REM Required process configuration. No database defaults are used.
if not defined BACKUP_PG_BIN goto missing_config
if not defined BACKUP_DB_HOST goto missing_config
if not defined BACKUP_DB_PORT goto missing_config
if not defined BACKUP_DB_NAME goto missing_config
if not defined BACKUP_DB_USER goto missing_config
if not defined BACKUP_DIR goto missing_config
if not defined PGPASSFILE goto missing_config
if not defined BACKUP_RCLONE goto missing_config
if not defined BACKUP_CLOUD_REMOTE goto missing_config

powershell -NoProfile -Command "$pattern = '^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$'; $name = $env:BACKUP_DB_NAME; $confirmation = $env:BACKUP_CONFIRM_DATABASE; if ([string]::IsNullOrEmpty($name) -or $name -cnotmatch $pattern) { exit 1 }"
if errorlevel 1 goto invalid_database_name

if not exist "%PGPASSFILE%" (
    echo BACKUP FAILED: PGPASSFILE does not exist.
    exit /b 1
)

if not defined BACKUP_CONFIRM_DATABASE (
    echo BACKUP FAILED: set BACKUP_CONFIRM_DATABASE to the exact intended database name.
    exit /b 1
)

powershell -NoProfile -Command "$pattern = '^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$'; $name = $env:BACKUP_DB_NAME; $confirmation = $env:BACKUP_CONFIRM_DATABASE; if ($confirmation -cnotmatch $pattern -or $name -cne $confirmation) { exit 1 }"
if errorlevel 1 goto invalid_database_confirmation

set "PGSQL=%BACKUP_PG_BIN%\psql.exe"
set "PGDUMP=%BACKUP_PG_BIN%\pg_dump.exe"
set "PGRESTORE=%BACKUP_PG_BIN%\pg_restore.exe"

powershell -NoProfile -Command "$values = @($env:BACKUP_PG_BIN, $env:BACKUP_DIR, $env:PGPASSFILE, $env:BACKUP_RCLONE, $env:BACKUP_CLOUD_REMOTE, $env:BACKUP_DB_HOST, $env:BACKUP_DB_PORT, $env:BACKUP_DB_USER); if ($values | Where-Object { [string]::IsNullOrWhiteSpace($_) -or $_ -match '[\x00-\x1F\x22]' }) { exit 1 }"
if errorlevel 1 goto invalid_path_config

if not exist "%PGSQL%" goto missing_tools
if not exist "%PGDUMP%" goto missing_tools
if not exist "%PGRESTORE%" goto missing_tools
if not exist "%BACKUP_RCLONE%" goto missing_tools

if not exist "%BACKUP_DIR%" mkdir "%BACKUP_DIR%"
if errorlevel 1 (
    echo BACKUP FAILED: could not create the backup directory.
    exit /b 1
)

for /f %%I in ('powershell -NoProfile -Command "Get-Date -Format yyyy-MM-dd_HH-mm-ss"') do set "STAMP=%%I"
set "BACKUP_FILE=%BACKUP_DIR%\%BACKUP_DB_NAME%_%STAMP%.backup"
set "STAGING_FILE="
set "STAGING_RESERVED="

if exist "%BACKUP_FILE%" goto destination_exists

for /f "usebackq delims=" %%S in (`powershell -NoProfile -Command "$ErrorActionPreference='Stop'; do { $candidate = Join-Path $env:BACKUP_DIR ('.secure-login-' + [guid]::NewGuid().ToString('N') + '.partial') } while (Test-Path -LiteralPath $candidate); $stream = [System.IO.File]::Open($candidate, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None); $stream.Close(); $candidate"`) do if not defined STAGING_FILE set "STAGING_FILE=%%S"
if not defined STAGING_FILE goto staging_file_failed
if not exist "%STAGING_FILE%" goto staging_file_failed
set "STAGING_RESERVED=1"

set "CURRENT_DATABASE="
set "IDENTITY_DIR="
set "IDENTITY_FILE="
for /f "usebackq delims=" %%D in (`powershell -NoProfile -Command "$ErrorActionPreference='Stop'; $dir = Join-Path ([System.IO.Path]::GetTempPath()) ('secure-login-identity-' + [guid]::NewGuid().ToString('N')); $null = New-Item -ItemType Directory -Path $dir -ErrorAction Stop; $dir"`) do if not defined IDENTITY_DIR set "IDENTITY_DIR=%%D"
if not defined IDENTITY_DIR goto identity_file_failed
set "IDENTITY_FILE=%IDENTITY_DIR%\identity.txt"
powershell -NoProfile -Command "$ErrorActionPreference='Stop'; $stream = [System.IO.File]::Open($env:IDENTITY_FILE, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None); $stream.Close()"
if errorlevel 1 goto identity_file_failed
if not exist "%IDENTITY_FILE%" goto identity_file_failed
powershell -NoProfile -Command "$ErrorActionPreference='Stop'; $args = @('-h', $env:BACKUP_DB_HOST, '-p', $env:BACKUP_DB_PORT, '-U', $env:BACKUP_DB_USER, '-d', $env:BACKUP_DB_NAME, '-At', '-c', 'SELECT current_database()'); $output = & $env:PGSQL @args; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; $output" > "%IDENTITY_FILE%"
if errorlevel 1 (
    echo BACKUP FAILED: database identity check failed.
    goto identity_check_failed
)

set /p "CURRENT_DATABASE="<"%IDENTITY_FILE%"
del /q "%IDENTITY_FILE%" >nul 2>&1
rmdir "%IDENTITY_DIR%" >nul 2>&1

if not "%CURRENT_DATABASE%"=="%BACKUP_DB_NAME%" (
    echo BACKUP FAILED: connected database does not match the confirmed target.
    goto identity_check_failed
)

"%PGDUMP%" -h "%BACKUP_DB_HOST%" -p "%BACKUP_DB_PORT%" -U "%BACKUP_DB_USER%" -d "%BACKUP_DB_NAME%" -F c -b -f "%STAGING_FILE%"
if errorlevel 1 goto dump_failed

if not exist "%STAGING_FILE%" goto invalid_archive
for %%A in ("%STAGING_FILE%") do if %%~zA LEQ 0 goto invalid_archive

"%PGRESTORE%" --list "%STAGING_FILE%" >nul
if errorlevel 1 goto invalid_archive

powershell -NoProfile -Command "$ErrorActionPreference='Stop'; [System.IO.File]::Move($env:STAGING_FILE, $env:BACKUP_FILE)"
if errorlevel 1 goto publish_failed
set "STAGING_RESERVED="

"%BACKUP_RCLONE%" copy "%BACKUP_FILE%" "%BACKUP_CLOUD_REMOTE%" --log-level ERROR
if errorlevel 1 (
    echo CLOUD UPLOAD FAILED: valid local backup was preserved.
    endlocal
    exit /b 2
)

echo BACKUP COMPLETED AND VALIDATED.
echo Local archive: %BACKUP_FILE%
endlocal
exit /b 0

:identity_file_failed
echo BACKUP FAILED: could not create a private identity-check file.
if defined IDENTITY_FILE del /q "%IDENTITY_FILE%" >nul 2>&1
if defined IDENTITY_DIR rmdir "%IDENTITY_DIR%" >nul 2>&1
if defined STAGING_RESERVED if exist "%STAGING_FILE%" del /q "%STAGING_FILE%" >nul 2>&1
endlocal
exit /b 1

:identity_check_failed
if defined IDENTITY_FILE del /q "%IDENTITY_FILE%" >nul 2>&1
if defined IDENTITY_DIR rmdir "%IDENTITY_DIR%" >nul 2>&1
if defined STAGING_RESERVED if exist "%STAGING_FILE%" del /q "%STAGING_FILE%" >nul 2>&1
endlocal
exit /b 1

:destination_exists
echo BACKUP FAILED: the backup destination already exists or could not be reserved.
endlocal
exit /b 1

:missing_config
echo BACKUP FAILED: required backup configuration is missing.
endlocal
exit /b 1

:invalid_database_name
echo BACKUP FAILED: BACKUP_DB_NAME is not a supported database name.
endlocal
exit /b 1

:invalid_database_confirmation
echo BACKUP FAILED: BACKUP_CONFIRM_DATABASE does not exactly match the supported database name.
endlocal
exit /b 1

:invalid_path_config
echo BACKUP FAILED: a configured path or command value contains unsupported characters.
endlocal
exit /b 1

:missing_tools
echo BACKUP FAILED: a required PostgreSQL or rclone executable was not found.
endlocal
exit /b 1

:staging_file_failed
echo BACKUP FAILED: could not create a private staging file.
endlocal
exit /b 1

:dump_failed
echo BACKUP FAILED: pg_dump did not complete.
if defined STAGING_RESERVED if exist "%STAGING_FILE%" del /q "%STAGING_FILE%"
endlocal
exit /b 1

:invalid_archive
echo BACKUP FAILED: output archive is missing, empty, or failed pg_restore validation.
if defined STAGING_RESERVED if exist "%STAGING_FILE%" del /q "%STAGING_FILE%"
endlocal
exit /b 1

:publish_failed
echo BACKUP FAILED: validated archive could not be published without overwriting an existing destination.
if defined STAGING_RESERVED if exist "%STAGING_FILE%" del /q "%STAGING_FILE%"
endlocal
exit /b 1
