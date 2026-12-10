import { useEffect, useMemo, useRef, useState } from "react";
import Papa from "papaparse";
import Navbar from "../components/Navbar";
import "./ResearchScorer.css";

const API_BASE = (process.env.REACT_APP_API_URL || "http://127.0.0.1:8000/api").replace(/\/$/, "");
const API = API_BASE.endsWith("/api") ? API_BASE : `${API_BASE}/api`;
const KEY_STORAGE = "researchGeminiKey";
const RESULTS_STORAGE = "researchScorerResults";
const REQUIRED = ["answer_id", "score_id", "participant_id", "version", "q_code", "question_text", "answer_text", "include_in_scoring"];
const EXPORT_COLUMNS = ["score_id", "answer_id", "q_code", "version", "skill", "heuristic_score", "heuristic_word_count", "heuristic_keyword_matches", "gemini_score (run 1)", "gemini_scores_all", "gemini_score_mean", "gemini_feedback (run 1)", "gemini_model", "gemini_temperature", "prompt_version", "scored_at_utc"];
const SKILL_BY_CODE = { A_GETPOST: "API Design", A_REST: "API Design", A_PKEY: "SQL", A_ENCAP: "OOP", B_API: "API Design", B_INDEX: "SQL", B_ARRAY: "Data Structures", B_GIT: "Git", C_AUTH: "Web Security", C_JOIN: "SQL", C_VDOM: "React", C_MIDDLEWARE: "Laravel" };

