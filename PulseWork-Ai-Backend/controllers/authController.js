import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import User from "../model/User.js";
import Employee from "../model/employee.js";
import { deleteCloudinaryAsset, uploadToCloudinary } from "../services/cloudinaryStorage.js";
import { logSecurityEvent } from "../services/securityLog.js";
import { revokeAccessToken } from "../services/tokenRevocation.js";
import { JWT_AUDIENCE, JWT_ISSUER } from "../config/jwtConfig.js";
import { disconnectUserSockets } from "../services/realtime.js";
import { withTransaction } from "../services/transactions.js";

const configuredBcryptCost = Number.parseInt(process.env.BCRYPT_COST || "12", 10);
const BCRYPT_COST = Number.isFinite(configuredBcryptCost)
  ? Math.min(31, Math.max(10, configuredBcryptCost))
  : 12;

const createAccessToken = (user) => jwt.sign(
  { sub: String(user.id), role: user.role },
  process.env.JWT_SECRET,
  {
    algorithm: "HS256",
    expiresIn: "15m",
    jwtid: randomUUID(),
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  }
);

// A fake hash so a wrong email takes as long as a wrong password (stops email guessing)
const dummyHash = bcrypt.hashSync("not-a-real-password", BCRYPT_COST);

// POST /api/auth/register
export async function register(req, res) {
  const { name, email, password } = req.body;
  let user;
  try {
    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    await withTransaction(async (session) => {
      user = await User.create({ name, email, password: passwordHash }, { session });
      const employee = await Employee.findOne({ email }).session(session);
      if (employee) {
        if (employee.userId && String(employee.userId) !== String(user._id)) {
          throw Object.assign(new Error("This employee is linked to another account"), { status: 409 });
        }
        employee.userId = user._id;
        await employee.save({ session });
      } else {
        await Employee.create({
          name,
          email,
          role: "Member",
          designation: "Member",
          department: "General",
          status: "inactive",
          onboardingStatus: "pending",
          userId: user._id,
        }, { session });
      }
    });
  } catch (error) {
    if (error.status === 409 || error.code === 11000) {
      return res.status(409).json({
        message: "An account with this email already exists",
        errors: { email: "Email already registered" },
      });
    }
    throw error;
  }
  res.status(201).json({ user, token: createAccessToken(user) });
}

// POST /api/auth/login
export async function login(req, res) {
  const { email, password } = req.body;
  const user = await User.findOne({ email }).select("+password");
  const ok = await bcrypt.compare(password, user ? user.password : dummyHash);
  if (!user || !ok || user.isActive === false) {
    logSecurityEvent("failed_login", req);
    return res.status(401).json({ message: "Invalid email or password" });
  }

  res.json({ user, token: createAccessToken(user) });
}

// POST /api/auth/logout
export async function logout(req, res) {
  await revokeAccessToken({
    ...req.auth,
    userId: req.user.id,
  });
  disconnectUserSockets(req.user.id);
  res.json({ message: "Logged out. Access token revoked." });
}

// GET /api/auth/me  (needs a token)
export async function me(req, res) {
  const user = await User.findById(req.user.id);
  if (!user) {
    logSecurityEvent("unauthorized", req);
    return res.status(401).json({ message: "Account not found" });
  }
  res.json({ user });
}

// PUT /api/auth/profile-photo  (form-data, field name "image")
export async function updateProfilePhoto(req, res) {
  if (!req.file) return res.status(400).json({ message: "Choose an image to upload" });
  const user = await User.findById(req.user.id);
  if (!user) {
    logSecurityEvent("unauthorized", req);
    return res.status(401).json({ message: "Account not found" });
  }

  const uploaded = await uploadToCloudinary(req.file.buffer, { folder: "pulsework/profiles", resourceType: "image" });
  const previous = { publicId: user.avatarPublicId, resourceType: user.avatarResourceType || "image" };
  user.avatarUrl = uploaded.secure_url;
  user.avatarPublicId = uploaded.public_id;
  user.avatarResourceType = uploaded.resource_type;

  try {
    await user.save();
  } catch (error) {
    await deleteCloudinaryAsset(uploaded.public_id, uploaded.resource_type)
      .catch((cleanupError) => console.error("Could not remove unreferenced profile photo:", cleanupError.message));
    throw error;
  }

  if (previous.publicId) {
    await deleteCloudinaryAsset(previous.publicId, previous.resourceType)
      .catch((cleanupError) => console.error("Could not remove replaced profile photo:", cleanupError.message));
  }
  res.json({ user });
}
