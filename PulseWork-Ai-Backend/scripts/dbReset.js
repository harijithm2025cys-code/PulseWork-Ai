// Deletes ONLY the database named in DATABASE_URL, MONGODB_URI, or MONGO_URI. Other databases are not touched.
// Run:  npm run db:reset -- --yes
import { loadEnv } from "../config/loadEnv.js";
loadEnv();
import mongoose from "mongoose";
import { connectDB, disconnectDB } from "../config/dbConfig.js";

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to reset a production database.");
  process.exit(1);
}

try {
  await connectDB();
  const name = mongoose.connection.db.databaseName;

  if (!process.argv.includes("--yes")) {
    console.log(`\nThis would delete the whole "${name}" database.`);
    console.log("Run again with --yes to confirm:  npm run db:reset -- --yes\n");
  } else {
    await mongoose.connection.db.dropDatabase();
    console.log(`\nDatabase "${name}" deleted. Files in /uploads were not removed, delete them by hand if you want.\n`);
  }
} catch (err) {
  console.error("\nCould not connect:", err.message, "\n");
  process.exitCode = 1;
} finally {
  await disconnectDB();
}
