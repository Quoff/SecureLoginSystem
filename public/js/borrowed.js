// Load the signed-in student's borrowing records when this page opens.
async function loadBorrowedBooks() {
    const container = document.getElementById('borrowedBooksContainer');
    const message = document.getElementById('borrowedMessage');

    try {
        const response = await fetch('/borrowings/my', {
            method: 'GET',
            credentials: 'include'
        });

        const data = await response.json();

        console.log('Borrowing data:', data);

        if (!response.ok) {
            container.innerHTML = `
                <p class="error-message">
                    ${data.message || 'Could not load borrowing records.'}
                </p>
            `;
            return;
        }

        if (!data.borrowings || data.borrowings.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <h3>No borrowed books</h3>
                    <p>You currently have no borrowing records.</p>
                </div>
            `;
            return;
        }

        container.innerHTML = data.borrowings.map(item => {

            const borrowedDate =
                new Date(item.borrowed_at).toLocaleDateString();

            const dueDate =
                new Date(item.due_at).toLocaleDateString();

            const returned =
                item.status === 'returned';

            return `
                <div class="borrowing-item">

                    <div class="borrowing-info">

                        <h3>${item.title}</h3>

                        <p>
                            <strong>Author:</strong>
                            ${item.author}
                        </p>

                        <p>
                            <strong>Borrowed:</strong>
                            ${borrowedDate}
                        </p>

                        <p>
                            <strong>Due:</strong>
                            ${dueDate}
                        </p>

                        <p>
                            <strong>Status:</strong>
                            ${item.status}
                        </p>

                    </div>

                    <div class="borrowing-action">

                        ${
                            returned
                                ? `
                                    <span class="status-badge returned-status">
                                        Returned
                                    </span>
                                  `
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

        container.innerHTML = `
            <p class="error-message">
                Could not connect to the server.
            </p>
        `;
    }
}


function attachReturnButtons() {

    // These buttons are created after the records load, so attach handlers after rendering.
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