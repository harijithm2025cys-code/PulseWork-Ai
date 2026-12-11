import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import DocumentQA from "@/components/DocumentQA";
import * as docApi from "@/data/documentQaApi";

jest.mock("@/data/documentQaApi", () => ({
  listDocuments: jest.fn(),
  uploadDocument: jest.fn(),
  deleteDocument: jest.fn(),
  downloadDocumentBlob: jest.fn(),
  askDocumentQuestion: jest.fn(),
}));

beforeEach(() => {
  jest.clearAllMocks();
});

test("DocumentQA displays indexed PDFs and renders AI answer for a question", async () => {
  docApi.listDocuments.mockResolvedValueOnce([
    { id: "doc-1", originalName: "handbook.pdf", mimetype: "application/pdf", chunkCount: 3 },
  ]);
  docApi.askDocumentQuestion.mockResolvedValueOnce({
    success: true,
    answer: "Paid time off is 20 days per year.",
    retrievedChunks: 2,
    sources: [{ attachmentId: "doc-1", filename: "handbook.pdf", chunkIndex: 0 }],
  });

  render(<DocumentQA teams={[]} />);

  await waitFor(() => expect(screen.getAllByText("handbook.pdf").length).toBeGreaterThan(0));

  fireEvent.change(screen.getByPlaceholderText("Ask anything about the selected PDF..."), {
    target: { value: "How many PTO days are included?" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Ask Document/i }));

  await waitFor(() => {
    expect(screen.getByText("Paid time off is 20 days per year.")).toBeInTheDocument();
  });
  expect(screen.getByText("2 chunks retrieved")).toBeInTheDocument();
});

test("DocumentQA shows error alert if question request fails", async () => {
  docApi.listDocuments.mockResolvedValueOnce([
    { id: "doc-1", originalName: "handbook.pdf", mimetype: "application/pdf", chunkCount: 1 },
  ]);
  docApi.askDocumentQuestion.mockRejectedValueOnce(new Error("Pinecone vector database is not configured"));

  render(<DocumentQA teams={[]} />);

  await waitFor(() => expect(screen.getAllByText("handbook.pdf").length).toBeGreaterThan(0));
  fireEvent.change(screen.getByPlaceholderText("Ask anything about the selected PDF..."), {
    target: { value: "What is inside?" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Ask Document/i }));

  await waitFor(() => {
    expect(screen.getByRole("alert")).toHaveTextContent("Pinecone vector database is not configured");
  });
});
