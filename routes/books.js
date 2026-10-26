const express = require('express');
const pool = require('../config/database');
const { requireRole } = require('../middleware/authMiddleware');
const { safeLogError } = require('../utils/safeLog');

const router = express.Router();
const libraryRoles = ['student', 'librarian', 'admin'];
const staffRoles = ['librarian', 'admin'];

// Identify broken database connections so the pool can discard them instead of reusing them.
function isConnectionFailure(error) {
    const connectionCodes = ['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE'];

    return Boolean(error && (
        (typeof error.code === 'string' &&
            (error.code.startsWith('08') || connectionCodes.includes(error.code))) ||
        /connection terminated|socket hang up/i.test(error.message || '')
    ));
}

// Validate and normalize form values before they are used in database queries.
function validateBook(data) {
    const title = typeof data.title === 'string' ? data.title.trim() : '';
    const author = typeof data.author === 'string' ? data.author.trim() : '';
    const categoryId = Number(data.category_id);
    const quantity = Number(data.quantity);
    const yearPublished = data.year_published === '' || data.year_published == null
        ? null
        : Number(data.year_published);

    if (!title || !author) {
        return { error: 'Title and author are required' };
    }

    if (!Number.isInteger(categoryId) || categoryId < 1) {
        return { error: 'Select a valid category' };
    }

    if (!Number.isInteger(quantity) || quantity < 0) {
        return { error: 'Quantity must be a whole number of zero or more' };
    }

    if (yearPublished !== null && (!Number.isInteger(yearPublished) || yearPublished < 0)) {
        return { error: 'Publication year must be a valid whole number' };
    }

    return {
        book: {
            title,
            author,
            publisher: typeof data.publisher === 'string' ? data.publisher.trim() || null : null,
            yearPublished,
            isbn: typeof data.isbn === 'string' ? data.isbn.trim() || null : null,
            categoryId,
            quantity
        }
    };
}

router.get('/', requireRole(...libraryRoles), async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT b.book_id, b.title, b.author, b.publisher, b.year_published,
                    b.isbn, b.category_id, c.category_name, b.quantity,
                    b.available_quantity
             FROM books b
             JOIN categories c ON c.category_id = b.category_id
             ORDER BY b.title`
        );

        res.json({ books: result.rows });
    } catch (error) {
        safeLogError('GET BOOKS ERROR', error);
        res.status(500).json({ message: 'Could not retrieve books' });
    }
});

router.get('/categories', requireRole(...libraryRoles), async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT category_id, category_name FROM categories ORDER BY category_name'
        );

        res.json({ categories: result.rows });
    } catch (error) {
        safeLogError('GET BOOK CATEGORIES ERROR', error);
        res.status(500).json({ message: 'Could not retrieve book categories' });
    }
});

router.post('/', requireRole(...staffRoles), async (req, res) => {
    const validation = validateBook(req.body);
    if (validation.error) {
        return res.status(400).json({ message: validation.error });
    }

    const book = validation.book;

    try {
        const result = await pool.query(
            `INSERT INTO books
                (title, author, publisher, year_published, isbn, category_id, quantity, available_quantity)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
             RETURNING book_id, title, author, publisher, year_published, isbn,
                       category_id, quantity, available_quantity`,
            [book.title, book.author, book.publisher, book.yearPublished, book.isbn,
                book.categoryId, book.quantity]
        );

        res.status(201).json({ message: 'Book added to the catalog', book: result.rows[0] });
    } catch (error) {
        if (error.code === '23505') {
            return res.status(409).json({ message: 'A book with this ISBN already exists' });
        }
        if (error.code === '23503') {
            return res.status(400).json({ message: 'Select a valid category' });
        }

        safeLogError('ADD BOOK ERROR', error);
        res.status(500).json({ message: 'Could not add book' });
    }
});

router.put('/:book_id', requireRole(...staffRoles), async (req, res) => {
    const bookId = Number(req.params.book_id);
    if (!Number.isInteger(bookId) || bookId < 1) {
        return res.status(400).json({ message: 'Invalid book ID' });
    }

    const validation = validateBook(req.body);
    if (validation.error) {
        return res.status(400).json({ message: validation.error });
    }

    const book = validation.book;
    const client = await pool.connect();
    let discardClient = false;

    try {
        // Lock this book while checking its loans and updating its copy counts.
        await client.query('BEGIN');
        const currentResult = await client.query(
            'SELECT book_id FROM books WHERE book_id = $1 FOR UPDATE',
            [bookId]
        );

        if (currentResult.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ message: 'Book not found' });
        }

        const borrowedResult = await client.query(
            "SELECT COUNT(*)::int AS borrowed_count FROM borrowings WHERE book_id = $1 AND status = 'borrowed'",
            [bookId]
        );
        const borrowedCount = borrowedResult.rows[0].borrowed_count;

        if (book.quantity < borrowedCount) {
            await client.query('ROLLBACK');
            return res.status(400).json({
                message: `Quantity cannot be less than ${borrowedCount} currently borrowed copies`
            });
        }

        const result = await client.query(
            `UPDATE books
             SET title = $1, author = $2, publisher = $3, year_published = $4,
                 isbn = $5, category_id = $6, quantity = $7, available_quantity = $7 - $8
             WHERE book_id = $9
             RETURNING book_id, title, author, publisher, year_published, isbn,
                       category_id, quantity, available_quantity`,
            [book.title, book.author, book.publisher, book.yearPublished, book.isbn,
                book.categoryId, book.quantity, borrowedCount, bookId]
        );

        await client.query('COMMIT');
        res.json({ message: 'Book details updated', book: result.rows[0] });
    } catch (error) {
        discardClient = isConnectionFailure(error);

        if (!discardClient) {
            try {
                await client.query('ROLLBACK');
            } catch (rollbackError) {
                safeLogError('BOOK UPDATE ROLLBACK ERROR', rollbackError);
                discardClient = true;
            }
        }

        if (error.code === '23505') {
            return res.status(409).json({ message: 'A book with this ISBN already exists' });
        }
        if (error.code === '23503') {
            return res.status(400).json({ message: 'Select a valid category' });
        }

        safeLogError('UPDATE BOOK ERROR', error);
        res.status(500).json({ message: 'Could not update book' });
    } finally {
        // Discard the connection when a network error left its state uncertain.
        client.release(discardClient ? new Error('Discarding unusable PostgreSQL connection') : undefined);
    }
});

module.exports = router;
