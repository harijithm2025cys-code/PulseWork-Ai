// Shows which database you are connected to and how many records each collection has.
// Run:  npm run db:check      (read only, changes nothing)
import { loadEnv } from "../config/loadEnv.js";
loadEnv();
import mongoose from "mongoose";
import { connectDB, disconnectDB } from "../config/dbConfig.js";

try {
  await connectDB();
  const db = mongoose.connection.db;
  const names = (await db.listCollections().toArray()).map((c) => c.name).sort();

  console.log(`\nDatabase: ${db.databaseName}`);
  if (names.length === 0) console.log("No collections yet. They are created when you first save something.");
  for (const name of names) console.log(`  ${name.padEnd(12)} ${await db.collection(name).countDocuments()} records`);
  console.log();
} catch (err) {
  console.error("\nCould not connect:", err.message);
  console.error("Is MongoDB running? In WSL try:  sudo service mongod start\n");
  process.exitCode = 1;
} finally {
  await disconnectDB();
}
