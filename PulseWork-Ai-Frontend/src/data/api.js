import { API_BASE_URL, getApiUrl, getSocketUrl } from "@/config/api";

const API_URL = API_BASE_URL;
const SESSION_KEY = "pulsework-session";
let refreshPromise;

export { getApiUrl, getSocketUrl };

export function getSession() {
  const saved = localStorage.getItem(SESSION_KEY);
  if (!saved) return null;

  try {
    const session = JSON.parse(saved);
    if (!session?.user || typeof session.token !== "string") {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
    return session;
  } catch {
    localStorage.removeItem(SESSION_KEY);
    return null;
  }
}

export function saveSession(session) {
  localStorage.setItem(SESSION_KEY, JSON.stringify({
    user: session.user,
    token: session.token,
    ...(session.csrfToken ? { csrfToken: session.csrfToken } : {}),
  }));
  window.dispatchEvent(new Event("pulsework:session-changed"));
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
  window.dispatchEvent(new Event("pulsework:session-changed"));
}

function getCsrfToken() {
  const sessionCsrf = getSession()?.csrfToken;
  if (sessionCsrf) return sessionCsrf;
  const cookie = document.cookie.split(";").map((part) => part.trim())
    .find((part) => part.startsWith("pulsework_csrf="));
  return cookie?.slice("pulsework_csrf=".length) || null;
}

async function requestRefresh() {
  const csrfToken = getCsrfToken();
  if (!csrfToken) return null;
  let response;
  try {
    response = await fetch(`${API_URL}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: { "X-CSRF-Token": csrfToken },
    });
  } catch {
    throw new Error("Cannot reach the PulseWork API. Check your connection and try again.");
  }
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error(`Session refresh failed (${response.status})`);
  let session;
  try {
    session = await response.json();
  } catch {
    throw new Error("The session refresh response was invalid. Try again.");
  }
  if (!session?.user || typeof session.token !== "string") {
    throw new Error("The session refresh response was invalid. Try again.");
  }
  const refreshedCsrf = response.headers?.get?.("x-csrf-token");
  if (refreshedCsrf) session.csrfToken = refreshedCsrf;
  saveSession(session);
  return session.token;
}

export function refreshSession() {
  if (!refreshPromise) {
    refreshPromise = requestRefresh().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

async function fetchWithToken(path, options, headers, token, credentials) {
  const requestHeaders = new Headers(headers);
  if (token) requestHeaders.set("Authorization", `Bearer ${token}`);
  try {
    return await fetch(`${API_URL}${path}`, { ...options, headers: requestHeaders, credentials });
  } catch {
    throw new Error("Cannot reach the PulseWork API. Check that the backend is running.");
  }
}

export async function apiRequest(path, { auth = true, ...options } = {}) {
  const headers = new Headers(options.headers);
  const session = auth ? getSession() : null;
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const credentials = path.startsWith("/auth/") ? "include" : "omit";
  let response = await fetchWithToken(path, options, headers, session?.token, credentials);
  if (response.status === 401 && session?.token) {
    const currentToken = getSession()?.token;
    const token = currentToken !== session.token ? currentToken : await refreshSession();
    if (token) response = await fetchWithToken(path, options, headers, token, credentials);
    else {
      clearSession();
      window.dispatchEvent(new Event("pulsework:session-expired"));
    }
  }

  let body;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const csrfToken = response.headers?.get?.("x-csrf-token");
  if (csrfToken && body && typeof body === "object") body.csrfToken = csrfToken;

  if (!response.ok) {
    if (response.status === 401 && auth && getSession()) {
      clearSession();
      window.dispatchEvent(new Event("pulsework:session-expired"));
    }
    const fieldErrors = body?.errors ? Object.values(body.errors).join(" ") : "";
    const error = new Error(fieldErrors || body?.message || `API request failed (${response.status})`);
    error.code = body?.code;
    throw error;
  }

  return body;
}

export async function apiBlob(path) {
  const headers = new Headers();
  const session = getSession();

  let response = await fetchWithToken(path, {}, headers, session?.token, "omit");
  if (response.status === 401 && session?.token) {
    const currentToken = getSession()?.token;
    const token = currentToken !== session.token ? currentToken : await refreshSession();
    if (token) response = await fetchWithToken(path, {}, headers, token, "omit");
    else {
      clearSession();
      window.dispatchEvent(new Event("pulsework:session-expired"));
    }
  }

  if (!response.ok) {
    if (response.status === 401 && getSession()) {
      clearSession();
      window.dispatchEvent(new Event("pulsework:session-expired"));
    }
    let body;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    throw new Error(body?.message || `API request failed (${response.status})`);
  }

  return response.blob();
}
