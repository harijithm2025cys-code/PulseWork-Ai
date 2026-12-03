const cookieSettings = {
  secure: process.env.NODE_ENV === "production",
  sameSite: process.env.COOKIE_SAMESITE || "strict",
  path: "/",
  maxAge: 15 * 60 * 1000,
};

export const authCookieOptions = Object.freeze({ ...cookieSettings, httpOnly: true });
export const csrfCookieOptions = Object.freeze({ ...cookieSettings, httpOnly: false });
