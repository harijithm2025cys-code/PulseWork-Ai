import { useEffect, useState } from "react";
import { apiBlob, apiRequest } from "@/data/api";
import { card, heading } from "@/theme";

function FileUploads() {
  const [files, setFiles] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest("/uploads")
      .then(({ files: savedFiles }) => {
        if (active) setFiles(savedFiles);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      });
    return () => { active = false; };
  }, []);

  const upload = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!selectedFile) {
      setError("Choose a PNG, JPG, WEBP or PDF file first.");
      return;
    }

    setError("");
    setBusy(true);
    try {
      const body = new FormData();
      body.append("file", selectedFile);
      const { file } = await apiRequest("/uploads", { method: "POST", body });
      setFiles((current) => [file, ...current]);
      setSelectedFile(null);
      form.reset();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id) => {
    setError("");
    try {
      await apiRequest(`/uploads/${id}`, { method: "DELETE" });
      setFiles((current) => current.filter((file) => file.id !== id));
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const download = async (file) => {
    setError("");
    try {
      const blob = await apiBlob(`/uploads/${file.id}/download`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.originalName;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  return (
    <section className={`${card} mt-6 p-6`}>
      <h2 className={`mb-4 text-lg font-semibold ${heading}`}>My files</h2>
      <form onSubmit={upload} className="flex flex-wrap items-center gap-3">
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,application/pdf"
          onChange={(event) => setSelectedFile(event.target.files?.[0] || null)}
          className="min-w-0 flex-1 text-sm text-mist/70 file:mr-3 file:rounded-lg file:border-0 file:bg-mist/10 file:px-3 file:py-2 file:text-mist"
        />
        <button type="submit" disabled={busy} className="rounded-xl bg-mist px-4 py-2 text-sm font-semibold text-ink disabled:opacity-60">
          {busy ? "Uploading..." : "Upload"}
        </button>
      </form>
      {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
      {files.length > 0 && (
        <ul className="mt-4 divide-y divide-mist/10">
          {files.map((file) => (
            <li key={file.id} className="flex items-center justify-between gap-3 py-3 text-sm">
              <span className="min-w-0 truncate">{file.originalName}</span>
              <div className="flex shrink-0 gap-3">
                <button type="button" onClick={() => download(file)} className="text-mist/70 hover:text-mist">Download</button>
                <button type="button" onClick={() => remove(file.id)} className="text-red-300 hover:text-red-200">Delete</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default FileUploads;
