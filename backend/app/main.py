import csv
import io
from datetime import datetime, timedelta, timezone
from fastapi import Depends, FastAPI, File, HTTPException, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from jose import JWTError, jwt
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, selectinload

from app.auth import current_user, hash_password, make_token, require_any_role, require_role, verify_password
from app.config import settings
from app.database import get_db
from app.models import Batch, Examination, ExamSession, MCQOption, ProctoringEvent, Question, StudentAnswer, User, exam_batch_targets
from app.schemas import AnswerIn, AttemptLimitIn, BatchIn, BatchOut, EventIn, ExamIn, ExamOut, LoginIn, PublishIn, QuestionIn, RefreshIn, RegisterIn, SessionOut, TokenOut, UserOut

app = FastAPI(title="Stage 1 MCQ Exam API", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=[settings.frontend_origin], allow_credentials=True, allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Authorization", "Content-Type"])


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/batches", response_model=list[BatchOut])
def list_batches(db: Session = Depends(get_db)):
    return db.scalars(select(Batch).where(Batch.is_active.is_(True)).order_by(Batch.name)).all()


@app.post("/batches", response_model=BatchOut, status_code=201)
def create_batch(data: BatchIn, db: Session = Depends(get_db), creator: User = Depends(require_any_role("instructor", "admin"))):
    name = data.name.strip()
    if len(name) < 2:
        raise HTTPException(400, "Batch name must contain at least two characters")
    if db.scalar(select(Batch).where(func.lower(Batch.name) == name.lower())):
        raise HTTPException(409, "A batch with that name already exists")
    batch = Batch(name=name, created_by_id=creator.id)
    db.add(batch); db.commit(); db.refresh(batch)
    return batch


@app.post("/auth/register", response_model=UserOut, status_code=201)
def register(data: RegisterIn, db: Session = Depends(get_db)):
    if data.role != "student":
        raise HTTPException(400, "Public registration is student-only; provision instructors securely")
    if db.scalar(select(User).where(User.email == data.email.lower())):
        raise HTTPException(409, "Email already registered")
    batch = db.get(Batch, data.batch_id)
    if not batch or not batch.is_active:
        raise HTTPException(400, "Choose an active batch")
    user = User(email=data.email.lower(), full_name=data.full_name, password_hash=hash_password(data.password), role="student", phone=data.phone, institute_name=data.institute_name, batch_id=batch.id)
    db.add(user); db.commit(); db.refresh(user)
    return user


@app.post("/auth/login", response_model=TokenOut)
def login(data: LoginIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == data.email.lower()))
    if not user or not user.is_active or not verify_password(data.password, user.password_hash):
        raise HTTPException(401, "Incorrect email or password", headers={"WWW-Authenticate": "Bearer"})
    return {"access_token": make_token(user), "refresh_token": make_token(user, "refresh"), "user": user}


@app.post("/auth/refresh", response_model=TokenOut)
def refresh_auth(data: RefreshIn, db: Session = Depends(get_db)):
    try:
        payload = jwt.decode(data.refresh_token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm])
        user_id = int(payload.get("sub", ""))
        if payload.get("type") != "refresh":
            raise ValueError("Not a refresh token")
    except (JWTError, ValueError):
        raise HTTPException(401, "Invalid or expired refresh token")
    user = db.get(User, user_id)
    if not user or not user.is_active or payload.get("ver", 0) != user.auth_version:
        raise HTTPException(401, "Invalid or expired refresh token")
    return {"access_token": make_token(user), "refresh_token": make_token(user, "refresh"), "user": user}


@app.post("/auth/logout", status_code=204)
def logout_auth(db: Session = Depends(get_db), user: User = Depends(current_user)):
    user.auth_version += 1
    db.commit()


