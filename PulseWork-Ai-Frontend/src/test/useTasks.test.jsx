import { act, renderHook, waitFor } from "@testing-library/react";
import { useTasks } from "@/data/useTasks";

const mockOn = jest.fn();
const mockOff = jest.fn();
const handlers = {};

const mockSocket = {
  connected: false,
  on: (event, handler) => {
    handlers[event] = handler;
    mockOn(event, handler);
  },
  off: (event, handler) => {
    if (handlers[event] === handler) delete handlers[event];
    mockOff(event, handler);
  },
};

const mockApiRequest = jest.fn();
let mockConnectionVersion = 0;

jest.mock("@/data/api", () => ({
  apiRequest: (...args) => mockApiRequest(...args),
}));

jest.mock("@/context/useRealtime", () => ({
  useRealtime: () => ({
    socket: mockSocket,
    connectionVersion: mockConnectionVersion,
  }),
}));

beforeEach(() => {
  mockApiRequest.mockReset();
  mockOn.mockClear();
  mockOff.mockClear();
  mockConnectionVersion = 0;
  for (const key of Object.keys(handlers)) delete handlers[key];
});

test("useTasks fetches tasks, subscribes to real-time updates, and rolls back optimistic status on error", async () => {
  const initialTask = { id: "t1", title: "Draft spec", status: "Pending", done: false };
  const updatedTask = { id: "t1", title: "Draft spec", status: "In Progress", done: false };

  mockApiRequest
    .mockResolvedValueOnce({ tasks: [initialTask], pagination: { page: 1, limit: 50, total: 1, totalPages: 1 } })
    .mockResolvedValueOnce({ tasks: [updatedTask], pagination: { page: 1, limit: 50, total: 1, totalPages: 1 } })
    .mockRejectedValueOnce(new Error("Transition rejected"));

  const { result } = renderHook(() => useTasks("mine"));

  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.tasks).toEqual([initialTask]);
  expect(handlers["task:created"]).toBeDefined();
  expect(handlers["task:updated"]).toBeDefined();
  expect(handlers["task:deleted"]).toBeDefined();

  // Trigger a Socket.IO task:updated event -> refetches latest tasks
  await act(async () => {
    handlers["task:updated"]();
  });
  await waitFor(() => expect(result.current.tasks[0].status).toBe("In Progress"));

  // Optimistic update fails -> rolls back to previous task status and surfaces error
  await act(async () => {
    await result.current.updateTaskStatus("t1", "Completed");
  });
  expect(result.current.tasks[0].status).toBe("In Progress");
  expect(result.current.error).toBe("Transition rejected");
});
