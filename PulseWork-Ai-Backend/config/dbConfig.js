import mongoose from "mongoose";
import { logger } from "../services/logger.js";

// Accepts MONGODB_URI (preferred), DATABASE_URL, or MONGO_URI for compatibility.
export async function connectDB(uri = process.env.MONGODB_URI || process.env.DATABASE_URL || process.env.MONGO_URI) {
  if (!uri) throw new Error("MONGODB_URI is missing");
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
    console.log("MongoDB connected");
    logger.info({ database: mongoose.connection.name }, "MongoDB connected");
  } catch (error) {
    console.error("MongoDB connection error:", error?.message, error?.stack || error);
    logger.error({ err: error }, "MongoDB connection failed");
    throw error;
  }
}

export async function disconnectDB() {
  await mongoose.disconnect();
}
