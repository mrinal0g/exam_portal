import { useEffect, useState } from "react";
import { request } from "./api.js";
import ConfirmDialog from "./ConfirmDialog.jsx";

const emptyOptions = ["", "", "", ""];

export default function QuestionManager({ exam, onBack }) {
  const [questions, setQuestions] = useState([]);
  const [prompt, setPrompt] = useState("");
  const [options, setOptions] = useState(emptyOptions);
  const [correctIndexes, setCorrectIndexes] = useState([0]);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [points, setPoints] = useState(1);
  const [csvFile, setCsvFile] = useState(null);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const readOnly = exam.is_published;

  async function loadQuestions() {
    try { setQuestions(await request(`/exams/${exam.id}/questions`)); setMessage(""); }
    catch (error) { setMessage(error.message); }
  }

  useEffect(() => { loadQuestions(); }, [exam.id]);

  function updateOption(index, value) {
    setOptions((current) => current.map((option, i) => i === index ? value : option));
  }

  function addOption() {
    if (options.length < 6) setOptions((current) => [...current, ""]);
  }

  function removeOption(index) {
    if (options.length <= 2) return;
    setOptions((current) => current.filter((_, i) => i !== index));
    setCorrectIndexes((current) => current.filter((selected) => selected !== index).map((selected) => selected > index ? selected - 1 : selected));
  }

  function toggleCorrect(index, checked) {
    if (!allowMultiple) { setCorrectIndexes(checked ? [index] : []); return; }
    setCorrectIndexes((current) => checked ? [...current, index] : current.filter((selected) => selected !== index));
  }

  function validateQuestion() {
    const filledOptions = options.map((text, index) => ({ text: text.trim(), index })).filter((option) => option.text);
    const filledCorrect = filledOptions.filter((option) => correctIndexes.includes(option.index));
    if (!prompt.trim()) { setMessage("Enter a question."); return null; }
    if (filledOptions.length < 2) { setMessage("Enter at least two answer choices."); return null; }
    if (filledCorrect.length === 0 || (!allowMultiple && filledCorrect.length !== 1)) {
      setMessage(allowMultiple ? "Choose at least one correct answer." : "Choose one correct answer.");
      return null;
    }
    return filledOptions;
  }

  function requestSaveQuestion(event) {
    event.preventDefault();
    if (!validateQuestion()) return;
    setConfirmation({ title: "Add this question?", message: "This will add the question to the examination. You can add more questions before publishing.", confirmLabel: "Add question", onConfirm: saveQuestion });
  }

  async function saveQuestion() {
    const filledOptions = validateQuestion();
    if (!filledOptions) return false;
    setSaving(true); setMessage("");
    try {
      await request(`/exams/${exam.id}/questions`, { method: "POST", body: JSON.stringify({
        prompt: prompt.trim(), position: questions.length, points: Number(points), allow_multiple: allowMultiple,
        options: filledOptions.map((option) => ({ text: option.text, is_correct: correctIndexes.includes(option.index) })),
      }) });
      setPrompt(""); setOptions(emptyOptions); setCorrectIndexes([0]); setAllowMultiple(false); setPoints(1);
      await loadQuestions();
      return true;
    } catch (error) { setMessage(error.message); return false; }
    finally { setSaving(false); }
  }

  function requestCsvUpload() {
    if (!csvFile) { setMessage("Choose a CSV file first."); return; }
    setConfirmation({ title: "Import questions from CSV?", message: `The file “${csvFile.name}” will add all valid questions to this examination. If any row is invalid, the import will be rejected.`, confirmLabel: "Import questions", onConfirm: uploadCsv });
  }

  async function uploadCsv() {
    const formData = new FormData(); formData.append("file", csvFile); setMessage("");
    try {
      const result = await request(`/exams/${exam.id}/questions/import-csv`, { method: "POST", body: formData });
      setCsvFile(null);
      const picker = document.getElementById("questions-csv");
      if (picker) picker.value = "";
      setMessage(`Imported ${result.created_count} question${result.created_count === 1 ? "" : "s"}.`);
      setQuestions(await request(`/exams/${exam.id}/questions`));
      return true;
    } catch (error) { setMessage(error.message); return false; }
  }

  function downloadTemplate() {
    const rows = [
      "question,option_a,option_b,option_c,option_d,option_e,option_f,correct_options,allow_multiple,points",
      '"Which are used for web development?","JavaScript","HTML","CSS","Photoshop","","","A, B, C",true,2',
      '"What does SQL stand for?","Structured Query Language","Simple Query List","System Query Language","","","",A,false,1',
    ];
    const url = URL.createObjectURL(new Blob([rows.join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "questions-template.csv"; anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="question-manager">
      <div className="manager-heading"><div><p className="eyebrow">{readOnly ? "Published examination" : "Draft examination"}</p><h2>{exam.title}</h2><p className="muted">{questions.length} question{questions.length === 1 ? "" : "s"} · {exam.duration_minutes} minutes</p></div><button type="button" className="secondary" onClick={onBack}>Back to exams</button></div>
      {message && <p className="notice" role="status">{message}</p>}

      {!readOnly && <form className="card question-form" onSubmit={requestSaveQuestion}>
        <h3>Add a question</h3>
        <label className="field-label" htmlFor="question-prompt">Question</label>
        <textarea id="question-prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Enter the question" required rows="3" />
        <label className="multiple-toggle"><input type="checkbox" checked={allowMultiple} onChange={(event) => { setAllowMultiple(event.target.checked); if (!event.target.checked && correctIndexes.length > 1) setCorrectIndexes([correctIndexes[0]]); }} /> Students may select multiple answers</label>
        <fieldset className="answer-fields"><legend>Answer choices <span className="muted">(check every correct choice)</span></legend>
          {options.map((option, index) => <div className="answer-row" key={index}>
            <input type="checkbox" aria-label={`Mark choice ${index + 1} as correct`} checked={correctIndexes.includes(index)} onChange={(event) => toggleCorrect(index, event.target.checked)} />
            <input value={option} onChange={(event) => updateOption(index, event.target.value)} placeholder={`Choice ${index + 1}`} aria-label={`Choice ${index + 1}`} />
            {options.length > 2 && <button className="remove-choice" type="button" onClick={() => removeOption(index)} aria-label={`Remove choice ${index + 1}`}>Remove</button>}
          </div>)}
          {options.length < 6 && <button className="link add-choice" type="button" onClick={addOption}>+ Add another choice</button>}
        </fieldset>
        <div className="question-form-footer"><label className="points-field">Points <input type="number" min="1" max="100" value={points} onChange={(event) => setPoints(event.target.value)} required /></label><button disabled={saving}>{saving ? "Saving…" : "Save question"}</button></div>
      </form>}

      {!readOnly && <section className="card csv-import">
        <div><h3>Bulk upload questions</h3><p className="muted">UTF-8 CSV; up to 500 questions and 2 MB per file.</p></div>
        <button className="secondary" type="button" onClick={downloadTemplate}>Download CSV template</button>
        <label className="field-label" htmlFor="questions-csv">CSV file</label>
        <input id="questions-csv" type="file" accept=".csv,text/csv" onChange={(event) => setCsvFile(event.target.files?.[0] || null)} />
        <button type="button" onClick={requestCsvUpload} disabled={!csvFile}>Upload questions</button>
        <details><summary>CSV column format</summary><div className="csv-format">
          <p>Required columns: <code>question</code>, <code>option_a</code>, <code>option_b</code>, and <code>correct_options</code>. Optional choices: <code>option_c</code> through <code>option_f</code>. Optional settings: <code>allow_multiple</code> (true/false) and <code>points</code> (1–100).</p>
          <p>Put correct choice letters in <code>correct_options</code>, separated by commas. Quote that CSV cell, for example <code>"A, C"</code>. Use <code>true</code> in <code>allow_multiple</code> if there is more than one correct choice.</p>
          <pre>{'question,option_a,option_b,option_c,correct_options,allow_multiple,points\n"Which are programming languages?",Python,HTML,JavaScript,"A, C",true,2\n"What does SQL stand for?","Structured Query Language","Simple Query List",,A,false,1'}</pre>
        </div></details>
      </section>}

      <div className="saved-questions"><h3>Questions in this exam</h3>
        {questions.length === 0 ? <p className="muted">No questions added yet. Add at least one before publishing.</p> : questions.map((question, index) => <article className="saved-question" key={question.id}>
          <div className="saved-question-title"><span className="question-number">{index + 1}</span><div><h4>{question.prompt}</h4><p className="muted">{question.points} point{question.points === 1 ? "" : "s"} · {question.allow_multiple ? "Multiple answers" : "One answer"}</p></div></div>
          <ul>{question.options.map((option) => <li className={option.is_correct ? "correct-choice" : ""} key={option.id}>{option.text}{option.is_correct && <span>Correct answer</span>}</li>)}</ul>
        </article>)}
      </div>
      <ConfirmDialog open={Boolean(confirmation)} title={confirmation?.title} message={confirmation?.message} confirmLabel={confirmation?.confirmLabel} onClose={() => setConfirmation(null)} onConfirm={confirmation?.onConfirm || (async () => true)} />
    </section>
  );
}