@app.get("/auth/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return user


@app.post("/exams", response_model=ExamOut, status_code=201)
def create_exam(data: ExamIn, db: Session = Depends(get_db), instructor: User = Depends(require_role("instructor"))):
    exam = Examination(**data.model_dump(), instructor_id=instructor.id)
    db.add(exam); db.commit(); db.refresh(exam)
    return exam


@app.put("/exams/{exam_id}/attempt-limit", response_model=ExamOut)
def update_attempt_limit(exam_id: int, data: AttemptLimitIn, db: Session = Depends(get_db), instructor: User = Depends(require_role("instructor"))):
    exam = db.scalar(select(Examination).where(Examination.id == exam_id, Examination.instructor_id == instructor.id))
    if not exam:
        raise HTTPException(404, "Examination not found")
    used_counts = db.execute(select(ExamSession.student_id, func.count(ExamSession.id)).where(ExamSession.examination_id == exam.id).group_by(ExamSession.student_id)).all()
    if any(count > data.max_attempts_per_student for _, count in used_counts):
        raise HTTPException(409, "The limit cannot be lower than attempts already used by a student")
    exam.max_attempts_per_student = data.max_attempts_per_student
    db.commit(); db.refresh(exam)
    return exam


@app.delete("/exams/{exam_id}", status_code=204, response_class=Response)
def delete_exam(exam_id: int, db: Session = Depends(get_db), instructor: User = Depends(require_role("instructor"))) -> Response:
    exam = db.scalar(select(Examination).where(Examination.id == exam_id, Examination.instructor_id == instructor.id))
    if not exam:
        raise HTTPException(404, "Examination not found")
    for session in db.scalars(select(ExamSession).where(ExamSession.examination_id == exam.id)).all():
        db.delete(session)
    db.delete(exam)
    db.commit()
    return Response(status_code=204)


@app.get("/exams", response_model=list[ExamOut])
def list_exams(db: Session = Depends(get_db), user: User = Depends(current_user)):
    if user.role == "student":
        if not user.batch_id:
            return []
        query = select(Examination).join(exam_batch_targets).where(Examination.is_published.is_(True), exam_batch_targets.c.batch_id == user.batch_id)
    elif user.role == "instructor":
        query = select(Examination).where(Examination.instructor_id == user.id)
    else:
        return []
    return db.scalars(query.order_by(Examination.id.desc())).all()


@app.post("/exams/{exam_id}/questions", status_code=201)
def add_question(exam_id: int, data: QuestionIn, db: Session = Depends(get_db), instructor: User = Depends(require_role("instructor"))):
    exam = db.get(Examination, exam_id)
    if not exam or exam.instructor_id != instructor.id or exam.is_published:
        raise HTTPException(404, "Editable examination not found")
    correct_count = sum(option.is_correct for option in data.options)
    if correct_count < 1 or (not data.allow_multiple and correct_count != 1):
        raise HTTPException(400, "Choose at least one correct option; choose exactly one unless multiple answers are enabled")
    question = Question(examination_id=exam.id, prompt=data.prompt, position=data.position, points=data.points, allow_multiple=data.allow_multiple, options=[MCQOption(**option.model_dump()) for option in data.options])
    db.add(question); db.commit()
    return {"status": "created"}


@app.get("/exams/{exam_id}/questions")
def list_exam_questions(exam_id: int, db: Session = Depends(get_db), instructor: User = Depends(require_role("instructor"))):
    exam = db.scalar(select(Examination).options(selectinload(Examination.questions).selectinload(Question.options)).where(Examination.id == exam_id, Examination.instructor_id == instructor.id))
    if not exam:
        raise HTTPException(404, "Examination not found")
    return [{"id": question.id, "prompt": question.prompt, "position": question.position, "points": question.points, "allow_multiple": question.allow_multiple, "options": [{"id": option.id, "text": option.text, "is_correct": option.is_correct} for option in question.options]} for question in sorted(exam.questions, key=lambda item: item.position)]


@app.post("/exams/{exam_id}/questions/import-csv", status_code=201)
async def import_questions_csv(exam_id: int, file: UploadFile = File(...), db: Session = Depends(get_db), instructor: User = Depends(require_role("instructor"))):
    exam = db.get(Examination, exam_id)
    if not exam or exam.instructor_id != instructor.id or exam.is_published:
        raise HTTPException(404, "Editable examination not found")
    content = await file.read(2_000_001)
    if len(content) > 2_000_000:
        raise HTTPException(413, "CSV file must be 2 MB or smaller")
    try:
        reader = csv.DictReader(io.StringIO(content.decode("utf-8-sig")))
        required = {"question", "option_a", "option_b", "correct_options"}
        if not reader.fieldnames or not required.issubset(set(reader.fieldnames)):
            raise HTTPException(400, "CSV needs question, option_a, option_b, and correct_options columns")
        records = list(reader)
    except UnicodeDecodeError:
        raise HTTPException(400, "CSV must be UTF-8 encoded")
    if not records:
        raise HTTPException(400, "CSV contains no question rows")
    if len(records) > 500:
        raise HTTPException(400, "Import up to 500 questions per CSV")

    new_questions = []
    base_position = db.scalar(select(func.max(Question.position)).where(Question.examination_id == exam.id))
    base_position = (base_position + 1) if base_position is not None else 0
    for row_number, row in enumerate(records, start=2):
        prompt = (row.get("question") or "").strip()
        labels = ["a", "b", "c", "d", "e", "f"]
        filled = [(label, (row.get(f"option_{label}") or "").strip()) for label in labels]
        filled = [(label, text) for label, text in filled if text]
        correct_labels = {label.strip().lower() for label in (row.get("correct_options") or "").split(",") if label.strip()}
        allow_multiple_text = (row.get("allow_multiple") or "false").strip().lower()
        if allow_multiple_text not in {"true", "false", "yes", "no", "1", "0"}:
            raise HTTPException(400, f"Row {row_number}: allow_multiple must be true or false")
        allow_multiple = allow_multiple_text in {"true", "yes", "1"}
        available_labels = {label for label, _ in filled}
        if not prompt or len(filled) < 2:
            raise HTTPException(400, f"Row {row_number}: provide a question and at least two non-empty options")
        if not correct_labels or not correct_labels.issubset(available_labels):
            raise HTTPException(400, f"Row {row_number}: correct_options must name existing choices (A-F)")
        if not allow_multiple and len(correct_labels) != 1:
            raise HTTPException(400, f"Row {row_number}: multiple correct choices require allow_multiple=true")
        try:
            points = int((row.get("points") or "1").strip())
        except ValueError:
            raise HTTPException(400, f"Row {row_number}: points must be a whole number")
        if not 1 <= points <= 100:
            raise HTTPException(400, f"Row {row_number}: points must be between 1 and 100")
        new_questions.append(Question(examination_id=exam.id, prompt=prompt, position=base_position + len(new_questions), points=points, allow_multiple=allow_multiple, options=[MCQOption(text=text, is_correct=label in correct_labels) for label, text in filled]))
    db.add_all(new_questions)
    db.commit()
    return {"created_count": len(new_questions)}


@app.put("/exams/{exam_id}/publish", response_model=ExamOut)
def publish_exam(exam_id: int, data: PublishIn, db: Session = Depends(get_db), instructor: User = Depends(require_role("instructor"))):
    exam = db.scalar(select(Examination).options(selectinload(Examination.questions).selectinload(Question.options)).where(Examination.id == exam_id, Examination.instructor_id == instructor.id))
    if not exam:
        raise HTTPException(404, "Examination not found")
    if not exam.questions:
        raise HTTPException(400, "Add at least one question before publishing")
    if any(len(q.options) < 2 or sum(option.is_correct for option in q.options) < 1 or (not q.allow_multiple and sum(option.is_correct for option in q.options) != 1) for q in exam.questions):
        raise HTTPException(400, "Every question needs at least two options and valid correct answer settings")
    batch_ids = set(data.batch_ids)
    batches = db.scalars(select(Batch).where(Batch.id.in_(batch_ids), Batch.is_active.is_(True))).all()
    if len(batches) != len(batch_ids):
        raise HTTPException(400, "Choose only active batches")
    if exam.is_published:
        current_ids = {batch.id for batch in exam.target_batches}
        additions = [batch for batch in batches if batch.id not in current_ids]
        if not additions:
            raise HTTPException(409, "Choose at least one batch that is not already assigned")
        exam.target_batches = [*exam.target_batches, *additions]
    else:
        exam.target_batches = list(batches)
    exam.is_published = True
    db.commit(); db.refresh(exam)
    return exam


def finalize_session(session: ExamSession, db: Session, now: datetime | None = None) -> ExamSession:
    if session.status != "in_progress":
        return session
    current_time = now or datetime.now(timezone.utc)
    exam = db.scalar(select(Examination).options(selectinload(Examination.questions).selectinload(Question.options)).where(Examination.id == session.examination_id))
    saved_answers = db.scalars(select(StudentAnswer).where(StudentAnswer.session_id == session.id)).all()
    selected_by_question: dict[int, set[int]] = {}
    for answer in saved_answers:
        if answer.selected_option_id is not None:
            selected_by_question.setdefault(answer.question_id, set()).add(answer.selected_option_id)
    total_points = 0
    score = 0
    for question in exam.questions:
        total_points += question.points
        correct = {option.id for option in question.options if option.is_correct}
        selected = selected_by_question.get(question.id, set())
        if correct and selected == correct:
            score += question.points
    session.score = score
    session.total_points = total_points
    session.submitted_at = session.ends_at if current_time >= session.ends_at else current_time
    session.status = "submitted"
    db.commit(); db.refresh(session)
    return session


@app.post("/exams/{exam_id}/sessions", response_model=SessionOut, status_code=201)
def start_session(exam_id: int, db: Session = Depends(get_db), student: User = Depends(require_role("student"))):
    exam = db.get(Examination, exam_id)
    if not exam or not exam.is_published or student.batch_id not in {batch.id for batch in exam.target_batches}:
        raise HTTPException(404, "Published examination not found")
    now = datetime.now(timezone.utc)
    existing = db.scalar(select(ExamSession).where(ExamSession.examination_id == exam_id, ExamSession.student_id == student.id, ExamSession.status == "in_progress").order_by(ExamSession.id.desc()))
    if existing:
        raise HTTPException(409, "An attempt is already active. It will be submitted if you leave the exam page.")
    used_attempts = db.scalar(select(func.count(ExamSession.id)).where(ExamSession.examination_id == exam.id, ExamSession.student_id == student.id)) or 0
    if used_attempts >= exam.max_attempts_per_student:
        raise HTTPException(403, "No attempts remain for this examination")
    session = ExamSession(examination_id=exam_id, student_id=student.id, started_at=now, ends_at=now + timedelta(minutes=exam.duration_minutes))
    db.add(session); db.commit(); db.refresh(session)
    return session


@app.get("/student/dashboard")
def student_dashboard(db: Session = Depends(get_db), student: User = Depends(require_role("student"))):
    now = datetime.now(timezone.utc)
    in_progress = db.scalars(select(ExamSession).where(ExamSession.student_id == student.id, ExamSession.status == "in_progress")).all()
    for session in in_progress:
        # A dashboard request outside the active exam page means an interrupted attempt.
        finalize_session(session, db, now)
    if not student.batch_id:
        return {"batch_id": None, "batch_name": None, "examinations": []}
    batch = db.get(Batch, student.batch_id)
    exams = db.scalars(select(Examination).join(exam_batch_targets).where(Examination.is_published.is_(True), exam_batch_targets.c.batch_id == student.batch_id).order_by(Examination.id.desc())).all()
    sessions = db.scalars(select(ExamSession).where(ExamSession.student_id == student.id).order_by(ExamSession.started_at.desc())).all()
    by_exam: dict[int, list[ExamSession]] = {}
    for session in sessions:
        by_exam.setdefault(session.examination_id, []).append(session)
    result = []
    def session_payload(attempt: ExamSession):
        return {"id": attempt.id, "status": attempt.status, "started_at": attempt.started_at, "ends_at": attempt.ends_at, "submitted_at": attempt.submitted_at, "score": attempt.score, "total_points": attempt.total_points, "warning_count": attempt.warning_count}
    for exam in exams:
        attempts = by_exam.get(exam.id, [])
        used = len(attempts)
        result.append({
            "id": exam.id,
            "title": exam.title,
            "duration_minutes": exam.duration_minutes,
            "max_attempts_per_student": exam.max_attempts_per_student,
            "attempts_used": used,
            "attempts_remaining": max(0, exam.max_attempts_per_student - used),
            "latest_session": session_payload(attempts[0]) if attempts else None,
            "attempts": [session_payload(attempt) for attempt in attempts],
        })
    return {"batch_id": student.batch_id, "batch_name": batch.name if batch else None, "examinations": result}


@app.get("/sessions/{session_id}/questions")
def get_session_questions(session_id: int, db: Session = Depends(get_db), student: User = Depends(require_role("student"))):
    session = db.get(ExamSession, session_id)
    if not session or session.student_id != student.id or session.status != "in_progress":
        raise HTTPException(404, "Active session not found")
    if datetime.now(timezone.utc) >= session.ends_at:
        finalize_session(session, db)
        raise HTTPException(409, "Time expired; session submitted")
    exam = db.scalar(select(Examination).options(selectinload(Examination.questions).selectinload(Question.options)).where(Examination.id == session.examination_id))
    answers = db.scalars(select(StudentAnswer).where(StudentAnswer.session_id == session.id)).all()
    answer_map = {}
    for answer in answers:
        if answer.selected_option_id is not None:
            answer_map.setdefault(str(answer.question_id), []).append(answer.selected_option_id)
    return {"session": SessionOut.model_validate(session), "answers": answer_map, "questions": [{"id": q.id, "prompt": q.prompt, "position": q.position, "points": q.points, "allow_multiple": q.allow_multiple, "options": [{"id": o.id, "text": o.text} for o in q.options]} for q in sorted(exam.questions, key=lambda item: item.position)]}


def active_session(session_id: int, student: User, db: Session) -> ExamSession:
    session = db.get(ExamSession, session_id)
    if not session or session.student_id != student.id or session.status != "in_progress":
        raise HTTPException(404, "Active session not found")
    if datetime.now(timezone.utc) >= session.ends_at:
        finalize_session(session, db)
        raise HTTPException(409, "Time expired; session submitted")
    return session


@app.put("/sessions/{session_id}/answers")
def save_answer(session_id: int, data: AnswerIn, db: Session = Depends(get_db), student: User = Depends(require_role("student"))):
    session = active_session(session_id, student, db)
    question = db.get(Question, data.question_id)
    selected_ids = set(data.selected_option_ids)
    if not question or question.examination_id != session.examination_id:
        raise HTTPException(400, "Question or option does not belong to this exam")
    if not question.allow_multiple and len(selected_ids) > 1:
        raise HTTPException(400, "This question allows only one selected option")
    if selected_ids:
        valid_ids = set(db.scalars(select(MCQOption.id).where(MCQOption.question_id == question.id, MCQOption.id.in_(selected_ids))).all())
        if valid_ids != selected_ids:
            raise HTTPException(400, "One or more selected options do not belong to this question")
    db.execute(delete(StudentAnswer).where(StudentAnswer.session_id == session.id, StudentAnswer.question_id == question.id))
    db.add_all([StudentAnswer(session_id=session.id, question_id=question.id, selected_option_id=option_id) for option_id in selected_ids])
    db.commit()
    return {"status": "saved"}


@app.post("/sessions/{session_id}/events", status_code=201)
def log_event(session_id: int, data: EventIn, db: Session = Depends(get_db), student: User = Depends(require_role("student"))):
    session = active_session(session_id, student, db)
    db.add(ProctoringEvent(session_id=session.id, event_type=data.event_type, details=data.details))
    immediate_submit_types = {"page_exit", "tab_close", "logout"}
    warning_types = {"fullscreen_exit", "visibility_hidden", "copy", "paste", "cut", "context_menu", "shortcut_copy", "shortcut_paste", "shortcut_cut"}
    auto_submitted = False
    if data.event_type in immediate_submit_types:
        finalize_session(session, db)
        auto_submitted = True
    elif data.event_type in warning_types:
        session.warning_count += 1
        if session.warning_count >= 3:
            finalize_session(session, db)
            auto_submitted = True
        else:
            db.commit()
    else:
        db.commit()
    return {"status": "recorded", "is_warning": data.event_type in warning_types, "warning_count": session.warning_count, "warnings_remaining": max(0, 3 - session.warning_count), "auto_submitted": auto_submitted, "score": session.score, "total_points": session.total_points}


@app.post("/sessions/{session_id}/submit", response_model=SessionOut)
def submit(session_id: int, db: Session = Depends(get_db), student: User = Depends(require_role("student"))):
    session = db.get(ExamSession, session_id)
    if not session or session.student_id != student.id:
        raise HTTPException(404, "Session not found")
    if session.status == "in_progress":
        finalize_session(session, db)
    return session
