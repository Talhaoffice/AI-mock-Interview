import { useEffect, useState, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import Navbar from "../components/Navbar";
import { fetchQuestions, submitAnswer, saveAttempt, startAttempt } from "../services/api";
import { Button, Card, ProgressBar } from "../components/UI";

function Interview() {
  const navigate = useNavigate();

  const [questions, setQuestions] = useState([]);
  const [current, setCurrent] = useState(0);
  const [answer, setAnswer] = useState("");
  const [timeLeft, setTimeLeft] = useState(30);
  const [scores, setScores] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [attemptId, setAttemptId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const answerRef = useRef(answer);
  answerRef.current = answer;

  // Initialize questions and attempt session
  useEffect(() => {
    let isMounted = true;
    const initInterview = async () => {
      try {
        setLoading(true);
        const qData = await fetchQuestions();
        if (!isMounted) return;

        if (!Array.isArray(qData) || qData.length === 0) {
          setError("No interview questions found in question bank. Please ask admin to add questions.");
          setLoading(false);
          return;
        }

        setQuestions(qData);

        // Start session
        const candidateName = localStorage.getItem("candidateName") || "Candidate";
        const role = localStorage.getItem("role") || "user";
        const attemptRes = await startAttempt({
          candidate_name: candidateName,
          user_role: role,
          total_questions: qData.length,
        });

        if (isMounted) {
          setAttemptId(attemptRes.attempt_id);
          localStorage.setItem("lastAttemptId", attemptRes.attempt_id);
          setLoading(false);
        }
      } catch (err) {
        if (isMounted) {
          setError("Unable to connect to the backend server. Make sure Laravel API is running: " + err.message);
          setLoading(false);
        }
      }
    };

    initInterview();
    return () => {
      isMounted = false;
    };
  }, []);

  const handleAnswerSubmit = useCallback(async () => {
    if (submitting || questions.length === 0 || !questions[current]) return;

    setSubmitting(true);
    const q = questions[current];
    const currentAnswer = answerRef.current;

    try {
      const res = await submitAnswer({
        question_id: q.id,
        answer: currentAnswer.trim() || "(No answer provided within time limit)",
        attempt_id: attemptId,
        user_role: localStorage.getItem("role") || "user",
      });

      const updatedScores = [...scores, res.score || 0];
      setScores(updatedScores);
      setAnswer("");
      setTimeLeft(30);

      if (current + 1 >= questions.length) {
        const finalScore = updatedScores.reduce((a, b) => a + b, 0);
        localStorage.setItem("finalScore", finalScore);

        await saveAttempt({
          attempt_id: attemptId,
          score: finalScore,
          total_questions: questions.length,
          candidate_name: localStorage.getItem("candidateName") || "Candidate",
        });

        navigate("/result");
      } else {
        setCurrent((prev) => prev + 1);
      }
    } catch (err) {
      console.error("Submission error:", err);
      // Fallback advance on error
      if (current + 1 >= questions.length) {
        navigate("/result");
      } else {
        setCurrent((prev) => prev + 1);
        setAnswer("");
        setTimeLeft(30);
      }
    } finally {
      setSubmitting(false);
    }
  }, [submitting, questions, current, scores, attemptId, navigate]);

  // Live 30s countdown timer
  useEffect(() => {
    if (questions.length === 0 || loading) return;

    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          handleAnswerSubmit();
          return 30;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [current, questions.length, loading, handleAnswerSubmit]);

  if (loading) {
    return <><Navbar/><main className="interview-state page-enter"><h1>Loading questions</h1><p>Getting your practice round ready…</p><span className="loading-rule"/></main></>;
  }

  if (error) {
    return <><Navbar/><main className="interview-state page-enter"><h1>Could not start this round</h1><p>{error}</p><Button onClick={() => navigate("/dashboard")}>Return to overview</Button></main></>;
  }

  const currentQ = questions[current];
  const urgent = timeLeft <= 5;

  return (
    <>
      <Navbar />

      <main className="interview-page page-enter">
        <header className="interview-heading"><h1>Question {current + 1} <span>of {questions.length}</span></h1><div className={`timer-ring${urgent ? " is-urgent" : ""}`} style={{ "--timer-progress": `${(timeLeft / 30) * 100}%` }} role="timer" aria-label={`${timeLeft} seconds remaining`} aria-live={urgent ? "assertive" : "off"}><div><strong>{String(timeLeft).padStart(2, "0")}</strong><span>sec</span></div></div></header>
        <ProgressBar value={current + 1} max={questions.length} segments={questions.length} label={`Question ${current + 1} of ${questions.length}`} className="question-progress"/>
        <Card key={current} className="question-panel question-enter"><div className="question-meta"><span className="skill-marker">{currentQ.skill || "Technical"}</span><span>Answer in your own words</span></div><h2>{currentQ.question}</h2><label className="response-label" htmlFor="candidate-answer">Your response <span>{answer.length} characters</span></label><textarea id="candidate-answer" rows="7" placeholder="Write a clear explanation. Include the technical details that matter…" value={answer} onChange={(event) => setAnswer(event.target.value)} disabled={submitting}/><div className="interview-footer"><p>The answer submits automatically when time runs out.</p><Button arrow onClick={handleAnswerSubmit} disabled={submitting}>{submitting ? "Scoring response…" : current + 1 === questions.length ? "Finish round" : "Submit answer"}</Button></div></Card>
      </main>
    </>
  );
}

export default Interview;
