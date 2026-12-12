# GramAttend --- Product Requirements Document (PRD)

**Version:** 1.0\
**Status:** Phase 1 --- Requirements finalized\
**Product:** Offline-First Smart Attendance Management System for Rural
Schools

------------------------------------------------------------------------

## 1. Product overview

GramAttend is a responsive, installable Progressive Web App (PWA) that
helps rural schools manage student attendance when internet connectivity
is unreliable.

Teachers can view students and mark them Present or Absent. Attendance
is saved locally in the browser so that the workflow can continue
offline. When connectivity is available, records can be synchronized
with the central backend. Users can also initiate synchronization
manually.

The first release supports two roles: School Admin and Teacher. It
supports multiple classes (up to 10 for the MVP) and daily and monthly
attendance reports.

## 2. Problem statement

Rural schools may rely on paper registers or digital systems that depend
on stable internet access. Poor connectivity can interrupt
attendance-taking and delay the transfer of records to a central system.

GramAttend addresses this by making attendance capture offline-capable
and providing a clear synchronization process when connectivity returns.

## 3. Product goals

1.  Allow teachers to mark attendance with or without internet access.
2.  Preserve attendance locally until it is safely synchronized.
3.  Provide a simple interface suitable for users with basic digital
    literacy.
4.  Give administrators a way to manage teachers, students and classes.
5.  Provide daily and monthly attendance summaries.
6.  Prevent duplicate attendance records during repeated or interrupted
    synchronization.

## 4. Users and roles

### 4.1 School Admin

The School Admin can: - Sign in securely. - Create, view, update and
deactivate teacher accounts. - Create and manage classes, up to 10
classes in the MVP. - Add, view, update and deactivate student
records. - View attendance records across the school. - View daily and
monthly reports.

### 4.2 Teacher

The Teacher can: - Sign in securely. - View assigned classes and
students. - Mark students Present or Absent for a class and date. - Save
attendance while offline. - View attendance history for permitted
classes. - View synchronization status and initiate a manual sync. -
Retry records that failed to synchronize.

**Authorization rule:** Teachers may access only the classes and student
records assigned to them. Admin access is limited to the school they
administer. The backend must enforce these permissions; hiding interface
elements is not sufficient security.

## 5. MVP scope and features

### 5.1 Authentication

-   Login for Admin and Teacher.
-   Secure password storage using a password-hashing algorithm.
-   Authenticated API access.
-   Role-based authorization.
-   Clear invalid-credentials and expired-session messages.
-   Logout.

### 5.2 Class management

-   Admin can create, edit, view and deactivate classes.
-   MVP supports up to 10 classes per school.
-   Each class has a unique name or identifier within its school.

### 5.3 Student management

-   Admin can add, edit, view and deactivate students.
-   Student records include, at minimum, name, roll number and class.
-   Roll numbers must be unique within a class.
-   Teachers can view students in their assigned classes.

### 5.4 Attendance marking

-   Teacher selects a class and attendance date.
-   Application displays the students in that class.
-   Teacher marks each student Present or Absent.
-   Application shows a summary of marked, present and absent students.
-   Teacher can review entries before saving.
-   Attendance is stored locally first so the workflow can operate
    offline.
-   The interface clearly distinguishes local pending records from
    server-confirmed records.

### 5.5 Offline storage

-   Use IndexedDB for structured attendance records stored in the
    browser.
-   Attendance capture must not require an active internet connection.
-   Locally saved records must remain available after a page reload,
    subject to browser storage not being cleared or evicted.
-   Show a visible online/offline indicator.
-   Show pending, syncing, synced and failed states.
-   Do not display a record as synced until the server confirms
    successful storage.

### 5.6 Synchronization

-   Provide automatic synchronization attempts when the app is active
    and connectivity is available.
-   Provide a manual **Sync Now** action.
-   Retry failed or pending records.
-   Send records with stable unique identifiers so repeated requests can
    be handled safely.
-   Backend must validate records and enforce duplicate prevention.
-   Mark a local record as synced only after a successful server
    acknowledgement.
-   Preserve failed records locally and show a useful error state.
-   Display the last successful synchronization time when available.

**Browser limitation:** Background synchronization is not guaranteed
across all browsers and devices. The app must also attempt
synchronization when opened or brought back into use while online.
Manual sync is the fallback.

