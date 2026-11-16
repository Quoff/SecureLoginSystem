// Escape user-controlled text before placing it inside generated HTML.
window.escapeHTML = function (value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);
};

// Add consistent browser navigation controls to authenticated pages.
const dashboardHeader = document.querySelector('.dashboard-header');

if (dashboardHeader && !document.querySelector('.page-navigation')) {
    const navigation = document.createElement('nav');
    navigation.className = 'page-navigation';
    navigation.setAttribute('aria-label', 'Page navigation');
    navigation.innerHTML = `
        <button type="button" class="page-nav-btn" data-history-action="back" title="Go back" aria-label="Go back">←</button>
        <a class="page-nav-btn" href="dashboard.html" title="Open dashboard" aria-label="Open dashboard">⌂</a>
        <button type="button" class="page-nav-btn" data-history-action="forward" title="Go forward" aria-label="Go forward">→</button>
    `;

    dashboardHeader.appendChild(navigation);

    navigation.querySelector('[data-history-action="back"]')
        .addEventListener('click', () => window.history.back());
    navigation.querySelector('[data-history-action="forward"]')
        .addEventListener('click', () => window.history.forward());
}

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

// This script is shared by pages, so attach a handler only when its form exists.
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

// Login starts email verification or two-factor authentication; it does not create a session yet.
const loginForm = document.getElementById('loginForm');

const passwordToggle = document.getElementById('passwordToggle');
const passwordInput = document.getElementById('password');

if (passwordToggle && passwordInput) {
    passwordToggle.addEventListener('click', function () {
        const shouldShow = passwordInput.type === 'password';
        passwordInput.type = shouldShow ? 'text' : 'password';
        passwordToggle.textContent = shouldShow ? 'Hide' : 'Show';
        passwordToggle.setAttribute('aria-label', `${shouldShow ? 'Hide' : 'Show'} password`);
    });
}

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

// Submit the short-lived login code to finish signing in.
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

// Load the profile and show a dashboard tailored to the verified session role.
const userName = document.getElementById('userName');

if (userName) {
    const roleSettings = {
        student: {
            title: 'Student Dashboard',
            description: 'Explore the collection, keep track of your loans, and stay ahead of due dates.',
            badge: 'Student',
            navLabel: 'My Borrowing'
        },
        librarian: {
            title: 'Librarian Dashboard',
            description: 'Monitor circulation and keep the library collection organized.',
            badge: 'Librarian',
            navLabel: 'My Borrowing'
        },
        admin: {
            title: 'Administrator Dashboard',
            description: 'Oversee library activity, user access, and system backups.',
            badge: 'Administrator',
            navLabel: 'My Borrowing'
        }
    };

    function renderCirculationChart(role, stats) {
        const total = Math.max(0, Number(stats.active_borrowings) || 0);
        const overdue = Math.min(total, Math.max(0, Number(stats.overdue) || 0));
        const dueSoon = Math.min(total - overdue, Math.max(0, Number(stats.due_soon) || 0));
        const otherActive = Math.max(0, total - overdue - dueSoon);
        const values = { overdue, due: dueSoon, current: otherActive };
        const chart = document.querySelector(`[data-circulation-chart="${role}"]`);
        if (!chart) return;

        Object.entries(values).forEach(([key, value]) => {
            chart.querySelector(`[data-chart-value="${key}"]`).textContent = value;
            chart.querySelector(`[data-chart-segment="${key}"]`).style.width = total
                ? `${(value / total) * 100}%`
                : '0%';
        });

        chart.querySelector('[data-chart-track]').setAttribute(
            'aria-label',
            total
                ? `Active loans: ${overdue} overdue, ${dueSoon} due soon, ${otherActive} other active.`
                : 'There are no active loans.'
        );
        chart.querySelector('[data-chart-empty]').hidden = total !== 0;
    }

    async function loadDashboard() {
        try {
            const response = await fetch('/auth/me', { credentials: 'include' });
            const data = await response.json();

            if (response.status === 401 || response.status === 403 || !data.user || !roleSettings[data.user.role]) {
                window.location.href = 'index.html';
                return;
            }
            if (!response.ok) throw new Error(data.message || 'Could not load your account.');

            const user = data.user;
            const settings = roleSettings[user.role];
            const displayName = user.full_name || 'Library member';

            document.getElementById('userName').textContent = displayName;
            document.getElementById('userRole').textContent = settings.badge;
            document.getElementById('userAvatar').textContent = displayName.charAt(0).toUpperCase();
            document.getElementById('dashboardTitle').textContent = settings.title;
            document.getElementById('welcomeMessage').textContent = `Welcome back, ${displayName}.`;
            document.getElementById('roleTitle').textContent = settings.badge;
            document.getElementById('roleDescription').textContent = settings.description;
            document.getElementById('roleBadge').textContent = settings.badge;
            document.getElementById('roleBadge').classList.add(`${user.role}-role-badge`);
            document.getElementById('breadcrumbRole').textContent = settings.badge;
            document.querySelector(`[data-role-view="${user.role}"]`).hidden = false;

            const sidebar = document.getElementById('dashboardSidebar');
            const sidebarToggle = document.getElementById('sidebarToggle');
            sidebarToggle.addEventListener('click', () => {
                const isOpen = sidebar.classList.toggle('is-open');
                sidebarToggle.setAttribute('aria-expanded', String(isOpen));
                sidebarToggle.setAttribute('aria-label', isOpen ? 'Close navigation' : 'Open navigation');
            });

            if (user.role === 'librarian' || user.role === 'admin') {
                document.getElementById('borrowedLink').classList.add('hidden');
                document.getElementById('circulationLink').classList.remove('hidden');
            }

            if (user.role === 'admin') {
                document.getElementById('adminUsersLink').classList.remove('hidden');
                document.getElementById('adminBackupLink').classList.remove('hidden');
                document.getElementById('adminPasswordSecurityLink').classList.remove('hidden');
            }

            const statsResponse = await fetch('/dashboard/', { credentials: 'include' });
            if (statsResponse.status === 401) {
                window.location.href = 'index.html';
                return;
            }
            if (!statsResponse.ok) {
                document.getElementById('dashboardMessage').textContent = 'Dashboard totals are temporarily unavailable. Please refresh to try again.';
                return;
            }

            const statsData = await statsResponse.json();
            const stats = statsData.stats || {};
            const rolePrefix = user.role;
            document.getElementById(`${rolePrefix}BooksAvailable`).textContent = stats.books_available ?? '-';
            document.getElementById(`${rolePrefix}Borrowed`).textContent = stats.active_borrowings ?? '-';
            document.getElementById(`${rolePrefix}DueSoon`).textContent = stats.due_soon ?? '-';
            document.getElementById(`${rolePrefix}Overdue`).textContent = stats.overdue ?? '-';
            renderCirculationChart(user.role, stats);
            if (user.role === 'admin') {
                document.getElementById('adminUserCount').textContent = stats.registered_accounts ?? '-';
            }
        } catch (error) {
            console.error('Could not load dashboard:', error);
            const message = document.getElementById('dashboardMessage');
            if (message) message.textContent = 'We could not load your dashboard. Check your connection and refresh the page.';
        }
    }

    loadDashboard();
}
// ============================
// LOGOUT
// ============================


// Ask the server to destroy the session before returning to the login page.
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

// Students receive their own records; staff can view the library-wide list.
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

// Verify the registration code and let the user request a replacement if needed.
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

// Update the selected book's borrowing record and refresh the button state.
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
