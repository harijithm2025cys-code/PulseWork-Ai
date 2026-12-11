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
    .regex(/[a-z]/, { error: "Add at least one lowercase letter" })
    .regex(/[0-9]/, { error: "Add at least one number" })
    .regex(/[^A-Za-z0-9]/, { error: "Add at least one special character" })
    .refine((password) => Buffer.byteLength(password, "utf8") <= 72, { error: "Password must be 72 bytes or fewer" }),
});

export const loginSchema = z.object({
  email,
  password: z
    .string({ error: "Enter your password" })
    .min(6, { error: "Password must be at least 6 characters" })
    .refine((password) => Buffer.byteLength(password, "utf8") <= 72, { error: "Password must be 72 bytes or fewer" }),
});

const passwordSchema = z.string()
  .min(8, { error: "Use at least 8 characters" })
  .regex(/[A-Z]/, { error: "Add at least one capital letter" })
  .regex(/[a-z]/, { error: "Add at least one lowercase letter" })
  .regex(/[0-9]/, { error: "Add at least one number" })
  .regex(/[^A-Za-z0-9]/, { error: "Add at least one special character" })
  .refine((password) => Buffer.byteLength(password, "utf8") <= 72, { error: "Password must be 72 bytes or fewer" });

export const emailOnlySchema = z.object({ email });
export const oneTimeTokenSchema = z.object({ token: z.string().min(20).max(200) });
export const resetPasswordSchema = oneTimeTokenSchema.extend({ password: passwordSchema });
export const acceptInvitationSchema = oneTimeTokenSchema.extend({
  name: z.string().trim().min(2).max(80),
  password: passwordSchema,
});
export const invitationAcceptSchema = oneTimeTokenSchema;
export const teamInvitationSchema = z.object({
  email,
  role: z.enum(["manager", "member"]).default("member"),
});

export const taskDescriptionSchema = z.object({
  title: z.string({ error: "Enter a task title" }).trim().min(3, { error: "Title must be at least 3 characters" }).max(120),
  context: z.string().trim().max(1000, { error: "Notes must be 1000 characters or fewer" }).optional(),
});

export const projectPlanRequestSchema = z.object({
  title: z.string({ error: "Enter a project title" }).trim().min(3, { error: "Title must be at least 3 characters" }).max(120),
  description: z.string().trim().max(8000, { error: "Description must be 8000 characters or fewer" }).optional(),
  syllabusText: z.string().trim().max(8000, { error: "Syllabus text must be 8000 characters or fewer" }).optional(),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Use the format YYYY-MM-DD" })
    .refine((value) => {
      const date = new Date(`${value}T00:00:00.000Z`);
      return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
    }, { error: "That is not a real date" })
    .optional(),
});

const planDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
});

export const projectPlanResponseSchema = z.object({
  projectTitle: z.string().trim().min(3).max(120),
  tasks: z.array(z.object({
    title: z.string().trim().min(3).max(120),
    description: z.string().trim().min(10).max(1000),
    priority: z.enum(["Low", "Medium", "High"]),
    dueDate: planDate,
    subtasks: z.array(z.string().trim().min(3).max(200)).max(5),
  })).min(1).max(15),
});

const validDate = z
  .string({ error: "Pick a due date" })
  .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Use the format YYYY-MM-DD" })
  .refine((v) => {
    const date = new Date(`${v}T00:00:00.000Z`);
    return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === v;
  }, { error: "That is not a real date" });

const objectId = z.string().regex(/^[a-f\d]{24}$/i, { error: "Choose a valid record" });
const subtaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  done: z.boolean().default(false),
});

export const taskSchema = z.object({
  title: z.string({ error: "Enter a title" }).trim().min(3, { error: "Title must be at least 3 characters" }).max(120),
  description: z.string({ error: "Enter a description" }).trim().min(10, { error: "Describe the task in at least 10 characters" }).max(1000),
  assignedTo: objectId.nullable().optional(),
  teamId: objectId.optional(),
  projectId: objectId.nullable().optional(),
  subtasks: z.array(subtaskSchema).max(50).optional(),
  priority: z.enum(["Low", "Medium", "High"], { error: "Choose a priority" }).default("Medium"),
  dueDate: validDate,
});

