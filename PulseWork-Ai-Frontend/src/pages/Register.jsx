import { Link, useNavigate } from "react-router-dom";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { User, Mail, Lock, ShieldCheck } from "lucide-react";
import { useState } from "react";
import AuthLayout from "@/components/AuthLayout";
import FormField from "@/components/FormField";
import IconInput from "@/components/IconInput";
import { btn } from "@/theme";
import { apiRequest, saveSession } from "@/data/api";

const schema = z
  .object({
    name: z.string().min(2, { error: "Enter your full name" }),
    email: z.email({ error: "Enter a valid email address" }),
    password: z
      .string()
      .min(8, { error: "Use at least 8 characters" })
      .regex(/[A-Z]/, { error: "Add at least one capital letter" })
      .regex(/[a-z]/, { error: "Add at least one lowercase letter" })
      .regex(/[0-9]/, { error: "Add at least one number" })
      .regex(/[^A-Za-z0-9]/, { error: "Add at least one special character" }),
    confirm: z.string(),
  })
  // Compare both passwords; show the error under "confirm"
  .refine((d) => d.password === d.confirm, { error: "Passwords don't match", path: ["confirm"] });

// Password strength: 0 to 4
const strength = (p = "") =>
  [/[A-Z]/.test(p), /[a-z]/.test(p), /[0-9]/.test(p), /[^A-Za-z0-9]/.test(p)].filter(Boolean).length;
const barColors = ["bg-red-500", "bg-amber-500", "bg-lime-400", "bg-mist"];

function Register() {
  const navigate = useNavigate();
  const [apiError, setApiError] = useState("");
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [resendMessage, setResendMessage] = useState("");
  const { register, handleSubmit, control, formState: { errors } } = useForm({ resolver: zodResolver(schema) });
  const score = strength(useWatch({ control, name: "password" }));

  const onSubmit = async (data) => {
    setApiError("");
    try {
      const session = await apiRequest("/auth/register", {
        method: "POST",
        auth: false,
        body: JSON.stringify({ name: data.name, email: data.email, password: data.password }),
      });
      if (session?.user?.emailVerified === true && session?.token) {
        saveSession(session);
        navigate("/dashboard");
        return;
      }
      setRegisteredEmail(data.email);
    } catch (error) {
      if (error.code === "verification_email_delivery_failed") setRegisteredEmail(data.email);
      setApiError(error.message);
    }
  };

  const resendVerification = async () => {
    try {
      const response = await apiRequest("/auth/verify-email/resend", {
        method: "POST",
        auth: false,
        body: JSON.stringify({ email: registeredEmail }),
      });
      setResendMessage(response.message);
    } catch (error) {
      setResendMessage(error.message);
    }
  };

  if (registeredEmail) {
    return (
      <AuthLayout
        title="Check your email"
        subtitle={`We sent a verification link to ${registeredEmail}. Verify your address before signing in.`}
        footer={<Link to="/login" className="font-semibold text-mist hover:underline">Go to sign in</Link>}
      >
        <button type="button" onClick={resendVerification} className={`${btn.base} ${btn.outline} w-full`}>
          Resend verification email
        </button>
        {resendMessage && <p role="status" className="mt-4 text-sm text-mist/70">{resendMessage}</p>}
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle="It takes under a minute."
      footer={
        <>Already have an account?
          <Link to="/login" className="ml-1 font-semibold text-mist hover:underline">Sign in</Link>
        </>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-1">
        {apiError && <p role="alert" className="mb-3 rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{apiError}</p>}
        <FormField label="Full name" htmlFor="name" error={errors.name?.message}>
          <IconInput id="name" icon={User} placeholder="Your name" error={!!errors.name} {...register("name")} />
        </FormField>

        <FormField label="Email address" htmlFor="email" error={errors.email?.message}>
          <IconInput id="email" type="email" icon={Mail} placeholder="you@college.edu"
            error={!!errors.email} {...register("email")} />
        </FormField>

        <FormField label="Password" htmlFor="password" error={errors.password?.message}>
          <IconInput id="password" type="password" icon={Lock} placeholder="8+ chars, upper/lowercase, number, symbol"
            error={!!errors.password} {...register("password")} />
          {/* Strength bar: 4 segments fill as the password gets stronger */}
          <div className="mt-2 flex gap-1.5" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${i < score ? barColors[score - 1] : "bg-mist/15"}`} />
            ))}
          </div>
        </FormField>

        <FormField label="Confirm password" htmlFor="confirm" error={errors.confirm?.message}>
          <IconInput id="confirm" type="password" icon={Lock} placeholder="Type it once more"
            error={!!errors.confirm} {...register("confirm")} />
        </FormField>

        <button type="submit" className={`${btn.base} ${btn.primary} w-full`}>Create account</button>

        <p className="flex items-center justify-center gap-1.5 pt-3 text-xs text-mist/50">
          <ShieldCheck size={14} className="text-mist" /> Your information is protected and secure.
        </p>
      </form>
    </AuthLayout>
  );
}
export default Register;
