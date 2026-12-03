const ALL_PERMISSIONS = [
  "task:read",
  "task:write",
  "task:delete",
  "employee:read",
  "employee:write",
  "user:manage",
  "upload:write",
  "ai:use",
];

export const ROLE_PERMISSIONS = Object.freeze({
  admin: Object.freeze(ALL_PERMISSIONS),
  user: Object.freeze([
    "task:read",
    "task:write",
    "task:delete",
    "employee:read",
    "upload:write",
    "ai:use",
  ]),
});
