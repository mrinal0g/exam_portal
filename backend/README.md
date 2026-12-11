# Backend setup

Python 3.11+ and PostgreSQL 15+ are recommended. Create a database and local role, then:

```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit `.env`; set a unique random `JWT_SECRET_KEY` (at least 32 random characters), database credentials, and the local frontend origin. Apply the initial migration and run:

```powershell
alembic upgrade head
uvicorn app.main:app --reload
```

Open `http://localhost:8000/docs`. Public signup creates students only and now requires phone, institute/college, and an active batch. Create an instructor with `python create_instructor.py` or an admin with `python create_admin.py` from the backend directory. Both commands prompt for account details and hash the password; do not expose staff self-registration. Instructors and admins can create batches; only instructors create exams.

For an existing database, apply the next migration with `alembic upgrade head`. New databases should also use `alembic upgrade head`. Previously published exams and their existing students are kept together in an inactive legacy batch; new registrations can only select active batches.

`GET /health` is a lightweight service check. All exam APIs except health, batch listing, account signup/login, and token refresh require a bearer JWT. The browser restores the saved sign-in and renews short-lived access tokens with a 30-day refresh token; sign-out invalidates saved tokens. Instructors can configure 1–20 attempts per student for each exam, add questions manually or import CSV, then publish to one or more selected batches. Every started session consumes an attempt. Sessions are never resumed: closing the exam page or signing out submits immediately; if a close notification is missed, the next dashboard request submits any leftover in-progress session. Students see duration, attempts remaining, attempt history, and their score after submission. Scoring awards a question's points only when the selected options exactly match its correct option set. The server records the score and controls timing/submission.

During an active exam, switching tabs, exiting fullscreen, or attempting clipboard/context-menu shortcuts records a warning. At warning three the server submits and scores the session. Signing out and page close submit immediately. A browser's final page-close event uses a keepalive request and remains best-effort because browsers and operating systems can terminate a page before its request is delivered.

## Question CSV format

Download the sample CSV in the instructor question editor, or make a UTF-8 CSV with these headers:

```csv
question,option_a,option_b,option_c,option_d,option_e,option_f,correct_options,allow_multiple,points
"Which are programming languages?",Python,HTML,JavaScript,,,,"A, C",true,2
"What does SQL stand for?","Structured Query Language","Simple Query List",,,,,A,false,1
```

`question`, `option_a`, `option_b`, and `correct_options` are required. Options C through F may be blank. `correct_options` uses letters A–F; quote the cell when selecting several, such as `"A, C"`. Set `allow_multiple` to `true` for more than one correct choice. `points` defaults to 1 and must be from 1 to 100. An import is rejected as a whole if any row is invalid (maximum 500 rows / 2 MB per file).