function csvValue(value) {
  const text = value == null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function ResearchScorer() {
  const [apiKey, setApiKey] = useState(() => sessionStorage.getItem(KEY_STORAGE) || "");
  const [keepKey, setKeepKey] = useState(() => Boolean(sessionStorage.getItem(KEY_STORAGE)));
  const [showKey, setShowKey] = useState(false);
  const [model, setModel] = useState("gemini-3.5-flash-lite");
  const [temperature, setTemperature] = useState("0");
  const [runs, setRuns] = useState("1");
  const [delay, setDelay] = useState("3000");
  const [mode, setMode] = useState("both");
  const [rows, setRows] = useState([]);
  const [fileName, setFileName] = useState("");
  const [message, setMessage] = useState("");
  const [testResult, setTestResult] = useState("");
  const [results, setResults] = useState({});
  const [loadedSignature, setLoadedSignature] = useState(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const stopRef = useRef(false);

  const signature = useMemo(() => JSON.stringify({ mode, model, temperature, runs, delay }), [mode, model, temperature, runs, delay]);
  useEffect(() => {
    if (!keepKey) sessionStorage.removeItem(KEY_STORAGE);
    else if (apiKey) sessionStorage.setItem(KEY_STORAGE, apiKey);
  }, [keepKey, apiKey]);
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(RESULTS_STORAGE) || "null");
      if (saved?.signature === signature) setResults(saved.results || {});
      else setResults({});
    } catch { sessionStorage.removeItem(RESULTS_STORAGE); setResults({}); }
    setLoadedSignature(signature);
  }, [signature]);
  useEffect(() => {
    if (loadedSignature !== signature) return;
    sessionStorage.setItem(RESULTS_STORAGE, JSON.stringify({ signature, results }));
  }, [signature, results, loadedSignature]);

  const updateResult = (id, update) => setResults((current) => ({ ...current, [id]: { ...current[id], ...update } }));
  const onFile = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setMessage(""); setRows([]); setResults({}); setFileName(file.name);
    Papa.parse(file, { header: true, skipEmptyLines: "greedy", transformHeader: (header) => header.replace(/^\uFEFF/, "").trim(), complete: ({ data, meta, errors }) => {
      const missing = REQUIRED.filter((column) => !meta.fields?.includes(column));
      if (missing.length) { setMessage(`CSV is missing required columns: ${missing.join(", ")}`); return; }
      if (errors.length) { setMessage(`CSV parsing issue: ${errors[0].message}`); return; }
      const selected = data.filter((row) => String(row.include_in_scoring || "").trim().toLowerCase() === "yes");
      setRows(selected);
      if (!selected.length) setMessage("No rows have include_in_scoring set to yes.");
    }, error: (error) => setMessage(`Could not parse CSV: ${error.message}`) });
  };

  const testKey = async () => {
    setTestResult("");
    if (!apiKey.trim()) { setTestResult("Enter your Gemini API key first."); return; }
    try {
      const response = await fetch(`${API}/research/test-key`, { method: "POST", headers: { "Content-Type": "application/json", "X-Gemini-Key": apiKey }, body: JSON.stringify({ model }) });
      const body = await response.json(); setTestResult(body.message || "Key/model check completed.");
    } catch { setTestResult("Could not reach your backend."); }
  };

  const wait = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
  const sendScore = async (body, retry = 0) => {
    let response;
    try {
      response = await fetch(`${API}/research/score-one`, { method: "POST", headers: { "Content-Type": "application/json", ...(body.mode !== "heuristic" ? { "X-Gemini-Key": apiKey } : {}) }, body: JSON.stringify(body) });
    } catch (error) {
      if (retry < 4 && !stopRef.current) { await wait([5000, 10000, 20000, 40000][retry]); return sendScore(body, retry + 1); }
      throw new Error("Could not reach backend after retries.");
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || `Request failed (${response.status}).`);
    if (result.gemini_error?.retryable && retry < 4 && !stopRef.current) {
      const retryAfter = Number(result.gemini_error.retry_after);
      await wait(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : [5000, 10000, 20000, 40000][retry]);
      return sendScore(body, retry + 1);
    }
    if (result.gemini_error) {
      const error = new Error(result.gemini_error.message || "Gemini request failed.");
      error.partial = result;
      throw error;
    }
    return result;
  };

  const run = async () => {
    if (!rows.length) { setMessage("Upload a CSV with scoring rows first."); return; }
    if (["gemini", "both"].includes(mode) && !apiKey.trim()) { setMessage("Enter your Gemini key to run Gemini scoring."); return; }
    stopRef.current = false; setRunning(true); setMessage("");
    const count = rows.length;
    let finished = 0;
    for (const row of rows) {
      if (stopRef.current) break;
      const rowId = row.answer_id;
      const saved = results[rowId];
      if (saved?.signature === signature && saved.status === "complete") { finished++; setProgress(Math.round(finished * 100 / count)); continue; }
      const skill = row.skill || undefined;
      const next = { ...(saved || {}), signature, status: "running", runs: saved?.signature === signature ? (saved.runs || []) : [], heuristic: saved?.signature === signature ? saved.heuristic : null, error: "" };
      updateResult(rowId, next);
      try {
        const hasHeuristic = mode === "heuristic" || mode === "both";
        const neededGemini = mode === "gemini" || mode === "both";
        let firstGeminiRun = next.runs.length;
        if (mode === "both" && !next.heuristic && firstGeminiRun === 0) {
          const scored = await sendScore({ mode: "both", q_code: row.q_code, question: row.question_text, answer: row.answer_text, skill, model, temperature: Number(temperature) });
          next.heuristic = scored.heuristic;
          next.runs.push(scored.gemini);
          firstGeminiRun = 1;
          updateResult(rowId, { heuristic: next.heuristic, runs: [...next.runs] });
        } else if (hasHeuristic && !next.heuristic) {
          const scored = await sendScore({ mode: "heuristic", q_code: row.q_code, question: row.question_text, answer: row.answer_text, skill });
          next.heuristic = scored.heuristic;
          updateResult(rowId, { heuristic: next.heuristic });
        }
        if (neededGemini) {
          for (let attempt = firstGeminiRun; attempt < Number(runs); attempt++) {
            if (stopRef.current) break;
            const scored = await sendScore({ mode: "gemini", q_code: row.q_code, question: row.question_text, answer: row.answer_text, skill, model, temperature: Number(temperature) });
            next.runs.push(scored.gemini);
            updateResult(rowId, { runs: [...next.runs] });
            if (attempt + 1 < Number(runs)) await wait(Number(delay));
          }
        }
        next.status = stopRef.current ? "stopped" : "complete";
      } catch (error) {
        if (error.partial?.heuristic && !next.heuristic) next.heuristic = error.partial.heuristic;
        next.status = "error"; next.error = error.message;
      }
      if (next.status === "complete") next.scoredAt = new Date().toISOString();
      updateResult(rowId, { status: next.status, error: next.error, heuristic: next.heuristic, runs: next.runs, signature, scoredAt: next.scoredAt });
      finished++; setProgress(Math.round(finished * 100 / count));
      if (Number(delay) > 0 && finished < count && !stopRef.current) await wait(Number(delay));
    }
    setRunning(false);
    if (stopRef.current) setMessage("Stopped. Completed rows are saved in this tab; press Run to resume.");
  };

  const download = () => {
    const lines = [EXPORT_COLUMNS.join(",")];
    rows.forEach((row) => {
      const result = results[row.answer_id] || {};
      const scores = (result.runs || []).map((item) => item.score).filter((score) => score != null);
      const skill = row.skill || SKILL_BY_CODE[row.q_code] || "";
      const values = [row.score_id, row.answer_id, row.q_code, row.version, skill, result.heuristic?.score ?? "", result.heuristic?.word_count ?? "", result.heuristic?.keyword_matches ?? "", scores[0] ?? "", scores.join(";"), scores.length ? (scores.reduce((a, b) => a + Number(b), 0) / scores.length).toFixed(2) : "", result.runs?.[0]?.feedback || "", result.runs?.[0]?.model || "", result.runs?.[0]?.temperature ?? "", "technical-answer-v1", result.scoredAt || ""];
      lines.push(values.map(csvValue).join(","));
    });
    const blob = new Blob(["\uFEFF", lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = "research-scores.csv"; link.click(); URL.revokeObjectURL(url);
  };

  return <><Navbar /><main className="research-shell">
    <header className="research-heading"><div><h1>Research Scorer</h1><p>Compare the deterministic heuristic with Gemini over your survey answers.</p></div><span className="badge">Private run</span></header>
    <section className="glass-card research-card"><h2>Gemini settings</h2><div className="research-grid">
      <label className="research-wide">API key <span className="research-inline"><input type={showKey ? "text" : "password"} autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="Paste Gemini API key"/><button className="btn-secondary" type="button" onClick={() => setShowKey(!showKey)}>{showKey ? "Hide" : "Show"}</button><button className="btn-secondary" type="button" onClick={() => { setApiKey(""); sessionStorage.removeItem(KEY_STORAGE); }}>Clear</button></span></label>
      <p className="research-note research-wide">The key is sent to your backend with each Gemini request. It stays in this tab only when “Keep for this browser tab” is enabled.</p>
      <label className="research-check research-wide"><input type="checkbox" checked={keepKey} onChange={(e) => setKeepKey(e.target.checked)}/> Keep for this browser tab</label>
      <label>Model<input value={model} onChange={(e) => setModel(e.target.value)}/></label><label>Temperature<input type="number" min="0" max="2" step="0.1" value={temperature} onChange={(e) => setTemperature(e.target.value)}/></label>
      <label>Runs per answer<input type="number" min="1" max="5" value={runs} onChange={(e) => setRuns(e.target.value)}/></label><label>Delay between requests (ms)<input type="number" min="0" value={delay} onChange={(e) => setDelay(e.target.value)}/></label>
      <label className="research-wide">Mode<select value={mode} onChange={(e) => setMode(e.target.value)}><option value="heuristic">Heuristic only</option><option value="gemini">Gemini only</option><option value="both">Both</option></select></label>
    </div><div className="research-actions"><button className="btn-secondary" onClick={testKey}>Test key and model</button>{testResult && <span role="status">{testResult}</span>}</div></section>
    <section className="glass-card research-card"><h2>Answer CSV</h2><p className="research-note">Upload answers_master.csv. Only rows marked yes in include_in_scoring are processed.</p><label className="research-file">Choose CSV<input type="file" accept=".csv,text/csv" onChange={onFile}/></label>{fileName && <p className="research-note">{fileName} · {rows.length} scoring rows</p>}{message && <p className="research-message" role="status">{message}</p>}
      {rows.length > 0 && <><div className="research-preview"><table><thead><tr><th>Answer ID</th><th>Q code</th><th>Question</th><th>Answer preview</th><th>Include</th></tr></thead><tbody>{rows.slice(0, 6).map((row) => <tr key={row.answer_id}><td>{row.answer_id}</td><td>{row.q_code}</td><td>{row.question_text}</td><td>{row.answer_text.slice(0, 130)}{row.answer_text.length > 130 ? "…" : ""}</td><td>{row.include_in_scoring}</td></tr>)}</tbody></table></div><p className="research-note">Showing {Math.min(rows.length, 6)} of {rows.length} rows.</p></>}
      <div className="research-actions"><button className="btn-primary" disabled={running || !rows.length} onClick={run}>{running ? "Running…" : "Run / Resume"}</button><button className="btn-danger" disabled={!running} onClick={() => { stopRef.current = true; }}>Stop</button><button className="btn-secondary" disabled={!Object.keys(results).length} onClick={download}>Download CSV</button></div>
      <div className="research-progress"><div style={{ width: `${progress}%` }}/></div><p className="research-note">{progress}% complete</p>
    </section>
    <section className="glass-card research-card"><h2>Results</h2><div className="research-preview"><table><thead><tr><th>Score ID</th><th>Q code</th><th>Words</th><th>Heuristic</th><th>Gemini runs</th><th>Feedback</th><th>Status / error</th></tr></thead><tbody>{rows.map((row) => { const result = results[row.answer_id] || {}; return <tr key={row.answer_id}><td>{row.score_id}</td><td>{row.q_code}</td><td>{result.heuristic?.word_count ?? "—"}</td><td>{result.heuristic?.score ?? "—"}</td><td>{(result.runs || []).map((item) => item.score).join(", ") || "—"}</td><td>{result.runs?.[0]?.feedback || "—"}</td><td>{result.status || "queued"}{result.error ? `: ${result.error}` : ""}</td></tr>; })}</tbody></table></div></section>
  </main></>;
}

export default ResearchScorer;