// `done` remains accepted for clients predating status values.
export const taskUpdateSchema = taskSchema
  .partial()
  .omit({ teamId: true, projectId: true })
  .extend({
    priority: z.enum(["Low", "Medium", "High"], { error: "Choose a priority" }).optional(),
    status: z.enum(["Pending", "In Progress", "Review", "Completed"], { error: "Choose a valid status" }).optional(),
    done: z.boolean({ error: "done must be true or false" }).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { error: "Send at least one field to update" });

const taskStatus = z.enum(["Pending", "In Progress", "Review", "Completed"]);
const taskPriority = z.enum(["Low", "Medium", "High"]);
const queryStatuses = z.preprocess(
  (value) => value === undefined
    ? undefined
    : Array.isArray(value)
      ? value
      : String(value).split(","),
  z.array(taskStatus).max(4)
).optional();

export const tasksQuerySchema = z.object({
  scope: z.string().optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  sortBy: z.enum(["createdAt", "updatedAt", "dueDate", "title", "priority", "status"]).default("createdAt"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
  search: z.string().trim().min(1).max(200).optional(),
  status: queryStatuses,
  priority: taskPriority.optional(),
  assignedTo: objectId.optional(),
  teamId: objectId.optional(),
  projectId: objectId.optional(),
});

export const teamCreateSchema = z.object({
  name: z.string().trim().min(2).max(100),
  timeZone: z.string().trim().min(1).max(100).optional(),
  reviewEnabled: z.boolean().optional(),
  members: z.array(z.object({
    userId: objectId,
    role: z.enum(["manager", "member"]).default("member"),
  })).max(200).optional(),
});

export const teamUpdateSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  timeZone: z.string().trim().min(1).max(100).optional(),
  reviewEnabled: z.boolean().optional(),
}).refine((data) => Object.keys(data).length > 0, { error: "Send at least one field to update" });

export const teamMemberSchema = z.object({
  userId: objectId,
  role: z.enum(["manager", "member"]),
});

export const projectCreateSchema = z.object({
  title: z.string().trim().min(3).max(120),
  teamId: objectId,
  targetDate: validDate.optional(),
});

const bulkTaskSchema = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(10).max(1000),
  assignedTo: objectId.nullable().optional(),
  priority: z.enum(["Low", "Medium", "High"]).default("Medium"),
  dueDate: validDate,
  subtasks: z.array(z.union([z.string().trim().min(1).max(200), subtaskSchema])).max(50).default([]),
});

export const projectBulkTasksSchema = z.object({
  tasks: z.array(bulkTaskSchema).min(1).max(50),
});

export const commentSchema = z.object({
  body: z.string().trim().min(1).max(5000),
  mentions: z.array(objectId).max(50).default([]),
});

export const suggestAssigneeSchema = z.object({
  teamId: objectId,
  title: z.string().trim().max(120).optional(),
});

export const documentQaSchema = z.object({
  question: z.string({ error: "Enter a question" }).trim()
    .min(3, { error: "Question must be at least 3 characters" })
    .max(1000, { error: "Question must be 1000 characters or fewer" }),
  attachmentId: objectId.optional(),
  teamId: objectId.optional(),
});

export const employeeSchema = z.object({
  name: z.string({ error: "Enter a name" }).trim().min(2, { error: "Enter a name" }).max(80),
  email,
  role: z.string().trim().max(60).optional(),
  designation: z.string().trim().max(60).optional(),
  department: z.string().trim().max(60).optional(),
  status: z.enum(["active", "inactive", "pending"]).optional(),
  userId: objectId.nullable().optional(),
});

export const employeeUpdateSchema = employeeSchema.partial().refine((d) => Object.keys(d).length > 0, { error: "Send at least one field to update" });

export const userRoleSchema = z.object({
  role: z.enum(["user", "admin"], { error: "Role must be user or admin" }),
});

export const userStatusSchema = z.object({
  isActive: z.boolean({ error: "isActive must be true or false" }),
});
