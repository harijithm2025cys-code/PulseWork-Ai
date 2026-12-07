import pino from "pino";

export const logger = pino({
  level: "info",
  base: { service: "pulsework-api" },
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "password",
      "token",
      "refreshToken",
      "RESEND_API_KEY",
      "GEMINI_API_KEY",
      "OPENAI_API_KEY",
    ],
    censor: "[REDACTED]",
  },
});

export function configureLogger(level) {
  logger.level = level;
}
