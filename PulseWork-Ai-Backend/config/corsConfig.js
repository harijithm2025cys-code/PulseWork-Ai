import cors from "cors";

// Only configured frontend origins may call this API.
const configuredOrigins = [
  process.env.CORS_ORIGINS,
  process.env.FRONTEND_URL,
  process.env.CLIENT_URL,
]
  .filter(Boolean)
  .join(",")
  .split(",")
  .map((s) => s.trim().replace(/\/+$/, ""))
  .filter(Boolean);

if (!configuredOrigins.length || process.env.NODE_ENV === "development") {
  configuredOrigins.push("http://localhost:5173");
}

const allowed = new Set(configuredOrigins);
for (const origin of configuredOrigins) {
  try {
    const url = new URL(origin);
    if (url.hostname === "localhost") {
      url.hostname = "127.0.0.1";
      allowed.add(url.origin);
    } else if (url.hostname === "127.0.0.1") {
      url.hostname = "localhost";
      allowed.add(url.origin);
    }
  } catch {
    // Keep malformed entries ineffective; CORS will reject origins that do not match.
  }
}

export const isAllowedOrigin = (origin) => allowed.has(origin);

export default cors({
  origin: (origin, cb) => {
    // no origin = tools like Postman or curl, allow them
    if (!origin || isAllowedOrigin(origin)) return cb(null, true);
    cb(new Error("Not allowed by CORS"));
  },
  credentials: true,
  allowedHeaders: ["Content-Type", "Authorization", "X-CSRF-Token"],
  exposedHeaders: ["X-CSRF-Token"],
});
