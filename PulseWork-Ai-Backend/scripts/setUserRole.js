import { loadEnv } from "../config/loadEnv.js";
loadEnv();
import { connectDB, disconnectDB } from "../config/dbConfig.js";
import User from "../model/User.js";

const [email, role, ...extra] = process.argv.slice(2);
if (!email || !["user", "admin"].includes(role) || extra.length) {
  console.error("Usage: npm run user:set-role -- <email> <user|admin>");
  process.exit(1);
}

try {
  await connectDB();
  const user = await User.findOne({ email: email.trim().toLowerCase() });
  if (!user) throw new Error("No account found for that email");

  if (user.role === "admin" && role === "user" && await User.countDocuments({ role: "admin" }) <= 1) {
    throw new Error("At least one admin account must remain");
  }

  user.role = role;
  await user.save();
  console.log(`Account role updated to ${role}`);
} catch (error) {
  console.error(`Could not update account role: ${error.message}`);
  process.exitCode = 1;
} finally {
  await disconnectDB();
}
