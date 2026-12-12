# GramAttend — System Architecture Document

**Version:** 1.0  
**Status:** Phase 2 — Architecture Planning (Awaiting Approval)  
**Product:** Offline-First Smart Attendance Management System for Rural Schools  

---

## 1. Overview & Alignment with PRD and Design Preferences

GramAttend is an offline-first Progressive Web App (PWA) designed for rural schools with unreliable internet connectivity. It supports two roles (**School Admin** and **Teacher**), multiple classes (up to 10 in MVP), **manual attendance only** (Present / Absent), local-first persistence via **IndexedDB**, automatic and manual synchronization, and **daily and monthly attendance reports**.

### Design System & UI Screens Reviewed
From `design-preference/stitch_gramattend_school_attendance_system (1)/stitch_gramattend_school_attendance_system/`:
- **Design System (`gramattend_design_system.md`):**
  - Warm off-white paper canvas (`#FAF8F4`) to reduce outdoor/classroom glare, deep navy text (`#102A43`) for high contrast, emerald green (`#047857`) for primary CTAs and `Present`/`Synced` states, amber (`#B45309`) for `Offline` banners and `Pending Sync`, and crimson (`#BA1A1A`) for `Absent` and `Sync Failed`.
  - Typography: **Schibsted Grotesk** (headings/metrics), **Lato** (body/controls), **Spline Sans Mono** (roll numbers, timestamps, sync IDs) with `tabular-nums`.
  - Strict honesty principle: locally saved records are always visibly labeled **Pending Sync** and never shown as **Synced** until confirmed by the server.
- **UI Screens Available:**
  1. `login` — Role-aware sign-in screen
  2. `dashboard` — Online/offline status, quick actions, pending sync summary, class overview
  3. `mark_attendance` — Class & date selector, student list with large Present/Absent touch targets, summary bar, local-first save
  4. `attendance_history` — Filterable/searchable attendance log by class and date
  5. `offline_sync_center` — Pending, syncing, synced, and failed records queue with manual **Sync Now** and retry controls
  6. `reports` — Daily and monthly attendance summaries (server-confirmed totals, with pending records noted separately)
  7. `student_management` — Admin CRUD for classes and students (and teacher read-only view of assigned classes)
  8. `settings` — Account info, last sync timestamp, storage/offline status, logout

---

## 2. Application Modules & User Roles

### 2.1 User Roles & Permissions
| Capability | Super Admin | School Admin | Teacher |
| :--- | :---: | :---: | :---: |
| Sign in / Sign out | Yes | Yes | Yes |
| View platform-wide school, roster, and attendance aggregates | Yes | No | No |
| View recent school status and active student counts | Yes | No | No |
| Create, edit, deactivate Teachers | No | Yes | No |
| Create, edit, deactivate Classes (up to 10 in MVP) | No | Yes | No |
| Add, edit, deactivate Students | No | Yes | No |
| View assigned Classes & Students | No | All school classes | Assigned classes only |
| Mark Attendance (Present / Absent, offline-capable) | No | View all / Authorized corrections | Yes (assigned classes) |
| View Attendance History | No | All school classes | Assigned classes only |
| View Offline Sync Center & Trigger Manual Sync | No | Yes | Yes |
| View Daily & Monthly Reports | No | All school classes | Assigned classes only |

> **Backend Enforcement Rule:** All role, school, and class-assignment checks must be enforced on the Express backend via middleware. Hiding UI elements on the frontend is never sufficient.

### 2.2 Core Application Modules
1. **Authentication & Session Module** — Login, JWT issuance/verification, role & school context extraction, logout.
2. **School, Class & Teacher Management Module** — Admin management of teachers and up to 10 classes per school.
3. **Student Management Module** — Admin CRUD for students with unique roll numbers per class; teacher read-only sync of assigned rosters.
4. **Offline Storage & Sync Engine (Frontend)** — IndexedDB wrapper, local-first attendance queue, network state listener, automatic & manual batch sync.
5. **Attendance & Sync API Module (Backend)** — Idempotent batch ingestion, validation, duplicate prevention, and per-record acknowledgement.
6. **Reporting & History Module** — Server-confirmed daily and monthly aggregations by class and student.
7. **PWA & App-Shell Caching Module** — Web App Manifest and Service Worker for offline asset loading.

---

## 3. High-Level System Architecture

