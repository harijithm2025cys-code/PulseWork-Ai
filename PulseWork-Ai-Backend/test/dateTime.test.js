import { test } from "@jest/globals";
import assert from "node:assert/strict";
import {
  dateAtEndOfDay,
  dateKeyInTimeZone,
  DEFAULT_TIME_ZONE,
  normalizeTimeZone,
} from "../services/dateTime.js";
import Task from "../model/Task.js";

test("due dates are stored at the end of the selected local day", () => {
  assert.equal(
    dateAtEndOfDay("2025-01-15", "Asia/Kolkata").toISOString(),
    "2025-01-15T18:29:59.999Z"
  );
  assert.equal(
    dateAtEndOfDay("2025-01-15", "America/New_York").toISOString(),
    "2025-01-16T04:59:59.999Z"
  );
});

test("due date conversion handles daylight-saving offsets", () => {
  assert.equal(
    dateAtEndOfDay("2025-03-09", "America/New_York").toISOString(),
    "2025-03-10T03:59:59.999Z"
  );
});

test("local date serialization and timezone fallback are stable", () => {
  const dueAt = dateAtEndOfDay("2025-11-02", "America/New_York");
  assert.equal(dateKeyInTimeZone(dueAt, "America/New_York"), "2025-11-02");
  assert.equal(normalizeTimeZone("not/a-zone"), DEFAULT_TIME_ZONE);
});

test("invalid calendar dates are rejected", () => {
  assert.throws(() => dateAtEndOfDay("2025-02-29", "Asia/Kolkata"), /real calendar date/);
});

test("task JSON keeps the date-only API shape without exposing timezone metadata", () => {
  const task = new Task({
    title: "Review project plan",
    description: "Review the proposed project schedule.",
    teamId: "64b000000000000000000008",
    createdBy: "64b000000000000000000001",
    dueDate: dateAtEndOfDay("2025-01-15", "Asia/Kolkata"),
    dueTimezone: "Asia/Kolkata",
  }).toJSON();
  assert.equal(task.dueDate, "2025-01-15");
  assert.equal(Object.hasOwn(task, "dueTimezone"), false);
});
