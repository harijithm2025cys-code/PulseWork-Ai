import { useEffect, useState } from "react";
import { FileText, Loader2, MessageSquare, Sparkles, Trash2 } from "lucide-react";
import {
  askDocumentQuestion,
  deleteDocument,
  downloadDocumentBlob,
  listDocuments,
  uploadDocument,
} from "@/data/documentQaApi";
import { btn, card, fieldClass, heading } from "@/theme";

function DocumentQA({ teams = [] }) {
  const [teamId, setTeamId] = useState("");
  const [files, setFiles] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [selectedDocId, setSelectedDocId] = useState("");
  const [question, setQuestion] = useState("");
  const [answerState, setAnswerState] = useState(null);
  const [uploadStatus, setUploadStatus] = useState("");
  const [loadedScope, setLoadedScope] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const loadingList = loadedScope !== teamId;

  useEffect(() => {
    let active = true;
    listDocuments({ teamId: teamId || undefined })
      .then((results) => {
        if (!active) return;
        const pdfs = results.filter((doc) => doc.mimetype === "application/pdf" || doc.chunkCount > 0);
        setFiles(pdfs);
        setSelectedDocId((current) => (pdfs.some((doc) => doc.id === current) ? current : (pdfs[0]?.id || "")));
        setError("");
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoadedScope(teamId);
      });
    return () => { active = false; };
  }, [teamId]);

  const handleUpload = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!selectedFile) {
      setError("Choose a PDF file to index first.");
      return;
    }

    setError("");
    setUploadStatus("");
    setUploading(true);
    try {
      const result = await uploadDocument({ file: selectedFile, teamId: teamId || undefined });
      if (result.file) {
        setFiles((current) => [result.file, ...current]);
        setSelectedDocId(result.file.id);
      }
      setUploadStatus(
        `Indexed ${result.indexing?.totalChunks ?? 0} chunks (${result.indexing?.vectorDimension ?? 2048} dims).`
      );
      setSelectedFile(null);
      form.reset();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (id) => {
    setError("");
    try {
      await deleteDocument(id);
      setFiles((current) => {
        const next = current.filter((doc) => doc.id !== id);
        if (selectedDocId === id) setSelectedDocId(next[0]?.id || "");
        return next;
      });
      if (answerState?.sources?.some((source) => source.attachmentId === id)) {
        setAnswerState(null);
      }
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const handleDownload = async (doc) => {
    setError("");
    try {
      const blob = await downloadDocumentBlob(doc.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = doc.originalName;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const handleAsk = async (event) => {
    event.preventDefault();
    const trimmed = question.trim();
    if (trimmed.length < 3) {
      setError("Enter a question with at least 3 characters.");
      return;
    }
    setError("");
    setAsking(true);
    setAnswerState(null);
    try {
      const result = await askDocumentQuestion({
        question: trimmed,
        attachmentId: selectedDocId || undefined,
        teamId: teamId || undefined,
      });
      setAnswerState(result);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setAsking(false);
    }
  };

  return (
    <section className={`${card} mt-6 p-6`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className={`flex items-center gap-2 text-lg font-semibold ${heading}`}>
            <Sparkles size={18} />
            Document Q&amp;A (RAG)
          </h2>
          <p className="text-xs text-mist/50">
            Upload PDFs for Pinecone vector indexing and ask grounded questions scoped to your tenant.
          </p>
        </div>
        {teams.length > 0 && (
          <label className="text-xs text-mist/60">
            Workspace tenant
            <select
              value={teamId}
              onChange={(event) => setTeamId(event.target.value)}
              className="ml-2 rounded-lg border border-mist/15 bg-ink/80 px-2.5 py-1.5 text-xs text-mist"
            >
              <option value="">Personal workspace</option>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>{team.name}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      <form onSubmit={handleUpload} className="flex flex-wrap items-center gap-3">
        <input
          type="file"
          aria-label="Upload PDF for Q&A"
          accept="application/pdf"
          onChange={(event) => setSelectedFile(event.target.files?.[0] || null)}
          className="min-w-0 flex-1 text-sm text-mist/70 file:mr-3 file:rounded-lg file:border-0 file:bg-mist/10 file:px-3 file:py-2 file:text-mist"
        />
        <button
          type="submit"
          disabled={uploading}
          className="inline-flex items-center gap-2 rounded-xl bg-mist px-4 py-2 text-sm font-semibold text-ink disabled:opacity-60"
        >
          {uploading && <Loader2 size={15} className="animate-spin" />}
          {uploading ? "Indexing PDF..." : "Upload & Index PDF"}
        </button>
      </form>

      {uploadStatus && (
        <p role="status" className="mt-3 text-xs text-emerald-300">{uploadStatus}</p>
      )}
      {error && (
        <p role="alert" className="mt-3 rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>
      )}

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-semibold text-mist/80">Indexed PDFs</h3>
          {loadingList ? (
            <p className="text-sm text-mist/50">Loading indexed documents...</p>
          ) : files.length === 0 ? (
            <p className="text-sm text-mist/50">No PDFs indexed in this workspace yet.</p>
          ) : (
            <ul className="divide-y divide-mist/10 rounded-xl border border-mist/10">
              {files.map((doc) => (
                <li key={doc.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm">
                  <button
                    type="button"
                    onClick={() => setSelectedDocId(doc.id)}
                    className={`flex min-w-0 flex-1 items-center gap-2 text-left ${selectedDocId === doc.id ? "font-semibold text-mist" : "text-mist/70"}`}
                  >
                    <FileText size={15} className="shrink-0" />
                    <span className="truncate">{doc.originalName}</span>
                    {doc.chunkCount > 0 && (
                      <span className="shrink-0 rounded bg-mist/10 px-1.5 py-0.5 text-[11px] text-mist/60">
                        {doc.chunkCount} chunks
                      </span>
                    )}
                  </button>
                  <div className="flex shrink-0 items-center gap-2 text-xs">
                    <button type="button" onClick={() => handleDownload(doc)} className="text-mist/60 hover:text-mist">
                      Download
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${doc.originalName}`}
                      onClick={() => handleDelete(doc.id)}
                      className="text-red-300 hover:text-red-200"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <form onSubmit={handleAsk} className="space-y-3">
          <label className="block text-sm font-semibold text-mist/80">
            Ask a question
            <select
              aria-label="Target document"
              value={selectedDocId}
              onChange={(event) => setSelectedDocId(event.target.value)}
              className={`${fieldClass} mt-1.5`}
            >
              <option value="">All documents in workspace</option>
              {files.map((doc) => (
                <option key={doc.id} value={doc.id}>{doc.originalName}</option>
              ))}
            </select>
          </label>
          <textarea
            rows={3}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask anything about the selected PDF..."
            className={fieldClass}
          />
          <button
            type="submit"
            disabled={asking || files.length === 0}
            className={`${btn.base} ${btn.primary} inline-flex w-full items-center justify-center gap-2 disabled:opacity-50`}
          >
            {asking ? <Loader2 size={16} className="animate-spin" /> : <MessageSquare size={16} />}
            {asking ? "Searching & Answering..." : "Ask Document"}
          </button>

          {answerState && (
            <div className="rounded-xl border border-mist/15 bg-mist/5 p-4 text-sm">
              <div className="mb-2 flex items-center justify-between text-xs text-mist/50">
                <span>AI Answer</span>
                <span>{answerState.retrievedChunks} chunks retrieved</span>
              </div>
              <p className="whitespace-pre-wrap leading-relaxed text-mist/90">{answerState.answer}</p>
            </div>
          )}
        </form>
      </div>
    </section>
  );
}

export default DocumentQA;
