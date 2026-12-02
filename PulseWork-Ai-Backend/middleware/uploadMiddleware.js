import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";

const uploadDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "uploads");

const allowed = ["image/png", "image/jpeg", "image/webp", "application/pdf"];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (_req, file, cb) => {
    if (allowed.includes(file.mimetype)) return cb(null, true);
    cb(Object.assign(new Error("Only PNG, JPG, WEBP or PDF files are allowed"), { status: 400 }));
  },
});

export { uploadDir };
export default upload.single("file"); // the form field must be named "file"