### 5.7 Attendance history and reports

-   View attendance by date and class.
-   Search or filter attendance records.
-   Daily report: total students, present, absent and attendance
    percentage.
-   Monthly report: attendance summaries by student and class.
-   Clearly identify the reporting period and class.
-   Reports must use server-confirmed records; locally pending records
    should be identified separately.

## 6. Non-functional requirements

### Usability

-   Simple language and clear labels.
-   Large touch targets for mobile use.
-   Responsive layouts for mobile, tablet and desktop.
-   Clear feedback for save, sync, error and loading states.

### Reliability and data integrity

-   Save attendance locally before attempting network synchronization.
-   Use stable record IDs and idempotent server-side sync handling.
-   Avoid silently overwriting an existing attendance record.
-   Preserve pending records after network errors.
-   Provide clear recovery and retry paths.

### Security and privacy

-   Hash passwords; never store plain-text passwords.
-   Use HTTPS in deployment.
-   Keep secrets and database credentials on the server, not in frontend
    code.
-   Enforce role and school-level access checks on the backend.
-   Validate all incoming data on the server.
-   Do not store authentication secrets in insecure browser storage.
-   Collect only student information needed for attendance.

### Performance

-   Keep common teacher workflows lightweight.
-   Load only the relevant class and attendance data.
-   Avoid unnecessary network requests.
-   Handle slow or intermittent connections gracefully.

### Compatibility

-   Responsive web application installable as a PWA where supported.
-   Offline attendance capture must work in supported modern browsers
    after the app has been loaded and its required assets cached.
-   Clearly communicate browser/device limitations.

## 7. Proposed technology stack

  -----------------------------------------------------------------------
  Layer                   Technology              Responsibility
  ----------------------- ----------------------- -----------------------
  Frontend                React + Vite            User interface and
                                                  application state

  Styling                 Tailwind CSS            Responsive visual
                                                  design

  PWA                     Web App Manifest +      Installability and
                          Service Worker          app-shell caching

  Backend                 Node.js + Express       APIs and business logic

  Database                MongoDB Atlas           Central persistent
                                                  records

  Data modeling           Mongoose                Schemas and validation

  Offline storage         IndexedDB               Local attendance queue

  API client              Axios                   HTTP communication

  Authentication          JWT                     Authenticated API
                                                  requests

  Hosting                 Vercel + Render         Frontend and backend
                                                  hosting
  -----------------------------------------------------------------------

## 8. High-level architecture

1.  Teacher or Admin opens the PWA.
2.  React renders the relevant screens.
3.  Authentication requests are sent to the Express backend.
4.  The backend verifies credentials and issues an authentication token.
5.  Teacher attendance entries are written to IndexedDB first.
6.  When online, the frontend sends pending records to the backend using
    the API client.
7.  Express authenticates the request, checks permissions and validates
    each record.
8.  MongoDB stores accepted records.
9.  Backend returns the result for each submitted record.
10. Frontend marks only confirmed records as synced; rejected or
    unconfirmed records remain pending or failed and can be retried.

## 9. Initial data model

### School

-   id
-   name
-   basic school details

### User

-   id
-   schoolId
-   name
-   email or username
-   passwordHash
-   role: ADMIN or TEACHER
-   status

### Class

-   id
-   schoolId
-   name
-   assignedTeacherIds
-   status

### Student

-   id
-   schoolId
-   classId
-   name
-   rollNumber
-   status

### Attendance

-   id (stable client-generated identifier)
-   schoolId
-   studentId
-   classId
-   date
-   status: PRESENT or ABSENT
-   markedBy
-   createdAt
-   updatedAt
-   sync metadata where appropriate

**Data integrity rule:** Enforce a unique attendance entry for a student
and date within the applicable school context. The server must treat
repeated submissions of the same stable record ID as safe retries, not
as new attendance entries. Define an explicit correction policy for
changing a previously submitted attendance status.

## 10. Initial API requirements

Exact endpoint names and payloads will be finalized during technical
design.

-   Authentication: login, logout/session handling, current user.
-   Classes: list, create, update and deactivate.
-   Students: list, create, update and deactivate.
-   Attendance: create/submit, list by class/date, update according to
    correction permissions.
