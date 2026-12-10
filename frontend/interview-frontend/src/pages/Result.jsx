import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Navbar from "../components/Navbar";
import jsPDF from "jspdf";
import html2canvas from "html2canvas";
import { fetchResults } from "../services/api";
import { useTheme } from "../components/ThemeProvider";
import { Badge, Button, Card } from "../components/UI";

function AnimatedScore({ value }) {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    let frame;
    let start = null;
    const duration = 900;
    const tick = (time) => {
      if (start == null) start = time;
      const progress = Math.min(1, (time - start) / duration);
      setDisplay(Math.round(value * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [value]);
  return <>{display}</>;
}

function Result() {
  const navigate = useNavigate();
  const { theme } = useTheme();
  const [resultData, setResultData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const attemptId = localStorage.getItem("lastAttemptId");
  const candidateName = localStorage.getItem("candidateName") || "Candidate";

  useEffect(() => {
    let active = true;
    fetchResults(attemptId).then((data) => { if (active) setResultData(data); }).catch((error) => console.error("Failed to load results:", error)).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attemptId]);

  const skillBreakdown = resultData?.skill_breakdown || [];
  const detailedAnswers = resultData?.detailed_answers || [];
  const totalScore = resultData?.total_score ?? Number(localStorage.getItem("finalScore") || 0);
  const downloadPDF = async () => {
    setDownloading(true);
    try {
      const canvas = await html2canvas(document.getElementById("result-card"), { scale: 2, useCORS: true, backgroundColor: theme === "dark" ? "#191b1d" : "#fffefa" });
      const pdf = new jsPDF("p", "mm", "a4"); const width = 210; const height = canvas.height * width / canvas.width;
      pdf.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, width, height); pdf.save(`${candidateName.replace(/\s+/g, "_")}_Interview_Report.pdf`);
    } catch (error) { console.error("PDF generation error:", error); }
    finally { setDownloading(false); }
  };
  const tier = totalScore >= 40 ? "Strong performance" : totalScore >= 25 ? "Consistent progress" : totalScore >= 12 ? "Developing foundation" : "Keep practicing";

  if (loading) return <><Navbar/><main className="report-state page-enter"><h1>Gathering your report</h1><p>Loading scores and feedback…</p><span className="loading-rule"/></main></>;
  if (!resultData || !detailedAnswers.length) return <><Navbar/><main className="report-state page-enter"><h1>No report yet</h1><p>Finish a practice round and your score breakdown will be ready here.</p><Button arrow onClick={() => navigate("/interview")}>Start a practice round</Button></main></>;

  return <><Navbar/><main className="results-page page-enter">
    <header className="results-heading"><div><h1>Your report</h1><p>{detailedAnswers.length} questions reviewed for {candidateName}.</p></div><div className="results-actions"><Button variant="quiet" onClick={() => navigate("/interview")}>Try another round</Button><Button arrow onClick={downloadPDF} disabled={downloading}>{downloading ? "Preparing PDF…" : "Download PDF report"}</Button></div></header>
    <div id="result-card" className="results-content">
      <Card className="results-summary"><div><p className="summary-meta">{tier}</p><h2>Interview score</h2><p className="summary-person">{candidateName} <span>·</span> {detailedAnswers.length} questions</p></div><div className="score-total"><strong><AnimatedScore value={Number(totalScore)}/></strong><span>total points</span></div></Card>
      <div className="results-split">
        <section className="results-breakdown"><div className="section-title"><div><h2>Skills</h2><p>Average score by domain</p></div></div><div className="domain-list">{skillBreakdown.map((skill, index) => <div className="domain-row" key={skill.skill} style={{ "--bar-delay": `${index * 60}ms` }}><div className="domain-label"><strong>{skill.skill}</strong><span>{skill.average} / 10 <i>· {skill.count} {skill.count === 1 ? "answer" : "answers"}</i></span></div><div className="domain-meter"><span style={{ width: `${Math.max(0, Math.min(Number(skill.average) * 10, 100))}%` }}/></div></div>)}</div></section>
        <aside className="results-note"><p>Keep the parts that worked. Use the feedback to choose what to practice next.</p><Button variant="quiet" onClick={() => navigate("/interview")}>Practice again <span aria-hidden="true">→</span></Button></aside>
      </div>
      <section className="answer-review"><div className="section-title"><div><h2>Question breakdown</h2><p>Open an answer to read its feedback.</p></div><span className="answer-count">{detailedAnswers.length} responses</span></div><div className="answer-list">{detailedAnswers.map((item, index) => <details className="answer-item" key={item.answer_id || index} open={false}><summary><span className="answer-number">{String(index + 1).padStart(2, "0")}</span><span className="answer-question">{item.question}</span><Badge>{item.skill || "Technical"}</Badge><span className="answer-score">{item.score}<small> / 10</small></span><span className="accordion-arrow" aria-hidden="true">⌄</span></summary><div className="answer-detail"><div><span>Your answer</span><p>{item.answer || "No response provided."}</p></div>{item.feedback && <div className="answer-feedback"><span>Feedback</span><p>{item.feedback}</p></div>}</div></details>)}</div></section>
    </div>
  </main></>;
}

export default Result;
