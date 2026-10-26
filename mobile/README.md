# Dymonite Library Mobile App

Separate Expo and TypeScript Android app for the existing library system.

## Start the app

```powershell
npm install
npm run typecheck
npm start
```

Scan the Expo QR code with Expo Go on the same network. If Expo Go does not
support the installed SDK, use an Android development build after the Android
SDK and device build tools are installed.

## API configuration

Copy `.env.example` to `.env.local` only when a different public HTTPS API base
URL is required. The deployed HTTPS URL is used by default. This value is not a
secret; do not put credentials or server configuration in this file.

The app reuses the existing registration, email verification, login OTP,
session, dashboard, catalog, borrowing, and administrator APIs. Authenticated
requests include the session cookie and the server remains responsible for
role authorization. The mobile screens use the same blue and white visual
theme, colored role/status badges, role-aware dashboard shortcuts, and native
back navigation.

Run `npm test` and `npm run typecheck` from this folder to validate the mobile
frontend. Verify session-cookie behavior on an Android device against the
configured HTTPS API before publishing a store build.
