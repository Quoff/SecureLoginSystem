window.escapeHTML = function (value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);
};

// ============================
// REGISTER PAGE
// ============================
// ============================
// REGISTER PAGE
// ============================
// ============================
// REGISTER PAGE
// ============================
const registerForm =
    document.getElementById('registerForm');

if (registerForm) {

    registerForm.addEventListener(
        'submit',
        async function (event) {

            event.preventDefault();

            const message =
                document.getElementById(
                    'registerMessage'
                );

            const full_name =
                document.getElementById(
                    'fullName'
                ).value.trim();

            const email =
                document.getElementById(
                    'registerEmail'
                ).value.trim();

            const password =
                document.getElementById(
                    'registerPassword'
                ).value;

            message.textContent =
                'Creating account...';

            try {

                const response =
                    await fetch(
                        '/auth/register',
                        {
                            method: 'POST',

                            headers: {
                                'Content-Type':
                                    'application/json'
                            },

                            credentials: 'include',

                            body: JSON.stringify({
                                full_name,
                                email,
                                password
                            })
                        }
                    );

                const data =
                    await response.json();

                if (!response.ok) {

                    message.textContent =
                        data.message ||
                        'Registration failed';

                    message.style.color =
                        '#b42318';

                    return;
                }

                // Save user ID temporarily
                sessionStorage.setItem(
                    'verification_user_id',
                    data.user_id
                );

                if (data.debug_code) {
                    sessionStorage.setItem('debug_code', data.debug_code);
                    message.textContent =
                        'Development mode: use code ' + data.debug_code + ' on the verification page.';
                } else {
                    message.textContent =
                        'Verification code sent to your email.';
                }

                message.style.color =
                    '#53633d';

                setTimeout(() => {

                    window.location.href =
                        'verify-email.html';

                }, 700);

            } catch (error) {

                console.error(error);

                message.textContent =
                    'Could not connect to the server.';

                message.style.color =
                    '#b42318';
            }
        }
    );
}
// ============================
// LOGIN PAGE
// ============================

const loginForm = document.getElementById('loginForm');

if (loginForm) {
    loginForm.addEventListener('submit', async function (event) {
        event.preventDefault();

        const message = document.getElementById('loginMessage');

        const email = document.getElementById('email').value.trim();
        const password = document.getElementById('password').value;

        message.textContent = 'Signing in...';

        try {
            const response = await fetch('/auth/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                credentials: 'include',
                body: JSON.stringify({
                    email,
                    password
                })
            });

            const data = await response.json();

            if (!response.ok) {
                message.textContent = data.message || 'Login failed';
                message.style.color = '#b42318';
                return;
            }

            // Save only the user ID temporarily.
            // Never save the password here.
           sessionStorage.setItem(
    'user_id',
    data.user_id
);

if (data.debug_code) {
    sessionStorage.setItem('debug_code', data.debug_code);
}

if (data.verification_required) {

    // Registration email verification
    sessionStorage.setItem(
        'verification_user_id',
        data.user_id
    );

    if (data.debug_code) {
        message.textContent =
            'Development mode: use code ' + data.debug_code + ' on the verification page.';
    } else {
        message.textContent =
            'A verification code has been sent to your email.';
    }

    message.style.color =
        '#53633d';

    setTimeout(() => {
        window.location.href = 'verify-email.html';
    }, 700);

} else {

    // Login 2FA
    if (data.debug_code) {
        message.textContent =
            'Development mode: use code ' + data.debug_code + ' to complete login.';
    } else {
        message.textContent =
            'A verification code has been sent to your email.';
    }

    message.style.color =
        '#53633d';

    setTimeout(() => {
        window.location.href = 'otp.html';
    }, 700);
}
        } catch (error) {
            console.error(error);

            message.textContent = 'Could not connect to the server.';
            message.style.color = '#b42318';
        }
    });
}


// ============================
// OTP PAGE
// ============================

const otpForm = document.getElementById('otpForm');

