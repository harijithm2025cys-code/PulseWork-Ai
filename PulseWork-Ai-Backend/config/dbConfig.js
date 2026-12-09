import mongoose from "mongoose";
import { logger } from "../services/logger.js";

// Accepts DATABASE_URL (preferred for cloud hosts), MONGODB_URI, or MONGO_URI.
export async function connectDB(uri = process.env.DATABASE_URL || process.env.MONGODB_URI || process.env.MONGO_URI) {
  if (!uri) throw new Error("DATABASE_URL or MONGODB_URI is missing");
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 }); // fail fast if MongoDB is not running
  logger.info({ database: mongoose.connection.name }, "MongoDB connected");
}

export async function disconnectDB() {
  await mongoose.disconnect();
}
