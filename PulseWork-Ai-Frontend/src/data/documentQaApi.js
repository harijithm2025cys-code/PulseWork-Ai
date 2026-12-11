import axios from "axios";
import { API_BASE_URL } from "@/config/api";
import { clearSession, getSession, refreshSession } from "@/data/api";

const client = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
});

client.interceptors.request.use((config) => {
  const token = getSession()?.token;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

client.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    const status = error.response?.status;
    if (status === 401 && original && !original._retried && !String(original.url || "").includes("/auth/refresh")) {
      const currentSession = getSession();
      if (currentSession?.token) {
        original._retried = true;
        const freshToken = await refreshSession();
        if (freshToken) {
          original.headers.Authorization = `Bearer ${freshToken}`;
          return client(original);
        }
        clearSession();
        window.dispatchEvent(new Event("pulsework:session-expired"));
      }
    }
    return Promise.reject(error);
  }
);

function formatAxiosError(error, fallback) {
  const data = error?.response?.data;
  const fieldErrors = data?.errors ? Object.values(data.errors).join(" ") : "";
  return new Error(fieldErrors || data?.message || error?.message || fallback);
}

export async function listDocuments({ teamId } = {}) {
  try {
    const params = teamId ? { teamId } : undefined;
    const { data } = await client.get("/files", { params });
    return data.files || [];
  } catch (error) {
    throw formatAxiosError(error, "Could not load documents.");
  }
}

export async function uploadDocument({ file, teamId }) {
  try {
    const body = new FormData();
    body.append("file", file);
    if (teamId) body.append("teamId", teamId);
    const { data } = await client.post("/files/upload", body);
    return data;
  } catch (error) {
    throw formatAxiosError(error, "Could not upload and index PDF.");
  }
}

export async function deleteDocument(id) {
  try {
    const { data } = await client.delete(`/files/${id}`);
    return data;
  } catch (error) {
    throw formatAxiosError(error, "Could not delete document.");
  }
}

export async function downloadDocumentBlob(id) {
  try {
    const { data } = await client.get(`/files/${id}/download`, { responseType: "blob" });
    return data;
  } catch (error) {
    throw formatAxiosError(error, "Could not download document.");
  }
}

export async function askDocumentQuestion({ question, attachmentId, teamId }) {
  try {
    const payload = {
      question,
      ...(attachmentId ? { attachmentId } : {}),
      ...(teamId ? { teamId } : {}),
    };
    const { data } = await client.post("/document-qa/ask", payload);
    return data;
  } catch (error) {
    throw formatAxiosError(error, "Could not get an answer for this document.");
  }
}
