const bookGrid = document.getElementById('bookGrid');

// Catalog controls exist only on the books page.
if (bookGrid) {
    const bookSearch = document.getElementById('bookSearch');
    const bookMessage = document.getElementById('bookMessage');
    const bookResultCount = document.getElementById('bookResultCount');
    const categoryFilter = document.getElementById('categoryFilter');
    const bookDetailsPanel = document.getElementById('bookDetailsPanel');
    const bookDetailsTitle = document.getElementById('bookDetailsTitle');
    const bookDetailsContent = document.getElementById('bookDetailsContent');
    const closeBookDetails = document.getElementById('closeBookDetails');
    const bookAdminPanel = document.getElementById('bookAdminPanel');
    const bookForm = document.getElementById('bookForm');
    const bookSubmitBtn = document.getElementById('bookSubmitBtn');
    const cancelBookEdit = document.getElementById('cancelBookEdit');
    let currentRole = 'student';
    let books = [];

    async function requestJSON(url, options = {}) {
        // Send the session cookie and turn API errors into readable messages.
        const response = await fetch(url, {
            credentials: 'include',
            ...options,
            headers: {
                ...(options.body ? { 'Content-Type': 'application/json' } : {}),
                ...options.headers
            }
        });
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.message || 'Request failed');
        }
        return data;
    }

    function renderBooks() {
        // Filter locally so searching does not need another database request.
        const searchText = bookSearch.value.trim().toLocaleLowerCase();
        const selectedCategory = categoryFilter.value;
        const filteredBooks = books.filter(book =>
            (!selectedCategory || String(book.category_id) === selectedCategory) &&
            [book.title, book.author, book.publisher, book.isbn, book.category_name]
                .some(value => String(value || '').toLocaleLowerCase().includes(searchText))
        );

        bookResultCount.textContent = `${filteredBooks.length} ${filteredBooks.length === 1 ? 'title' : 'titles'}`;

        if (filteredBooks.length === 0) {
            bookGrid.innerHTML = '<p class="empty-state">No matching books found.</p>';
            return;
        }

        bookGrid.innerHTML = filteredBooks.map(book => {
            const available = Number(book.available_quantity);
            const escapedTitle = window.escapeHTML(book.title);
            const coverText = window.escapeHTML(book.title.trim().slice(0, 2).toUpperCase());
            const borrowAction = currentRole === 'student'
                ? `<button class="secondary-btn borrow-btn" data-book-id="${book.book_id}" ${available < 1 ? 'disabled' : ''}>${available < 1 ? 'Unavailable' : 'Borrow book'}</button>`
                : '';
            const editAction = currentRole !== 'student'
                ? `<button class="secondary-btn edit-book-btn" data-book-id="${book.book_id}">Edit details</button>`
                : '';

            return `
                <article class="book-card">
                    <div class="book-cover">${coverText}</div>
                    <h3>${escapedTitle}</h3>
                    <p>${window.escapeHTML(book.author)}</p>
                    <p class="book-meta">${window.escapeHTML(book.category_name)}${book.year_published ? ` · ${book.year_published}` : ''}</p>
                    <span class="book-status ${available < 1 ? 'unavailable-status' : ''}">${available} of ${Number(book.quantity)} available</span>
                    ${book.isbn ? `<p class="book-meta">ISBN ${window.escapeHTML(book.isbn)}</p>` : ''}
                    <button class="secondary-btn details-btn" data-book-id="${book.book_id}">View details</button>
                    ${borrowAction}${editAction}
                </article>
            `;
        }).join('');

        bookGrid.querySelectorAll('.borrow-btn').forEach(button => {
            button.addEventListener('click', borrowBook);
        });
        bookGrid.querySelectorAll('.edit-book-btn').forEach(button => {
            button.addEventListener('click', () => editBook(Number(button.dataset.bookId)));
        });
        bookGrid.querySelectorAll('.details-btn').forEach(button => {
            button.addEventListener('click', () => showBookDetails(Number(button.dataset.bookId)));
        });
    }

    async function loadBooks() {
        try {
            const data = await requestJSON('/books');
            books = data.books;
            renderBooks();
        } catch (error) {
            bookGrid.textContent = error.message;
        }
    }

    async function loadCategories() {
        const data = await requestJSON('/books/categories');
        const options = data.categories.map(category =>
            `<option value="${category.category_id}">${window.escapeHTML(category.category_name)}</option>`
        ).join('');
        bookForm.elements.category_id.innerHTML = options;
        categoryFilter.innerHTML = '<option value="">All categories</option>' + options;
    }

    function showBookDetails(bookId) {
        const book = books.find(item => Number(item.book_id) === bookId);
        if (!book) return;

        const available = Number(book.available_quantity);
        bookDetailsTitle.textContent = book.title;
        bookDetailsContent.innerHTML = `
            <div class="detail-cover book-cover">${window.escapeHTML(book.title.trim().slice(0, 2).toUpperCase())}</div>
            <div class="detail-copy">
                <p class="detail-author">${window.escapeHTML(book.author)}</p>
                <p>${window.escapeHTML(book.category_name)}${book.year_published ? ` / ${book.year_published}` : ''}</p>
                <p>${book.publisher ? `Published by ${window.escapeHTML(book.publisher)}` : 'Publisher not provided'}</p>
                ${book.isbn ? `<p>ISBN ${window.escapeHTML(book.isbn)}</p>` : ''}
                <span class="book-status ${available < 1 ? 'unavailable-status' : ''}">${available} of ${Number(book.quantity)} available</span>
            </div>
        `;
        bookDetailsPanel.classList.remove('hidden');
        bookDetailsPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    async function borrowBook() {
        const button = this;
        button.disabled = true;
        button.textContent = 'Processing...';
        bookMessage.textContent = '';

        try {
            const data = await requestJSON('/borrowings', {
                method: 'POST',
                body: JSON.stringify({ book_id: Number(button.dataset.bookId) })
            });
            bookMessage.textContent = data.message;
            bookMessage.style.color = '#176b45';
            await loadBooks();
        } catch (error) {
            bookMessage.textContent = error.message;
            bookMessage.style.color = '#b42318';
            button.disabled = false;
            button.textContent = 'Borrow book';
        }
    }

    function editBook(bookId) {
        // Copy the selected book into the form so staff can update its details.
        const book = books.find(item => Number(item.book_id) === bookId);
        if (!book) return;

        bookForm.elements.book_id.value = book.book_id;
        bookForm.elements.title.value = book.title;
        bookForm.elements.author.value = book.author;
        bookForm.elements.publisher.value = book.publisher || '';
        bookForm.elements.year_published.value = book.year_published || '';
        bookForm.elements.isbn.value = book.isbn || '';
        bookForm.elements.category_id.value = book.category_id;
        bookForm.elements.quantity.value = book.quantity;
        bookSubmitBtn.textContent = 'Save changes';
        cancelBookEdit.classList.remove('hidden');
        bookForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function resetBookForm() {
        bookForm.reset();
        bookForm.elements.book_id.value = '';
        bookSubmitBtn.textContent = 'Add book';
        cancelBookEdit.classList.add('hidden');
    }

    bookSearch.addEventListener('input', renderBooks);
    categoryFilter.addEventListener('change', renderBooks);
    closeBookDetails.addEventListener('click', () => bookDetailsPanel.classList.add('hidden'));

    bookForm.addEventListener('submit', async event => {
        // A hidden book ID means edit; an empty ID means create a new book.
        event.preventDefault();
        const values = Object.fromEntries(new FormData(bookForm).entries());
        const bookId = values.book_id;
        delete values.book_id;
        values.category_id = Number(values.category_id);
        values.quantity = Number(values.quantity);
        values.year_published = values.year_published ? Number(values.year_published) : null;
        bookSubmitBtn.disabled = true;

        try {
            const data = await requestJSON(bookId ? `/books/${bookId}` : '/books', {
                method: bookId ? 'PUT' : 'POST',
                body: JSON.stringify(values)
            });
            bookMessage.textContent = data.message;
            bookMessage.style.color = '#176b45';
            resetBookForm();
            await loadBooks();
        } catch (error) {
            bookMessage.textContent = error.message;
            bookMessage.style.color = '#b42318';
        } finally {
            bookSubmitBtn.disabled = false;
        }
    });

    cancelBookEdit.addEventListener('click', resetBookForm);

    async function initializeCatalog() {
        // Read the server session to decide which catalog actions this user may see.
        let session;
        try {
            session = await requestJSON('/auth/me');
        } catch (error) {
            window.location.href = 'index.html';
            return;
        }

        currentRole = session.user.role;
        if (currentRole === 'admin') {
            document.getElementById('adminUsersLink').classList.remove('hidden');
        }
        try {
            await loadCategories();
        } catch (error) {
            bookMessage.textContent = error.message;
            bookMessage.style.color = '#a64e3e';
        }

        if (currentRole !== 'student') {
            bookAdminPanel.classList.remove('hidden');
            bookSubmitBtn.disabled = true;
            bookSubmitBtn.disabled = false;
        }

        await loadBooks();
    }

    initializeCatalog();
}
