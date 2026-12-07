import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import AuthLayout from "@/components/AuthLayout";
import FormField from "@/components/FormField";
import IconInput from "@/components/IconInput";
import { Lock } from "lucide-react";
import { btn } from "@/theme";
import { apiRequest } from "@/data/api";

function ResetPassword() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (password !== confirm) {
      setError("Passwords do not match");
      return;
    }
    try {
      const response = await apiRequest("/auth/reset-password", {
        method: "POST",
        auth: false,
        body: JSON.stringify({ token, password }),
      });
      setMessage(response.message);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  return (
    <AuthLayout
      title="Choose a new password"
      subtitle="Use at least 8 characters with uppercase, lowercase, a number, and a symbol."
      footer={<Link to="/login" className="font-semibold text-mist hover:underline">Back to sign in</Link>}
    >
      <form onSubmit={submit} className="space-y-3">
        <FormField label="New password" htmlFor="password">
          <IconInput id="password" type="password" icon={Lock} value={password} onChange={(event) => setPassword(event.target.value)} required />
        </FormField>
        <FormField label="Confirm password" htmlFor="confirm">
          <IconInput id="confirm" type="password" icon={Lock} value={confirm} onChange={(event) => setConfirm(event.target.value)} required />
        </FormField>
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        {message && <p role="status" className="text-sm text-mist/70">{message}</p>}
        <button className={`${btn.base} ${btn.primary} w-full`} type="submit" disabled={!token}>Reset password</button>
      </form>
    </AuthLayout>
  );
}

export default ResetPassword;