if (otpForm) {

    const debugCode = sessionStorage.getItem('debug_code');
    const otpMessage = document.getElementById('otpMessage');

    if (debugCode && otpMessage) {
        otpMessage.textContent = 'Development mode code: ' + debugCode;
        otpMessage.style.color = '#53633d';
    }

    let seconds = 60;

    const timer = document.getElementById('timer');

    const countdown = setInterval(() => {
        seconds--;

        timer.textContent = seconds;

        if (seconds <= 0) {
            clearInterval(countdown);
            timer.textContent = 'Expired';
        }
    }, 1000);


    otpForm.addEventListener('submit', async function (event) {
        event.preventDefault();

        const message = document.getElementById('otpMessage');
        const code = document.getElementById('otp').value.trim();
        const user_id = sessionStorage.getItem('user_id');

        if (!user_id) {
            message.textContent = 'Login session not found. Please log in again.';
            message.style.color = '#b42318';
            return;
        }

        if (!/^\d{6}$/.test(code)) {
            message.textContent = 'Enter the 6-digit verification code.';
            message.style.color = '#b42318';
            return;
        }

        message.textContent = 'Verifying code...';

        try {
            const response = await fetch('/auth/verify-otp', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                credentials: 'include',
                body: JSON.stringify({
                    user_id: Number(user_id),
                    code
                })
            });

            const data = await response.json();

            if (!response.ok) {
                message.textContent = data.message || 'OTP verification failed';
                message.style.color = '#b42318';
                return;
            }

            message.textContent = 'Verification successful.';
            message.style.color = '#53633d';

            setTimeout(() => {
                window.location.href = 'dashboard.html';
            }, 700);

        } catch (error) {
            console.error(error);

            message.textContent = 'Could not connect to the server.';
            message.style.color = '#b42318';
        }
    });
}

// ============================
// DASHBOARD
// ============================

const userName = document.getElementById('userName');

if (userName) {

    async function loadDashboard() {

        try {

            const response = await fetch('/auth/me', {
                method: 'GET',
                credentials: 'include'
            });

            const data = await response.json();

            if (!response.ok) {
                window.location.href = 'index.html';
                return;
            }

            const user = data.user;

            // Display user information
            document.getElementById('userName').textContent =
                user.full_name;

            document.getElementById('userRole').textContent =
                user.role;

            document.getElementById('roleTitle').textContent =
                user.role.charAt(0).toUpperCase() + user.role.slice(1);

            document.getElementById('welcomeMessage').textContent =
                `Welcome back, ${user.full_name}.`;

            // Create avatar using first letter
            document.getElementById('userAvatar').textContent =
                user.full_name.charAt(0).toUpperCase();

            const statsResponse = await fetch('/dashboard/', {
                credentials: 'include'
            });
            if (statsResponse.ok) {
                const statsData = await statsResponse.json();
                document.getElementById('booksAvailableCount').textContent =
                    statsData.stats.books_available;
                document.getElementById('borrowedBooksCount').textContent =
                    statsData.stats.active_borrowings;
                document.getElementById('dueSoonCount').textContent =
                    statsData.stats.due_soon;
            }

            // Role description
            const roleDescription =
                document.getElementById('roleDescription');

            if (user.role === 'student') {

                roleDescription.textContent =
                    'You can browse books and manage your borrowing records.';

            } else if (user.role === 'librarian') {

                roleDescription.textContent =
                    'You can manage books and library borrowing activities.';

            } else if (user.role === 'admin') {

                roleDescription.textContent =
                    'You can manage users, roles, and system administration.';

            }

            // Admin-only controls
           if (user.role === 'admin') {

    const adminUsersLink =
        document.getElementById('adminUsersLink');

    const manageUsersAction =
        document.getElementById('manageUsersAction');

    const backupAction =
        document.getElementById('backupAction');

    adminUsersLink.classList.remove('hidden');
    manageUsersAction.classList.remove('hidden');
    backupAction.classList.remove('hidden');

    adminUsersLink.href = 'admin-users.html';
    manageUsersAction.href = 'admin-users.html';
    backupAction.href = 'admin-backup.html';
}

        } catch (error) {

            console.error(error);

            window.location.href = 'index.html';
        }
    }

    loadDashboard();
}
// ============================
// LOGOUT
// ============================


const logoutBtn = document.getElementById('logoutBtn');

if (logoutBtn) {
    logoutBtn.addEventListener('click', async function () {
        logoutBtn.disabled = true;
        logoutBtn.textContent = 'Logging out...';
 
        try {
            const response = await fetch('/auth/logout', {
                method: 'POST',
                credentials: 'include'
            });

            if (!response.ok) {
                throw new Error('Logout failed');
            }

            sessionStorage.clear();
            window.location.href = 'index.html';

        } catch (error) {
            console.error('LOGOUT ERROR:', error);

            logoutBtn.disabled = false;
            logoutBtn.textContent = 'Logout';

            alert('Could not log out. Please try again.');
        }
    });
}

