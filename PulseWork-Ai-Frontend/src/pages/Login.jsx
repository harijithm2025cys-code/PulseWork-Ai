import { Link, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Mail, Lock, ShieldCheck } from "lucide-react";
import { useState } from "react";
import AuthLayout from "@/components/AuthLayout";
import FormField from "@/components/FormField";
import IconInput from "@/components/IconInput";
import { btn } from "@/theme";
import { apiRequest, saveSession } from "@/data/api";

// 1. Rules
const schema = z.object({
  email: z.email({ error: "Enter a valid email address" }),
  password: z.string().min(6, { error: "Password must be at least 6 characters" }),
});

function Login() {
  const navigate = useNavigate();
  const [apiError, setApiError] = useState("");
  const [unverifiedEmail, setUnverifiedEmail] = useState("");
  const [verificationMessage, setVerificationMessage] = useState("");

  // 2. Connect rules to the form
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(schema) });

  // 3. Runs only when all data is valid
  const onSubmit = async (data) => {
    setApiError("");
    setUnverifiedEmail("");
    try {
      const session = await apiRequest("/auth/login", {
        method: "POST",
        auth: false,
        body: JSON.stringify(data),
      });
      saveSession(session);
      navigate("/dashboard");
    } catch (error) {
      setApiError(error.message);
      if (error.code === "email_not_verified") setUnverifiedEmail(data.email);
    }
  };

  const resendVerification = async () => {
    try {
      const response = await apiRequest("/auth/verify-email/resend", {
        method: "POST",
        auth: false,
        body: JSON.stringify({ email: unverifiedEmail }),
      });
      setVerificationMessage(response.message);
    } catch (error) {
      setVerificationMessage(error.message);
    }
  };

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to continue to PulseWork AI."
      footer={
        <div className="space-y-2">
          <p>Don't have an account?
            <Link to="/register" className="ml-1 font-semibold text-mist hover:underline">Create account</Link>
          </p>
          <Link to="/forgot-password" className="font-semibold text-mist hover:underline">Forgot password?</Link>
        </div>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-1">
        {apiError && <p role="alert" className="mb-3 rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{apiError}</p>}
        {unverifiedEmail && (
          <div className="mb-3">
            <button type="button" onClick={resendVerification} className="text-sm font-semibold text-mist underline">
              Resend verification email
            </button>
            {verificationMessage && <p role="status" className="mt-2 text-sm text-mist/70">{verificationMessage}</p>}
          </div>
        )}
        <FormField label="Email address" htmlFor="email" error={errors.email?.message}>
          <IconInput id="email" type="email" icon={Mail} placeholder="you@college.edu"
            error={!!errors.email} {...register("email")} />
        </FormField>

        <FormField label="Password" htmlFor="password" error={errors.password?.message}>
          <IconInput id="password" type="password" icon={Lock} placeholder="Enter your password"
            error={!!errors.password} {...register("password")} />
        </FormField>

        <button type="submit" className={`${btn.base} ${btn.primary} w-full`}>Sign in</button>

        <p className="flex items-center justify-center gap-1.5 pt-3 text-xs text-mist/50">
          <ShieldCheck size={14} className="text-mist" /> Your information is protected and secure.
        </p>
      </form>
    </AuthLayout>
  );
}
export default Login;
