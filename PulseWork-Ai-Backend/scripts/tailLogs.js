import "dotenv/config";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const ALLOWED_STREAMS = new Set(["app", "error", "security"]);
const requested = process.argv[2] || "app";

if (!ALLOWED_STREAMS.has(requested)) {
  console.error(`Unknown log stream "${requested}". Choose one of: app, error, security.`);
  process.exit(1);
}

const logDir = path.resolve(process.cwd(), process.env.LOG_DIR || "logs");
if (!existsSync(logDir)) {
  console.log(`Log directory "${logDir}" does not exist yet.`);
  process.exit(0);
}

const now = new Date();
const pad = (value) => String(value).padStart(2, "0");
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

const candidates = readdirSync(logDir)
  .filter((name) => (
    name.startsWith(`${requested}.${today}.`) || name === `${requested}-${today}.log`
  ) && name.endsWith(".log"))
  .sort();

if (!candidates.length) {
  console.log(`No ${requested} log file found for ${today} in "${logDir}".`);
  process.exit(0);
}

const targetFile = path.join(logDir, candidates[candidates.length - 1]);
const lines = readFileSync(targetFile, "utf8").split(/\r?\n/).filter(Boolean);
for (const line of lines.slice(-50)) {
  console.log(line);
}
