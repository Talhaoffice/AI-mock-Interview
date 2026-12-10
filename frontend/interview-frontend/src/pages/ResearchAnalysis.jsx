import { useMemo, useState } from "react";
import Papa from "papaparse";
import Navbar from "../components/Navbar";

const aliasKey = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const ALIASES = {
  id: ["answer_id", "response_id", "id"],
  participant: ["participant_id", "participant", "respondent_id"],
  question: ["q_code", "question_code", "question_id", "question"],
  form: ["version", "form", "form_version"],
  experience: ["experience_tier", "experience_level", "experience"],
  include: ["include_in_scoring", "include"],
  rater1: ["human_rater1", "rater1_overall", "rater1", "human_score_1"],
  rater2: ["human_rater2", "rater2_overall", "rater2", "human_score_2"],
  reference: ["human_mean", "human_reference", "reference_score", "human_ref"],
  heuristic: ["heuristic_score", "heuristic", "platform_heuristic"],
  gemini: ["gemini_score_mean", "gemini_score", "gemini", "llm_score"],
  geminiRuns: ["gemini_scores_all", "gemini_runs", "gemini_scores"],
};

function getColumn(columns, names) {
  const map = new Map(columns.map((column) => [aliasKey(column), column]));
  for (const name of names) if (map.has(aliasKey(name))) return map.get(aliasKey(name));
  return null;
}
function numberOrNull(value) {
  if (value == null || String(value).trim() === "") return null;
  const n = Number(String(value).trim());
  return Number.isFinite(n) ? n : null;
}
function avg(values) { return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null; }
function ranks(values) {
  const sorted = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
  const output = Array(values.length);
  let i = 0;
  while (i < sorted.length) {
    let j = i + 1;
    while (j < sorted.length && sorted[j].value === sorted[i].value) j++;
    const rank = ((i + 1) + j) / 2;
    for (let k = i; k < j; k++) output[sorted[k].index] = rank;
    i = j;
  }
  return output;
}
function correlation(xs, ys) {
  if (xs.length < 2) return null;
  const xMean = avg(xs), yMean = avg(ys);
  const numerator = xs.reduce((sum, x, i) => sum + (x - xMean) * (ys[i] - yMean), 0);
  const xVar = xs.reduce((sum, x) => sum + (x - xMean) ** 2, 0);
  const yVar = ys.reduce((sum, y) => sum + (y - yMean) ** 2, 0);
  return xVar && yVar ? numerator / Math.sqrt(xVar * yVar) : null;
}
function metrics(rows, key, cutoff) {
  const paired = rows.filter((row) => row.reference != null && row[key] != null);
  const refs = paired.map((row) => row.reference), scores = paired.map((row) => row[key]);
  const differences = scores.map((score, i) => score - refs[i]);
  return {
    n: paired.length,
    rho: correlation(ranks(refs), ranks(scores)),
    pearson: correlation(refs, scores),
    mae: avg(differences.map(Math.abs)),
    bias: avg(differences),
    within1: paired.length ? differences.filter((d) => Math.abs(d) <= 1).length / paired.length : null,
    within2: paired.length ? differences.filter((d) => Math.abs(d) <= 2).length / paired.length : null,
    mean: avg(scores),
    referenceMean: avg(refs),
    cutoff,
    tp: paired.filter((row) => row[key] >= cutoff && row.reference >= cutoff).length,
    tn: paired.filter((row) => row[key] < cutoff && row.reference < cutoff).length,
    fp: paired.filter((row) => row[key] >= cutoff && row.reference < cutoff).length,
    fn: paired.filter((row) => row[key] < cutoff && row.reference >= cutoff).length,
  };
}
function fmt(value, digits = 3) { return value == null ? "—" : Number(value).toFixed(digits); }
function fmtPct(value) { return value == null ? "—" : `${(value * 100).toFixed(1)}%`; }
function csvCell(value) { const text = value == null ? "" : String(value); return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text; }

