import mongoose from "mongoose";
import { logger } from "../services/logger.js";

// Database credentials belong in the single validated MONGODB_URI setting.
export async function connectDB(uri = process.env.MONGODB_URI) {
  if (!uri) throw new Error("MONGODB_URI is missing");
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 }); // fail fast if MongoDB is not running
  logger.info({ database: mongoose.connection.name }, "MongoDB connected");
}

export async function disconnectDB() {
  await mongoose.disconnect();
}
