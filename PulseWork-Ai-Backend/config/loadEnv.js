import path from "node:path";
import dotenv from "dotenv";

export function loadEnv(baseDir = process.cwd()) {
  if (process.env.NODE_ENV === "test") return;
  dotenv.config({ path: path.join(baseDir, ".env"), quiet: true });
  const mode = process.env.NODE_ENV || "development";
  dotenv.config({ path: path.join(baseDir, `.env.${mode}`), quiet: true });
}
