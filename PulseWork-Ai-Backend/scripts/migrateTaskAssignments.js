import { loadEnv } from "../config/loadEnv.js";
loadEnv();
import mongoose from "mongoose";
import { connectDB, disconnectDB } from "../config/dbConfig.js";

const APPLY = process.argv.includes("--apply");
const ROLLBACK = process.argv.includes("--rollback");
const confirmationIndex = process.argv.indexOf("--confirm-database");
const confirmedDatabase = confirmationIndex >= 0 ? process.argv[confirmationIndex + 1] : "";
const migrationKey = "task-assignment-refs-v1";

const normalize = (value) => String(value || "").trim().toLocaleLowerCase("en");
const isObjectId = (value) => value instanceof mongoose.Types.ObjectId;

function optionsError() {
  console.error(
    "Usage: npm run db:migrate-task-assignments [-- --apply|--rollback --confirm-database <database-name>]"
  );
  process.exitCode = 1;
}

if (APPLY && ROLLBACK) {
  optionsError();
} else {
  try {
    await connectDB();
    const database = mongoose.connection.db;
    const databaseName = database.databaseName;

    if ((APPLY || ROLLBACK) && (!confirmedDatabase || confirmedDatabase !== databaseName)) {
      throw new Error(`Pass --confirm-database ${databaseName} to modify this database`);
    }

    const tasks = database.collection("tasks");
    const employees = database.collection("employees");
    const teams = database.collection("teams");
    const backups = database.collection("taskAssignmentMigrationBackups");

    if (ROLLBACK) {
      const saved = await backups.find({ migrationKey }).toArray();
      for (const backup of saved) {
        const set = {};
        const unset = {};
        for (const field of ["assignedTo", "legacyAssignedTo", "status", "done", "teamId"]) {
          if (backup.original[field]?.present) set[field] = backup.original[field].value;
          else unset[field] = 1;
        }
        await tasks.updateOne({ _id: backup.taskId }, { ...(Object.keys(set).length && { $set: set }), ...(Object.keys(unset).length && { $unset: unset }) });
      }
      await backups.deleteMany({ migrationKey });
      console.log(`Restored ${saved.length} task records in "${databaseName}". Migration-created teams are retained.`);
    } else {
      const [employeeRecords, taskRecords] = await Promise.all([
        employees.find({}, { projection: { _id: 1, name: 1, userId: 1 } }).toArray(),
        tasks.find({}, { projection: { _id: 1, assignedTo: 1, status: 1, done: 1, teamId: 1, createdBy: 1 } }).toArray(),
      ]);
      const employeesByName = new Map();
      const employeesById = new Map(employeeRecords.map((employee) => [String(employee._id), employee]));
      for (const employee of employeeRecords) {
        const key = normalize(employee.name);
        employeesByName.set(key, [...(employeesByName.get(key) || []), employee]);
      }

      const teamByOwner = new Map();
      const issues = [];
      let changed = 0;
      for (const task of taskRecords) {
        const set = {};
        const unset = {};
        let employee = null;
        let legacyName;

        if (isObjectId(task.assignedTo)) {
          employee = employeesById.get(String(task.assignedTo)) || null;
          if (!employee) {
            legacyName = String(task.assignedTo);
            issues.push({ taskId: String(task._id), assignedTo: legacyName, reason: "employee reference not found", matchingEmployeeIds: [] });
          }
        } else if (typeof task.assignedTo === "string" && task.assignedTo.trim()) {
          const value = task.assignedTo.trim();
          employee = /^[a-f\d]{24}$/i.test(value)
            ? employeesById.get(value)
            : null;
          if (!employee) {
            const matches = employeesByName.get(normalize(value)) || [];
            if (matches.length === 1) employee = matches[0];
            else {
              legacyName = value;
              issues.push({
                taskId: String(task._id),
                assignedTo: value,
                reason: matches.length > 1 ? "ambiguous employee name" : "no matching employee",
                matchingEmployeeIds: matches.map(({ _id }) => String(_id)),
              });
            }
          }
        }

        if (employee) {
          set.assignedTo = employee._id;
          unset.legacyAssignedTo = 1;
        } else if (legacyName) {
          set.legacyAssignedTo = legacyName;
          unset.assignedTo = 1;
        }

        if (!task.status) set.status = task.done ? "Completed" : "Pending";

        let teamId = task.teamId;
        const ownerId = mongoose.isValidObjectId(task.createdBy)
          ? new mongoose.Types.ObjectId(task.createdBy)
          : null;
        if (!ownerId) {
          issues.push({ taskId: String(task._id), assignedTo: task.assignedTo ?? null, reason: "creator reference is invalid", matchingEmployeeIds: [] });
        } else if (!teamId) {
          const ownerKey = String(ownerId);
          let team = teamByOwner.get(ownerKey);
          if (!team) {
            team = await teams.findOne({ createdBy: ownerId });
            if (!team && APPLY) {
              const inserted = await teams.insertOne({
                name: "My Team",
                createdBy: ownerId,
                members: [ownerId],
                migrationKey,
                createdAt: new Date(),
                updatedAt: new Date(),
              });
              team = { _id: inserted.insertedId, members: [ownerId] };
            }
            if (!team && !APPLY) team = { _id: new mongoose.Types.ObjectId(), members: [ownerId] };
            teamByOwner.set(ownerKey, team);
          }
          teamId = team._id;
          set.teamId = teamId;
        }
        if (teamId && APPLY) {
          const members = [ownerId, ...(employee?.userId ? [employee.userId] : [])].filter(Boolean);
          await teams.updateOne({ _id: teamId }, { $addToSet: { members: { $each: members } } });
        }

        if (Object.keys(set).length || Object.keys(unset).length) {
          changed += 1;
          if (APPLY) {
            const original = {};
            for (const field of ["assignedTo", "legacyAssignedTo", "status", "done", "teamId"]) {
              original[field] = {
                present: Object.hasOwn(task, field),
                ...(Object.hasOwn(task, field) && { value: task[field] }),
              };
            }
            await backups.updateOne(
              { migrationKey, taskId: task._id },
              { $setOnInsert: { migrationKey, taskId: task._id, original } },
              { upsert: true }
            );
            await tasks.updateOne(
              { _id: task._id },
              { ...(Object.keys(set).length && { $set: set }), ...(Object.keys(unset).length && { $unset: unset }) }
            );
          }
        }
      }

      console.log(`${APPLY ? "Updated" : "Would update"} ${changed} of ${taskRecords.length} tasks in "${databaseName}".`);
      if (issues.length) {
        console.log("Assignments needing manual resolution:");
        for (const issue of issues) console.log(JSON.stringify(issue));
      }
      if (!APPLY) {
        console.log("Dry run only. Review the report, back up the database, then rerun with --apply --confirm-database <database-name>.");
      }
    }
  } catch (error) {
    console.error(`Task assignment migration failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await disconnectDB();
  }
}
