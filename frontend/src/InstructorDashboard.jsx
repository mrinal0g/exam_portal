import { useEffect, useMemo, useState } from "react";
import { request } from "./api.js";
import QuestionManager from "./QuestionManager.jsx";
import ConfirmDialog from "./ConfirmDialog.jsx";
import "./instructor.css";

const navItems = [
  { id: "overview", label: "Overview", icon: "⌂" },
  { id: "exams", label: "Examinations", icon: "▤" },
  { id: "batches", label: "Batches", icon: "▦" },
];

export default function InstructorDashboard({ user, onLogout }) {
  const [exams, setExams] = useState([]);
  const [batches, setBatches] = useState([]);
  const [page, setPage] = useState("overview");
  const [selectedExam, setSelectedExam] = useState(null);
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [examTitle, setExamTitle] = useState("");
  const [duration, setDuration] = useState(30);
  const [attempts, setAttempts] = useState(1);
  const [batchName, setBatchName] = useState("");
  const [attemptEdits, setAttemptEdits] = useState({});
  const [targetingExam, setTargetingExam] = useState(null);
  const [targetBatchIds, setTargetBatchIds] = useState([]);
  const [confirmation, setConfirmation] = useState(null);

  async function loadDashboard() {
    const [examRows, batchRows] = await Promise.all([request("/exams"), request("/batches")]);
    setExams(examRows);
    setBatches(batchRows);
  }

  useEffect(() => { loadDashboard().catch((error) => setNotice(error.message)); }, []);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(""), 4500);
    return () => clearTimeout(timeout);
  }, [notice]);

  const filteredExams = useMemo(() => exams.filter((exam) => {
    const matchesSearch = exam.title.toLowerCase().includes(search.trim().toLowerCase());
    const matchesStatus = statusFilter === "all" || (statusFilter === "published" ? exam.is_published : !exam.is_published);
    return matchesSearch && matchesStatus;
  }), [exams, search, statusFilter]);

  async function createExam(event) {
    event.preventDefault();
    try {
      await request("/exams", { method: "POST", body: JSON.stringify({ title: examTitle.trim(), duration_minutes: Number(duration), max_attempts_per_student: Number(attempts) }) });
      setExamTitle(""); setDuration(30); setAttempts(1); setCreateOpen(false); setPage("exams"); setNotice("Draft examination created.");
      await loadDashboard();
    } catch (error) { setNotice(error.message); }
  }

  async function createBatch(event) {
    event.preventDefault();
    try {
      await request("/batches", { method: "POST", body: JSON.stringify({ name: batchName.trim() }) });
      setBatchName(""); setNotice("Batch created. Students can select it during registration."); await loadDashboard();
    } catch (error) { setNotice(error.message); }
  }

  function confirmAttemptLimit(exam) {
    const value = Number(attemptEdits[exam.id] ?? exam.max_attempts_per_student);
    if (!Number.isInteger(value) || value < 1 || value > 20) { setNotice("Enter an attempt limit from 1 to 20."); return; }
    if (value === exam.max_attempts_per_student) { setNotice("The attempt limit is already set to that value."); return; }
    setConfirmation({
      title: "Change the attempt limit?",
      message: `Set “${exam.title}” to ${value} attempt${value === 1 ? "" : "s"} per student? Students will see the new limit. The limit cannot be lowered below attempts already used.`,
      confirmLabel: "Save new limit",
      onConfirm: async () => {
        try {
          await request(`/exams/${exam.id}/attempt-limit`, { method: "PUT", body: JSON.stringify({ max_attempts_per_student: value }) });
          setNotice("Attempt limit updated."); await loadDashboard(); return true;
        } catch (error) { setNotice(error.message); return false; }
      },
    });
  }

  function openTargeting(exam) {
    const assigned = new Set((exam.target_batches || []).map((batch) => batch.id));
    const available = exam.is_published ? batches.filter((batch) => !assigned.has(batch.id)) : batches;
    setTargetingExam(exam);
    setTargetBatchIds(exam.is_published ? [] : available.map((batch) => batch.id));
  }

  function confirmPublish() {
    if (!targetingExam || targetBatchIds.length === 0) { setNotice("Select at least one batch."); return; }
    const isRepublish = targetingExam.is_published;
    const selectedNames = batches.filter((batch) => targetBatchIds.includes(batch.id)).map((batch) => batch.name).join(", ");
    setConfirmation({
      title: isRepublish ? "Add this exam to more batches?" : "Publish this examination?",
      message: isRepublish
        ? `Students in ${selectedNames} will be able to start “${targetingExam.title}”. Existing batch assignments will remain in place.`
        : `“${targetingExam.title}” will become available to students in ${selectedNames}. They can start as soon as it is published.`,
      confirmLabel: isRepublish ? "Add batches" : "Publish exam",
      onConfirm: async () => {
        try {
          await request(`/exams/${targetingExam.id}/publish`, { method: "PUT", body: JSON.stringify({ batch_ids: targetBatchIds }) });
          setTargetingExam(null); setNotice(isRepublish ? "Exam added to selected batches." : "Exam published to selected batches."); await loadDashboard(); return true;
        } catch (error) { setNotice(error.message); return false; }
      },
    });
  }

  function confirmDelete(exam) {
    setConfirmation({
      title: "Delete this examination?",
      message: `“${exam.title}” and all its questions, submissions, scores, and proctoring events will be permanently deleted. Students will no longer see it. This cannot be undone.`,
      confirmLabel: "Delete examination",
      danger: true,
      onConfirm: async () => {
        try {
          await request(`/exams/${exam.id}`, { method: "DELETE" });
          setNotice("Examination deleted."); await loadDashboard(); return true;
        } catch (error) { setNotice(error.message); return false; }
      },
    });
  }

  const publishedCount = exams.filter((exam) => exam.is_published).length;
  const draftCount = exams.length - publishedCount;

  return (
    <div className="instructor-app">
      <aside className="instructor-sidebar">
        <div className="instructor-brand"><div className="brand-mark">E</div><div><strong>Exam workspace</strong><span>Instructor portal</span></div></div>
        <p className="sidebar-caption">WORKSPACE</p>
        <nav aria-label="Instructor navigation">{navItems.map((item) => <button key={item.id} className={page === item.id ? "active" : ""} onClick={() => { setPage(item.id); setSelectedExam(null); }}><span className="nav-icon">{item.icon}</span>{item.label}{item.id === "exams" && <span className="nav-count">{exams.length}</span>}</button>)}</nav>
        <div className="sidebar-bottom"><div className="instructor-avatar">{user.full_name?.slice(0, 1)?.toUpperCase()}</div><div className="sidebar-user"><strong>{user.full_name}</strong><span>Instructor</span></div><button className="sidebar-signout" title="Sign out" onClick={onLogout}>↗</button></div>
      </aside>

      <main className="instructor-main">
        <header className="instructor-topbar"><div><p className="breadcrumb">Instructor workspace <span>/</span> {selectedExam ? selectedExam.title : navItems.find((item) => item.id === page)?.label}</p><h1>{selectedExam ? "Question manager" : page === "overview" ? "Good to see you" : page === "exams" ? "Examinations" : "Student batches"}</h1></div>
          {!selectedExam && page !== "batches" && <button className="primary-action" onClick={() => setCreateOpen(true)}><span>＋</span> Create examination</button>}
        </header>
        {notice && <div className="instructor-toast" role="status">{notice}<button onClick={() => setNotice("")} aria-label="Dismiss">×</button></div>}

        {selectedExam ? <QuestionManager exam={selectedExam} onBack={() => { setSelectedExam(null); loadDashboard().catch((error) => setNotice(error.message)); }} /> : page === "overview" ? (
          <>
            <section className="welcome-panel"><div><p className="eyebrow-light">YOUR TEACHING SPACE</p><h2>Plan, publish, and track your assessments.</h2><p>Manage question sets, control attempts, and reach the right student batches.</p></div><div className="welcome-graphic" aria-hidden="true"><span>✦</span><span>▤</span><span>✓</span></div></section>
            <section className="overview-stats" aria-label="Workspace summary">
              <StatCard label="Total examinations" value={exams.length} detail="Across your workspace" icon="▤" />
              <StatCard label="Published" value={publishedCount} detail="Available to assigned batches" icon="◉" tone="green" />
              <StatCard label="Drafts" value={draftCount} detail="Still being prepared" icon="✎" tone="amber" />
              <StatCard label="Active batches" value={batches.length} detail="Available for registration" icon="▦" tone="violet" />
            </section>
            <section className="content-panel"><div className="panel-heading"><div><h2>Recent examinations</h2><p>Quick access to your latest assessment work.</p></div><button className="text-action" onClick={() => setPage("exams")}>View all examinations <span>→</span></button></div>
              {exams.length ? <div className="exam-list">{exams.slice(0, 5).map((exam) => <ExamRow key={exam.id} exam={exam} onQuestions={() => setSelectedExam(exam)} onTarget={() => openTargeting(exam)} onDelete={() => confirmDelete(exam)} onAttemptChange={(value) => setAttemptEdits((current) => ({ ...current, [exam.id]: value }))} attemptValue={attemptEdits[exam.id] ?? exam.max_attempts_per_student} onAttemptSave={() => confirmAttemptLimit(exam)} />)}</div> : <EmptyState title="Start with your first examination" detail="Create a draft, add questions, then publish it to selected batches." action="Create examination" onAction={() => setCreateOpen(true)} />}
            </section>
            <section className="content-panel batch-preview"><div className="panel-heading"><div><h2>Student batches</h2><p>Choose which groups can access each exam.</p></div><button className="text-action" onClick={() => setPage("batches")}>Manage batches <span>→</span></button></div>
              {batches.length ? <div className="batch-chip-list">{batches.slice(0, 6).map((batch) => <span className="batch-chip" key={batch.id}>{batch.name}<small>ID {batch.id}</small></span>)}</div> : <p className="muted">No batches yet. Create one to start assigning exams.</p>}
            </section>
          </>
        ) : page === "exams" ? (
          <section className="content-panel">
            <div className="panel-heading"><div><h2>All examinations</h2><p>{exams.length} assessment{exams.length === 1 ? "" : "s"} in your workspace</p></div><button className="primary-action" onClick={() => setCreateOpen(true)}>＋ Create examination</button></div>
            <div className="exam-toolbar"><label className="search-box"><span>⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search examinations" /></label><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter examinations"><option value="all">All statuses</option><option value="draft">Drafts</option><option value="published">Published</option></select></div>
            {filteredExams.length ? <div className="exam-list">{filteredExams.map((exam) => <ExamRow key={exam.id} exam={exam} onQuestions={() => setSelectedExam(exam)} onTarget={() => openTargeting(exam)} onDelete={() => confirmDelete(exam)} onAttemptChange={(value) => setAttemptEdits((current) => ({ ...current, [exam.id]: value }))} attemptValue={attemptEdits[exam.id] ?? exam.max_attempts_per_student} onAttemptSave={() => confirmAttemptLimit(exam)} />)}</div> : <EmptyState title="No matching examinations" detail="Try another search or create a new examination." action="Create examination" onAction={() => setCreateOpen(true)} />}
          </section>
        ) : (
          <section className="content-panel">
            <div className="panel-heading"><div><h2>Student batches</h2><p>Students select an active batch when they register.</p></div></div>
            <form className="batch-create-form" onSubmit={createBatch}><label><span>Batch name</span><input value={batchName} onChange={(event) => setBatchName(event.target.value)} placeholder="For example, Data Science 2027 · Morning" minLength="2" maxLength="120" required /></label><button className="primary-action">Create batch</button></form>
            {batches.length ? <div className="batch-grid">{batches.map((batch) => <article className="batch-card" key={batch.id}><div className="batch-card-icon">▦</div><div><h3>{batch.name}</h3><p>Batch ID {batch.id} · Active</p></div><span className="status-pill published">Active</span></article>)}</div> : <EmptyState title="No batches created" detail="Create batches so students can register and you can target exams to the right groups." />}
          </section>
        )}
      </main>

      {createOpen && <div className="confirm-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setCreateOpen(false); }}><section className="instructor-modal" role="dialog" aria-modal="true" aria-labelledby="create-exam-title"><button className="modal-close" onClick={() => setCreateOpen(false)} aria-label="Close">×</button><p className="modal-kicker">NEW ASSESSMENT</p><h2 id="create-exam-title">Create examination</h2><p className="modal-subtitle">Start with the exam details. You can add questions and select batches next.</p><form onSubmit={createExam} className="create-exam-form"><label>Exam title<input value={examTitle} onChange={(event) => setExamTitle(event.target.value)} placeholder="e.g. Introduction to Python" maxLength="200" required /></label><div className="modal-field-grid"><label>Duration (minutes)<input type="number" min="1" max="600" value={duration} onChange={(event) => setDuration(event.target.value)} required /></label><label>Attempts per student<input type="number" min="1" max="20" value={attempts} onChange={(event) => setAttempts(event.target.value)} required /></label></div><div className="modal-actions"><button type="button" className="secondary" onClick={() => setCreateOpen(false)}>Cancel</button><button className="primary-action">Create draft</button></div></form></section></div>}

      {targetingExam && <div className="confirm-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setTargetingExam(null); }}><section className="instructor-modal" role="dialog" aria-modal="true" aria-labelledby="target-batches-title"><button className="modal-close" onClick={() => setTargetingExam(null)} aria-label="Close">×</button><p className="modal-kicker">{targetingExam.is_published ? "REPUBLISH" : "PUBLISH"}</p><h2 id="target-batches-title">{targetingExam.is_published ? "Add student batches" : "Choose exam batches"}</h2><p className="modal-subtitle">{targetingExam.is_published ? "Choose additional batches. Current assignments stay active." : "Students in selected batches will be able to start this exam."}</p>
        <div className="target-batch-options">{batches.filter((batch) => !targetingExam.is_published || !targetingExam.target_batches.some((assigned) => assigned.id === batch.id)).map((batch) => <label key={batch.id}><input type="checkbox" checked={targetBatchIds.includes(batch.id)} onChange={(event) => setTargetBatchIds((ids) => event.target.checked ? [...ids, batch.id] : ids.filter((id) => id !== batch.id))} /><span><strong>{batch.name}</strong><small>Batch ID {batch.id}</small></span></label>)}</div>
        {batches.length === 0 && <p className="muted">Create a batch first.</p>}
        <div className="modal-actions"><button className="secondary" onClick={() => setTargetingExam(null)}>Cancel</button><button className="primary-action" disabled={!targetBatchIds.length} onClick={confirmPublish}>{targetingExam.is_published ? "Review batch addition" : "Review publishing"}</button></div>
      </section></div>}

      <ConfirmDialog open={Boolean(confirmation)} title={confirmation?.title} message={confirmation?.message} confirmLabel={confirmation?.confirmLabel} danger={confirmation?.danger} onClose={() => setConfirmation(null)} onConfirm={confirmation?.onConfirm || (async () => true)} />
    </div>
  );
}

