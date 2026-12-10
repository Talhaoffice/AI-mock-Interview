import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTheme } from "../components/ThemeProvider";
import { Button } from "../components/UI";

function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const { theme, toggleTheme } = useTheme();

  const handleLogin = (event) => {
    event.preventDefault();
    if (!email.trim() || !password) { setError("Enter an email and password to continue."); return; }
    setError("");
    if (email.trim().toLowerCase() === "admin@gmail.com") {
      localStorage.setItem("token", "admin-session-token"); localStorage.setItem("role", "admin"); localStorage.setItem("candidateName", "Study workspace"); navigate("/admin");
    } else {
      localStorage.setItem("token", "user-session-token"); localStorage.setItem("role", "user"); localStorage.setItem("candidateName", email.split("@")[0] || "Candidate"); navigate("/dashboard");
    }
  };

  const continueGuest = () => { localStorage.setItem("token", "guest-session-token"); localStorage.setItem("role", "user"); localStorage.setItem("candidateName", "Guest Candidate"); navigate("/dashboard"); };
  const fill = (value) => { setEmail(value); setPassword(value === "admin@gmail.com" ? "admin123" : "pass123"); setError(""); };

  return <main className="login-page">
    <button className="theme-switch" onClick={toggleTheme} aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`} title={`Switch to ${theme === "light" ? "dark" : "light"} mode`}>{theme === "light" ? "☾" : "☼"}</button>
    <section className="login-panel">
      <LinkBrand />
      <h1>Sign in</h1>
      <p className="login-subtitle">Pick up where you left off.</p>
      {error && <p role="alert" className="form-error">{error}</p>}
      <form onSubmit={handleLogin} className="login-form">
        <label>Email address<input type="email" placeholder="name@example.com" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Password<input type="password" placeholder="Enter password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <Button type="submit" arrow>Continue</Button>
      </form>
      <div className="login-divider"><span>or use a demo</span></div>
      <div className="login-actions">
        <Button variant="quiet" onClick={() => fill("admin@gmail.com")}>Research demo</Button>
        <Button variant="quiet" onClick={() => fill("talha@dev.com")}>Candidate demo</Button>
        <Button variant="quiet" onClick={continueGuest}>Continue as guest</Button>
      </div>
      <div className="login-sample"><span className="sample-prompt">What does an SQL JOIN do?</span><span className="sample-meta"><span className="sample-cursor"/> Practice session · 30 sec</span></div>
    </section>
  </main>;
}

function LinkBrand() {
  return <a href="/" className="login-brand"><span className="brand-mark">AI</span><span>AI Mock Interview</span></a>;
}

export default Login;
