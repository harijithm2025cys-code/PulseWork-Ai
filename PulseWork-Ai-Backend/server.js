import { createServer } from "node:http";
import app from "./app.js";
import { connectDB } from "./config/dbConfig.js";
import { attachRealtimeServer } from "./services/realtime.js";
import { startNotificationJobs } from "./jobs/notificationJobs.js";

const PORT = process.env.PORT || 5000;

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error("JWT_SECRET in .env must be at least 32 characters long.");
  process.exit(1);
}

try {
  await connectDB();
  const server = createServer(app);
  attachRealtimeServer(server);
  startNotificationJobs();
  server.listen(PORT, () => console.log(`PulseWork API running on http://localhost:${PORT}`));
} catch (err) {
  console.error("Could not start:", err.message);
  process.exit(1);
}
