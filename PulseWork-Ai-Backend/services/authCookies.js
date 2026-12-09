import { randomBytes, timingSafeEqual } from "node:crypto";

const refreshCookieName = "pulsework_refresh";
const csrfCookieName = "pulsework_csrf";
const refreshCookiePath = "/api/auth/refresh";
const refreshCookieMaxAge = 7 * 24 * 60 * 60 * 1000;

function cookieOptions(path, httpOnly) {
  const isProduction = process.env.NODE_ENV === "production";
  const sameSite = process.env.AUTH_COOKIE_SAME_SITE || (isProduction ? "none" : "lax");
  return {
    httpOnly,
    secure: process.env.AUTH_COOKIE_SECURE === "true"
      || isProduction
      || sameSite === "none",
    sameSite,
    path,
  };
}

export function newCsrfToken() {
  return randomBytes(32).toString("base64url");
}

export function setRefreshCookies(res, refreshToken, csrfToken = newCsrfToken()) {
  res.cookie(refreshCookieName, refreshToken, {
    ...cookieOptions(refreshCookiePath, true),
    maxAge: refreshCookieMaxAge,
  });
  res.cookie(csrfCookieName, csrfToken, cookieOptions("/", false));
  res.setHeader("X-CSRF-Token", csrfToken);
  return csrfToken;
}

export function clearRefreshCookies(res) {
  res.clearCookie(refreshCookieName, cookieOptions(refreshCookiePath, true));
  res.clearCookie(csrfCookieName, cookieOptions("/", false));
}

export function getRefreshCookie(req) {
  const cookies = req.headers.cookie || "";
  const item = cookies.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${refreshCookieName}=`));
  return item ? item.slice(refreshCookieName.length + 1) : null;
}

export function verifyDoubleSubmitCsrf(req) {
  const header = req.get("x-csrf-token");
  const cookies = req.headers.cookie || "";
  const item = cookies.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${csrfCookieName}=`));
  if (!header || !item) return false;
  const cookieToken = item.slice(csrfCookieName.length + 1);
  const left = Buffer.from(header);
  const right = Buffer.from(cookieToken);
  return left.length === right.length && timingSafeEqual(left, right);
}
