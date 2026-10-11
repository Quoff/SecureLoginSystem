const localBackupBtn =
    document.getElementById('localBackupBtn');

const backupMessage =
    document.getElementById('backupMessage');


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

                    localBackupBtn.disabled = false;

                    localBackupBtn.textContent =
                        'Create Local Backup';

                    return;
                }

                backupMessage.textContent =
                    `${data.message}: ${data.backup.file_name}`;

                backupMessage.style.color =
                    '#53633d';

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

                localBackupBtn.disabled = false;

                localBackupBtn.textContent =
                    'Create Local Backup';
            }
        }
    );
}