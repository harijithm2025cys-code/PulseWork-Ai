import { apiRequest, getSession, saveSession } from "@/data/api";

beforeEach(() => {
  localStorage.clear();
  document.cookie = "pulsework_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
});

test("apiRequest silently refreshes once on 401 and retries the original request", async () => {
  saveSession({ user: { id: "u1", name: "Maya" }, token: "expired-token" });
  document.cookie = "pulsework_csrf=csrf-token-123; path=/";

  globalThis.fetch = jest.fn()
    .mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ message: "Invalid or expired session" }),
    })
    .mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        user: { id: "u1", name: "Maya" },
        token: "fresh-access-token",
      }),
    })
    .mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ tasks: [{ id: "t1" }] }),
    });

  const result = await apiRequest("/tasks?scope=mine");

  expect(result.tasks).toEqual([{ id: "t1" }]);
  expect(globalThis.fetch).toHaveBeenCalledTimes(3);
  expect(globalThis.fetch.mock.calls[1][0]).toMatch(/\/auth\/refresh$/);
  expect(globalThis.fetch.mock.calls[1][1].headers["X-CSRF-Token"]).toBe("csrf-token-123");
  expect(getSession().token).toBe("fresh-access-token");
});

test("apiRequest clears session and dispatches session-expired when refresh fails", async () => {
  saveSession({ user: { id: "u1", name: "Maya" }, token: "expired-token" });
  document.cookie = "pulsework_csrf=csrf-token-123; path=/";

  const onExpired = jest.fn();
  window.addEventListener("pulsework:session-expired", onExpired);

  globalThis.fetch = jest.fn()
    .mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ message: "Invalid or expired session" }),
    })
    .mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ message: "Please log in again" }),
    });

  await expect(apiRequest("/tasks?scope=mine")).rejects.toThrow("Invalid or expired session");
  expect(getSession()).toBeNull();
  expect(onExpired).toHaveBeenCalledTimes(1);

  window.removeEventListener("pulsework:session-expired", onExpired);
});

test("apiRequest refreshes cross-origin using session csrfToken when document.cookie has none", async () => {
  saveSession({ user: { id: "u1", name: "Maya" }, token: "expired-token", csrfToken: "cross-origin-csrf" });

  globalThis.fetch = jest.fn()
    .mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ message: "Invalid or expired session" }),
    })
    .mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ "X-CSRF-Token": "next-cross-origin-csrf" }),
      json: async () => ({
        user: { id: "u1", name: "Maya" },
        token: "fresh-access-token",
      }),
    })
    .mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ tasks: [{ id: "t2" }] }),
    });

  const result = await apiRequest("/tasks?scope=mine");

  expect(result.tasks).toEqual([{ id: "t2" }]);
  expect(globalThis.fetch.mock.calls[1][1].headers["X-CSRF-Token"]).toBe("cross-origin-csrf");
  expect(getSession().csrfToken).toBe("next-cross-origin-csrf");
});
