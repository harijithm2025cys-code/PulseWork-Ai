import express from "express";
import mongoose from "mongoose";
import { validateEnv } from "./config/env.js";
import corsConfig from "./config/corsConfig.js";
import helmetConfig from "./config/helmetConfig.js";
import requestLogger from "./middleware/requestLogger.js";
import authRouter from "./routes/authRouter.js";
import taskRouter from "./routes/taskRouter.js";
import employeeRouter from "./routes/employeeRouter.js";
import adminRouter from "./routes/adminRouter.js";
import uploadRouter from "./routes/uploadRouter.js";
import fileRouter from "./routes/fileRouter.js";
import documentQaRouter from "./routes/documentQaRouter.js";
import aiRouter from "./routes/aiRouter.js";
import notificationRouter from "./routes/notificationRouter.js";
import teamRouter from "./routes/teamRouter.js";
import projectRouter from "./routes/projectRouter.js";
import commentRouter from "./routes/commentRouter.js";
import { notFound, errorHandler } from "./middleware/errorMiddleware.js";
import { getCloudinaryHealthStatus, refreshCloudinaryHealth } from "./services/dependencyHealth.js";
import { configureLogger } from "./config/logger.js";

const app = express();
const environment = validateEnv();
configureLogger(environment.LOG_LEVEL);
const configuredTrustProxy = environment.TRUST_PROXY;
if (configuredTrustProxy !== "0") {
  app.set(
    "trust proxy",
    configuredTrustProxy === "true"
      ? 1
      : configuredTrustProxy === "false"
        ? false
        : /^\d+$/.test(configuredTrustProxy)
          ? Number(configuredTrustProxy)
          : configuredTrustProxy
  );
}

app.use(helmetConfig);
app.use(corsConfig);
app.use(requestLogger);
app.use(express.json({ limit: "10kb" })); // reject huge request bodies

app.get("/health", (_req, res) => res.status(200).json({ status: "ok", time: new Date().toISOString() }));

app.get("/api/health", (_req, res) => res.json({ status: "ok", time: new Date().toISOString() }));

app.get("/api/health/live", (_req, res) => res.json({ status: "live" }));

const readiness = (_req, res) => {
  refreshCloudinaryHealth();
  const mongoReady = mongoose.connection.readyState === 1;
  const cloudinaryStatus = getCloudinaryHealthStatus();
  res.status(mongoReady ? 200 : 503).json({
    status: !mongoReady ? "not_ready" : cloudinaryStatus === "healthy" ? "ready" : "degraded",
  });
};

app.get("/api/health/ready", readiness);
app.get("/api/health/dependencies", readiness);

app.use("/api/auth", authRouter);
app.use("/api/tasks", taskRouter);
app.use("/api/employees", employeeRouter);
app.use("/api/admin", adminRouter);
app.use("/api/uploads", uploadRouter);
app.use("/api/files", fileRouter);
app.use("/api/document-qa", documentQaRouter);
app.use("/api/ai", aiRouter);
app.use("/api/notifications", notificationRouter);
app.use("/api/teams", teamRouter);
app.use("/api/projects", projectRouter);
app.use("/api/tasks", commentRouter);

app.use(notFound);
app.use(errorHandler);

export default app;
