const usersTableBody = document.getElementById('usersTableBody');

// User-management controls are present only on the administrator page.
if (usersTableBody) {
    const usersMessage = document.getElementById('usersMessage');
    const usersCount = document.getElementById('usersCount');
    const userSearch = document.getElementById('userSearch');
    const passwordForm = document.getElementById('adminPasswordForm');
    const passwordMessage = document.getElementById('passwordMessage');

    passwordForm?.addEventListener('submit', async event => {
        event.preventDefault();
        const currentPassword = document.getElementById('currentAdminPassword').value;
        const newPassword = document.getElementById('newAdminPassword').value;
        const confirmPassword = document.getElementById('confirmAdminPassword').value;
        passwordMessage.textContent = '';
        if (newPassword !== confirmPassword) {
            passwordMessage.textContent = 'The new password and confirmation do not match.';
            passwordMessage.style.color = '#b42318';
            return;
        }

        const submitButton = passwordForm.querySelector('button[type="submit"]');
        submitButton.disabled = true;
        submitButton.textContent = 'Updating...';
        try {
            const response = await fetch('/auth/change-password', {
                method: 'POST', credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ current_password: currentPassword, new_password: newPassword })
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || 'Could not update your password');
            passwordForm.reset();
            passwordMessage.textContent = data.message;
            passwordMessage.style.color = '#176b45';
        } catch (error) {
            passwordMessage.textContent = error.message || 'Could not update your password';
            passwordMessage.style.color = '#b42318';
        } finally {
            submitButton.disabled = false;
            submitButton.textContent = 'Update password';
        }
    });

    function filterUsers() {
        const searchTerm = userSearch.value.trim().toLocaleLowerCase();
        const rows = Array.from(usersTableBody.querySelectorAll('tr'))
            .filter(row => row.querySelector('.user-role-select'));
        let visibleCount = 0;

        rows.forEach(row => {
            row.hidden = !row.textContent.toLocaleLowerCase().includes(searchTerm);
            if (!row.hidden) visibleCount++;
        });

        let emptyRow = document.getElementById('userSearchEmpty');
        if (searchTerm && rows.length > 0 && visibleCount === 0) {
            if (!emptyRow) {
                emptyRow = document.createElement('tr');
                emptyRow.id = 'userSearchEmpty';
                emptyRow.innerHTML = '<td colspan="6">No accounts match your search.</td>';
                usersTableBody.appendChild(emptyRow);
            }
        } else {
            emptyRow?.remove();
        }

        if (rows.length > 0) {
            usersCount.textContent = searchTerm
                ? `${visibleCount} of ${rows.length} accounts`
                : `${rows.length} accounts`;
        }
    }

    userSearch.addEventListener('input', filterUsers);

    async function loadUsers() {
        // The API checks the admin role; redirect if this session is not allowed.
        try {
            const response = await fetch('/admin/users', { credentials: 'include' });
            const data = await response.json();
            if (response.status === 401 || response.status === 403) {
                window.location.href = 'dashboard.html';
                return;
            }
            if (!response.ok) throw new Error(data.message || 'Could not load users');

            usersCount.textContent = `${data.users.length} accounts`;
            if (data.users.length === 0) {
                usersTableBody.innerHTML = '<tr><td colspan="6">No accounts found.</td></tr>';
                return;
            }

            usersTableBody.innerHTML = data.users.map(user => `
                <tr>
                    <td>${window.escapeHTML(user.full_name)}</td>
                    <td>${window.escapeHTML(user.email)}</td>
                    <td>
                        <select class="user-role-select" data-user-id="${user.user_id}" aria-label="Role for ${window.escapeHTML(user.full_name)}">
                            ${['student', 'librarian', 'admin'].map(role => `<option value="${role}" ${user.role === role ? 'selected' : ''}>${role}</option>`).join('')}
                        </select>
                    </td>
                    <td>${user.two_factor_enabled ? 'Enabled' : 'Disabled'}</td>
                    <td>${user.created_at ? new Date(user.created_at).toLocaleDateString() : '—'}</td>
                    <td><button class="secondary-btn save-role-btn" data-user-id="${user.user_id}">Save role</button></td>
                </tr>
            `).join('');

            usersTableBody.querySelectorAll('.save-role-btn').forEach(button => {
                button.addEventListener('click', () => updateRole(button));
            });
            filterUsers();
        } catch (error) {
            usersCount.textContent = 'Unavailable';
            usersTableBody.innerHTML = `<tr><td colspan="6">${window.escapeHTML(error.message)}</td></tr>`;
        }
    }

    async function updateRole(button) {
        // Save the selected role; the server also revokes the user's old sessions.
        const userId = button.dataset.userId;
        const role = usersTableBody.querySelector(`.user-role-select[data-user-id="${userId}"]`).value;
        button.disabled = true;
        button.textContent = 'Saving...';

        try {
            const response = await fetch(`/admin/users/${userId}/role`, {
                method: 'PUT',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ role })
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || 'Could not update role');
            usersMessage.textContent = data.message;
            usersMessage.style.color = '#176b45';
            await loadUsers();
        } catch (error) {
            usersMessage.textContent = error.message;
            usersMessage.style.color = '#b42318';
            button.disabled = false;
            button.textContent = 'Save role';
        }
    }

    loadUsers();
}
