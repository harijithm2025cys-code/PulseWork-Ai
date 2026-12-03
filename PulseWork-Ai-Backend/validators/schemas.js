import { z } from "zod";

// These rules match the Zod rules in your React forms.
const email = z.email({ error: "Enter a valid email address" }).trim().toLowerCase();

export const registerSchema = z.object({
  name: z.string({ error: "Enter your full name" }).trim().min(2, { error: "Enter your full name" }).max(80),
  email,
  password: z
    .string({ error: "Enter a password" })
    .min(8, { error: "Use at least 8 characters" })
    .regex(/[A-Z]/, { error: "Add at least one capital letter" })
    .regex(/[0-9]/, { error: "Add at least one number" })
    .refine((password) => Buffer.byteLength(password, "utf8") <= 72, { error: "Password must be 72 bytes or fewer" }),
});

export const loginSchema = z.object({
  email,
  password: z
    .string({ error: "Enter your password" })
    .min(6, { error: "Password must be at least 6 characters" })
    .refine((password) => Buffer.byteLength(password, "utf8") <= 72, { error: "Password must be 72 bytes or fewer" }),
});

const validDate = z
  .string({ error: "Pick a due date" })
  .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Use the format YYYY-MM-DD" })
  .refine((v) => !Number.isNaN(Date.parse(v)), { error: "That is not a real date" });

export const taskSchema = z.object({
  title: z.string({ error: "Enter a title" }).trim().min(3, { error: "Title must be at least 3 characters" }).max(120),
  description: z.string({ error: "Enter a description" }).trim().min(10, { error: "Describe the task in at least 10 characters" }).max(1000),
  assignedTo: z.string({ error: "Choose an employee" }).trim().min(1, { error: "Choose an employee" }).max(80),
  priority: z.enum(["Low", "Medium", "High"], { error: "Choose a priority" }).default("Medium"),
  dueDate: validDate,
});

// For editing: every field optional, plus "done" for the tick button
export const taskUpdateSchema = taskSchema
  .partial()
  .extend({ done: z.boolean({ error: "done must be true or false" }).optional() })
  .refine((d) => Object.keys(d).length > 0, { error: "Send at least one field to update" });

export const employeeSchema = z.object({
  name: z.string({ error: "Enter a name" }).trim().min(2, { error: "Enter a name" }).max(80),
  email,
  role: z.string().trim().max(60).optional(),
  department: z.string().trim().max(60).optional(),
});

export const employeeUpdateSchema = employeeSchema.partial().refine((d) => Object.keys(d).length > 0, { error: "Send at least one field to update" });

export const userRoleSchema = z.object({
  role: z.enum(["user", "admin"], { error: "Role must be user or admin" }),
});
