import AIDailyUsage from "../model/AIDailyUsage.js";
import AIUsageLog from "../model/AIUsageLog.js";
import { logger } from "../services/logger.js";

const configuredLimit = Number.parseInt(process.env.AI_DAILY_QUOTA || "50", 10);
const DAILY_LIMIT = Number.isInteger(configuredLimit) && configuredLimit > 0 ? configuredLimit : 50;

async function reserveDailyUsage(userId, day) {
  try {
    return await AIDailyUsage.findOneAndUpdate(
      { userId, day },
      { $inc: { count: 1 } },
      { returnDocument: "after", upsert: true, setDefaultsOnInsert: true }
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    return AIDailyUsage.findOneAndUpdate(
      { userId, day },
      { $inc: { count: 1 } },
      { returnDocument: "after" }
    );
  }
}

export default function aiUsageQuota(operation) {
  return async (req, res, next) => {
    const day = new Date().toISOString().slice(0, 10);
    const usage = await reserveDailyUsage(req.user.id, day);
    if (usage.count > DAILY_LIMIT) {
      await AIDailyUsage.updateOne({ _id: usage._id }, { $inc: { count: -1 } });
      await AIUsageLog.create({
        userId: req.user.id,
        operation,
        statusCode: 429,
      });
      return res.status(429).json({ message: "Daily AI usage limit reached. Try again tomorrow." });
    }

    res.once("finish", () => {
      AIUsageLog.create({
        userId: req.user.id,
        operation,
        statusCode: res.statusCode,
      }).catch((error) => logger.error({ err: error, userId: req.user.id, operation }, "Could not save AI usage log"));
    });
    next();
  };
}
