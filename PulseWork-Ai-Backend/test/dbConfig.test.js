// Checks that the database connection in .env works.
// Run:  npm test
import "dotenv/config";
import { test } from "@jest/globals";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { connectDB, disconnectDB } from "../config/dbConfig.js";

const testUri = process.env.MONGODB_TEST_URI;
if (testUri) {
  const databaseName = new URL(testUri).pathname.replace(/^\/+/, "").split("/")[0];
  if (!/_test$/i.test(databaseName)) {
    throw new Error("MONGODB_TEST_URI must target a database whose name ends in _test");
  }
}

const maybeTest = testUri ? test : test.skip;
maybeTest("connects to the isolated test database", async () => {
  const previousUri = process.env.MONGODB_URI;
  process.env.MONGODB_URI = testUri;
  try {
    await connectDB();
    assert.equal(mongoose.connection.readyState, 1); // 1 = connected
  } finally {
    await disconnectDB();
    if (previousUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = previousUri;
  }
});
