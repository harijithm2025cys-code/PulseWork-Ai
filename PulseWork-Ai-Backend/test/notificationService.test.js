import { test } from "@jest/globals";
import assert from "node:assert/strict";
import Notification from "../model/Notification.js";
import { createNotification } from "../services/notifications.js";

test("Notification model replaces legacy unique index with eventKey deduplication", () => {
  const indexes = Notification.schema.indexes();
  const legacyUnique = indexes.find(([fields, options]) => (
    options?.unique
    && fields.userId === 1
    && fields.taskId === 1
    && fields.type === 1
    && !fields.eventKey
  ));
  const eventDedupeUnique = indexes.find(([fields, options]) => (
    options?.unique
    && fields.userId === 1
    && fields.taskId === 1
    && fields.type === 1
    && fields.eventKey === 1
  ));

  assert.equal(legacyUnique, undefined);
  assert.ok(eventDedupeUnique);
});

test("notification occurrences dedupe by explicit event key", async () => {
  const originalUpdateOne = Notification.updateOne;
  const calls = [];
  Notification.updateOne = async (...args) => {
    calls.push(args);
    return { acknowledged: true };
  };

  try {
    const data = {
      userId: "64b000000000000000000001",
      taskId: "64b000000000000000000014",
      type: "task_assigned",
      eventKey: "assignment:2:64b000000000000000000001",
      message: "Assigned a task",
    };
    await createNotification(data);
    await createNotification(data);
    await createNotification({
      ...data,
      eventKey: "assignment:3:64b000000000000000000001",
    });
    assert.equal(calls.length, 3);
    assert.deepEqual(calls[0][0], {
      userId: data.userId,
      taskId: data.taskId,
      type: data.type,
      eventKey: data.eventKey,
    });
    assert.deepEqual(calls[0][0], calls[1][0]);
    assert.notEqual(calls[0][0].eventKey, calls[2][0].eventKey);
    assert.equal(calls[0][2].upsert, true);
  } finally {
    Notification.updateOne = originalUpdateOne;
  }
});
