import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import AuthLayout from "@/components/AuthLayout";
import { apiRequest } from "@/data/api";

function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");
  const started = useRef(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    apiRequest("/auth/verify-email", {
      method: "POST",
      auth: false,
      body: JSON.stringify({ token }),
    }).then((response) => setResult({ message: response.message }))
      .catch((error) => {
        setResult({ message: error.message, isError: true });
      });
  }, [token]);
  const isError = !token || result?.isError;
  const message = !token
    ? "This verification link is missing its token."
    : result?.message || "Verifying your email...";

  return (
    <AuthLayout
      title="Email verification"
      subtitle={message}
      footer={<Link to="/login" className="font-semibold text-mist hover:underline">Go to sign in</Link>}
    >
      <p role={isError ? "alert" : "status"} className="text-sm text-mist/70">
        {isError ? "The link may have expired. Request a new one from the sign-in page." : "Your account is ready once verification completes."}
      </p>
    </AuthLayout>
  );
}

export default VerifyEmail;
