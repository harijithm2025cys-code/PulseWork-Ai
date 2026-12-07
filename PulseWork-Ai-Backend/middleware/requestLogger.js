import { randomUUID } from "node:crypto";
import pinoHttp from "pino-http";
import { logger } from "../services/logger.js";

const requestIdPattern = /^[A-Za-z0-9._-]{1,128}$/;

export default pinoHttp({
  logger,
  genReqId(req, res) {
    const forwardedId = req.headers["x-request-id"];
    const requestId = typeof forwardedId === "string" && requestIdPattern.test(forwardedId)
      ? forwardedId
      : randomUUID();
    res.setHeader("x-request-id", requestId);
    return requestId;
  },
  customLogLevel(_req, res, error) {
    if (error || res.statusCode >= 500) return "error";
    if (res.statusCode >= 400) return "warn";
    return "info";
  },
  serializers: {
    req(req) {
      return {
        id: req.id,
        method: req.method,
        url: req.url?.split("?")[0],
      };
    },
    res(res) {
      return { statusCode: res.statusCode };
    },
  },
});
