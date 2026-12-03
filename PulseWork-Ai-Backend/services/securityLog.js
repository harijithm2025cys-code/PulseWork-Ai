export function logSecurityEvent(type, req, extra = {}) {
  const safeExtra = Object.fromEntries(
    Object.entries(extra).filter(([key, value]) =>
      !["password", "token", "body"].includes(key.toLowerCase()) &&
      ["string", "number", "boolean"].includes(typeof value)
    )
  );
  const event = {
    time: new Date().toISOString(),
    type,
    ip: req.ip || req.socket?.remoteAddress || "unknown",
    method: req.method,
    path: (req.originalUrl || req.path).split("?")[0],
    ...(req.user?.id && { userId: req.user.id }),
    ...safeExtra,
  };
  console.log(JSON.stringify(event));
}
