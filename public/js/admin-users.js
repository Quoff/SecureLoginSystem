const usersTableBody = document.getElementById('usersTableBody');

if (usersTableBody) {
    const usersMessage = document.getElementById('usersMessage');
    const usersCount = document.getElementById('usersCount');

    async function loadUsers() {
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
        } catch (error) {
            usersTableBody.innerHTML = `<tr><td colspan="6">${window.escapeHTML(error.message)}</td></tr>`;
        }
    }

    async function updateRole(button) {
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