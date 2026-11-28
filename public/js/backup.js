const localBackupBtn =
    document.getElementById('localBackupBtn');

const cloudBackupBtn =
    document.getElementById('cloudBackupBtn');

const backupMessage =
    document.getElementById('backupMessage');

const backupProgress =
    document.getElementById('backupProgress');

const backupProgressBar =
    document.getElementById('backupProgressBar');

const backupProgressLabel =
    document.getElementById('backupProgressLabel');

const backupDetails =
    document.getElementById('backupDetails');

const backupFileName =
    document.getElementById('backupFileName');

const backupSize =
    document.getElementById('backupSize');

const backupTimestamp =
    document.getElementById('backupTimestamp');

const backupSha256 =
    document.getElementById('backupSha256');

const backupStatus =
    document.getElementById('backupStatus');

const backupDestination =
    document.getElementById('backupDestination');

let backupOperationActive = false;

function setBackupButtonsDisabled(disabled) {
    if (localBackupBtn) localBackupBtn.disabled = disabled;
    if (cloudBackupBtn) cloudBackupBtn.disabled = disabled;
}

function renderBackupDetails(backup) {
    if (!backupDetails || !backup) return;

    backupFileName.textContent = backup.file_name || 'Unavailable';
    backupSize.textContent = Number.isFinite(backup.size_bytes)
        ? `${backup.size_bytes} bytes`
        : 'Unavailable';
    backupTimestamp.textContent = backup.created_at || 'Unavailable';
    backupSha256.textContent = backup.sha256 || 'Unavailable';
    if (backupStatus) {
        backupStatus.textContent = backup.integrity_verified
            ? 'Validated and integrity verified'
            : backup.archive_validated
                ? 'Validated'
                : 'Created';
    }
    if (backupDestination) {
        backupDestination.textContent = backup.remote || 'Local application storage';
    }
    backupDetails.hidden = false;
}

async function readBackupResponse(response) {
    const text = await response.text();
    let data;

    try {
        data = text ? JSON.parse(text) : {};
    } catch {
        throw new Error('The backup server returned an invalid response');
    }

    if (!response.ok) {
        throw new Error(data.message || 'Backup failed');
    }

    return data;
}

async function runBackup({ button, endpoint, busyText, successText }) {
    if (backupOperationActive) return;
    backupOperationActive = true;
    setBackupButtonsDisabled(true);
    button.textContent = busyText;
    backupMessage.textContent = 'Creating database backup...';
    backupMessage.style.color = '#53633d';
    backupDetails.hidden = true;
    backupProgress.hidden = false;
    backupProgressBar.removeAttribute('value');
    backupProgressLabel.textContent = busyText;

    try {
        const response = await fetch(endpoint, {
            method: 'POST',
            credentials: 'include'
        });
        const data = await readBackupResponse(response);

        renderBackupDetails(data.backup);
        const verification = data.backup.integrity_verified
            ? ' Integrity verified.'
            : data.backup.archive_validated
                ? ' Archive validated.'
                : '';
        backupMessage.textContent = `${data.message}: ${data.backup.file_name}.${verification}`;
        backupMessage.style.color = '#53633d';
        backupProgressBar.max = 100;
        backupProgressBar.value = 100;
        backupProgressLabel.textContent = successText;
        button.textContent = successText;
    } catch (error) {
        console.error('BACKUP ERROR:', error);
        backupMessage.textContent = error.message || 'Could not complete backup';
        backupMessage.style.color = '#b42318';
        backupProgress.hidden = true;
        button.textContent = button === localBackupBtn
            ? 'Create Local Backup'
            : 'Cloud Backup';
    } finally {
        backupOperationActive = false;
        setBackupButtonsDisabled(false);
    }
}


// Run a local database dump when an administrator clicks the backup button.
if (localBackupBtn) {
    localBackupBtn.addEventListener('click', () => runBackup({
        button: localBackupBtn,
        endpoint: '/admin-backup/local',
        busyText: 'Creating Backup...',
        successText: 'Backup Created'
    }));
}

if (cloudBackupBtn) {
    cloudBackupBtn.addEventListener('click', () => runBackup({
        button: cloudBackupBtn,
        endpoint: '/admin-backup/cloud',
        busyText: 'Uploading Backup...',
        successText: 'Backup Uploaded'
    }));
}
