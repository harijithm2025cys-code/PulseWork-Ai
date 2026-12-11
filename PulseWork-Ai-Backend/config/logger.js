import fs from "node:fs";
import path from "node:path";
import winston from "winston";
import DailyRotateFile from "winston-daily-rotate-file";

/*
 * Winston + winston-daily-rotate-file configuration (matching the demo11 pattern):
 * - Automatically creates the logs directory if missing.
 * - Rotates app, error, security, exception, and rejection logs daily.
 * - Prints colorized logs to the console in development.
 * - Redacts sensitive credentials and headers before formatting JSON lines.
 */

const DEFAULT_RETENTION_DAYS = 14;

export const SENSITIVE_KEYS = new Set([
  "password",
  "token",
  "refreshtoken",
  "authorization",
  "cookie",
  "jwt_secret",
  "gemini_api_key",
  "cloudinary_api_secret",
  "mongodb_uri",
  "mongo_uri",
  "mongodb_password",
  "resend_api_key",
  "openai_api_key",
  "pinecone_api_key",
]);

function redactValue(value, seen = new WeakSet()) {
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Date) return value;
  if (value instanceof Error) {
    return {
      type: value.name,
      message: value.message,
      stack: value.stack,
    };
  }
  if (seen.has(value)) return "[Circular]";
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, seen));
  }

  const output = {};
  for (const [key, entry] of Object.entries(value)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      output[key] = "[REDACTED]";
    } else {
      output[key] = redactValue(entry, seen);
    }
  }
  return output;
}

const redactSensitiveFormat = winston.format((info) => {
  for (const [key, value] of Object.entries(info)) {
    if (key === "level" || key === "message" || key === "timestamp") continue;
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      info[key] = "[REDACTED]";
    } else if (value && typeof value === "object") {
      info[key] = redactValue(value);
    }
  }
  return info;
});

