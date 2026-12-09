function resolveApiBaseUrl() {
  const configured = import.meta.env.VITE_API_URL?.trim();
  if (configured) {
    const trimmed = configured.replace(/\/+$/, "");
    try {
      const parsed = new URL(trimmed);
      return parsed.pathname === "/" ? `${trimmed}/api` : trimmed;
    } catch {
      return trimmed;
    }
  }
  const protocol = typeof window !== "undefined" ? window.location.protocol : "http:";
  const hostname = typeof window !== "undefined" ? window.location.hostname : "localhost";
  return `${protocol}//${hostname}:5000/api`;
}

export const API_BASE_URL = resolveApiBaseUrl();
export const getApiUrl = (path) => `${API_BASE_URL}${path}`;
export const getSocketUrl = () => API_BASE_URL.replace(/\/api$/, "");