// ============================
// LOAD BORROWED BOOKS
// ============================

const borrowedBooksContainer =
    document.getElementById('borrowedBooksContainer');

if (borrowedBooksContainer) {

    async function loadBorrowedBooks() {

        try {

            const sessionResponse = await fetch('/auth/me', {
                credentials: 'include'
            });
            const sessionData = await sessionResponse.json();
            if (!sessionResponse.ok) {
                window.location.href = 'index.html';
                return;
            }
            const isStaff = sessionData.user.role !== 'student';
            document.getElementById('borrowedSubtitle').textContent = isStaff
                ? 'Review and manage library borrowing records.'
                : 'View and return your borrowed books.';
            const response = await fetch(isStaff ? '/borrowings/all' : '/borrowings/my', {
                method: 'GET',
                credentials: 'include'
            });

            const data = await response.json();

            if (!response.ok) {
                borrowedBooksContainer.innerHTML =
                    `<p>${data.message || 'Could not load borrowings.'}</p>`;
                return;
            }

            if (data.borrowings.length === 0) {
                borrowedBooksContainer.innerHTML =
                    '<p>You have no borrowing records.</p>';
                return;
            }

            borrowedBooksContainer.innerHTML = data.borrowings.map(item => {

                const borrowedDate =
                    new Date(item.borrowed_at).toLocaleDateString();

                const dueDate =
                    new Date(item.due_at).toLocaleDateString();

                const isReturned =
                    item.status === 'returned';

                return `
                    <div class="borrowing-item">

                        <div>
                            <h3>${window.escapeHTML(item.title)}</h3>

                            <p>
                                Author: ${window.escapeHTML(item.author)}
                            </p>

                            ${isStaff ? `<p>Borrower: ${window.escapeHTML(item.full_name)} (${window.escapeHTML(item.email)})</p>` : ''}

                            <p>
                                Borrowed: ${borrowedDate}
                            </p>

                            <p>
                                Due: ${dueDate}
                            </p>

                            <strong>
                                Status: ${window.escapeHTML(item.status)}
                            </strong>
                        </div>

                        <div>

                            ${
                                isReturned
                                ? '<span class="status-badge returned-status">Returned</span>'
                                : `
                                    <button
                                        class="secondary-btn return-btn"
                                        data-borrowing-id="${item.borrowing_id}"
                                    >
                                        Return Book
                                    </button>
                                  `
                            }

                        </div>

                    </div>
                `;

            }).join('');

            attachReturnButtons();

        } catch (error) {

            console.error('LOAD BORROWINGS ERROR:', error);

            borrowedBooksContainer.innerHTML =
                '<p>Could not connect to the server.</p>';
        }
    }


    function attachReturnButtons() {

        const buttons =
            document.querySelectorAll('.return-btn');

        buttons.forEach(button => {

            button.addEventListener('click', async function () {

                const borrowingId =
                    this.dataset.borrowingId;

                const message =
                    document.getElementById('borrowedMessage');

                this.disabled = true;
                this.textContent = 'Returning...';

                try {

                    const response = await fetch(
                        `/borrowings/${borrowingId}/return`,
                        {
                            method: 'PUT',
                            credentials: 'include'
                        }
                    );

                    const data = await response.json();

                    if (!response.ok) {

                        message.textContent =
                            data.message || 'Could not return book';

                        message.style.color = '#b42318';

                        this.disabled = false;
                        this.textContent = 'Return Book';

                        return;
                    }

                    message.textContent =
                        data.message;

                    message.style.color = '#53633d';

                    loadBorrowedBooks();

                } catch (error) {

                    console.error('RETURN ERROR:', error);

                    message.textContent =
                        'Could not connect to the server.';

                    message.style.color = '#b42318';

                    this.disabled = false;
                    this.textContent = 'Return Book';
                }
            });
        });
    }

    loadBorrowedBooks();
}


// ============================
// EMAIL VERIFICATION
// ============================

const emailVerificationForm =
    document.getElementById(
        'emailVerificationForm'
    );

