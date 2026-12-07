const defaultApiUrl = `${window.location.protocol}//${window.location.hostname}:5000/api`;
const API_URL = (import.meta.env.VITE_API_URL || defaultApiUrl).replace(/\/$/, "");
const SESSION_KEY = "pulsework-session";

export const getApiUrl = (path) => `${API_URL}${path}`;
export const getSocketUrl = () => API_URL.replace(/\/api$/, "");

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
  localStorage.setItem(SESSION_KEY, JSON.stringify({ user: session.user, token: session.token }));
  window.dispatchEvent(new Event("pulsework:session-changed"));
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
  window.dispatchEvent(new Event("pulsework:session-changed"));
}

export async function apiRequest(path, { auth = true, ...options } = {}) {
  const headers = new Headers(options.headers);
  const session = auth ? getSession() : null;
  if (session?.token) headers.set("Authorization", `Bearer ${session.token}`);
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response;
  try {
    response = await fetch(`${API_URL}${path}`, { ...options, headers, credentials: "omit" });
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

export async function apiBlob(path) {
  const headers = new Headers();
  const session = getSession();
  if (session?.token) headers.set("Authorization", `Bearer ${session.token}`);

  let response;
  try {
    response = await fetch(getApiUrl(path), { headers, credentials: "omit" });
  } catch {
    throw new Error("Cannot reach the PulseWork API. Check that the backend is running.");
  }

  if (!response.ok) {
    if (response.status === 401) {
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
