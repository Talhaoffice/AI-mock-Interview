import { useState } from "react";
import { useNavigate } from "react-router-dom";
import Navbar from "../components/Navbar";
import { uploadResume } from "../services/api";
import { Badge, Button, Card } from "../components/UI";

function Dashboard() {
  const navigate = useNavigate();
  const role = localStorage.getItem("role") || "user";
  const candidateName = localStorage.getItem("candidateName") || "Candidate";
  const [resumeFile, setResumeFile] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [resumeResult, setResumeResult] = useState(null);
  const [resumeError, setResumeError] = useState("");
  const lastScore = localStorage.getItem("finalScore");

  const handleResumeUpload = async (event) => {
    event.preventDefault();
    if (!resumeFile) { setResumeError("Choose a PDF or TXT resume first."); return; }
    setAnalyzing(true); setResumeError("");
    try { setResumeResult(await uploadResume(resumeFile)); }
    catch (error) { setResumeError(`Could not analyze this file: ${error.message}`); }
    finally { setAnalyzing(false); }
  };
  const dropResume = (event) => {
    event.preventDefault();
    const dropped = event.dataTransfer.files?.[0];
    if (dropped) { setResumeFile(dropped); setResumeError(""); }
  };

  return <><Navbar/><main className="dashboard-page page-enter">
    <div className="dashboard-heading"><div><p className="welcome-line">Hi {candidateName}. Ready for a round?</p><p className="session-spec">Timed technical questions <span>·</span> 30 seconds each <span>·</span> scored out of 10</p></div></div>
    <div className="dashboard-layout">
      <section className="start-area"><div className="start-copy"><h1>Practice under pressure.</h1><p>Take a timed run through the question bank, then review each score and feedback note.</p><Button arrow onClick={() => navigate("/interview")}>Start a practice round</Button></div><div className="start-mark" aria-hidden="true"><span>30</span><small>sec</small></div></section>
      <Card className="recent-panel">
        <div className="section-title"><h2>Recent report</h2>{lastScore && <span className="tiny-label">Last session</span>}</div>
        {lastScore ? <button className="recent-score" onClick={() => navigate("/result")}><strong>{lastScore}</strong><span>points · Open report <i aria-hidden="true">↗</i></span></button> : <div className="recent-empty"><span className="empty-mark" aria-hidden="true">—</span><p>Your first report will appear here when you finish a round.</p></div>}
      </Card>
    </div>
    <div className="dashboard-lower">
      <Card className="resume-panel">
        <div className="section-title"><div><h2>Resume skills</h2><p>Optional · identify topics in your resume</p></div></div>
        <form onSubmit={handleResumeUpload} className="resume-form">
          <label className={`resume-drop${analyzing ? " is-scanning" : ""}`} onDragOver={(event) => event.preventDefault()} onDrop={dropResume}>
            <input type="file" accept=".pdf,.txt,.doc,.docx" onChange={(event) => setResumeFile(event.target.files?.[0] || null)}/>
            <span className="upload-glyph" aria-hidden="true">{analyzing ? "↻" : "↑"}</span>
            <span className="drop-copy"><strong>{analyzing ? "Reading your resume…" : resumeFile ? resumeFile.name : "Drop a resume here, or browse"}</strong><small>PDF or text file · max 5 MB</small></span>
            <span className="browse-action">Browse</span>
          </label>
          {analyzing && <div className="scan-skeleton" aria-hidden="true"><span/><span/><span/></div>}
          {resumeError && <p className="form-error" role="alert">{resumeError}</p>}
          <Button variant="quiet" type="submit" disabled={analyzing}>{analyzing ? "Scanning" : "Detect skills"}</Button>
        </form>
        {resumeResult && <div className="skill-results"><div className="skill-result-heading"><strong>{resumeResult.skills_count} skills detected</strong>{resumeResult.skills_count > 0 && <span>Matched to the skill dictionary</span>}</div>{resumeResult.skills_found.length ? <div className="skill-list">{resumeResult.skills_found.map((skill) => <Badge key={skill}>{skill}</Badge>)}</div> : <p>No supported skills were found in this file.</p>}</div>}
      </Card>
      <section className="how-panel"><h2>One round, one prompt at a time.</h2><p>Answer each question before the clock runs out. Your report brings the scores, feedback, and skill averages together when you finish.</p>{role === "admin" && <div className="study-links"><button onClick={() => navigate("/research/analysis")}>Open study analysis <span aria-hidden="true">→</span></button><button onClick={() => navigate("/admin")}>Edit question bank <span aria-hidden="true">→</span></button></div>}</section>
    </div>
  </main></>;
}

export default Dashboard;
