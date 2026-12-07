import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Lock, User } from "lucide-react";
import AuthLayout from "@/components/AuthLayout";
import FormField from "@/components/FormField";
import IconInput from "@/components/IconInput";
import { apiRequest, getSession, saveSession } from "@/data/api";
import { btn } from "@/theme";

function AcceptInvitation() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get("token");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    const existingSession = getSession();
    try {
      if (existingSession?.token) {
        const response = await apiRequest("/auth/invitations/accept-existing", {
          method: "POST",
          body: JSON.stringify({ token }),
        });
        setMessage(response.message);
        navigate("/teams");
        return;
      }
      const session = await apiRequest("/auth/invitations/accept", {
        method: "POST",
        auth: false,
        body: JSON.stringify({ token, name, password }),
      });
      saveSession(session);
      navigate("/dashboard");
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  return (
    <AuthLayout
      title="Accept team invitation"
      subtitle="Create an account to join the team, or sign in first if you already have one."
      footer={<Link to="/login" className="font-semibold text-mist hover:underline">Sign in to an existing account</Link>}
    >
      <form onSubmit={submit} className="space-y-3">
        {!getSession()?.token && (
          <>
            <FormField label="Full name" htmlFor="name">
              <IconInput id="name" icon={User} value={name} onChange={(event) => setName(event.target.value)} required />
            </FormField>
            <FormField label="Password" htmlFor="password">
              <IconInput id="password" type="password" icon={Lock} value={password} onChange={(event) => setPassword(event.target.value)} required />
            </FormField>
          </>
        )}
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        {message && <p role="status" className="text-sm text-mist/70">{message}</p>}
        <button className={`${btn.base} ${btn.primary} w-full`} type="submit" disabled={!token}>Accept invitation</button>
      </form>
    </AuthLayout>
  );
}

export default AcceptInvitation;
