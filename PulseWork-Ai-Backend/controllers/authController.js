import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "../model/User.js";
import { deleteCloudinaryAsset, uploadToCloudinary } from "../services/cloudinaryStorage.js";

const sign = (user) =>
  jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || "7d",
  });

// A fake hash so a wrong email takes as long as a wrong password (stops email guessing)
const dummyHash = bcrypt.hashSync("not-a-real-password", 12);

// POST /api/auth/register
export async function register(req, res) {
  const { name, email, password } = req.body;
  if (await User.exists({ email })) return res.status(409).json({ message: "An account with this email already exists", errors: { email: "Email already registered" } });

  const user = await User.create({ name, email, password: await bcrypt.hash(password, 12) });
  res.status(201).json({ token: sign(user), user });
}

// POST /api/auth/login
export async function login(req, res) {
  const { email, password } = req.body;
  const user = await User.findOne({ email }).select("+password");
  const ok = await bcrypt.compare(password, user ? user.password : dummyHash);
  if (!user || !ok) return res.status(401).json({ message: "Invalid email or password" });

  res.json({ token: sign(user), user });
}

// GET /api/auth/me  (needs a token)
export async function me(req, res) {
  const user = await User.findById(req.user.id);
  if (!user) return res.status(401).json({ message: "Account not found" });
  res.json({ user });
}

// PUT /api/auth/profile-photo  (form-data, field name "image")
export async function updateProfilePhoto(req, res) {
  if (!req.file) return res.status(400).json({ message: "Choose an image to upload" });
  const user = await User.findById(req.user.id);
  if (!user) return res.status(401).json({ message: "Account not found" });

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
