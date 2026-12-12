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

The Super Admin dashboard reads platform-wide school, teacher, student, and attendance totals from `GET /api/super-admin/overview`. Pending school approvals and activity logs are not included because the current data model does not store approval requests or platform events.