```text
+-----------------------------------------------------------------------+
|                        CLIENT (React + Vite PWA)                      |
|                                                                       |
|  +------------------+   +-------------------+   +------------------+  |
|  | Tailwind CSS UI  |   |  Network Monitor  |   |  Service Worker  |  |
|  | (8 Core Screens) |   | (online/offline)  |   | (App Shell Cache)|  |
|  +--------+---------+   +---------+---------+   +------------------+  |
|           |                       |                                   |
|           v                       v                                   |
|  +-----------------------------------------------------------------+  |
|  |              Sync Manager & Axios API Client (JWT)              |  |
|  +--------+-----------------------------------------------+--------+  |
|           | (Local-First Write)                           |           |
|           v                                               |           |
|  +---------------------------------+                      |           |
|  |     IndexedDB (Local Store)     |                      |           |
|  | - attendance_queue              |                      |           |
|  | - cached_classes & students     |                      |           |
|  +---------------------------------+                      |           |
+-----------------------------------------------------------|-----------+
                                                            | HTTPS (REST + JSON)
                                                            v
+-----------------------------------------------------------------------+
|                     BACKEND (Node.js + Express)                       |
|                                                                       |
|  +------------------+   +-------------------+   +------------------+  |
|  |  Auth Middleware |   |  RBAC & School    |   |  Validation      |  |
|  |  (JWT Verify)    |   |  Scope Guard      |   |  Middleware      |  |
|  +--------+---------+   +---------+---------+   +---------+--------+  |
|           |                       |                       |           |
|           +-----------------------+-----------------------+           |
|                                   |                                   |
|                                   v                                   |
|  +-----------------------------------------------------------------+  |
|  |   Controllers & Services (Auth, Classes, Students, Sync, Reports)|  |
|  +--------------------------------+--------------------------------+  |
|                                   | Mongoose ODM                      |
|                                   v                                   |
|  +-----------------------------------------------------------------+  |
|  |                  MongoDB Atlas (Cloud Database)                 |  |
|  +-----------------------------------------------------------------+  |
+-----------------------------------------------------------------------+
```

### Technology Stack Justification
- **React + Vite + Tailwind CSS:** Fast build times, lightweight bundle for rural mobile devices, and utility-first styling matching `gramattend_design_system.md`.
- **PWA + Service Worker (`vite-plugin-pwa` / Workbox):** Caches the app shell (HTML, JS, CSS, fonts) so the app opens and functions even with zero connectivity.
- **IndexedDB (`idb` library):** Structured browser storage for offline attendance records and cached class/student rosters.
- **Node.js + Express + Mongoose + MongoDB Atlas:** Beginner-friendly, unified JavaScript stack with schema validation and compound unique indexes.
- **JWT Authentication:** Stateless API authentication; tokens are verified on every protected request.

---

## 4. Offline Attendance & Synchronization Flow

### 4.1 Offline Authentication & Session Persistence
- **Online Login:** User signs in while online; backend issues a signed JWT and returns the user profile (`id`, `name`, `role`, `schoolId`, `schoolTimezone`).
- **Offline Session Persistence:** For previously authenticated users, the app persists the non-sensitive user/school profile in IndexedDB/localStorage so the user can open the PWA offline, view cached rosters, and mark attendance.
- **Token Expiration While Offline:** If the JWT expires while offline, local attendance capture **continues uninterrupted** in IndexedDB. When connectivity returns, sync requests will receive `401 Unauthorized`, prompting the user to re-authenticate; once re-authenticated, pending records are automatically synced.
- **Offline Logout Behavior:** Logging out while offline clears the local authenticated session (JWT and active user session state) so the device is locked, **while preserving unsynced attendance records** in IndexedDB. All cached rosters and queued attendance records are scoped by `userId` and `schoolId` so that if a different user signs in on the same device, the previous user's cached data is never exposed to them.

