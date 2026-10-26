const express = require('express');
const pool = require('../config/database');
const { requireRole } = require('../middleware/authMiddleware');
const { safeLogError } = require('../utils/safeLog');

const router = express.Router();

// Do not return a broken PostgreSQL connection to the shared pool.
function isConnectionFailure(error) {
    const connectionCodes = ['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE'];

    return Boolean(error && (
        (typeof error.code === 'string' &&
            (error.code.startsWith('08') || connectionCodes.includes(error.code))) ||
        /connection terminated|socket hang up/i.test(error.message || '')
    ));
}


// ==============================
// BORROW A BOOK
// ==============================
router.post('/', requireRole('student'), async (req, res) => {
    let client;
    let discardClient = false;

    try {
        client = await pool.connect();
        const { book_id } = req.body;
        const user_id = req.session.user_id;

        if (!book_id) {
            return res.status(400).json({
                message: 'Book ID is required'
            });
        }

        // Keep the availability check, borrowing row, and stock update in one transaction.
        await client.query('BEGIN');

        // Lock the book row while we check and update it
        const bookResult = await client.query(
            `SELECT book_id, title, available_quantity
             FROM books
             WHERE book_id = $1
             FOR UPDATE`,
            [book_id]
        );

        if (bookResult.rows.length === 0) {
            await client.query('ROLLBACK');

            return res.status(404).json({
                message: 'Book not found'
            });
        }

        const book = bookResult.rows[0];

        // Check whether a copy is available
        if (book.available_quantity <= 0) {
            await client.query('ROLLBACK');

            return res.status(400).json({
                message: 'No copy of this book is currently available'
            });
        }

        // Prevent the same student from borrowing the same book twice
        const existingBorrowing = await client.query(
            `SELECT borrowing_id
             FROM borrowings
             WHERE user_id = $1
             AND book_id = $2
             AND status = 'borrowed'`,
            [user_id, book_id]
        );

        if (existingBorrowing.rows.length > 0) {
            await client.query('ROLLBACK');

            return res.status(400).json({
                message: 'You already have this book'
            });
        }

        // Create borrowing record
        const borrowingResult = await client.query(
            `INSERT INTO borrowings
             (user_id, book_id, due_at)
             VALUES ($1, $2, CURRENT_TIMESTAMP + INTERVAL '7 days')
             RETURNING borrowing_id, user_id, book_id,
                       borrowed_at, due_at, status`,
            [user_id, book_id]
        );

        // Reduce available copies
        await client.query(
            `UPDATE books
             SET available_quantity = available_quantity - 1
             WHERE book_id = $1`,
            [book_id]
        );

        await client.query('COMMIT');

        res.status(201).json({
            message: 'Book borrowed successfully',
            borrowing: borrowingResult.rows[0]
        });

    } catch (error) {

        discardClient = isConnectionFailure(error);

        if (client && !discardClient) {
            try {
                await client.query('ROLLBACK');
            } catch (rollbackError) {
                safeLogError('BORROW ROLLBACK ERROR', rollbackError);
                discardClient = true;
            }
        }

        safeLogError('BORROW BOOK ERROR', error);

        res.status(500).json({
            message: 'Could not borrow book'
        });

    } finally {
        client?.release(discardClient ? new Error('Discarding unusable PostgreSQL connection') : undefined);
    }
});

// ==============================
// RETURN A BOOK
// ==============================
router.put('/:borrowing_id/return', requireRole('student', 'librarian', 'admin'), async (req, res) => {
    let client;
    let discardClient = false;

    try {
        client = await pool.connect();
        const borrowingId = Number(req.params.borrowing_id);
        const userId = req.session.user_id;
        const userRole = req.session.role;

        if (!Number.isInteger(borrowingId)) {
            return res.status(400).json({
                message: 'Invalid borrowing ID'
            });
        }

        // Return the book and increase its available count as one all-or-nothing change.
        await client.query('BEGIN');

        // Find the borrowing
        const borrowingResult = await client.query(
            `SELECT
                b.borrowing_id,
                b.user_id,
                b.book_id,
                b.status,
                b.returned_at,
                bk.title
             FROM borrowings b
             JOIN books bk
                ON b.book_id = bk.book_id
             WHERE b.borrowing_id = $1
             FOR UPDATE`,
            [borrowingId]
        );

        if (borrowingResult.rows.length === 0) {
            await client.query('ROLLBACK');

            return res.status(404).json({
                message: 'Borrowing record not found'
            });
        }

        const borrowing = borrowingResult.rows[0];

        // Cannot return an already returned book
        if (borrowing.status === 'returned') {
            await client.query('ROLLBACK');

            return res.status(400).json({
                message: 'This book has already been returned'
            });
        }

        // Students can return only their own books.
        // Library staff can return books for users.
        if (
            userRole === 'student' &&
            borrowing.user_id !== userId
        ) {
            await client.query('ROLLBACK');

            return res.status(403).json({
                message: 'You can only return your own books'
            });
        }

        // Mark borrowing as returned
        await client.query(
            `UPDATE borrowings
             SET returned_at = CURRENT_TIMESTAMP,
                 status = 'returned'
             WHERE borrowing_id = $1`,
            [borrowingId]
        );

        // Increase available copies
        await client.query(
            `UPDATE books
             SET available_quantity = available_quantity + 1
             WHERE book_id = $1`,
            [borrowing.book_id]
        );

        await client.query('COMMIT');

        res.json({
            message: 'Book returned successfully',
            borrowing_id: borrowingId,
            book: borrowing.title
        });

    } catch (error) {

        discardClient = isConnectionFailure(error);

        if (client && !discardClient) {
            try {
                await client.query('ROLLBACK');
            } catch (rollbackError) {
                safeLogError('RETURN ROLLBACK ERROR', rollbackError);
                discardClient = true;
            }
        }

        safeLogError('RETURN BOOK ERROR', error);

        res.status(500).json({
            message: 'Could not return book'
        });

    } finally {
        client?.release(discardClient ? new Error('Discarding unusable PostgreSQL connection') : undefined);
    }
});


router.get('/all', requireRole('librarian', 'admin'), async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT b.borrowing_id, b.book_id, b.user_id, u.full_name, u.email,
                    bk.title, bk.author, b.borrowed_at, b.due_at, b.returned_at, b.status
             FROM borrowings b
             JOIN users u ON u.user_id = b.user_id
             JOIN books bk ON bk.book_id = b.book_id
             ORDER BY CASE WHEN b.status = 'borrowed' THEN 0 ELSE 1 END,
                      b.due_at ASC, b.borrowed_at DESC`
        );

        res.json({ borrowings: result.rows });
    } catch (error) {
        safeLogError('GET ALL BORROWINGS ERROR', error);
        res.status(500).json({ message: 'Could not retrieve library borrowing records' });
    }
});

// ==============================
// GET CURRENT USER BORROWINGS
// ==============================
router.get('/my', requireRole('student', 'librarian'), async (req, res) => {
    try {
        const userId = req.session.user_id;

        const result = await pool.query(
            `SELECT
                b.borrowing_id,
                b.book_id,
                bk.title,
                bk.author,
                b.borrowed_at,
                b.due_at,
                b.returned_at,
                b.status
             FROM borrowings b
             JOIN books bk
                ON b.book_id = bk.book_id
             WHERE b.user_id = $1
             ORDER BY b.borrowed_at DESC`,
            [userId]
        );

        res.json({
            borrowings: result.rows
        });

    } catch (error) {
        safeLogError('GET BORROWINGS ERROR', error);

        res.status(500).json({
            message: 'Could not retrieve borrowing records'
        });
    }
});
module.exports = router;