-   Synchronization: submit a batch of pending attendance records and
    return per-record outcomes.
-   Reports: daily and monthly summaries.

All protected endpoints must authenticate the user and enforce role,
school and class permissions.

## 11. Key user journeys

### Teacher marks attendance online

1.  Teacher signs in.
2.  Teacher selects an assigned class and date.
3.  Teacher marks students Present or Absent.
4.  Application saves the entries locally.
5.  Application submits pending records to the backend.
6.  Backend validates and stores the records.
7.  Application receives confirmation and marks those records synced.

### Teacher marks attendance offline

1.  Teacher opens the previously loaded PWA.
2.  Teacher selects an available locally stored class/student list.
3.  Teacher marks attendance.
4.  Application saves records in IndexedDB and labels them Pending Sync.
5.  Internet returns.
6.  Application attempts synchronization or teacher selects Sync Now.
7.  Backend validates and stores accepted records.
8.  Application marks only confirmed records synced.

### Admin manages students

1.  Admin signs in.
2.  Admin selects a class.
3.  Admin adds or updates student details.
4.  Backend validates and stores changes.
5.  Updated data becomes available to authorized teachers when they are
    online and refresh/synchronize their data.

## 12. Error and edge-case handling

The application must account for: - Internet unavailable before
attendance is marked. - Internet lost during synchronization. - Backend
unavailable while internet is available. - Database connection
failure. - Expired or invalid authentication token. - User without
permission attempting to access a class. - Duplicate or repeated sync
submission. - Invalid or incomplete attendance data. - Student or class
deactivated after local data was created. - Browser storage unavailable,
full or cleared. - User switching devices before pending local records
have synced.

Pending local records exist only in the browser/device where they were
created until successfully synchronized. The UI must warn users not to
clear browser data or assume pending records are available on another
device.

## 13. Out of scope for MVP

-   Face recognition or biometric attendance.
-   Parent-facing mobile application.
-   SMS or WhatsApp notifications.
-   AI-based student performance prediction.
-   Fee management.
-   Timetable, examination or full school ERP modules.
-   Multi-school SaaS administration beyond the initial school context.

## 14. Acceptance criteria

The MVP is ready for release review when:

1.  Admin and Teacher can sign in with the correct permissions.
2.  Admin can manage up to 10 classes and their student records.
3.  Teacher can view assigned students and mark Present or Absent.
4.  Attendance can be captured offline after the PWA and required data
    have been loaded.
5.  Locally saved attendance remains visibly Pending Sync until
    confirmed by the server.
6.  Manual synchronization sends pending records when the backend is
    reachable.
7.  Automatic synchronization is attempted when the app is active and
    connectivity returns.
8.  Repeated sync requests do not create duplicate attendance entries.
9.  Failed or interrupted sync records remain available for retry.
10. Daily and monthly reports display correct server-confirmed totals.
11. Unauthorized users cannot access protected data through direct API
    requests.
12. The app provides understandable loading, empty, offline, success and
    error states.
13. The deployed application is usable on supported mobile and desktop
    browsers.

## 15. Risks and assumptions

-   Browser storage can be cleared or evicted; local storage is not a
    substitute for a successful server backup.
-   PWA installation and offline behaviour vary by browser and device.
-   Background sync may not run if the browser is closed or the
    operating system suspends it.
-   Teachers need to load their assigned class/student data while online
    before relying on it offline.
-   Multi-device editing and attendance corrections require explicit
    conflict and audit rules.
-   Student data is sensitive; access must be restricted and the school
    should define retention and correction policies.

## 16. Suggested implementation sequence

1.  Confirm final UI screens and navigation.
2.  Define detailed data schemas and permissions.
3.  Set up the frontend and backend projects.
4.  Implement authentication and role-based access.
5.  Implement class and student management.
6.  Implement online attendance capture and reports.
7.  Add IndexedDB-based offline attendance.
8.  Implement safe batch synchronization and retries.
9.  Add PWA manifest and service-worker caching.
10. Test online, offline, interrupted-sync and duplicate scenarios.
11. Deploy and conduct end-to-end acceptance testing.

------------------------------------------------------------------------

**Product principle:** Attendance should never be shown as synchronized
until the server has confirmed that it is safely stored.
