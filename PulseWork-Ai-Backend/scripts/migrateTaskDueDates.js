import { loadEnv } from "../config/loadEnv.js";
loadEnv();
import mongoose from "mongoose";
import { connectDB, disconnectDB } from "../config/dbConfig.js";
import { dateAtEndOfDay, dateKeyInTimeZone, DEFAULT_TIME_ZONE, normalizeTimeZone } from "../services/dateTime.js";

const APPLY = process.argv.includes("--apply");
const ROLLBACK = process.argv.includes("--rollback");
const confirmIndex = process.argv.indexOf("--confirm-database");
const confirmedDatabase = confirmIndex >= 0 ? process.argv[confirmIndex + 1] : "";
const migrationKey = "task-due-dates-v1";
const oldNotificationIndex = "userId_1_taskId_1_type_1";
const newNotificationIndex = "notification_event_dedupe";

if (APPLY && ROLLBACK) {
  console.error("Choose either --apply or --rollback.");
  process.exitCode = 1;
} else {
  try {
    await connectDB();
    const database = mongoose.connection.db;
    const databaseName = database.databaseName;
    if ((APPLY || ROLLBACK) && confirmedDatabase !== databaseName) {
      throw new Error(`Pass --confirm-database ${databaseName} to modify this database.`);
    }

    const tasks = database.collection("tasks");
    const teams = database.collection("teams");
    const users = database.collection("users");
    const notifications = database.collection("notifications");
    const backups = database.collection("taskDueDateMigrationBackups");
    const teamRecords = await teams.find({}, { projection: { _id: 1, timeZone: 1 } }).toArray();
    const userRecords = await users.find({}, { projection: { _id: 1, timeZone: 1 } }).toArray();
    const teamZones = new Map(teamRecords.map((team) => [String(team._id), team.timeZone]));
    const userZones = new Map(userRecords.map((user) => [String(user._id), user.timeZone]));

    if (ROLLBACK) {
      const taskBackups = await backups.find({ migrationKey, kind: "task" }).toArray();
      const notificationBackups = await backups.find({ migrationKey, kind: "notification" }).toArray();
      const duplicates = await notifications.aggregate([
        { $group: { _id: { userId: "$userId", taskId: "$taskId", type: "$type" }, count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } },
        { $limit: 1 },
      ]).toArray();
      if (duplicates.length) {
        throw new Error("Cannot restore the legacy notification index while repeated notification events exist.");
      }

      await notifications.dropIndex(newNotificationIndex).catch((error) => {
        if (error.codeName !== "IndexNotFound") throw error;
      });
      for (const backup of taskBackups) {
        const update = backup.hadDueTimezone
          ? { $set: { dueDate: backup.dueDate, dueTimezone: backup.dueTimezone } }
          : { $set: { dueDate: backup.dueDate }, $unset: { dueTimezone: 1 } };
        await tasks.updateOne(
          { _id: backup.documentId },
          update
        );
      }
      for (const backup of notificationBackups) {
        if (backup.hadEventKey) {
          await notifications.updateOne({ _id: backup.documentId }, { $set: { eventKey: backup.eventKey } });
        } else {
          await notifications.updateOne({ _id: backup.documentId }, { $unset: { eventKey: 1 } });
        }
      }
      await notifications.createIndex(
        { userId: 1, taskId: 1, type: 1 },
        { unique: true, name: oldNotificationIndex }
      );
      await backups.deleteMany({ migrationKey });
      console.log(`Restored ${taskBackups.length} task dates and ${notificationBackups.length} notification keys in "${databaseName}".`);
    } else {
      const taskRecords = await tasks.find(
        {},
        { projection: { _id: 1, createdBy: 1, teamId: 1, dueDate: 1, dueTimezone: 1 } }
      ).toArray();
      const notificationRecords = await notifications.find(
        { eventKey: { $exists: false } },
        { projection: { _id: 1, userId: 1, taskId: 1, type: 1 } }
      ).toArray();
      let converted = 0;
      const invalid = [];
      const taskPlans = [];
      for (const task of taskRecords) {
        const zone = normalizeTimeZone(
          task.dueTimezone ||
          teamZones.get(String(task.teamId)) ||
          userZones.get(String(task.createdBy)) ||
          DEFAULT_TIME_ZONE
        );
        const oldDate = task.dueDate;
        const dateString = typeof oldDate === "string"
          ? oldDate.slice(0, 10)
          : oldDate instanceof Date && Number.isFinite(oldDate.getTime())
            ? dateKeyInTimeZone(oldDate, zone)
            : "";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
          invalid.push(String(task._id));
          continue;
        }
        const dueDate = dateAtEndOfDay(dateString, zone);
        const requiresUpdate = !(oldDate instanceof Date) || !task.dueTimezone;
        if (requiresUpdate) converted += 1;
        taskPlans.push({ task, dateString, dueDate, zone, requiresUpdate });
      }

      console.log(`Would convert ${converted} of ${taskRecords.length} task due dates in "${databaseName}".`);
      console.log(`Would assign event keys to ${notificationRecords.length} existing notifications.`);
      if (invalid.length) console.log(`Tasks with invalid due dates: ${invalid.slice(0, 20).join(", ")}`);
      if (!APPLY) {
        console.log("Dry run only. Back up the database, then rerun with --apply --confirm-database <database-name>.");
      } else {
        if (invalid.length) throw new Error("Resolve invalid task dates before applying the migration.");
        const existingIndexes = await notifications.indexes();
        if (existingIndexes.some(({ name }) => name === newNotificationIndex)) {
          throw new Error("The new notification index already exists; migration appears partially applied.");
        }
        for (const { task, dueDate, zone, requiresUpdate } of taskPlans) {
          if (!requiresUpdate) continue;
          await backups.updateOne(
            { migrationKey, kind: "task", documentId: task._id },
            {
              $setOnInsert: {
                migrationKey,
                kind: "task",
                documentId: task._id,
                dueDate: task.dueDate,
                hadDueTimezone: Object.hasOwn(task, "dueTimezone"),
                dueTimezone: task.dueTimezone,
              },
            },
            { upsert: true }
          );
          await tasks.updateOne(
            { _id: task._id },
            { $set: { dueDate, dueTimezone: zone } }
          );
        }
        for (const notification of notificationRecords) {
          await backups.updateOne(
            { migrationKey, kind: "notification", documentId: notification._id },
            {
              $setOnInsert: {
                migrationKey,
                kind: "notification",
                documentId: notification._id,
                hadEventKey: Object.hasOwn(notification, "eventKey"),
                eventKey: notification.eventKey,
              },
            },
            { upsert: true }
          );
          await notifications.updateOne(
            { _id: notification._id, eventKey: { $exists: false } },
            { $set: { eventKey: `legacy:${notification._id}` } }
          );
        }
        if (existingIndexes.some(({ name }) => name === oldNotificationIndex)) {
          await notifications.dropIndex(oldNotificationIndex);
        }
        await notifications.createIndex(
          { userId: 1, taskId: 1, type: 1, eventKey: 1 },
          { unique: true, name: newNotificationIndex }
        );
        console.log(`Converted ${converted} task due dates and migrated ${notificationRecords.length} notifications.`);
      }
    }
  } catch (error) {
    console.error(`Task due-date migration failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await disconnectDB();
  }
}