function ResearchAnalysis() {
  const [rows, setRows] = useState([]);
  const [filename, setFilename] = useState("");
  const [error, setError] = useState("");
  const [cutoff, setCutoff] = useState(7);
  const [groupBy, setGroupBy] = useState("question");

  const onFile = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setFilename(file.name); setRows([]); setError("");
    Papa.parse(file, { header: true, skipEmptyLines: "greedy", transformHeader: (header) => header.replace(/^\uFEFF/, "").trim(), complete: ({ data, meta, errors: parseErrors }) => {
      if (parseErrors.length) { setError(`CSV parsing issue: ${parseErrors[0].message}`); return; }
      const cols = meta.fields || [];
      const c = Object.fromEntries(Object.entries(ALIASES).map(([name, aliases]) => [name, getColumn(cols, aliases)]));
      if (!c.reference && !(c.rater1 && c.rater2)) { setError("Add human_mean / human_reference, or both human_rater1 and human_rater2 columns."); return; }
      if (!c.heuristic && !c.gemini && !c.geminiRuns) { setError("No automated score columns found. Expected heuristic_score and/or gemini_score."); return; }
      const normalized = data.map((row) => {
        const r1 = numberOrNull(c.rater1 ? row[c.rater1] : null), r2 = numberOrNull(c.rater2 ? row[c.rater2] : null);
        let reference = numberOrNull(c.reference ? row[c.reference] : null);
        if (reference == null && r1 != null && r2 != null) reference = (r1 + r2) / 2;
        const runValues = c.geminiRuns ? String(row[c.geminiRuns] || "").split(/[;,|]/).map(numberOrNull).filter((n) => n != null) : [];
        let gemini = numberOrNull(c.gemini ? row[c.gemini] : null);
        if (gemini == null && runValues.length) gemini = avg(runValues);
        const id = c.id ? row[c.id] : "";
        const qcode = c.question ? row[c.question] : (String(id).match(/[A-C]_[A-Z]+/) || [""])[0];
        return { id, participant: c.participant ? row[c.participant] : "", question: qcode || "Unspecified", form: c.form ? row[c.form] : "", experience: c.experience ? row[c.experience] : "", reference, rater1: r1, rater2: r2, heuristic: numberOrNull(c.heuristic ? row[c.heuristic] : null), gemini, answer: row.answer_text || row.answer || "" };
      }).filter((row, index) => {
        const sourceRow = data[index];
        const included = c.include ? String(sourceRow[c.include] || "").trim().toLowerCase() : "yes";
        return included === "yes" && (row.reference != null || row.heuristic != null || row.gemini != null);
      });
      if (!normalized.length) { setError("No score rows could be read from this CSV."); return; }
      setRows(normalized);
    }, error: (parseError) => setError(`Could not parse CSV: ${parseError.message}`) });
  };

  const usable = useMemo(() => rows.filter((row) => row.reference != null), [rows]);
  const scorerMetrics = useMemo(() => ({ heuristic: metrics(usable, "heuristic", cutoff), gemini: metrics(usable, "gemini", cutoff) }), [usable, cutoff]);
  const highRisk = useMemo(() => usable.filter((row) => row.heuristic != null && row.heuristic >= 7 && row.reference <= 3).sort((a, b) => b.heuristic - a.heuristic), [usable]);
  const raterAgreement = useMemo(() => {
    const paired = usable.filter((row) => row.rater1 != null && row.rater2 != null);
    const xs = paired.map((row) => row.rater1), ys = paired.map((row) => row.rater2);
    return { n: paired.length, rho: paired.length > 1 ? correlation(ranks(xs), ranks(ys)) : null, pearson: paired.length > 1 ? correlation(xs, ys) : null, exact: paired.length ? paired.filter((row) => row.rater1 === row.rater2).length / paired.length : null, within1: paired.length ? paired.filter((row) => Math.abs(row.rater1 - row.rater2) <= 1).length / paired.length : null };
  }, [usable]);
  const grouped = useMemo(() => {
    const groups = new Map();
    usable.forEach((row) => { const label = row[groupBy] || "Not provided"; if (!groups.has(label)) groups.set(label, []); groups.get(label).push(row); });
    return [...groups.entries()].map(([label, groupRows]) => ({ label, count: groupRows.length, heuristic: metrics(groupRows, "heuristic", cutoff), gemini: metrics(groupRows, "gemini", cutoff) })).sort((a, b) => a.label.localeCompare(b.label));
  }, [usable, groupBy, cutoff]);

  const download = () => {
    const data = [["answer_id", "participant_id", "question", "form", "experience", "human_reference", "heuristic_score", "heuristic_error", "gemini_score", "gemini_error", "heuristic_high_low_flag"], ...usable.map((row) => [row.id, row.participant, row.question, row.form, row.experience, row.reference, row.heuristic, row.heuristic == null ? "" : row.heuristic - row.reference, row.gemini, row.gemini == null ? "" : row.gemini - row.reference, row.heuristic != null && row.heuristic >= 7 && row.reference <= 3 ? "review" : ""])];
    const blob = new Blob(["\uFEFF", data.map((line) => line.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = "study-analysis-rows.csv"; anchor.click(); URL.revokeObjectURL(url);
  };

  return <><Navbar/><main className="analysis-shell">
    <header className="analysis-intro"><div><h1>Scorer agreement</h1><p>Compare automated scores with a human reference, inspect agreement and calibration, then review answers where length may have inflated the heuristic score.</p></div>{rows.length > 0 && <div className="analysis-actions"><button className="btn-secondary" onClick={download}>Export comparison CSV</button></div>}</header>
    <section className="analysis-upload glass-card"><p><strong>Load a completed study dataset.</strong> Try the thesis extended analysis CSV, or a scored export with human_mean (or both rater columns), heuristic_score, and gemini_score. Rows marked no in include_in_scoring are skipped.</p><input type="file" accept=".csv,text/csv" onChange={onFile}/>{filename && <span className="role-tag">{filename} · {usable.length} matched rows</span>}</section>
    {error && <p role="alert" className="analysis-error">{error}</p>}
    {rows.length === 0 ? <section className="analysis-empty">Choose a CSV to calculate scorer agreement. Data is analyzed in this browser and is not uploaded by this page.</section> : <>
      <div className="analysis-metrics">
        <div className="metric-card"><span>Matched responses</span><strong>{usable.length}</strong><small>{rows.length - usable.length} rows without human reference</small></div>
        <div className="metric-card"><span>Questions represented</span><strong>{new Set(usable.map((row) => row.question)).size}</strong><small>{new Set(usable.map((row) => row.participant).filter(Boolean)).size || "—"} participants identified</small></div>
        <div className="metric-card"><span>Heuristic high / low flags</span><strong>{highRisk.length}</strong><small>Heuristic ≥ 7 while human reference ≤ 3</small></div>
        <div className="metric-card"><span>Human reference mean</span><strong>{fmt(avg(usable.map((row) => row.reference)), 2)}</strong><small>Mean of uploaded reference scores</small></div>
      </div>
      <section className="glass-card analysis-panel"><div className="analysis-intro" style={{ marginBottom: 10 }}><div><h2>Agreement and calibration</h2><p>Errors are scorer score minus human reference; positive bias means over-scoring.</p></div><label className="cutoff-control">Accept threshold <select value={cutoff} onChange={(event) => setCutoff(Number(event.target.value))}><option value="4">4 / 10</option><option value="5">5 / 10</option><option value="6">6 / 10</option><option value="7">7 / 10</option></select></label></div>
        <div className="metric-table-wrap"><table><thead><tr><th>Scorer</th><th>n</th><th>Spearman ρ</th><th>Pearson r</th><th>MAE</th><th>Mean bias</th><th>Within ±1</th><th>Within ±2</th><th>TP / FP / TN / FN</th></tr></thead><tbody>{[["Gemini", scorerMetrics.gemini], ["Heuristic", scorerMetrics.heuristic]].map(([label, m]) => <tr key={label}><td><strong>{label}</strong></td><td>{m.n}</td><td>{fmt(m.rho)}</td><td>{fmt(m.pearson)}</td><td>{fmt(m.mae)}</td><td>{fmt(m.bias)}</td><td>{fmtPct(m.within1)}</td><td>{fmtPct(m.within2)}</td><td>{m.n ? `${m.tp} / ${m.fp} / ${m.tn} / ${m.fn}` : "—"}</td></tr>)}</tbody></table></div>
        <p className="analysis-note">Threshold counts classify scores at or above {cutoff} as acceptable. Confusion counts are true accepts, false accepts, true rejects, and false rejects. Error is scorer score minus human reference; positive bias means over-scoring.</p>
      </section>
      {raterAgreement.n > 0 && <section className="glass-card analysis-panel rater-panel"><div><h2>Human rater agreement</h2><p>Agreement between the two rating columns available in this file.</p></div><div className="rater-stats"><div><span>Matched ratings</span><strong>{raterAgreement.n}</strong></div><div><span>Spearman ρ</span><strong>{fmt(raterAgreement.rho)}</strong></div><div><span>Pearson r</span><strong>{fmt(raterAgreement.pearson)}</strong></div><div><span>Exact agreement</span><strong>{fmtPct(raterAgreement.exact)}</strong></div><div><span>Within ±1</span><strong>{fmtPct(raterAgreement.within1)}</strong></div></div></section>}
      <div className="analysis-grid">
        <section className="glass-card analysis-panel"><h2>Where scores differ</h2><p>Compare agreement across question, form, or experience groups when those fields are present.</p><label className="group-control">Group by <select value={groupBy} onChange={(event) => setGroupBy(event.target.value)}><option value="question">Question</option><option value="form">Form version</option><option value="experience">Experience level</option></select></label><div className="metric-table-wrap"><table><thead><tr><th>{groupBy}</th><th>n</th><th>Gemini ρ</th><th>Gemini MAE</th><th>Heuristic ρ</th><th>Heuristic MAE</th><th>Heuristic bias</th></tr></thead><tbody>{grouped.map((group) => <tr key={group.label}><td>{group.label}</td><td>{group.count}</td><td>{fmt(group.gemini.rho)}</td><td>{fmt(group.gemini.mae)}</td><td>{fmt(group.heuristic.rho)}</td><td>{fmt(group.heuristic.mae)}</td><td>{fmt(group.heuristic.bias)}</td></tr>)}</tbody></table></div></section>
        <section className="glass-card analysis-panel"><h2>High heuristic, low reference</h2><p>Rows meeting the thesis review condition: heuristic score ≥ 7 and human reference ≤ 3.</p>{highRisk.length ? <div className="flag-table metric-table-wrap"><table><thead><tr><th>Answer</th><th>Question</th><th>Human</th><th>Heuristic</th><th>Gemini</th></tr></thead><tbody>{highRisk.map((row, index) => <tr key={`${row.id}-${index}`}><td>{row.id || `Row ${index + 1}`}</td><td>{row.question}</td><td>{fmt(row.reference, 1)}</td><td>{row.heuristic}</td><td>{row.gemini ?? "—"}</td></tr>)}</tbody></table></div> : <div className="analysis-empty">No rows meet this condition in the uploaded dataset.</div>}</section>
      </div>
      <p className="analysis-note">Descriptive results depend on the uploaded dataset, selected human reference, scorer model, and prompt version. They should not be read as general evidence of assessment validity.</p>
    </>}
  </main></>;
}

export default ResearchAnalysis;