### 4.2 Local-First Attendance Capture & Stale Roster Handling
1. **Roster Caching:** While online, the teacher's assigned classes and student rosters are fetched and cached in IndexedDB (`cached_classes`, `cached_students`) along with a `rosterSyncedAt` timestamp.
2. **Stale Roster Handling:** Whenever the app is online (on startup or manual refresh), it refreshes the cached rosters. If a student or class is deactivated or transferred on the server while a device is offline, the offline device may still show the cached student; when synced, the backend rejects that specific record with a permanent validation error (`STUDENT_INACTIVE` or `STUDENT_CLASS_MISMATCH`) while accepting valid records in the same batch.
3. **Marking Attendance:**
   - Teacher selects a class and date (normalized to `YYYY-MM-DD` in the school's local timezone, `Asia/Kolkata`), marks each student `PRESENT` or `ABSENT`, and taps **Save Attendance**.
   - Each record is assigned a **stable client-generated UUID** (`clientRecordId`, e.g., `crypto.randomUUID()`).
   - The record is written immediately to IndexedDB `attendance_queue` with `syncStatus: 'PENDING'`.
   - The UI immediately reflects the saved state with a **Pending Sync** badge.
4. **Automatic & Manual Sync Triggers:**
   - **Automatic:** Triggered while the app is active on **app startup** (if online), **network reconnection** (`online` event), and **successful re-authentication** after an expired session.
   - **Background Sync API:** Remains **optional** (progressive enhancement only, not relied upon due to browser/OS limitations).
   - **Manual:** Teacher/Admin taps **Sync Now** in the Sync Center or header banner.

### 4.3 Record State Machine & Error Classification
```text
[Created Locally] --> PENDING --> SYNCING --> SYNCED (Server Confirmed)
                                     |
                                     +------> FAILED_RETRYABLE (Network/5xx; Auto/Manual Retry)
                                     +------> FAILED_PERMANENT (400/403/Conflict; Needs User/Admin Action)
```
- A record is **never** marked `SYNCED` until the backend returns an explicit confirmation for that `clientRecordId`.
- **Retryable Errors** (network timeout, offline, `5xx` server errors): Automatically retried on next sync trigger or manual **Sync Now**.
- **Permanent Errors** (`400` validation, `403` unauthorized class, `STUDENT_CLASS_MISMATCH`, `DUPLICATE_ATTENDANCE`): Marked as permanently failed with `errorReason` so they do not loop infinitely; surfaced in the Sync Center for review/dismissal.

### 4.4 Idempotent Batch Synchronization & Acknowledgement Contract
1. Frontend collects all `PENDING` and `FAILED_RETRYABLE` records from IndexedDB, marks them `SYNCING`, and sends them to `POST /api/attendance/sync`.
2. **Backend Security & Validation:**
   - Backend **derives `schoolId` and `markedBy` exclusively from `req.user`** (the verified JWT)—never trusting `schoolId` or `markedBy` from client input.
   - Verifies the teacher is assigned to `classId` (for `TEACHER` role).
   - Verifies each `studentId` belongs to the submitted `classId` and `schoolId` and is `ACTIVE`.
   - Normalizes `date` (`YYYY-MM-DD`) using the school's `timezone` (`Asia/Kolkata`).
   - Checks if `clientRecordId` already exists in MongoDB:
     - **If exists:** Treats it as a safe retry and returns `SYNCED`.
     - **If not exists:** Attempts insert. If a different `clientRecordId` already exists for `(schoolId, studentId, date)`, rejects with `DUPLICATE_ATTENDANCE` without overwriting silently.
3. **Per-Record Acknowledgement Contract (`POST /api/attendance/sync` Response):**
```json
{
  "results": [
    {
      "clientRecordId": "uuid-1",
      "status": "SYNCED",
      "errorCode": null,
      "errorReason": null
    },
    {
      "clientRecordId": "uuid-2",
      "status": "FAILED",
      "errorCode": "DUPLICATE_ATTENDANCE",
      "errorReason": "Attendance already recorded for this student and date from another device."
    }
  ]
}
```
4. Frontend updates IndexedDB per `clientRecordId`: marks `SYNCED` records as confirmed and updates `lastSyncedAt`, while preserving `FAILED` records with their `errorCode` and `errorReason`.

---

## 5. Database Collections & Relationships (MongoDB + Mongoose)

### 5.1 `schools`
- `_id`: ObjectId
- `name`: String (required)
- `code`: String (unique, required)
- `address`: String
- `timezone`: String (default: `'Asia/Kolkata'`, required) — used as the canonical local timezone for normalizing attendance `date` (`YYYY-MM-DD`) and daily/monthly report boundaries
- `createdAt`, `updatedAt`: Timestamps

### 5.2 `users`
- `_id`: ObjectId
- `schoolId`: ObjectId (ref: `School`, required for `ADMIN` and `TEACHER`; omitted for `SUPER_ADMIN`)
- `name`: String (required)
- `email`: String (unique, lowercase, required)
- `passwordHash`: String (bcrypt/argon2, required)
- `role`: Enum `['SUPER_ADMIN', 'ADMIN', 'TEACHER']` (required)
- `status`: Enum `['ACTIVE', 'INACTIVE']` (default: `'ACTIVE'`)
- `createdAt`, `updatedAt`: Timestamps

### 5.3 `classes`
- `_id`: ObjectId
- `schoolId`: ObjectId (ref: `School`, indexed, required)
- `name`: String (required, e.g., `"Class 5A"`)
- `assignedTeacherIds`: `[ObjectId]` (ref: `User`)
- `status`: Enum `['ACTIVE', 'INACTIVE']` (default: `'ACTIVE'`)
- `createdAt`, `updatedAt`: Timestamps
- **Indexes:** Unique compound index on `{ schoolId: 1, name: 1 }`. (Application logic enforces max 10 active classes per school for MVP.)

### 5.4 `students`
- `_id`: ObjectId
- `schoolId`: ObjectId (ref: `School`, indexed, required)
- `classId`: ObjectId (ref: `Class`, indexed, required)
- `name`: String (required)
- `rollNumber`: String (required)
- `status`: Enum `['ACTIVE', 'INACTIVE']` (default: `'ACTIVE'`)
- `createdAt`, `updatedAt`: Timestamps
- **Indexes:** Unique compound index on `{ schoolId: 1, classId: 1, rollNumber: 1 }`.

### 5.5 `attendances`
- `_id`: ObjectId
- `clientRecordId`: String (UUID, unique, indexed, required)
- `schoolId`: ObjectId (ref: `School`, indexed, required)
- `classId`: ObjectId (ref: `Class`, indexed, required)
- `studentId`: ObjectId (ref: `Student`, indexed, required)
- `date`: String (`YYYY-MM-DD`, indexed, required)
- `status`: Enum `['PRESENT', 'ABSENT']` (required)
- `markedBy`: ObjectId (ref: `User`, required — derived from `req.user.id` on the backend)
- `markedAt`: Date (client-side marking timestamp — informational only, never treated as trusted server time)
- `syncedAt`: Date (server-generated receipt timestamp — authoritative server time)
- `correctionLogs`: Array of `{ previousStatus, newStatus, correctedBy (ObjectId ref User), correctedAt (Date), reason (String) }` — audit trail for any post-sync status corrections
- `createdAt`, `updatedAt`: Timestamps
- **Indexes:**
  - Unique index on `{ clientRecordId: 1 }` (idempotency)
  - Unique compound index on `{ schoolId: 1, studentId: 1, date: 1 }` (one record per student per day)

---

## 6. REST API Endpoints

All endpoints (except `/api/auth/login` and `/api/health`) require `Authorization: Bearer <JWT>`.

### Authentication
- `POST /api/auth/login` — Authenticate with email/username & password; returns JWT and user profile.
- `POST /api/auth/logout` — Client-side token discard / optional server session invalidation.
- `GET /api/auth/me` — Return current authenticated user and school info.

### Users / Teachers (Admin Only)
- `GET /api/users/teachers` — List teachers in the admin's school.
- `POST /api/users/teachers` — Create a new teacher account.
- `PATCH /api/users/teachers/:id` — Update teacher details or deactivate.

### Classes
- `GET /api/classes` — List classes (Admin: all school classes; Teacher: assigned classes only).
- `POST /api/classes` — Create a class (Admin only; enforces max 10 classes in MVP).
- `PATCH /api/classes/:id` — Update class name, assigned teachers, or deactivate (Admin only).

### Students
- `GET /api/students?classId=...` — List students in a class (checks teacher assignment).
- `POST /api/students` — Add a student to a class (Admin only).
- `PATCH /api/students/:id` — Update student details or deactivate (Admin only).

### Attendance & Sync
- `GET /api/attendance?classId=...&date=YYYY-MM-DD` — Fetch server-confirmed attendance for a class and date.
- `POST /api/attendance/sync` — Batch sync endpoint accepting `{ records: [...] }`. Validates permissions, enforces idempotency via `clientRecordId`, and returns `{ results: [{ clientRecordId, status, errorCode, errorReason }] }`.
- `PATCH /api/attendance/:id` — Explicit attendance correction endpoint (logged with `updatedAt` and `markedBy`).

### Reports
- `GET /api/reports/daily?classId=...&date=YYYY-MM-DD` — Daily summary: total students, present, absent, percentage (server-confirmed).
- `GET /api/reports/monthly?classId=...&month=YYYY-MM` — Monthly summary by student and class (server-confirmed).

### Super Admin
- `GET /api/super-admin/overview` — Super Admin only. Returns platform-wide school, teacher, student, and last-seven-day attendance aggregates plus a limited list of recent schools. School approval requests and activity events are not modeled yet.

---

## 7. Proposed Folder Structure

### Frontend (`client/`)
```text
client/
├── public/
│   ├── manifest.webmanifest
│   └── icons/
├── src/
│   ├── api/                 # Axios instance, interceptors, API endpoint wrappers
│   ├── components/          # Reusable UI (StatusBadge, OfflineBanner, NavShell, etc.)
│   ├── context/             # AuthContext, NetworkSyncContext
│   ├── db/                  # IndexedDB setup (idb), attendanceQueue, rosterCache
│   ├── hooks/               # useOnlineStatus, useSync, useAttendance
│   ├── pages/               # Login, Dashboard, MarkAttendance, History, SyncCenter, Reports, Students, Settings
│   ├── utils/               # Date formatting, UUID helper, CSV/report helpers
│   ├── App.jsx
│   ├── main.jsx
│   └── index.css            # Tailwind CSS + design tokens
├── index.html
├── tailwind.config.js
└── vite.config.js           # Includes vite-plugin-pwa configuration
```

### Backend (`server/`)
```text
server/
├── src/
│   ├── config/              # DB connection (MongoDB Atlas), env validation
│   ├── middleware/          # authMiddleware (JWT), roleMiddleware, errorHandler
│   ├── models/              # Mongoose schemas: School, User, Class, Student, Attendance
│   ├── routes/              # Express routers: auth, users, classes, students, attendance, reports
│   ├── controllers/         # Request handling & response formatting
│   ├── services/            # Business logic (syncService, reportService)
│   └── app.js               # Express app setup (CORS, helmet, morgan, routes)
├── server.js                # Entry point
└── package.json
```

---

## 8. Security Risks, Duplicate Risks & Sync Failure Scenarios

### 8.1 Security Risks & Mitigations
- **Unauthorized Class/School Access:** A teacher could call `GET /api/students?classId=OTHER_CLASS` directly.  
  *Mitigation:* Middleware and controllers must always filter by `req.user.schoolId` and verify `class.assignedTeacherIds.includes(req.user.id)` for teachers.
- **Plain-Text Passwords / Weak Hashing:**  
  *Mitigation:* Hash all passwords with `bcrypt` (salt rounds >= 10) and never return `passwordHash` in API responses.
- **JWT Theft / XSS:**  
  *Mitigation:* Use short-lived JWTs, sanitize all inputs, use `helmet` headers, and enforce HTTPS in production.

### 8.2 Duplicate Attendance Risks & Mitigations
- **Repeated Sync Requests (Flaky Network):** Client sends a batch, server saves it, but response is lost before reaching client; client retries.  
  *Mitigation:* Every local record has a unique `clientRecordId` (UUID). The server checks `clientRecordId` first and returns `SYNCED` idempotently without creating a duplicate.
- **Same Student Marked Twice on Different Devices:**  
  *Mitigation:* MongoDB enforces a unique compound index on `{ schoolId, studentId, date }`. **First-write-wins:** the first synced record is stored, and any subsequent submission from another device with a different `clientRecordId` is rejected with `FAILED` and `errorReason: "DUPLICATE_ATTENDANCE"` without silently overwriting. Intentional changes must go through the explicit correction endpoint (`PATCH /api/attendance/:id`), which appends to `correctionLogs`.

### 8.3 Synchronization Failure Scenarios
- **Internet Drops Mid-Sync:** Partial batch succeeds or request times out.  
  *Mitigation:* Records remain `PENDING` or `FAILED` in IndexedDB until individual `clientRecordId` acknowledgements are received.
- **Token Expired While Offline:** Teacher marks attendance offline, comes online, and sync fails with `401 Unauthorized`.  
  *Mitigation:* Preserve all pending records in IndexedDB, prompt the teacher to sign in again, and automatically resume sync once re-authenticated.
- **Student or Class Deactivated Before Sync:**  
  *Mitigation:* Server returns a validation error for that specific record; frontend marks it `FAILED` with the reason so the rest of the batch still succeeds.
- **Browser Storage Cleared / Local Storage Loss:**  
  *Mitigation:* Pending local records exist **only** in the browser/device where they were created until synced. The UI must display a prominent warning in the **Offline Sync Center** and **Settings** advising users not to clear browser data/cache while records are pending, and not to expect unsynced records to appear on another device.
