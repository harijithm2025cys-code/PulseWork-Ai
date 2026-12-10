import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import User from "../model/User.js";
import Employee from "../model/employee.js";
import Team from "../model/Team.js";
import TeamInvitation from "../model/TeamInvitation.js";
import OneTimeAuthToken from "../model/OneTimeAuthToken.js";
import { deleteCloudinaryAsset, uploadToCloudinary } from "../services/cloudinaryStorage.js";
import { logSecurityEvent } from "../services/securityLog.js";
import { revokeAccessToken } from "../services/tokenRevocation.js";
import { JWT_AUDIENCE, JWT_ISSUER } from "../config/jwtConfig.js";
import { disconnectUserSockets } from "../services/realtime.js";
import { withTransaction } from "../services/transactions.js";
import {
  createRefreshSession,
  revokeRefreshFamily,
  revokeUserRefreshTokens,
  rotateRefreshToken,
} from "../services/refreshTokens.js";
import { clearRefreshCookies, getRefreshCookie, setRefreshCookies } from "../services/authCookies.js";
import { buildAppUrl, isEmailDeliveryConfigured, sendEmail } from "../services/emailDelivery.js";
import { createOneTimeAuthToken, hashOneTimeToken } from "../services/oneTimeAuthTokens.js";
import { logger } from "../config/logger.js";

const configuredBcryptCost = Number.parseInt(process.env.BCRYPT_COST || "12", 10);
const BCRYPT_COST = Number.isFinite(configuredBcryptCost)
  ? Math.min(31, Math.max(10, configuredBcryptCost))
  : 12;

