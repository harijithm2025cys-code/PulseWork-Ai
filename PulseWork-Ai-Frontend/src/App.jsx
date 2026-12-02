import { Navigate, Route, Routes } from "react-router-dom";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import Register from "./pages/Register";
import TaskForm from "./pages/TaskForm";
import Dashboard from "./pages/Dashboard";
import AdminUsers from "./pages/AdminUsers";
import { getSession } from "./data/api";

function ProtectedPage({ children, adminOnly = false }) {
  const session = getSession();
  if (!session?.token) return <Navigate to="/login" replace />;
  if (adminOnly && session.user?.role !== "admin") return <Navigate to="/dashboard" replace />;
  return children;
}

function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/tasks" element={<ProtectedPage><TaskForm /></ProtectedPage>} />
      <Route path="/dashboard" element={<ProtectedPage><Dashboard /></ProtectedPage>} />
      <Route path="/admin/users" element={<ProtectedPage adminOnly><AdminUsers /></ProtectedPage>} />
    </Routes>
  );
}
export default App;
