import "dotenv/config";
import express from "express";
import mongoose from "mongoose";
import cloudinary, { configureCloudinary } from "./config/cloudinaryConfig.js";
import corsConfig from "./config/corsConfig.js";
import helmetConfig from "./config/helmetConfig.js";
import authRouter from "./routes/authRouter.js";
import taskRouter from "./routes/taskRouter.js";
import employeeRouter from "./routes/employeeRouter.js";
import adminRouter from "./routes/adminRouter.js";
import uploadRouter from "./routes/uploadRouter.js";
import aiRouter from "./routes/aiRouter.js";
import notificationRouter from "./routes/notificationRouter.js";
import teamRouter from "./routes/teamRouter.js";
import projectRouter from "./routes/projectRouter.js";
import commentRouter from "./routes/commentRouter.js";
import { notFound, errorHandler } from "./middleware/errorMiddleware.js";

const app = express();
const configuredTrustProxy = process.env.TRUST_PROXY;
if (configuredTrustProxy) {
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
app.use(express.json({ limit: "10kb" })); // reject huge request bodies

app.get("/api/health", (_req, res) => res.json({ status: "ok", time: new Date().toISOString() }));

app.get("/api/health/dependencies", async (_req, res) => {
  let cloudinaryStatus = "not_configured";
  if (configureCloudinary()) {
    try {
      await cloudinary.api.ping();
      cloudinaryStatus = "connected";
    } catch {
      cloudinaryStatus = "unreachable";
    }
  }
  const mongodbStatus = mongoose.connection.readyState === 1 ? "connected" : "not_connected";
  const ready = mongodbStatus === "connected" && cloudinaryStatus === "connected";
  res.status(ready ? 200 : 503).json({
    status: ready ? "ok" : "error",
    checks: { mongodb: mongodbStatus, cloudinary: cloudinaryStatus },
  });
});

app.use("/api/auth", authRouter);
app.use("/api/tasks", taskRouter);
app.use("/api/employees", employeeRouter);
app.use("/api/admin", adminRouter);
app.use("/api/uploads", uploadRouter);
app.use("/api/ai", aiRouter);
app.use("/api/notifications", notificationRouter);
app.use("/api/teams", teamRouter);
app.use("/api/projects", projectRouter);
app.use("/api/tasks", commentRouter);

app.use(notFound);
app.use(errorHandler);

export default app;
