import mongoose from "mongoose";
import Employee from "../model/employee.js";
import Task from "../model/Task.js";
import User from "../model/User.js";
import { logger } from "../config/logger.js";

async function validateUserLink(userId, email, currentEmployeeId) {
  if (!userId) return null;
  const user = await User.findById(userId).select("email isActive");
  if (!user || user.isActive === false || user.email !== email.toLowerCase()) {
    return { error: "Select an active user account with the same email address" };
  }
  const existing = await Employee.findOne({ userId, ...(currentEmployeeId && { _id: { $ne: currentEmployeeId } }) });
  if (existing) return { error: "That account is already linked to an employee" };
  return { userId: user._id };
}

// GET /api/employees?q=&department=&status=
export async function listEmployees(req, res) {
  const filter = {};
  const search = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const department = typeof req.query.department === "string" ? req.query.department.trim() : "";
  const status = typeof req.query.status === "string" ? req.query.status : "active";
  const searchPattern = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (searchPattern) filter.$or = [
    { name: { $regex: searchPattern, $options: "i" } },
    { email: { $regex: searchPattern, $options: "i" } },
    { designation: { $regex: searchPattern, $options: "i" } },
  ];
  if (department) filter.department = department;
  if (req.user.role === "admin" && status === "all") {
    filter.status = { $in: ["active", "inactive", "pending"] };
  } else if (req.user.role === "admin" && status === "inactive") {
    filter.status = "inactive";
  } else if (req.user.role === "admin" && status === "pending") {
    filter.status = "pending";
  } else {
    filter.status = "active";
  }
  if (req.query.assignable === "true") {
    const activeUserIds = await User.distinct("_id", { isActive: { $ne: false } });
    filter.userId = { $in: activeUserIds };
  }
  const employees = await Employee.find(filter).sort({ name: 1 }).limit(200);
  res.json({ employees });
}

export async function getEmployee(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Employee not found" });
  const employee = await Employee.findById(req.params.id);
  if (!employee) return res.status(404).json({ message: "Employee not found" });
  res.json({ employee });
}

// POST /api/employees
export async function createEmployee(req, res) {
  const { userId, ...fields } = req.body;
  const link = await validateUserLink(userId, fields.email);
  if (link?.error) return res.status(400).json({ message: link.error });
  const employee = await Employee.create({
    ...fields,
    designation: fields.designation || fields.role || "Member",
    ...(link?.userId && { userId: link.userId }),
  });
  logger.info({ event: "employee_created", employeeId: String(employee._id), userId: req.user.id }, "Employee created");
  res.status(201).json({ employee });
}

// PATCH /api/employees/:id
export async function updateEmployee(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Employee not found" });
  const employee = await Employee.findById(req.params.id);
  if (!employee) return res.status(404).json({ message: "Employee not found" });

  const updates = { ...req.body };
  const changesUserLink = Object.hasOwn(updates, "userId");
  const targetUserId = changesUserLink ? updates.userId : employee.userId;
  if (targetUserId && (changesUserLink || Object.hasOwn(updates, "email"))) {
    const link = await validateUserLink(targetUserId, updates.email || employee.email, employee._id);
    if (link?.error) return res.status(400).json({ message: link.error });
    if (changesUserLink) updates.userId = link?.userId || undefined;
  } else if (changesUserLink) {
    updates.userId = undefined;
  }
  if (updates.designation) updates.role = updates.designation;
  if (updates.status === "active") updates.onboardingStatus = "approved";
  Object.assign(employee, updates);
  await employee.save();
  logger.info({ event: "employee_updated", employeeId: String(employee._id), userId: req.user.id }, "Employee updated");
  res.json({ employee });
}

// DELETE /api/employees/:id
export async function deleteEmployee(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Employee not found" });
  const employee = await Employee.findById(req.params.id);
  if (!employee) return res.status(404).json({ message: "Employee not found" });

  const hasTasks = await Task.collection.findOne({
    $or: [{ assignedTo: employee._id }, { assignedTo: employee.name }],
  });
  if (hasTasks) {
    employee.status = "inactive";
    await employee.save();
    logger.info({ event: "employee_deleted", employeeId: String(employee._id), deactivated: true, userId: req.user.id }, "Employee deactivated");
    return res.json({ message: "Employee has task history and was deactivated instead", employee });
  }

  await employee.deleteOne();
  logger.info({ event: "employee_deleted", employeeId: String(employee._id), deactivated: false, userId: req.user.id }, "Employee deleted");
  res.json({ message: "Employee deleted" });
}
