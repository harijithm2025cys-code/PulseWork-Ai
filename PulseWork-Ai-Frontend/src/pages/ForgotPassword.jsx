import { useState } from "react";
import { Link } from "react-router-dom";
import AuthLayout from "@/components/AuthLayout";
import FormField from "@/components/FormField";
import IconInput from "@/components/IconInput";
import { Mail } from "lucide-react";
import { btn } from "@/theme";
import { apiRequest } from "@/data/api";

function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    try {
      const response = await apiRequest("/auth/forgot-password", {
        method: "POST",
        auth: false,
        body: JSON.stringify({ email }),
      });
      setMessage(response.message);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  return (
    <AuthLayout
      title="Reset your password"
      subtitle="Enter your account email and we will send a reset link."
      footer={<Link to="/login" className="font-semibold text-mist hover:underline">Back to sign in</Link>}
    >
      <form onSubmit={submit} className="space-y-4">
        <FormField label="Email address" htmlFor="email">
          <IconInput id="email" type="email" icon={Mail} value={email} onChange={(event) => setEmail(event.target.value)} required />
        </FormField>
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        {message && <p role="status" className="text-sm text-mist/70">{message}</p>}
        <button className={`${btn.base} ${btn.primary} w-full`} type="submit">Send reset link</button>
      </form>
    </AuthLayout>
  );
}

export default ForgotPassword;
