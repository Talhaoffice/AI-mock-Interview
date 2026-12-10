import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Interview from "./pages/Interview";
import Result from "./pages/Result";
import Admin from "./pages/Admin";
import ProtectedRoute from "./components/ProtectedRoute";
import ResearchScorer from "./pages/ResearchScorer";
import ResearchAnalysis from "./pages/ResearchAnalysis";
import { ThemeProvider } from "./components/ThemeProvider";

function App() {
  return (
    <ThemeProvider>
    <Router>
      <Routes>
        <Route path="/" element={<Login />} />

        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <Dashboard />
            </ProtectedRoute>
          }
        />

        <Route
          path="/interview"
          element={
            <ProtectedRoute>
              <Interview />
            </ProtectedRoute>
          }
        />

        <Route
          path="/result"
          element={
            <ProtectedRoute>
              <Result />
            </ProtectedRoute>
          }
        />

        <Route
          path="/admin"
          element={
            <ProtectedRoute adminOnly={true}>
              <Admin />
            </ProtectedRoute>
          }
        />

        <Route path="/research" element={<ProtectedRoute adminOnly={true}><ResearchScorer /></ProtectedRoute>} />
        <Route path="/research/analysis" element={<ProtectedRoute adminOnly={true}><ResearchAnalysis /></ProtectedRoute>} />
      </Routes>
    </Router>
    </ThemeProvider>
  );
}

export default App;
