const changePasswordForm = document.getElementById('changePasswordForm');
const changePasswordMessage = document.getElementById('changePasswordMessage');

async function checkAccountSession() {
    try {
        const response = await fetch('/auth/me', { credentials: 'include' });
        if (response.status === 401) {
            window.location.href = 'index.html';
            return;
        }
        if (!response.ok) {
            throw new Error('Could not verify your account session');
        }
    } catch (error) {
        console.error('ACCOUNT SESSION ERROR:', error);
        changePasswordMessage.textContent = 'Could not verify your account session.';
        changePasswordMessage.style.color = '#b42318';
    }
}

changePasswordForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    const currentPassword = document.getElementById('currentPassword').value;
    const newPassword = document.getElementById('newPassword').value;
    const confirmPassword = document.getElementById('confirmPassword').value;

    if (newPassword !== confirmPassword) {
        changePasswordMessage.textContent = 'New passwords do not match.';
        changePasswordMessage.style.color = '#b42318';
        return;
    }

    const submitButton = changePasswordForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    changePasswordMessage.textContent = 'Updating password...';

    try {
        const response = await fetch('/auth/change-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
                current_password: currentPassword,
                new_password: newPassword
            })
        });
        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || 'Could not update password');
        }

        changePasswordForm.reset();
        changePasswordMessage.textContent = `${data.message} Redirecting to sign in...`;
        changePasswordMessage.style.color = '#53633d';
        setTimeout(() => {
            window.location.href = 'index.html';
        }, 1200);
    } catch (error) {
        console.error('PASSWORD CHANGE ERROR:', error);
        changePasswordMessage.textContent = error.message || 'Could not update password.';
        changePasswordMessage.style.color = '#b42318';
    } finally {
        submitButton.disabled = false;
    }
});

checkAccountSession();
