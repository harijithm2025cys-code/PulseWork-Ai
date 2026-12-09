import cloudinary, { configureCloudinary } from "../config/cloudinaryConfig.js";
import { logger } from "./logger.js";

const CLOUDINARY_CACHE_MS = 30_000;
let cloudinaryCheckedAt = 0;
let cloudinaryStatus = "unknown";

function updateCloudinaryStatus(status) {
  if (cloudinaryStatus === status) return;
  cloudinaryStatus = status;
  if (status === "degraded") logger.warn({ dependency: "cloudinary" }, "Optional dependency degraded");
  else logger.info({ dependency: "cloudinary" }, "Optional dependency recovered");
}

export function refreshCloudinaryHealth(now = Date.now()) {
  if (now - cloudinaryCheckedAt < CLOUDINARY_CACHE_MS) return;
  cloudinaryCheckedAt = now;
  if (!configureCloudinary()) {
    updateCloudinaryStatus("degraded");
    return;
  }
  cloudinary.api.ping()
    .then(() => updateCloudinaryStatus("healthy"))
    .catch((error) => {
      logger.warn({ err: error }, "Cloudinary health ping failed");
      updateCloudinaryStatus("degraded");
    });
}

export function getCloudinaryHealthStatus() {
  return cloudinaryStatus;
}
