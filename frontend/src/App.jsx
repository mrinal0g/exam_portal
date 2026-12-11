import { useEffect, useRef, useState } from "react";
import { request } from "./api.js";
import QuestionManager from "./QuestionManager.jsx";
import ExamTimer from "./ExamTimer.jsx";
import InstructorDashboard from "./InstructorDashboard.jsx";
import "./management.css";

export default function App() {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [message, setMessage] = useState("");
  const [exams, setExams] = useState([]);
  const [studentDashboard, setStudentDashboard] = useState(null);
  const [batches, setBatches] = useState([]);
  const [session, setSession] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [warningToast, setWarningToast] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [selectedAnswers, setSelectedAnswers] = useState({});
  const [authMode, setAuthMode] = useState("login");
  const [examTitle, setExamTitle] = useState("");
  const [duration, setDuration] = useState(30);
  const [maxAttempts, setMaxAttempts] = useState(1);
  const [attemptLimitEdits, setAttemptLimitEdits] = useState({});
  const [batchName, setBatchName] = useState("");
  const [selectedExam, setSelectedExam] = useState(null);
  const [publishingExam, setPublishingExam] = useState(null);
  const [publishBatchIds, setPublishBatchIds] = useState([]);
  const exitWarningSent = useRef(false);

  async function refresh() {
    if (user?.role === "student") {
      const dashboard = await request("/student/dashboard");
      setStudentDashboard(dashboard);
    }
    else if (user?.role === "instructor") setExams(await request("/exams"));
  }
  async function refreshBatches() { setBatches(await request("/batches")); }

  useEffect(() => { refreshBatches().catch((error) => setMessage(error.message)); }, []);
  useEffect(() => {
    if (!localStorage.getItem("token")) { setAuthReady(true); return; }
    request("/auth/me").then(setUser).catch(() => localStorage.removeItem("token")).finally(() => setAuthReady(true));
  }, []);
  useEffect(() => { if (user) refresh().catch((error) => setMessage(error.message)); }, [user]);
  useEffect(() => {
    if (!user) return;
    const renew = () => { if (!document.hidden) request("/auth/me").catch(() => {}); };
    const interval = setInterval(renew, 10 * 60 * 1000);
    document.addEventListener("visibilitychange", renew);
    return () => { clearInterval(interval); document.removeEventListener("visibilitychange", renew); };
  }, [user]);
  useEffect(() => {
    if (!warningToast) return;
    const timeout = setTimeout(() => setWarningToast(null), 4000);
    return () => clearTimeout(timeout);
  }, [warningToast]);

  async function auth(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      if (authMode === "register") {
        await request("/auth/register", { method: "POST", body: JSON.stringify({
          email: form.get("email"), full_name: form.get("name"), password: form.get("password"),
          phone: form.get("phone"), institute_name: form.get("institute_name"), batch_id: Number(form.get("batch_id")),
        }) });
      }
      const result = await request("/auth/login", { method: "POST", body: JSON.stringify({ email: form.get("email"), password: form.get("password") }) });
      localStorage.setItem("token", result.access_token);
      localStorage.setItem("refreshToken", result.refresh_token);
      setUser(result.user);
      setMessage("");
    } catch (error) { setMessage(error.message); }
  }

  async function createExam(event) {
    event.preventDefault();
    try {
      await request("/exams", { method: "POST", body: JSON.stringify({ title: examTitle, duration_minutes: Number(duration), max_attempts_per_student: Number(maxAttempts) }) });
      setExamTitle(""); setMaxAttempts(1);
      await refresh();
    } catch (error) { setMessage(error.message); }
  }

  async function saveAttemptLimit(exam) {
    const value = Number(attemptLimitEdits[exam.id] ?? exam.max_attempts_per_student);
    try {
      await request(`/exams/${exam.id}/attempt-limit`, { method: "PUT", body: JSON.stringify({ max_attempts_per_student: value }) });
      setMessage("Attempt limit updated.");
      await refresh();
    } catch (error) { setMessage(error.message); }
  }

  async function createBatch(event) {
    event.preventDefault();
    try {
      await request("/batches", { method: "POST", body: JSON.stringify({ name: batchName }) });
      setBatchName("");
      await refreshBatches();
    } catch (error) { setMessage(error.message); }
  }

  function openPublish(exam) {
    setPublishingExam(exam);
    setPublishBatchIds(exam.target_batches.map((batch) => batch.id));
  }

  async function publishExam() {
    if (!publishingExam || publishBatchIds.length === 0) { setMessage("Select at least one batch before publishing."); return; }
    try {
      await request(`/exams/${publishingExam.id}/publish`, { method: "PUT", body: JSON.stringify({ batch_ids: publishBatchIds }) });
      setPublishingExam(null);
      setMessage("");
      await refresh();
    } catch (error) { setMessage(error.message); }
  }

  async function openSession(sessionId) {
    try {
      const result = await request(`/sessions/${sessionId}/questions`);
      setSession(result.session);
      setQuestions(result.questions);
      setSelectedAnswers(result.answers || {});
      setIsFullscreen(Boolean(document.fullscreenElement));
      setMessage("");
    } catch (error) { setMessage(error.message); }
  }

  async function start(exam) {
    try {
      const started = await request(`/exams/${exam.id}/sessions`, { method: "POST" });
      await openSession(started.id);
    } catch (error) { setMessage(error.message); }
  }

  function showWarning(text, kind = "warning") {
    setWarningToast({ id: `${Date.now()}-${Math.random()}`, text, kind });
  }

  async function reportEvent(eventType, keepalive = false) {
    if (!session) return null;
    try {
      const result = await request(`/sessions/${session.id}/events`, { method: "POST", body: JSON.stringify({ event_type: eventType }), keepalive });
      if (result.auto_submitted) {
        setSession(null);
        showWarning(`Exam submitted. Score: ${result.score ?? 0} / ${result.total_points ?? 0} points.`, "submitted");
        await refresh();
      } else if (result.is_warning) {
        setSession((current) => current ? { ...current, warning_count: result.warning_count } : current);
        showWarning(`Warning ${result.warning_count} of 3. The third warning submits this exam.`);
      }
      return result;
    } catch { return null; }
  }

  useEffect(() => {
    if (!session || session.status !== "in_progress") return;
    exitWarningSent.current = false;
    const visibility = () => {
      if (document.hidden && !exitWarningSent.current) { exitWarningSent.current = true; reportEvent("visibility_hidden"); }
      if (!document.hidden) exitWarningSent.current = false;
    };
    const fullscreen = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (!active) reportEvent("fullscreen_exit");
    };
    const clipboard = (event) => { event.preventDefault(); reportEvent(event.type); };
    const contextMenu = (event) => { event.preventDefault(); reportEvent("context_menu"); };
    const keydown = (event) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      const eventType = key === "c" ? "shortcut_copy" : key === "v" ? "shortcut_paste" : key === "x" ? "shortcut_cut" : null;
      if (eventType) { event.preventDefault(); reportEvent(eventType); }
    };
    const pageHide = () => { reportEvent("tab_close", true); };
    const restoreExitFlag = () => { exitWarningSent.current = false; };
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("fullscreenchange", fullscreen);
    document.addEventListener("copy", clipboard); document.addEventListener("paste", clipboard); document.addEventListener("cut", clipboard);
    document.addEventListener("contextmenu", contextMenu);
    document.addEventListener("keydown", keydown);
    window.addEventListener("pagehide", pageHide);
    window.addEventListener("focus", restoreExitFlag);
    document.documentElement.requestFullscreen?.().catch(() => {});
    return () => {
      document.removeEventListener("visibilitychange", visibility); document.removeEventListener("fullscreenchange", fullscreen);
      document.removeEventListener("copy", clipboard); document.removeEventListener("paste", clipboard); document.removeEventListener("cut", clipboard);
      document.removeEventListener("contextmenu", contextMenu);
      document.removeEventListener("keydown", keydown);
      window.removeEventListener("pagehide", pageHide);
      window.removeEventListener("focus", restoreExitFlag);
    };
  }, [session?.id]);

  useEffect(() => {
    if (session) return;
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  }, [session?.id]);

  async function answer(question, optionId, checked) {
    const current = selectedAnswers[question.id] || [];
    const next = question.allow_multiple
      ? (checked ? [...current, optionId] : current.filter((id) => id !== optionId))
      : (checked ? [optionId] : []);
    setSelectedAnswers((answers) => ({ ...answers, [question.id]: next }));
    try {
      await request(`/sessions/${session.id}/answers`, { method: "PUT", body: JSON.stringify({ question_id: question.id, selected_option_ids: next }) });
    } catch (error) {
      setSelectedAnswers((answers) => ({ ...answers, [question.id]: current }));
      setMessage(error.message);
    }
  }

  async function submit() {
    try {
      const result = await request(`/sessions/${session.id}/submit`, { method: "POST" });
      setSession(null);
      setMessage(`Exam submitted. Score: ${result.score ?? 0} / ${result.total_points ?? 0} points.`);
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      await refresh();
    } catch (error) { setMessage(error.message); }
  }

  async function logout() {
    if (session) {
      const result = await reportEvent("logout");
      if (!result?.auto_submitted) {
        try { await request(`/sessions/${session.id}/submit`, { method: "POST" }); } catch {}
        setSession(null);
      }
    }
    try { await request("/auth/logout", { method: "POST" }); } catch {}
    localStorage.removeItem("token"); localStorage.removeItem("refreshToken"); setUser(null); setSession(null); setStudentDashboard(null);
  }

  function returnToFullscreen() {
    document.documentElement.requestFullscreen?.().catch(() => showWarning("The browser could not enter fullscreen. Try the button again."));
  }

  if (!authReady) return <main className="card auth-card"><p>Checking your saved sign-in…</p></main>;
  if (!user) return (
    <main className="card auth-card">
      <h1>MCQ Exam</h1>
      <p>Stage 1 local prototype</p>
      <form onSubmit={auth}>
        <input name="email" type="email" placeholder="Email" required />
        {authMode === "register" && <>
          <input name="name" placeholder="Full name" required />
          <input name="phone" type="tel" placeholder="Phone number" pattern="[+()0-9 .-]{7,30}" required />
          <input name="institute_name" placeholder="Institute / college name" minLength="2" maxLength="200" required />
          <label className="field-label" htmlFor="registration-batch">Batch</label>
          <select id="registration-batch" name="batch_id" required defaultValue="">
            <option value="" disabled>{batches.length ? "Select your batch" : "No batches available yet"}</option>
            {batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.name} (ID: {batch.id})</option>)}
          </select>
        </>}
        <input name="password" type="password" placeholder="Password (12+ characters)" minLength="12" required />
        <button disabled={authMode === "register" && batches.length === 0}>{authMode === "login" ? "Sign in" : "Create student account"}</button>
      </form>
      <button className="link" onClick={() => setAuthMode(authMode === "login" ? "register" : "login")}>{authMode === "login" ? "Create a student account" : "Back to sign in"}</button>
      {message && <p className="error">{message}</p>}
    </main>
  );
  if (user.role === "instructor") return <InstructorDashboard user={user} onLogout={logout} />;

  return (
    <main className="shell">
      <header><div><h1>MCQ Exam</h1><p>Signed in as {user.full_name} · {user.role}</p></div><button className="secondary" onClick={logout}>Sign out</button></header>
      {message && <p className="notice" role="status">{message}</p>}
      {warningToast && <div key={warningToast.id} className={`warning-toast ${warningToast.kind}`} role="alert">{warningToast.text}</div>}
      {session ? (
        <section className="card">
          <div className="session-head"><h2>Exam in progress</h2><ExamTimer endsAt={session.ends_at} onExpire={submit} /></div>
          <p className="warning-count">Warnings: {session.warning_count || 0} / 3. The third warning submits this exam automatically.</p>
          <p className="muted">Changing tabs, exiting fullscreen, or attempting copy/paste counts as a warning. Closing this page or signing out submits immediately.</p>
          {!isFullscreen && <div className="fullscreen-warning"><span>Fullscreen has ended. This counts as a warning.</span><button type="button" onClick={returnToFullscreen}>Return to fullscreen</button></div>}
          {questions.map((question, index) => <article className="question" key={question.id}>
            <h3>{index + 1}. {question.prompt}</h3>
            <p className="muted">{question.allow_multiple ? "Select all that apply" : "Select one answer"}</p>
            {question.options.map((option) => <label key={option.id}>
              <input type="checkbox" checked={(selectedAnswers[question.id] || []).includes(option.id)} onChange={(event) => answer(question, option.id, event.target.checked)} /> {option.text}
            </label>)}
          </article>)}
          <button onClick={submit}>Submit exam</button>
        </section>
      ) : selectedExam ? (
        <QuestionManager exam={selectedExam} onBack={() => { setSelectedExam(null); refresh().catch((error) => setMessage(error.message)); }} />
      ) : (
        <>
          {(user.role === "instructor" || user.role === "admin") && <>
            <form className="card inline" onSubmit={createBatch}>
              <h2>Create student batch</h2>
              <p className="muted">Students choose one of these batches during registration.</p>
              <input value={batchName} onChange={(event) => setBatchName(event.target.value)} placeholder="Batch name (e.g. Python 2027 Morning)" required />
              <button>Create batch</button>
              {batches.length > 0 && <p className="muted">Available: {batches.map((batch) => `${batch.name} (ID ${batch.id})`).join(" · ")}</p>}
            </form>
          </>}
          {user.role === "instructor" && <form className="card inline" onSubmit={createExam}>
            <h2>Create examination</h2>
            <input value={examTitle} onChange={(event) => setExamTitle(event.target.value)} placeholder="Exam title" required />
            <input type="number" value={duration} min="1" max="600" onChange={(event) => setDuration(event.target.value)} aria-label="Duration in minutes" />
            <label className="form-row-label">Attempts allowed per student<input type="number" value={maxAttempts} min="1" max="20" onChange={(event) => setMaxAttempts(event.target.value)} /></label>
            <button>Create draft</button>
          </form>}
          {user.role === "instructor" && <section>
            <h2>Your examinations</h2>
            {exams.length === 0 ? <p className="muted">No exams created yet.</p> : exams.map((exam) => <article className="exam exam-stack" key={exam.id}>
              <div className="exam-row"><div><h3>{exam.title}</h3><p>{exam.duration_minutes} minutes · {exam.max_attempts_per_student} attempt{exam.max_attempts_per_student === 1 ? "" : "s"} per student · {exam.is_published ? "Published" : "Draft"}</p>{exam.is_published && <p className="muted">Assigned to: {exam.target_batches.map((batch) => batch.name).join(", ")}</p>}</div>
                <div className="exam-actions"><button className="secondary" onClick={() => setSelectedExam(exam)}>{exam.is_published ? "View questions" : "Manage questions"}</button>{!exam.is_published && <button onClick={() => openPublish(exam)}>Publish for batches</button>}</div>
              </div>
              <div className="attempt-limit-setting"><label>Attempts allowed per student<input type="number" min="1" max="20" value={attemptLimitEdits[exam.id] ?? exam.max_attempts_per_student} onChange={(event) => setAttemptLimitEdits((values) => ({ ...values, [exam.id]: event.target.value }))} /></label><button className="secondary" onClick={() => saveAttemptLimit(exam)}>Save attempt limit</button></div>
              {publishingExam?.id === exam.id && <div className="batch-targets"><h4>Choose who can take this exam</h4>{batches.length === 0 ? <p className="muted">Create a batch before publishing.</p> : batches.map((batch) => <label key={batch.id}><input type="checkbox" checked={publishBatchIds.includes(batch.id)} onChange={(event) => setPublishBatchIds((ids) => event.target.checked ? [...ids, batch.id] : ids.filter((id) => id !== batch.id))} /> {batch.name} <span className="muted">(ID: {batch.id})</span></label>)}<div className="exam-actions"><button onClick={publishExam} disabled={batches.length === 0}>Publish to selected batches</button><button className="secondary" onClick={() => setPublishingExam(null)}>Cancel</button></div></div>}
            </article>)}
          </section>}
          {user.role === "student" && <section className="student-dashboard">
            <div className="student-dashboard-heading"><div><h2>My examinations</h2><p className="muted">Batch: {studentDashboard?.batch_name || "Not assigned"}</p></div></div>
            {!studentDashboard?.examinations?.length ? <p className="muted">No exams are currently published for your batch.</p> : studentDashboard.examinations.map((exam) => {
              return <article className="student-exam-card" key={exam.id}>
                <div className="student-exam-summary"><div><h3>{exam.title}</h3><p>{exam.duration_minutes} minutes · {exam.attempts_remaining} of {exam.max_attempts_per_student} attempts available</p></div>
                  <button onClick={() => start(exam)} disabled={exam.attempts_remaining <= 0}>{exam.attempts_remaining > 0 ? "Start exam" : "No attempts left"}</button>
                </div>
                {exam.attempts.length > 0 && <div className="attempt-history"><h4>Attempt history</h4>{exam.attempts.map((attempt, index) => <div className="attempt-row" key={attempt.id}><span>Attempt {exam.attempts.length - index}</span><span className={`attempt-status ${attempt.status}`}>{attempt.status === "in_progress" ? "In progress" : "Submitted"}</span>{attempt.status === "submitted" && <strong>Score: {attempt.score ?? 0} / {attempt.total_points ?? 0} · warnings {attempt.warning_count}/3</strong>}<time>{new Date(attempt.started_at).toLocaleString()}</time></div>)}</div>}
              </article>;
            })}
          </section>}
          {user.role === "admin" && <p className="muted">Admin access is for batch administration. Instructors create and publish examinations.</p>}
        </>
      )}
    </main>
  );
}
