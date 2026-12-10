import { useEffect, useState } from "react";
import Navbar from "../components/Navbar";
import { fetchQuestions, createQuestion, updateQuestion, deleteQuestion } from "../services/api";
import { Badge, Button, Card } from "../components/UI";

function Admin() {
  const [question, setQuestion] = useState("");
  const [skill, setSkill] = useState("");
  const [questions, setQuestions] = useState([]);
  const [editId, setEditId] = useState(null);
  const [search, setSearch] = useState("");
  const [selectedSkill, setSelectedSkill] = useState("all");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadQuestions = async () => {
    try {
      setLoading(true);
      const data = await fetchQuestions();
      setQuestions(data);
    } catch (err) {
      setError("Failed to fetch questions: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadQuestions();
  }, []);

  const saveQuestion = async (e) => {
    if (e) e.preventDefault();
    if (!question.trim() || !skill.trim()) {
      setError("Both question text and skill category are required.");
      return;
    }

    setError("");
    setSuccess("");

    try {
      if (editId) {
        await updateQuestion(editId, { question, skill });
        setSuccess("Question updated successfully!");
        setEditId(null);
      } else {
        await createQuestion({ question, skill });
        setSuccess("New question added to interview bank!");
      }
      setQuestion("");
      setSkill("");
      loadQuestions();
    } catch (err) {
      setError("Operation failed: " + err.message);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm("Are you sure you want to delete this question?")) return;
    try {
      await deleteQuestion(id);
      setSuccess("Question removed from bank.");
      loadQuestions();
    } catch (err) {
      setError("Failed to delete question: " + err.message);
    }
  };

  const handleEdit = (q) => {
    setEditId(q.id);
    setQuestion(q.question);
    setSkill(q.skill);
    setError("");
    setSuccess("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const cancelEdit = () => {
    setEditId(null);
    setQuestion("");
    setSkill("");
  };

  // Filter questions
  const skillsList = Array.from(new Set(questions.map((q) => q.skill))).filter(Boolean);
  const filteredQuestions = questions.filter((q) => {
    const matchesSearch = q.question.toLowerCase().includes(search.toLowerCase());
    const matchesSkill = selectedSkill === "all" || q.skill.toLowerCase() === selectedSkill.toLowerCase();
    return matchesSearch && matchesSkill;
  });

  return <><Navbar/><main className="admin-page page-enter">
    <header className="admin-heading"><div><h1>Question bank</h1><p>Edit the prompts used in practice rounds.</p></div><div className="bank-count"><strong>{questions.length}</strong><span>questions</span></div></header>
    {error && <p role="alert" className="form-error">{error}</p>}{success && <p role="status" className="form-success">{success}</p>}
    <Card className="question-editor"><h2>{editId ? "Edit question" : "Add a question"}</h2><form onSubmit={saveQuestion} className="editor-form"><label>Question prompt<textarea rows="3" placeholder="Write a clear technical interview question" value={question} onChange={(event) => setQuestion(event.target.value)}/></label><div className="editor-row"><label>Skill or domain<input type="text" placeholder="React, SQL, API design…" value={skill} onChange={(event) => setSkill(event.target.value)}/></label><div className="editor-actions">{editId && <Button variant="quiet" onClick={cancelEdit}>Cancel</Button>}<Button type="submit" arrow>{editId ? "Save changes" : "Add question"}</Button></div></div></form></Card>
    <section className="bank-section"><header className="bank-toolbar"><div><h2>All questions</h2><p>Search the bank or filter by skill.</p></div><div className="bank-filters"><input type="search" aria-label="Search questions" placeholder="Search questions" value={search} onChange={(event) => setSearch(event.target.value)}/><select aria-label="Filter by skill" value={selectedSkill} onChange={(event) => setSelectedSkill(event.target.value)}><option value="all">All skills</option>{skillsList.map((item) => <option key={item} value={item}>{item}</option>)}</select></div></header>
      {loading ? <div className="loading-state">Loading question bank…</div> : filteredQuestions.length === 0 ? <div className="empty-state"><h3>No questions found</h3><p>Try another search or add a prompt to the bank.</p></div> : <div className="question-list">{filteredQuestions.map((item) => <article className="question-row" key={item.id}><div><Badge>{item.skill}</Badge><p>{item.question}</p></div><div className="row-actions"><Button variant="quiet" onClick={() => handleEdit(item)}>Edit</Button><Button variant="danger" onClick={() => handleDelete(item.id)}>Delete</Button></div></article>)}</div>}
    </section>
  </main></>;
}

export default Admin;