function StatCard({ label, value, detail, icon, tone = "blue" }) {
  return <article className="stat-card"><span className={`stat-icon ${tone}`}>{icon}</span><div><p>{label}</p><strong>{value}</strong><small>{detail}</small></div></article>;
}

function EmptyState({ title, detail, action, onAction }) {
  return <div className="empty-state"><div className="empty-icon">▤</div><h3>{title}</h3><p>{detail}</p>{action && <button className="primary-action" onClick={onAction}>{action}</button>}</div>;
}

function ExamRow({ exam, onQuestions, onTarget, onDelete, onAttemptChange, attemptValue, onAttemptSave }) {
  const created = exam.created_at ? new Date(exam.created_at).toLocaleDateString() : "—";
  return <article className="instructor-exam-row">
    <div className="exam-row-main"><div className="exam-file-icon">▤</div><div className="exam-title-block"><div className="exam-title-line"><h3>{exam.title}</h3><span className={`status-pill ${exam.is_published ? "published" : "draft"}`}>{exam.is_published ? "Published" : "Draft"}</span></div><p>Created {created}</p></div></div>
    <div className="exam-meta"><span><strong>{exam.duration_minutes} min</strong><small>Duration</small></span><span><strong>{exam.max_attempts_per_student}</strong><small>Attempts</small></span><span><strong>{exam.target_batches.length}</strong><small>Batch{exam.target_batches.length === 1 ? "" : "es"}</small></span></div>
    <div className="exam-targets-summary">{exam.target_batches.length ? exam.target_batches.slice(0, 2).map((batch) => <span className="mini-batch-tag" key={batch.id}>{batch.name}</span>) : <span className="muted">No batches assigned</span>}{exam.target_batches.length > 2 && <small>+{exam.target_batches.length - 2}</small>}</div>
    <div className="exam-row-actions"><button className="icon-text-button" onClick={onQuestions}>Questions</button><button className="icon-text-button" onClick={onTarget}>{exam.is_published ? "Add batches" : "Publish"}</button><button className="icon-only-button danger-icon" onClick={onDelete} aria-label={`Delete ${exam.title}`} title="Delete examination">⌫</button></div>
    <details className="exam-settings"><summary>Attempt limit settings</summary><div><label>Maximum attempts per student<input type="number" min="1" max="20" value={attemptValue} onChange={(event) => onAttemptChange(event.target.value)} /></label><button className="small-action" onClick={onAttemptSave}>Save limit</button></div></details>
  </article>;
}