if (emailVerificationForm) {

    let seconds = 600;

    const timer =
        document.getElementById(
            'emailVerificationTimer'
        );

    const message =
        document.getElementById(
            'emailVerificationMessage'
        );

    const debugCode =
        sessionStorage.getItem(
            'debug_code'
        );

    if (debugCode) {
        message.textContent =
            'Development mode code: ' + debugCode;
        message.style.color =
            '#53633d';
    }

    const userId =
        sessionStorage.getItem(
            'verification_user_id'
        );

    const countdown =
        setInterval(() => {

            seconds--;

            timer.textContent =
                seconds;

            if (seconds <= 0) {

                clearInterval(countdown);

                timer.textContent =
                    'Expired';
            }

        }, 1000);


    emailVerificationForm.addEventListener(
        'submit',
        async function (event) {

            event.preventDefault();

            const code =
                document.getElementById(
                    'emailVerificationCode'
                ).value.trim();

            if (!userId) {

                message.textContent =
                    'Registration session not found. Please register again.';

                message.style.color =
                    '#b42318';

                return;
            }

            if (!/^\d{6}$/.test(code)) {

                message.textContent =
                    'Enter the 6-digit verification code.';

                message.style.color =
                    '#b42318';

                return;
            }

            message.textContent =
                'Verifying email...';

            try {

                const response =
                    await fetch(
                        '/auth/verify-email',
                        {
                            method: 'POST',

                            headers: {
                                'Content-Type':
                                    'application/json'
                            },

                            credentials: 'include',

                            body: JSON.stringify({
                                user_id:
                                    Number(userId),

                                code
                            })
                        }
                    );

                const data =
                    await response.json();

                if (!response.ok) {

                    message.textContent =
                        data.message ||
                        'Email verification failed';

                    message.style.color =
                        '#b42318';

                    return;
                }

                message.textContent =
                    'Email verified successfully!';

                message.style.color =
                    '#53633d';

                sessionStorage.removeItem(
                    'verification_user_id'
                );

                setTimeout(() => {

                    window.location.href =
                        'index.html';

                }, 1000);

            } catch (error) {

                console.error(error);

                message.textContent =
                    'Could not connect to the server.';

                message.style.color =
                    '#b42318';
            }
        }
    );


    // Resend code
    const resendButton =
        document.getElementById(
            'resendVerificationBtn'
        );

    if (resendButton) {

        resendButton.addEventListener(
            'click',
            async function () {

                const email =
                    prompt(
                        'Enter the email address you registered with:'
                    );

                if (!email) {
                    return;
                }

                try {

                    resendButton.disabled =
                        true;

                    const response =
                        await fetch(
                            '/auth/resend-email-verification',
                            {
                                method: 'POST',

                                headers: {
                                    'Content-Type':
                                        'application/json'
                                },

                                body: JSON.stringify({
                                    email:
                                        email.trim()
                                })
                            }
                        );

                    const data =
                        await response.json();

                    message.textContent =
                        data.message;

                    message.style.color =
                        '#53633d';

                } catch (error) {

                    console.error(error);

                    message.textContent =
                        'Could not resend verification code.';

                    message.style.color =
                        '#b42318';

                } finally {

                    resendButton.disabled =
                        false;
                }
            }
        );
    }
}



/* ==============================
   BORROW BOOK BUTTONS
============================== */

const borrowButtons = document.querySelectorAll('.borrow-btn');

borrowButtons.forEach(button => {
    button.addEventListener('click', async function () {
        const bookId = this.dataset.bookId;
        const message = document.getElementById('bookMessage');

        // Prevent repeated clicks while the request is processing.
        this.disabled = true;
        this.textContent = 'Processing...';

        if (message) {
            message.textContent = '';
        }

        try {
            const response = await fetch('/borrowings', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                credentials: 'include',
                body: JSON.stringify({
                    book_id: Number(bookId)
                })
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message || 'Could not borrow book.');
            }

            if (message) {
                message.textContent = data.message;
                message.style.color = 'green';
            }

            this.textContent = 'Borrowed';

        } catch (error) {
            console.error('BORROW BOOK ERROR:', error);

            if (message) {
                message.textContent = error.message;
                message.style.color = '#b42318';
            }

            this.textContent = 'Borrow Book';
            this.disabled = false;
        }
    });
});