function parseRetentionDays(value) {
  const parsed = Number.parseInt(value || String(DEFAULT_RETENTION_DAYS), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_RETENTION_DAYS;
}

function shouldLogToConsole(env) {
  if (env.LOG_TO_CONSOLE === "true") return true;
  if (env.LOG_TO_CONSOLE === "false") return false;
  return env.NODE_ENV !== "test";
}

function normalizeLevel(level) {
  return level === "fatal" ? "error" : level;
}

function wrapWinstonLogger(rawLogger) {
  const logWith = (level, first, second) => {
    const mappedLevel = normalizeLevel(level);
    if (typeof first === "string") {
      rawLogger.log(mappedLevel, first, second && typeof second === "object" ? second : undefined);
      return;
    }
    if (first && typeof first === "object") {
      const msg = typeof second === "string" ? second : first.message || "log event";
      rawLogger.log(mappedLevel, msg, first);
      return;
    }
    rawLogger.log(mappedLevel, String(first ?? ""));
  };

  return {
    raw: rawLogger,
    get level() {
      return rawLogger.level;
    },
    set level(nextLevel) {
      rawLogger.level = normalizeLevel(nextLevel);
    },
    fatal: (first, second) => logWith("error", first, second),
    error: (first, second) => logWith("error", first, second),
    warn: (first, second) => logWith("warn", first, second),
    info: (first, second) => logWith("info", first, second),
    http: (first, second) => logWith("http", first, second),
    debug: (first, second) => logWith("debug", first, second),
  };
}

export function createLoggerInstance(options = {}) {
  const env = options.env || process.env;
  const level = normalizeLevel(options.level || env.LOG_LEVEL || (env.NODE_ENV === "production" ? "info" : "debug"));
  const configuredDir = options.logDir || env.LOG_DIR || "logs";
  const resolvedDir = env.VERCEL && !path.isAbsolute(configuredDir)
    ? path.join("/tmp", configuredDir)
    : configuredDir;
  const logDir = path.resolve(process.cwd(), resolvedDir);
  const retentionDays = options.retentionDays || parseRetentionDays(env.LOG_RETENTION_DAYS);
  const consoleEnabled = options.console ?? shouldLogToConsole(env);
  const registerHandlers = options.registerProcessHandlers ?? false;

  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }

  const logFormat = winston.format.combine(
    redactSensitiveFormat(),
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  );

  const maxFiles = `${retentionDays}d`;
  const appTransport = new DailyRotateFile({
    filename: path.join(logDir, "app-%DATE%.log"),
    datePattern: "YYYY-MM-DD",
    maxSize: "20m",
    maxFiles,
  });
  const errorTransport = new DailyRotateFile({
    filename: path.join(logDir, "error-%DATE%.log"),
    datePattern: "YYYY-MM-DD",
    level: "error",
    maxSize: "20m",
    maxFiles,
  });
  const securityTransport = new DailyRotateFile({
    filename: path.join(logDir, "security-%DATE%.log"),
    datePattern: "YYYY-MM-DD",
    maxSize: "20m",
    maxFiles,
  });

  const consoleTransport = consoleEnabled
    ? new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      ),
    })
    : null;

  const appTransports = [
    appTransport,
    errorTransport,
    ...(consoleTransport ? [consoleTransport] : []),
  ];
  const securityTransports = [
    securityTransport,
    appTransport,
    ...(consoleTransport ? [consoleTransport] : []),
  ];

  const extraLoggers = registerHandlers
    ? {
      exceptionHandlers: [
        new DailyRotateFile({
          filename: path.join(logDir, "exceptions-%DATE%.log"),
          datePattern: "YYYY-MM-DD",
          maxFiles: "30d",
        }),
        ...(consoleEnabled ? [consoleTransport] : []),
      ],
      rejectionHandlers: [
        new DailyRotateFile({
          filename: path.join(logDir, "rejections-%DATE%.log"),
          datePattern: "YYYY-MM-DD",
          maxFiles: "30d",
        }),
        ...(consoleEnabled ? [consoleTransport] : []),
      ],
    }
    : {};

  const rawAppLogger = winston.createLogger({
    level,
    defaultMeta: { service: "pulsework-api" },
    format: logFormat,
    transports: appTransports,
    ...extraLoggers,
  });

  const rawSecurityLogger = winston.createLogger({
    level,
    defaultMeta: { service: "pulsework-api" },
    format: logFormat,
    transports: securityTransports,
  });

  const fileTransports = [appTransport, errorTransport, securityTransport];

  return {
    logDir,
    logger: wrapWinstonLogger(rawAppLogger),
    securityLogger: wrapWinstonLogger(rawSecurityLogger),
    configureLogger(nextLevel) {
      const normalized = normalizeLevel(nextLevel);
      rawAppLogger.level = normalized;
      rawSecurityLogger.level = normalized;
    },
    flush() {
      // Trigger rotation stream flush if supported; close() awaits full drain.
      for (const transport of fileTransports) {
        if (typeof transport.logStream?.flush === "function") transport.logStream.flush();
      }
    },
    async close() {
      await Promise.all(
        fileTransports.map((transport) => new Promise((resolve) => {
          const stream = transport.logStream;
          if (!stream || stream.closed || stream.destroyed || stream.writableEnded) {
            return resolve();
          }
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(fallbackTimer);
            resolve();
          };
          const fallbackTimer = setTimeout(finish, 150);
          fallbackTimer.unref?.();
          stream.once("finish", finish);
          stream.once("close", finish);
          if (typeof transport.close === "function") {
            transport.close();
          } else {
            stream.end(finish);
          }
        }))
      );
    },
  };
}

const active = createLoggerInstance({
  registerProcessHandlers: process.env.NODE_TEST_CONTEXT === undefined && process.env.JEST_WORKER_ID === undefined,
});

export const logger = active.logger;
export const securityLogger = active.securityLogger;
export const logDir = active.logDir;
export const configureLogger = active.configureLogger;
export const flushLogger = active.flush;
export const closeLogger = active.close;
