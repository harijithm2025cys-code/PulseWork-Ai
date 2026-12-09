import { test, afterAll } from "@jest/globals";
import { closeLogger } from "../config/logger.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import jwt from "jsonwebtoken";
import Employee from "../model/employee.js";
import RevokedToken from "../model/RevokedToken.js";
import Team from "../model/Team.js";
import User from "../model/User.js";
import { JWT_AUDIENCE, JWT_ISSUER } from "../config/jwtConfig.js";
import {
  attachRealtimeServer,
  closeRealtimeServer,
  emitNotificationEvent,
  emitTaskEvent,
} from "../services/realtime.js";

process.env.JWT_SECRET ||= "test_secret_test_secret_test_secret_123";

function signToken(userId, role = "user") {
  return jwt.sign({ sub: userId, role, tokenVersion: 0 }, process.env.JWT_SECRET, {
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    expiresIn: "15m",
    jwtid: randomUUID(),
  });
}

function connectSocket(port, token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`);
    const events = [];
    let settled = false;

    ws.addEventListener("message", ({ data }) => {
      const text = String(data);
      if (text === "2") {
        ws.send("3"); // Engine.IO ping/pong
        return;
      }
      if (text.startsWith("0")) {
        ws.send(token ? `40${JSON.stringify({ token })}` : "40");
        return;
      }
      if (text.startsWith("40")) {
        settled = true;
        resolve({ ws, events });
        return;
      }
      if (text.startsWith("44")) {
        settled = true;
        const payload = JSON.parse(text.slice(2));
        ws.close();
        reject(Object.assign(new Error(payload.message), { data: payload.data }));
        return;
      }
      if (text.startsWith("42")) {
        const [eventName, payload] = JSON.parse(text.slice(2));
        events.push({ eventName, payload });
      }
    });

    ws.addEventListener("error", () => {
      if (!settled) reject(new Error("WebSocket connection failed"));
    });
  });
}

test("Socket.IO authenticates handshakes and never emits task events to users who cannot read the task", async () => {
  const originalRevokedExists = RevokedToken.exists;
  const originalUserFindById = User.findById;
  const originalTeamFind = Team.find;
  const originalTeamFindById = Team.findById;
  const originalUserFind = User.find;
  const originalEmployeeFindById = Employee.findById;

  const ownerId = "64b000000000000000000004";
  const creatorId = "64b000000000000000000001";
  const assigneeId = "64b000000000000000000002";
  const teammateId = "64b000000000000000000003";
  const outsiderId = "64b000000000000000000005";
  const disabledId = "64b000000000000000000006";
  const teamAId = "64b000000000000000000010";
  const teamBId = "64b000000000000000000011";
  const assigneeEmployeeId = "64b000000000000000000020";

  const revokedTokens = new Set();
  const teamA = {
    _id: teamAId,
    id: teamAId,
    createdBy: ownerId,
    members: [ownerId, creatorId, assigneeId, teammateId],
    memberRoles: [
      { userId: ownerId, role: "owner" },
      { userId: creatorId, role: "member" },
      { userId: assigneeId, role: "member" },
      { userId: teammateId, role: "member" },
    ],
  };
  const teamB = {
    _id: teamBId,
    id: teamBId,
    createdBy: outsiderId,
    members: [outsiderId],
    memberRoles: [{ userId: outsiderId, role: "owner" }],
  };

  RevokedToken.exists = async ({ tokenHash }) => (revokedTokens.has(tokenHash) ? { tokenHash } : null);
  User.findById = (id) => ({
    select: async () => ({
      _id: String(id),
      id: String(id),
      role: "user",
      isActive: String(id) !== disabledId,
      emailVerified: true,
      tokenVersion: 0,
    }),
  });
  User.find = () => ({ select: async () => [] });
  Team.find = (filter) => ({
    select: async () => {
      const uid = String(filter.$or?.[0]?.createdBy || "");
      if (uid === outsiderId) return [teamB];
      return [teamA];
    },
  });
  Team.findById = () => ({ select: async () => teamA });
  Employee.findById = () => ({ select: async () => ({ userId: assigneeId, status: "active" }) });

  const server = createServer();
  const io = attachRealtimeServer(server);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  const clients = [];
  try {
    // Missing token, disabled user, and revoked token must fail handshake with 401
    await assert.rejects(() => connectSocket(port, ""), (err) => err.data?.status === 401);
    await assert.rejects(() => connectSocket(port, signToken(disabledId)), (err) => err.data?.status === 401);

    const { hashAccessToken } = await import("../services/tokenRevocation.js");
    const revokedToken = signToken(creatorId);
    revokedTokens.add(hashAccessToken(revokedToken));
    await assert.rejects(() => connectSocket(port, revokedToken), (err) => err.data?.status === 401);

    const creator = await connectSocket(port, signToken(creatorId));
    const assignee = await connectSocket(port, signToken(assigneeId));
    const teammate = await connectSocket(port, signToken(teammateId));
    const outsider = await connectSocket(port, signToken(outsiderId));
    clients.push(creator, assignee, teammate, outsider);

    // Wait briefly for async room joins inside connection handler
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(io.sockets.adapter.rooms.has(`user:${creatorId}`));
    assert.ok(io.sockets.adapter.rooms.has(`team:${teamAId}`));
    assert.ok(io.sockets.adapter.rooms.has(`team:${teamBId}`));

    const task = {
      _id: "64b000000000000000000099",
      id: "64b000000000000000000099",
      title: "Private team task",
      teamId: teamAId,
      createdBy: creatorId,
      assignedTo: assigneeEmployeeId,
    };

    await emitTaskEvent("task:created", task);
    await emitTaskEvent("task:updated", { ...task, status: "In Progress" });
    await emitTaskEvent("task:deleted", task);
    emitNotificationEvent(assigneeId, { id: "notif-1", type: "task_assigned", message: "Assigned" });

    await new Promise((r) => setTimeout(r, 60));

    assert.deepEqual(
      creator.events.map((e) => e.eventName),
      ["task:created", "task:updated", "task:deleted"]
    );
    assert.deepEqual(
      assignee.events.map((e) => e.eventName),
      ["task:created", "task:updated", "task:deleted", "notification:new"]
    );
    assert.deepEqual(teammate.events, [], "non-viewer team member must not receive task events");
    assert.deepEqual(outsider.events, [], "user outside the team must not receive task events");
  } finally {
    for (const client of clients) client.ws.close();
    await closeRealtimeServer();
    await new Promise((resolve) => server.close(resolve));
    RevokedToken.exists = originalRevokedExists;
    User.findById = originalUserFindById;
    Team.find = originalTeamFind;
    Team.findById = originalTeamFindById;
    User.find = originalUserFind;
    Employee.findById = originalEmployeeFindById;
  }
});

afterAll(async () => {
  await closeLogger();
});
