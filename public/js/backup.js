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


// Run a local database dump when an administrator clicks the backup button.
if (localBackupBtn) {

    localBackupBtn.addEventListener(
        'click',
        async function () {

            localBackupBtn.disabled = true;

            localBackupBtn.textContent =
                'Creating Backup...';

            backupMessage.textContent =
                'Creating database backup...';

            backupMessage.style.color =
                '#53633d';

            backupProgress.hidden = false;
            backupProgressBar.removeAttribute('value');
            backupProgressLabel.textContent = 'Creating and validating backup...';

            try {

                const response = await fetch(
                    '/admin-backup/local',
                    {
                        method: 'POST',
                        credentials: 'include'
                    }
                );

                const data =
                    await response.json();

                if (!response.ok) {

                    backupMessage.textContent =
                        data.message ||
                        'Backup failed';

                    backupMessage.style.color =
                        '#b42318';

                    backupProgress.hidden = true;

                    localBackupBtn.disabled = false;

                    localBackupBtn.textContent =
                        'Create Local Backup';

                    return;
                }

                backupMessage.textContent =
                    `${data.message}: ${data.backup.file_name}`;

                backupMessage.style.color =
                    '#53633d';

                backupProgressBar.max = 100;
                backupProgressBar.value = 100;
                backupProgressLabel.textContent = 'Backup complete';

                localBackupBtn.textContent =
                    'Backup Created';

            } catch (error) {

                console.error(
                    'BACKUP ERROR:',
                    error
                );

                backupMessage.textContent =
                    'Could not connect to the server.';

                backupMessage.style.color =
                    '#b42318';

                backupProgress.hidden = true;

                localBackupBtn.disabled = false;

                localBackupBtn.textContent =
                    'Create Local Backup';
            }
        }
    );
}

if (cloudBackupBtn) {
    cloudBackupBtn.addEventListener('click', async function () {
        cloudBackupBtn.disabled = true;
        cloudBackupBtn.textContent = 'Uploading Backup...';
        backupMessage.textContent = 'Creating and uploading cloud backup...';
        backupMessage.style.color = '#53633d';
        backupProgress.hidden = false;
        backupProgressBar.removeAttribute('value');
        backupProgressLabel.textContent = 'Creating and uploading backup...';

        try {
            const response = await fetch('/admin-backup/cloud', {
                method: 'POST',
                credentials: 'include'
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || 'Cloud backup failed');

            backupMessage.textContent = `${data.message}: ${data.backup.file_name}`;
            backupProgressBar.max = 100;
            backupProgressBar.value = 100;
            backupProgressLabel.textContent = 'Cloud backup complete';
            cloudBackupBtn.textContent = 'Backup Uploaded';
        } catch (error) {
            backupMessage.textContent = error.message || 'Cloud backup failed';
            backupMessage.style.color = '#b42318';
            backupProgress.hidden = true;
            cloudBackupBtn.disabled = false;
            cloudBackupBtn.textContent = 'Cloud Backup';
        }
    });
}
