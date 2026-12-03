import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";

const uploadDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "uploads");

const allowed = ["image/png", "image/jpeg", "image/webp", "application/pdf"];
const allowedImages = ["image/png", "image/jpeg", "image/webp"];

const fileParser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (_req, file, cb) => {
    if (allowed.includes(file.mimetype)) return cb(null, true);
    cb(Object.assign(new Error("Only PNG, JPG, WEBP or PDF files are allowed"), { status: 400 }));
  },
});

const imageParser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (allowedImages.includes(file.mimetype)) return cb(null, true);
    cb(Object.assign(new Error("Only PNG, JPG or WEBP images are allowed"), { status: 400 }));
  },
});

const pdfParser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, fieldSize: 20 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === "application/pdf") return cb(null, true);
    cb(Object.assign(new Error("Only PDF syllabi are allowed"), { status: 400 }));
  },
});

function validSignature(file) {
  const buffer = file.buffer;
  if (!buffer) return false;
  if (file.mimetype === "image/png") {
    return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (file.mimetype === "image/jpeg") {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (file.mimetype === "image/webp") {
    return buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP";
  }
  if (file.mimetype === "application/pdf") {
    return buffer.length >= 5 && buffer.toString("ascii", 0, 5) === "%PDF-";
  }
  return false;
}

function verifySignature(parser) {
  return (req, res, next) => parser(req, res, (error) => {
    if (error) return next(error);
    const files = req.file ? [req.file] : Object.values(req.files || {}).flat();
    if (files.some((file) => !validSignature(file))) {
      return next(Object.assign(new Error("File contents do not match an allowed file type"), { status: 400 }));
    }
    next();
  });
}

const upload = { single: (field) => verifySignature(fileParser.single(field)) };
const imageUpload = { single: (field) => verifySignature(imageParser.single(field)) };
const pdfUpload = { single: (field) => verifySignature(pdfParser.single(field)) };

export { uploadDir };
export { imageUpload };
export { pdfUpload };
export default upload.single("file");
