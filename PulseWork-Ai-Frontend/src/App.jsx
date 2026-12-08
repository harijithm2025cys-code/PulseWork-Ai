import { lazy, Suspense, useEffect } from "react";
import { Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { getSession } from "./data/api";

const Landing = lazy(() => import("./pages/Landing"));
const Login = lazy(() => import("./pages/Login"));
const Register = lazy(() => import("./pages/Register"));
const VerifyEmail = lazy(() => import("./pages/VerifyEmail"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const AcceptInvitation = lazy(() => import("./pages/AcceptInvitation"));
const TaskForm = lazy(() => import("./pages/TaskForm"));
const TaskDetails = lazy(() => import("./pages/TaskDetails"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const AdminUsers = lazy(() => import("./pages/AdminUsers"));
const EmployeeManagement = lazy(() => import("./pages/EmployeeManagement"));
const ProjectPlanner = lazy(() => import("./pages/ProjectPlanner"));
const Teams = lazy(() => import("./pages/Teams"));

function ProtectedPage({ children, adminOnly = false }) {
  const session = getSession();
  if (!session?.user) return <Navigate to="/login" replace />;
  if (adminOnly && session.user?.role !== "admin") return <Navigate to="/dashboard" replace />;
  return children;
}

function SessionExpiryRedirect() {
  const navigate = useNavigate();

  useEffect(() => {
    const redirect = () => navigate("/login", { replace: true });
    window.addEventListener("pulsework:session-expired", redirect);
    return () => window.removeEventListener("pulsework:session-expired", redirect);
  }, [navigate]);

  return null;
}

function App() {
  return (
    <>
      <SessionExpiryRedirect />
      <Suspense fallback={<main className="grid min-h-screen place-items-center bg-ink text-mist" role="status">Loading PulseWork...</main>}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/verify-email" element={<VerifyEmail />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/accept-invite" element={<AcceptInvitation />} />
          <Route path="/tasks" element={<ProtectedPage adminOnly><TaskForm /></ProtectedPage>} />
          <Route path="/tasks/:taskId" element={<ProtectedPage><TaskDetails /></ProtectedPage>} />
          <Route path="/tasks/:taskId/edit" element={<ProtectedPage><TaskForm /></ProtectedPage>} />
          <Route path="/dashboard" element={<ProtectedPage><Dashboard /></ProtectedPage>} />
          <Route path="/ai/planner" element={<ProtectedPage><ProjectPlanner /></ProtectedPage>} />
          <Route path="/teams" element={<ProtectedPage><Teams /></ProtectedPage>} />
          <Route path="/admin/users" element={<ProtectedPage adminOnly><AdminUsers /></ProtectedPage>} />
          <Route path="/admin/employees" element={<ProtectedPage adminOnly><EmployeeManagement /></ProtectedPage>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </>
  );
}
export default App;
