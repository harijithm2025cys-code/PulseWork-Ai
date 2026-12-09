import { Server } from "socket.io";
import Employee from "../model/employee.js";
import Team from "../model/Team.js";
import User from "../model/User.js";
import { isAllowedOrigin } from "../config/corsConfig.js";
import { authenticateAccessToken, AuthenticationServiceUnavailable } from "./accessTokenAuth.js";
import { logger } from "./logger.js";

let io;

export function attachRealtimeServer(server) {
  io = new Server(server, {
    cors: {
      origin(origin, callback) {
        if (!origin || isAllowedOrigin(origin)) return callback(null, true);
        return callback(new Error("Origin is not allowed"));
      },
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    if (typeof token !== "string" || !token) {
      const error = new Error("Authentication required");
      error.data = { status: 401 };
      return next(error);
    }
    try {
      const identity = await authenticateAccessToken(token, socket.request);
      if (!identity) {
        const error = new Error("Invalid or expired session");
        error.data = { status: 401 };
        return next(error);
      }
      socket.data.user = identity.user;
      socket.data.expiresAt = identity.auth.expiresAt;
      return next();
    } catch (error) {
      const socketError = new Error(
        error instanceof AuthenticationServiceUnavailable
          ? "Authentication service unavailable"
          : "Could not authenticate socket"
      );
      socketError.data = { status: error instanceof AuthenticationServiceUnavailable ? 503 : 500 };
      return next(socketError);
    }
  });

  io.on("connection", async (socket) => {
    const userId = socket.data.user.id;
    socket.join(`user:${userId}`);
    const expiresIn = Math.max(0, socket.data.expiresAt.getTime() - Date.now());
    const expirationTimer = setTimeout(() => socket.disconnect(true), expiresIn);
    expirationTimer.unref?.();
    socket.once("disconnect", () => clearTimeout(expirationTimer));
    try {
      const teams = await Team.find(socket.data.user.role === "admin" ? {} : {
        $or: [
          { createdBy: userId },
          { members: userId },
          { "memberRoles.userId": userId },
        ],
      }).select("_id");
      for (const team of teams) socket.join(`team:${team.id || team._id}`);
    } catch (error) {
      logger.error({ err: error, userId }, "Could not join user team rooms");
      socket.disconnect(true);
    }
  });

  return io;
}

export function closeRealtimeServer() {
  if (!io) return Promise.resolve();
  const instance = io;
  io = undefined;
  return new Promise((resolve) => instance.close(resolve));
}

export function emitToUser(userId, event, payload) {
  if (!io || !userId) return false;
  io.to(`user:${userId}`).emit(event, payload);
  return true;
}

export function emitToUsers(userIds, event, payload) {
  if (!io) return false;
  for (const userId of new Set(userIds.map(String).filter(Boolean))) {
    io.to(`user:${userId}`).emit(event, payload);
  }
  return true;
}

export function disconnectUserSockets(userId) {
  if (!io || !userId) return;
  io.in(`user:${userId}`).disconnectSockets(true);
}

async function getTaskViewers(task) {
  const [team, administrators] = await Promise.all([
    Team.findById(task.teamId).select("createdBy members memberRoles"),
    User.find({ role: "admin", isActive: { $ne: false } }).select("_id"),
  ]);
  const memberIds = new Set([
    String(team?.createdBy || ""),
    ...(team?.members || []).map(String),
    ...(team?.memberRoles || []).map(({ userId }) => String(userId)),
  ]);
  const recipients = new Set();
  if (memberIds.has(String(task.createdBy))) recipients.add(String(task.createdBy));
  if (team?.createdBy) recipients.add(String(team.createdBy));
  for (const admin of administrators) recipients.add(String(admin._id));
  for (const member of team?.memberRoles || []) {
    if (member.role === "owner" || member.role === "manager") recipients.add(String(member.userId));
  }
  const assignedEmployeeId = task.assignedTo?._id || task.assignedTo;
  if (assignedEmployeeId) {
    const employee = await Employee.findById(assignedEmployeeId).select("userId status");
    if (employee?.userId && employee.status !== "inactive" && memberIds.has(String(employee.userId))) {
      recipients.add(String(employee.userId));
    }
  }
  return recipients;
}

export async function emitTaskEvent(event, task) {
  if (!io || !task) return;
  let recipients;
  try {
    recipients = await getTaskViewers(task);
  } catch (error) {
    logger.error({ err: error }, "Could not resolve task event recipients");
    return;
  }
  emitToUsers([...recipients], event, {
    taskId: String(task._id || task.id),
    teamId: String(task.teamId),
    task,
  });
}

export async function emitCommentEvent(comment, task) {
  if (!io || !comment || !task) return;
  let recipients;
  try {
    recipients = await getTaskViewers(task);
  } catch (error) {
    logger.error({ err: error }, "Could not resolve comment event recipients");
    return;
  }
  emitToUsers([...recipients], "comment:created", {
    taskId: String(task._id || task.id),
    teamId: String(task.teamId),
    comment,
  });
}

export function emitNotificationEvent(userId, notification) {
  return emitToUser(userId, "notification:new", notification);
}
