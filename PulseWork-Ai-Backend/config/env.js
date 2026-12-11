import { isIP } from "node:net";
import { z } from "zod";

const mongoUri = z.string().trim().min(1).refine(
  (value) => /^mongodb(?:\+srv)?:\/\//.test(value),
  "must be a mongodb:// or mongodb+srv:// URI"
);
const optionalNonEmpty = z.string().trim().min(1).optional();
const trustProxy = z.string().trim().default("0").refine((value) => {
  if (/^(?:true|false|\d+)$/.test(value)) return true;
  return value.split(",").every((entry) => {
    const normalized = entry.trim();
    if (["loopback", "linklocal", "uniquelocal"].includes(normalized)) return true;
    const [address, prefix, ...extra] = normalized.split("/");
    const version = isIP(address);
    if (!version || extra.length) return false;
    if (prefix === undefined) return true;
    const bits = Number(prefix);
    return /^\d+$/.test(prefix) && bits <= (version === 4 ? 32 : 128);
  });
}, "must be a boolean, hop count, proxy keyword, IP address, or CIDR range");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  MONGODB_URI: mongoUri.optional(),
  DATABASE_URL: mongoUri.optional(),
  MONGO_URI: mongoUri.optional(),
  MONGODB_USERNAME: optionalNonEmpty,
  MONGODB_PASSWORD: optionalNonEmpty,
  MONGODB_TEST_URI: mongoUri.optional(),
  JWT_SECRET: z.string().min(32).refine(
    (value) => value !== "replace-with-a-random-secret-at-least-32-characters",
    "must be replaced with a unique random value"
  ).optional(),
  BCRYPT_COST: z.coerce.number().int().min(10).max(31).default(12),
  CORS_ORIGINS: optionalNonEmpty,
  FRONTEND_URL: optionalNonEmpty,
  CLIENT_URL: optionalNonEmpty,
  CLOUDINARY_CLOUD_NAME: optionalNonEmpty,
  CLOUDINARY_API_KEY: optionalNonEmpty,
  CLOUDINARY_API_SECRET: optionalNonEmpty,
  GEMINI_API_KEY: optionalNonEmpty,
  GEMINI_MODEL: z.string().trim().min(1).default("gemini-2.5-flash"),
  GEMINI_EMBEDDING_MODEL: z.string().trim().min(1).default("gemini-embedding-001"),
  OPENAI_API_KEY: optionalNonEmpty,
  OPENAI_MODEL: z.string().trim().min(1).default("gpt-4o-mini"),
  OPENAI_EMBEDDING_MODEL: z.string().trim().min(1).default("text-embedding-3-small"),
  AI_PROVIDER: z.enum(["gemini", "openai"]).default("gemini"),
  AI_DAILY_QUOTA: z.coerce.number().int().min(1).max(100_000).default(50),
  PINECONE_API_KEY: optionalNonEmpty,
  PINECONE_INDEX_NAME: z.string().trim().min(1).default("pulseworks-vectors-2048"),
  PINECONE_DIMENSION: z.coerce.number().int().min(1).max(20_000).default(2048),
  RESEND_API_KEY: optionalNonEmpty,
  EMAIL_FROM: optionalNonEmpty,
  APP_URL: z.string().url().optional(),
  AUTH_COOKIE_SAME_SITE: z.enum(["lax", "strict", "none"]).default("lax"),
  AUTH_COOKIE_SECURE: z.enum(["true", "false"]).default("false"),
  TRUST_PROXY: trustProxy,
  REDIS_URL: z.string().url().refine(
    (value) => value.startsWith("redis://") || value.startsWith("rediss://"),
    "must use redis:// or rediss://"
  ).optional(),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "http", "verbose", "debug", "trace", "silly", "silent"]).default("info"),
  LOG_DIR: z.string().trim().min(1).default("logs"),
  LOG_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(14),
  LOG_TO_CONSOLE: z.enum(["true", "false"]).optional(),
}).superRefine((value, context) => {
  const cloudinaryValues = [
    value.CLOUDINARY_CLOUD_NAME,
    value.CLOUDINARY_API_KEY,
    value.CLOUDINARY_API_SECRET,
  ];
  if (cloudinaryValues.some(Boolean) && !cloudinaryValues.every(Boolean)) {
    context.addIssue({
      code: "custom",
      path: ["CLOUDINARY_CLOUD_NAME"],
      message: "configure all three Cloudinary variables or leave all three unset",
    });
  }
  if (Boolean(value.RESEND_API_KEY) !== Boolean(value.EMAIL_FROM)) {
    context.addIssue({
      code: "custom",
      path: ["RESEND_API_KEY"],
      message: "RESEND_API_KEY and EMAIL_FROM must be configured together",
    });
  }
  const origins = [value.CORS_ORIGINS, value.FRONTEND_URL, value.CLIENT_URL]
    .filter(Boolean)
    .join(",")
    .split(",")
    .map((item) => item.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  for (const origin of origins) {
    try {
      const url = new URL(origin);
      if (!["http:", "https:"].includes(url.protocol) || url.origin !== origin) throw new Error();
    } catch {
      context.addIssue({
        code: "custom",
        path: ["CORS_ORIGINS"],
        message: `contains an invalid origin: ${origin}`,
      });
    }
  }
});

function resolveMongoUri({ DATABASE_URL, MONGODB_URI, MONGO_URI, MONGODB_USERNAME, MONGODB_PASSWORD }) {
  const baseUri = MONGODB_URI || DATABASE_URL || MONGO_URI;
  if (!baseUri) return undefined;
  if (!MONGODB_USERNAME || !MONGODB_PASSWORD) return baseUri;
  try {
    const parsed = new URL(baseUri);
    if (!parsed.username) {
      parsed.username = MONGODB_USERNAME;
      parsed.password = MONGODB_PASSWORD;
      return parsed.toString();
    }
  } catch {
    // Keep baseUri as-is if URL parsing cannot modify credentials.
  }
  return baseUri;
}

export function validateEnv(source = process.env, { requireRuntime = false } = {}) {
  const parsed = envSchema.safeParse(source);
  const issues = parsed.success ? [] : [...parsed.error.issues];
  if (issues.length) {
    const details = issues
      .map((issue) => `- ${issue.path.join(".") || "environment"}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  const resolvedMongoUri = resolveMongoUri(parsed.data);
  const firstOrigin = [parsed.data.FRONTEND_URL, parsed.data.CORS_ORIGINS, parsed.data.CLIENT_URL]
    .filter(Boolean)
    .join(",")
    .split(",")
    .map((item) => item.trim().replace(/\/+$/, ""))
    .find(Boolean);
  if (requireRuntime) {
    const missing = [
      ...(!resolvedMongoUri ? ["DATABASE_URL or MONGODB_URI"] : []),
      ...(!parsed.data.JWT_SECRET ? ["JWT_SECRET"] : []),
    ];
    if (missing.length) {
      throw new Error(`Invalid environment configuration:\n- ${missing.join(", ")} must be set`);
    }
  }
  return {
    ...parsed.data,
    APP_URL: parsed.data.APP_URL || firstOrigin || "http://localhost:5173",
    MONGODB_URI: resolvedMongoUri,
    DATABASE_URL: resolvedMongoUri,
  };
}
