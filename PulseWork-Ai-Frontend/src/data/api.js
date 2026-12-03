const defaultApiUrl = `${window.location.protocol}//${window.location.hostname}:5000/api`;
const API_URL = (import.meta.env.VITE_API_URL || defaultApiUrl).replace(/\/$/, "");
const SESSION_KEY = "pulsework-session";

export const getApiUrl = (path) => `${API_URL}${path}`;

export function getSession() {
  const saved = localStorage.getItem(SESSION_KEY);
  if (!saved) return null;

  try {
    const session = JSON.parse(saved);
    if (!session?.user) return null;
    if (session.token) {
      const cleanSession = { user: session.user };
      localStorage.setItem(SESSION_KEY, JSON.stringify(cleanSession));
      return cleanSession;
    }
    return session;
  } catch {
    localStorage.removeItem(SESSION_KEY);
    return null;
  }
}

export function saveSession(session) {
  localStorage.setItem(SESSION_KEY, JSON.stringify({ user: session.user }));
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
}

export async function apiRequest(path, { auth = true, ...options } = {}) {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const method = (options.method || "GET").toUpperCase();
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    const csrfCookie = document.cookie.split("; ").find((cookie) => cookie.startsWith("csrfToken="));
    if (csrfCookie) headers.set("x-csrf-token", csrfCookie.slice("csrfToken=".length));
  }

  let response;
  try {
    response = await fetch(`${API_URL}${path}`, { ...options, headers, credentials: "include" });
  } catch {
    throw new Error("Cannot reach the PulseWork API. Check that the backend is running.");
  }

  let body;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    if (response.status === 401 && auth) {
      clearSession();
      window.dispatchEvent(new Event("pulsework:session-expired"));
    }
    const fieldErrors = body?.errors ? Object.values(body.errors).join(" ") : "";
    throw new Error(fieldErrors || body?.message || `API request failed (${response.status})`);
  }

  return body;
}
