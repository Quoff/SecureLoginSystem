# Secure Login System

A secure authentication system built with Node.js and Express for managing user registration, email verification, two-factor authentication (2FA), session-based access control, and role-aware authorization.

This project is designed for a modern web application backend and supports PostgreSQL-backed session storage with secure password handling and email OTP flows.

## Features

- User registration with email validation
- Email verification workflow using one-time codes
- Login with password + OTP verification
- Password hashing using Argon2id-style dual-hash strategy
- Server-side session management with PostgreSQL
- Role-based access controls for admin/user flows
- Password change flow with current-password verification
- Built for secure deployment with required runtime config validation
- Docker support for containerized deployment
- Jest-based automated tests

## Tech Stack

- Node.js
- Express.js
- PostgreSQL
- Supabase-ready database configuration
- Argon2 password hashing
- Nodemailer for email delivery
- Express session with PostgreSQL session store
- Docker

## Project Structure

```text
.
├── config/
│   ├── database.js
│   ├── runtime.js
│   └── runtime.test.js
├── middleware/
├── migrations/
├── mobile/
├── public/
├── routes/
│   ├── admin.js
│   ├── auth.js
│   ├── backup.js
│   ├── books.js
│   ├── borrowings.js
│   ├── dashboard.js
│   └── ...
├── utils/
├── .dockerignore
├── .gitattributes
├── .gitignore
├── Dockerfile
├── GEMINI.md
├── backup_database.bat
├── check-password-config.js
├── check-session-table.js
├── jest.config.js
├── package.json
├── render.yaml
├── server.js
├── test-mail.js
├── test-password.js
├── test-supabase.js
└── README.md
```

## Authentication Flow

The authentication system follows a layered security model:

1. User registers with full name, email, and password.
2. The password is hashed using secure server-side hashing methods.
3. A verification email is sent containing a time-limited code.
4. Email must be verified before full access is granted.
5. Verified users log in with username/password and must complete a second-factor OTP flow.
6. Sessions are stored server-side in PostgreSQL to reduce browser-side exposure.
7. Protected routes check session state and user role before granting access.

## Security Highlights

- Environment variables are required at runtime for critical secrets.
- Session cookies are configured with secure defaults.
- Password checks include validation for length and format.
- OTP codes are short-lived and single-use.
- Session regeneration occurs after successful login.
- Email verification and 2FA are enforced before authenticated access.

## Prerequisites

Before running the project, make sure you have:

- Node.js 18+
- PostgreSQL database
- SMTP-capable email service or local test mail setup
- A `.env` file with required runtime values

## Environment Variables

Create a `.env` file in the project root with the following values:

```env
NODE_ENV=development
SESSION_SECRET=your_secure_session_secret
PASSWORD_PEPPER=your_long_random_pepper
DATABASE_URL=postgresql://user:password@host:5432/database
# Or use direct DB config values:
# DB_HOST=localhost
# DB_PORT=5432
# DB_NAME=secure_login
# DB_USER=postgres
# DB_PASSWORD=your_db_password
FRONTEND_ORIGINS=http://localhost:8081
EMAIL_HOST=smtp.example.com
EMAIL_PORT=587
EMAIL_USER=your-email@example.com
EMAIL_PASS=your-email-password
EMAIL_FROM=no-reply@example.com
```

## Installation

```bash
npm install
```

## Database Setup

This project uses PostgreSQL and includes migration-style SQL files under the `migrations/` directory.

Run the schema setup required by your database before starting the application.

```bash
# Example
psql -d your_database -f migrations/001_add_dual_password_hash_columns.sql
```

## Running the Project

Start the backend server:

```bash
npm start
```

The server listens on the configured port (default: `3000`).

## Testing

Run the project tests with:

```bash
npm test
```

The repository includes Jest tests for runtime configuration and related authentication checks.

## Docker

A `Dockerfile` is included for container-based deployment.

```bash
docker build -t secure-login-system .
docker run -p 3000:3000 --env-file .env secure-login-system
```

## Deployment Notes

This project is compatible with deployment environments that provide:

- a PostgreSQL database
- environment variables for secrets and SMTP
- secure HTTPS traffic
- CORS trust configuration for the frontend client

The project also includes a `render.yaml` file for Render deployment workflows.

## Notes

- The app uses PostgreSQL sessions rather than in-memory storage.
- The server validates required environment variables before startup.
- Sensitive security values must never be committed to source control.
- Email OTPs are designed for short-lived verification flows.

## License

This project currently does not declare a formal license in the repository metadata.

## Contributing

Contributions are welcome. Before making major changes, review the project structure and security requirements, and test the relevant authentication flows.

## Support

For local development and debugging, ensure your SMTP configuration and database connection are valid before starting the app. In development mode, debug OTP values may be returned to help verify authentication flows without a live email provider.

