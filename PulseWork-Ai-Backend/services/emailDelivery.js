export class EmailDeliveryError extends Error {
  constructor(message, status = 503) {
    super(message);
    this.name = "EmailDeliveryError";
    this.status = status;
  }
}

export const isEmailDeliveryConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

export async function sendEmail({ to, subject, text }) {
  if (!isEmailDeliveryConfigured()) {
    throw new EmailDeliveryError("Email delivery is not configured");
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], subject, text }),
  });
  if (!response.ok) {
    throw new EmailDeliveryError("Email delivery failed. Please try again later.", 502);
  }
}

export function buildAppUrl(path) {
  const fallbackOrigin = (process.env.FRONTEND_URL || process.env.CLIENT_URL || "")
    .split(",")
    .map((item) => item.trim())
    .find(Boolean);
  const baseUrl = process.env.APP_URL || fallbackOrigin || "http://localhost:5173";
  return new URL(path, baseUrl).toString();
}