const createAccessToken = (user, familyId) => jwt.sign(
  {
    sub: String(user.id || user._id),
    role: user.role,
    tokenVersion: user.tokenVersion || 0,
    ...(familyId ? { familyId } : {}),
  },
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
  const emailConfigured = isEmailDeliveryConfigured();
  let user;
  let verificationToken;
  try {
    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    await withTransaction(async (session) => {
      [user] = await User.create([{
        name,
        email,
        password: passwordHash,
        emailVerified: !emailConfigured,
      }], { session });
      const employee = await Employee.findOne({ email }).session(session);
      if (employee) {
        if (employee.userId && String(employee.userId) !== String(user._id)) {
          throw Object.assign(new Error("This employee is linked to another account"), { status: 409 });
        }
        employee.userId = user._id;
        await employee.save({ session });
      } else {
        await Employee.create([{
          name,
          email,
          role: "Member",
          designation: "Member",
          department: "General",
          status: "inactive",
          onboardingStatus: "pending",
          userId: user._id,
        }], { session });
      }
      if (emailConfigured) {
        verificationToken = await createOneTimeAuthToken(
          user._id,
          "email_verification",
          24 * 60 * 60 * 1000,
          session
        );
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
  if (emailConfigured) {
    try {
      await sendEmail({
        to: email,
        subject: "Verify your PulseWork account",
        text: `Verify your email address: ${buildAppUrl(`/verify-email?token=${verificationToken}`)}`,
      });
    } catch (error) {
      error.code = "verification_email_delivery_failed";
      error.message = "Your account was created, but the verification email could not be sent. Request a new link from sign in.";
      throw error;
    }
    logger.info({ event: "user_registered", userId: String(user._id || user.id) }, "User registered");
    return res.status(201).json({ user, token: createAccessToken(user) });
  }
  const refresh = await createRefreshSession(user._id || user.id);
  setRefreshCookies(res, refresh.token);
  logger.info({ event: "user_registered", userId: String(user._id || user.id), emailAutoVerified: true }, "User registered");
  res.status(201).json({ user, token: createAccessToken(user, refresh.familyId) });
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

  if (user.emailVerified === false) {
    return res.status(403).json({ code: "email_not_verified", message: "Verify your email before signing in" });
  }
  const refresh = await createRefreshSession(user._id || user.id);
  setRefreshCookies(res, refresh.token);
  logger.info({ event: "login_success", userId: String(user._id || user.id) }, "User logged in");
  res.json({ user, token: createAccessToken(user, refresh.familyId) });
}

// POST /api/auth/logout
export async function logout(req, res) {
  await revokeAccessToken({
    ...req.auth,
    userId: req.user.id,
  });
  await revokeRefreshFamily(req.auth.familyId);
  clearRefreshCookies(res);
  disconnectUserSockets(req.user.id);
  logger.info({ event: "logout", userId: req.user.id }, "User logged out");
  res.json({ message: "Logged out. Access token revoked." });
}

export async function refresh(req, res) {
  const rawToken = getRefreshCookie(req);
  if (!rawToken) {
    clearRefreshCookies(res);
    return res.status(401).json({ message: "Please log in again" });
  }
  const result = await rotateRefreshToken(rawToken);
  if (result.status !== "rotated") {
    if (result.familyId) {
      logSecurityEvent("refresh_token_reuse", req);
      await revokeRefreshFamily(result.familyId);
    }
    clearRefreshCookies(res);
    return res.status(401).json({ message: "Please log in again" });
  }

  setRefreshCookies(res, result.token);
  res.json({ user: result.user, token: createAccessToken(result.user, result.familyId) });
}

export async function forgotPassword(req, res) {
  if (!isEmailDeliveryConfigured()) {
    return res.status(503).json({ message: "Email delivery is not configured" });
  }
  const user = await User.findOne({ email: req.body.email });
  if (user) {
    const token = await createOneTimeAuthToken(user._id, "password_reset", 30 * 60 * 1000);
    await sendEmail({
      to: user.email,
      subject: "Reset your PulseWork password",
      text: `Reset your password: ${buildAppUrl(`/reset-password?token=${token}`)}`,
    });
  }
  res.status(202).json({ message: "If an account exists for that address, password reset instructions have been sent" });
}

export async function resetPassword(req, res) {
  const tokenHash = hashOneTimeToken(req.body.token);
  const passwordHash = await bcrypt.hash(req.body.password, BCRYPT_COST);
  let user;
  await withTransaction(async (session) => {
    user = null;
    const token = await OneTimeAuthToken.findOne({
      tokenHash,
      purpose: "password_reset",
      usedAt: null,
      expiresAt: { $gt: new Date() },
    }).session(session);
    if (!token) return;
    user = await User.findById(token.userId).session(session);
    if (!user) return;
    token.usedAt = new Date();
    await token.save({ session });
    user.password = passwordHash;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save({ session });
    await OneTimeAuthToken.updateMany(
      { userId: user._id, purpose: "password_reset", usedAt: null },
      { $set: { usedAt: new Date() } },
      { session }
    );
    await revokeUserRefreshTokens(user._id, session);
  });
  if (!user) return res.status(400).json({ message: "Password reset link is invalid or expired" });
  res.json({ message: "Password has been reset. Please sign in again." });
}

export async function verifyEmail(req, res) {
  const tokenHash = hashOneTimeToken(req.body.token);
  let verified = false;
  await withTransaction(async (session) => {
    verified = false;
    const token = await OneTimeAuthToken.findOne({
      tokenHash,
      purpose: "email_verification",
      usedAt: null,
      expiresAt: { $gt: new Date() },
    }).session(session);
    if (!token) return;
    const user = await User.findById(token.userId).session(session);
    if (!user) return;
    user.emailVerified = true;
    await user.save({ session });
    token.usedAt = new Date();
    await token.save({ session });
    verified = true;
  });
  if (!verified) return res.status(400).json({ message: "Verification link is invalid or expired" });
  res.json({ message: "Email verified. You can now sign in." });
}

export async function resendVerificationEmail(req, res) {
  if (!isEmailDeliveryConfigured()) {
    return res.status(503).json({ message: "Email delivery is not configured" });
  }
  const user = await User.findOne({ email: req.body.email });
  if (user && user.emailVerified === false) {
    const token = await createOneTimeAuthToken(user._id, "email_verification", 24 * 60 * 60 * 1000);
    await sendEmail({
      to: user.email,
      subject: "Verify your PulseWork account",
      text: `Verify your email address: ${buildAppUrl(`/verify-email?token=${token}`)}`,
    });
  }
  res.status(202).json({ message: "If the account needs verification, instructions have been sent" });
}

export async function acceptInvitation(req, res) {
  const tokenHash = hashOneTimeToken(req.body.token);
  const passwordHash = await bcrypt.hash(req.body.password, BCRYPT_COST);
  let user;
  let failure;
  await withTransaction(async (session) => {
    user = null;
    failure = null;
    const invitation = await TeamInvitation.findOne({
      tokenHash,
      acceptedAt: null,
      expiresAt: { $gt: new Date() },
    }).session(session);
    if (!invitation) return;

    const existing = await User.findOne({ email: invitation.email }).session(session);
    if (existing) {
      failure = "existing_account";
      return;
    }
    [user] = await User.create([{
      name: req.body.name,
      email: invitation.email,
      password: passwordHash,
      emailVerified: true,
    }], { session });
    await linkEmployee(user, session);
    await addInvitationMember(invitation, user, session);
    invitation.acceptedAt = new Date();
    await invitation.save({ session });
  });

  if (failure === "existing_account") {
    return res.status(409).json({ message: "Sign in to your existing account to accept this invitation" });
  }
  if (!user) return res.status(400).json({ message: "Invitation is invalid or expired" });
  const refresh = await createRefreshSession(user._id);
  setRefreshCookies(res, refresh.token);
  res.status(201).json({ user, token: createAccessToken(user, refresh.familyId) });
}

export async function acceptInvitationForUser(req, res) {
  const tokenHash = hashOneTimeToken(req.body.token);
  let invitation;
  await withTransaction(async (session) => {
    invitation = null;
    invitation = await TeamInvitation.findOne({
      tokenHash,
      acceptedAt: null,
      expiresAt: { $gt: new Date() },
    }).session(session);
    if (!invitation) return;
    const user = await User.findById(req.user.id).session(session);
    if (!user || user.email.toLowerCase() !== invitation.email) {
      invitation = null;
      return;
    }
    await addInvitationMember(invitation, user, session);
    invitation.acceptedAt = new Date();
    await invitation.save({ session });
  });
  if (!invitation) return res.status(400).json({ message: "Invitation is invalid, expired, or for another account" });
  res.json({ message: "Invitation accepted" });
}

async function linkEmployee(user, session) {
  const employee = await Employee.findOne({ email: user.email }).session(session);
  if (!employee) {
    await Employee.create([{
      name: user.name,
      email: user.email,
      role: "Member",
      designation: "Member",
      department: "General",
      status: "inactive",
      onboardingStatus: "pending",
      userId: user._id,
    }], { session });
    return;
  }
  if (employee.userId && String(employee.userId) !== String(user._id)) {
    throw Object.assign(new Error("This employee is linked to another account"), { status: 409 });
  }
  employee.userId = user._id;
  await employee.save({ session });
}

async function addInvitationMember(invitation, user, session) {
  const team = await Team.findById(invitation.teamId).session(session);
  if (!team) throw Object.assign(new Error("Invitation team no longer exists"), { status: 404 });
  team.members.addToSet(user._id);
  team.memberRoles ||= [];
  const existingRole = team.memberRoles.find((member) => String(member.userId) === String(user._id));
  if (existingRole) existingRole.role = invitation.role;
  else team.memberRoles.push({ userId: user._id, role: invitation.role });
  await team.save({ session });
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
      .catch((cleanupError) => logger.error({ err: cleanupError, publicId: uploaded.public_id }, "Could not remove unreferenced profile photo"));
    throw error;
  }

  if (previous.publicId) {
    await deleteCloudinaryAsset(previous.publicId, previous.resourceType)
      .catch((cleanupError) => logger.error({ err: cleanupError, publicId: previous.publicId }, "Could not remove replaced profile photo"));
  }
  res.json({ user });
}
