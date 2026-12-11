# Stage 1 MCQ exam and browser event logging scaffold

Local MVP using React + JavaScript (Vite), FastAPI + Python, PostgreSQL, SQLAlchemy, Alembic, and JWT bearer authentication.

## Architecture and sequence

1. PostgreSQL stores users, instructor-owned examinations, questions/options, sessions, answers, and event records.
2. FastAPI validates credentials, issues short-lived JWTs, enforces instructor/student roles, and exposes exam and attempt APIs.
3. The server sets each session's end time and validates every answer/event/submission against it.
4. React provides account access, instructor exam drafts, student exam listing/attempt, answer saving, and best-effort browser signal reporting.
5. Alembic owns schema evolution; setup details are in [backend/README.md](backend/README.md).

Browser fullscreen, visibility, and clipboard handlers only report events the browser allows the page to observe. They do not prevent another app, device, or browser action and do not provide complete device lockdown.

## Local run

1. Create a PostgreSQL database/user, configure `backend/.env` from `backend/.env.example`, and follow [backend/README.md](backend/README.md) to install dependencies, migrate, and run FastAPI on port 8000.
2. In another terminal, run `cd frontend`, `npm install`, copy `.env.example` to `.env`, then run `npm run dev`.
3. Open the Vite URL (normally `http://localhost:5173`). Public sign-up creates student accounts. Instructors must be provisioned through a trusted local admin process; registration never grants instructor privileges.

Instructors can set each exam's attempt limit (1–20), add questions in the dashboard or import a UTF-8 CSV, and publish to selected batches. Questions may be single-answer or multi-answer. Every started session uses an attempt; the server scores exact answer-set matches on submission. The student dashboard shows duration, attempts remaining, submission history, and scores. Admins and instructors can create batches, which students select along with their phone and institute/college during registration. Provision an admin locally with `python create_admin.py` from `backend`; instructors continue to create exams.

Student sign-in is restored automatically with a saved refresh token. Active exam sessions are not resumed: signing out or closing the page submits immediately, and the next dashboard load submits any session whose close notification was missed. Switching tabs, exiting fullscreen, or attempting copy/paste/context-menu shortcuts records a warning; the third warning auto-submits. Browser close notifications are best-effort because the browser may stop a page before its final request reaches the server.

This scaffold is an MVP foundation. Add scoring/results, rate limits, audit retention policy, and production deployment controls before broader use.
