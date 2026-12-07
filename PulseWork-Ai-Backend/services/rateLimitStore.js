import { createClient } from "redis";
import { RedisStore } from "rate-limit-redis";
import { logger } from "./logger.js";

let client;
let connection;

async function getRedisClient() {
  if (!process.env.REDIS_URL) throw new Error("REDIS_URL is required for the shared rate-limit store");
  if (!client) {
    client = createClient({ url: process.env.REDIS_URL });
    client.on("error", (error) => logger.error({ err: error }, "rate-limit Redis error"));
    connection = client.connect();
  }
  await connection;
  return client;
}

export function createRateLimitStore(prefix) {
  if (!process.env.REDIS_URL) return undefined;
  return new RedisStore({
    prefix: `pulsework:${prefix}:`,
    sendCommand: async (...args) => {
      const redis = await getRedisClient();
      return redis.sendCommand(args);
    },
  });
}

export async function closeRateLimitRedis() {
  if (client?.isOpen) await client.quit();
}
