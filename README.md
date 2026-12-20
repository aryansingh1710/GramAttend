# GramAttend

Offline-First Smart Attendance Management System for Rural Schools.

## Project Structure

- `client/` — React + Vite frontend
- `server/` — Node.js + Express backend
- `PRD.md` — Product Requirements Document
- `ARCHITECTURE.md` — System Architecture Document
- `design-preference/` — UI/UX design system and screen references

## Getting Started

### 1. Backend Setup (`server/`)

```bash
cd server
cp .env.example .env
npm install
npm run dev
```

The backend runs on `http://localhost:5000` by default.  
Health check: `GET http://localhost:5000/api/health`

### 2. Frontend Setup (`client/`)

```bash
cd client
npm install
npm run dev
```

The frontend runs on `http://localhost:5173` by default.

## Available Scripts

### Frontend (`client/`)
- `npm run dev` — Start Vite development server
- `npm run build` — Build for production
- `npm run preview` — Preview production build locally

### Backend (`server/`)
- `npm run dev` — Start Express server with `nodemon`
- `npm start` — Start Express server with `node`
- `npm run create:super-admin` — Create the first platform Super Admin from `SUPER_ADMIN_NAME`, `SUPER_ADMIN_EMAIL` or `SUPER_ADMIN_PHONE`, and `SUPER_ADMIN_SEED_PASSWORD` in `server/.env`.
- `npm run promote:super-admin` — Promote the existing account named by `SUPER_ADMIN_EMAIL` or `SUPER_ADMIN_PHONE` in `server/.env`; the account must currently be an active `ADMIN`.

Use `create:super-admin` only when no account exists. After successful creation, remove `SUPER_ADMIN_SEED_PASSWORD` from `server/.env`. To convert an existing active `ADMIN`, set the exact login email or phone and run `promote:super-admin`; it removes the account's school/class assignment and invalidates its current sessions, so the account must sign in again afterward.

The Super Admin dashboard reads platform-wide school, teacher, student, and attendance totals from `GET /api/super-admin/overview`. School registration applications are reviewed separately under the School Approval page; platform-wide activity events remain outside the current data model.

## Public school applications and activation email

School registration, status, resubmission, activation, and activation resend endpoints are available under `/api/school-applications`. School/admin/application writes require a MongoDB replica set or Atlas deployment that supports transactions; the registration and state-transition handlers fail without committing partial records if transactions are unavailable.

Applicants must verify the initial administrator email before reading application status, resubmitting, or requesting an activation resend. Verification links carry a one-time token in the URL fragment; the token is submitted in the verification request body. Successful verification returns a 15-minute, application-scoped opaque session, kept only in the frontend JavaScript module's memory and sent in the `X-Applicant-Session` header. The header is sent only to the configured API origin; serve the frontend and API over HTTPS. The session does not authenticate school APIs and is lost on page reload; applicants can request a new verification email to renew access or explicitly end the session. Resending verification revokes an expired or otherwise inactive prior session. Only the verification-token and session-token hashes are stored in the applicant authorization record; the retryable verification token is encrypted in the email outbox with authenticated context binding. The default rate-limit store is process-local, so deployments with multiple instances should configure a shared rate-limit store at the platform edge or add a shared store before relying on limits across instances.

Activation delivery uses the Resend HTTPS API through the server-side provider adapter. Configure these variable names in the deployment environment; this repository does not include an `.env.example` template:

- `RESEND_API_KEY` — Resend server API credential.
- `ACTIVATION_EMAIL_FROM` — verified sender address.
- `CLIENT_URL` — public frontend base URL used to form activation links.
- `ACTIVATION_TOKEN_ENCRYPTION_KEY` — 32-byte key encoded as 64 hexadecimal characters, used only to encrypt the retryable outbox token payload. The User record stores only a one-way token hash.

Generate and store the encryption key through the deployment's secret manager. Rotating it makes still-pending encrypted outbox messages unreadable; request a fresh applicant verification or activation email after rotation to create a token encrypted with the current key. The outbox worker only runs after a successful database connection. Provider acceptance is recorded separately from approval; missing or unavailable email configuration is retried and never reported as sent.
