// Checks that the database connection in .env works.
// Run:  npm test
import "dotenv/config";
import { test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { connectDB, disconnectDB } from "../config/dbConfig.js";

test("connects to MongoDB", { skip: !(process.env.MONGODB_URI || process.env.MONGO_URI) && "MongoDB URI not set in .env" }, async () => {
  await connectDB();
  assert.equal(mongoose.connection.readyState, 1); // 1 = connected
  await disconnectDB();
});
