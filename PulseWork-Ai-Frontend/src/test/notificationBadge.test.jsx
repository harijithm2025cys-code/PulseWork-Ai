import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { RealtimeProvider } from "@/context/RealtimeContext";
import DashboardLayout from "@/components/DashboardLayout";

const socketHandlers = {};
const mockSocket = {
  connected: true,
  auth: {},
  on: (event, fn) => { socketHandlers[event] = fn; },
  connect: jest.fn(),
  disconnect: jest.fn(),
};

jest.mock("socket.io-client", () => ({
  io: () => mockSocket,
}));

jest.mock("@/components/ProfilePhoto", () => function MockProfilePhoto() {
  return <div>Avatar</div>;
});

beforeEach(() => {
  localStorage.clear();
  for (const key of Object.keys(socketHandlers)) delete socketHandlers[key];
  localStorage.setItem("pulsework-session", JSON.stringify({
    user: { id: "u1", name: "Ajay", role: "user" },
    token: "access-token-123",
  }));
  globalThis.fetch = jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({
      notifications: [
        { id: "n1", type: "task_assigned", message: "Initial task", readAt: null },
      ],
    }),
  });
});

test("RealtimeProvider updates header unread badge and shows toast on new assignment", async () => {
  render(
    <MemoryRouter>
      <RealtimeProvider>
        <DashboardLayout title="Dashboard">
          <p>Body</p>
        </DashboardLayout>
      </RealtimeProvider>
    </MemoryRouter>
  );

  await waitFor(() => {
    expect(screen.getByLabelText("1 unread notifications")).toBeInTheDocument();
  });

  act(() => {
    socketHandlers["notification:new"]({
      id: "n2",
      type: "task_assigned",
      message: 'You were assigned "Review PR".',
      readAt: null,
    });
  });

  expect(screen.getByLabelText("2 unread notifications")).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent('You were assigned "Review PR".');
});
