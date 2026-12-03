import cloudinary, { configureCloudinary } from "../config/cloudinaryConfig.js";

function ensureConfigured() {
  if (!configureCloudinary()) {
    throw Object.assign(new Error("Cloudinary is not configured"), { status: 503 });
  }
}

export function uploadToCloudinary(buffer, { folder, resourceType = "image" }) {
  ensureConfigured();
  return new Promise((resolve, reject) => {
    cloudinary.uploader.upload_stream(
      { folder, resource_type: resourceType },
      (error, result) => {
        if (error) return reject(error);
        if (!result) return reject(new Error("Cloudinary returned no upload result"));
        resolve(result);
      }
    ).end(buffer);
  });
}

export function deleteCloudinaryAsset(publicId, resourceType = "image") {
  ensureConfigured();
  return cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
}

export async function fetchCloudinaryAsset(assetUrl) {
  let url;
  try {
    url = new URL(assetUrl);
  } catch {
    throw Object.assign(new Error("Stored asset URL is invalid"), { status: 502 });
  }
  if (url.protocol !== "https:" || !url.hostname.endsWith(".cloudinary.com")) {
    throw Object.assign(new Error("Stored asset host is not allowed"), { status: 502 });
  }
  try {
    return await fetch(url, { signal: AbortSignal.timeout(15_000) });
  } catch (error) {
    throw Object.assign(new Error("Stored asset is temporarily unavailable", { cause: error }), { status: 502 });
  }
}
