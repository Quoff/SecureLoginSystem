const securityMessage = document.getElementById('passwordSecurityMessage');
const pepperHash = document.getElementById('pepperHash');
const hashAlgorithm = document.getElementById('hashAlgorithm');
const saltsTableBody = document.getElementById('passwordSaltsTableBody');

function setSecurityMessage(message, isError = false) {
    securityMessage.textContent = message;
    securityMessage.style.color = isError ? '#b42318' : '#53633d';
}

function addCell(row, value) {
    const cell = document.createElement('td');
    cell.textContent = value;
    row.appendChild(cell);
}

async function loadPasswordSecurity() {
    try {
        const response = await fetch('/admin/password-security', {
            credentials: 'include'
        });
        const data = await response.json();

        if (response.status === 401) {
            window.location.href = 'index.html';
            return;
        }

        if (!response.ok) {
            throw new Error(data.message || 'Could not load security information');
        }

        pepperHash.textContent = data.pepper_hash;
        hashAlgorithm.textContent = data.password_hash_algorithm;
        saltsTableBody.replaceChildren();

        for (const user of data.salts) {
            const row = document.createElement('tr');
            addCell(row, user.email);
            addCell(row, user.salt);
            addCell(row, user.salt_password_hash);
            addCell(row, user.pepper_password_hash);
            saltsTableBody.appendChild(row);
        }

        setSecurityMessage('Security information loaded successfully.');
    } catch (error) {
        console.error('LOAD PASSWORD SECURITY ERROR:', error);
        setSecurityMessage(error.message || 'Could not load security information', true);
    }
}

loadPasswordSecurity();
