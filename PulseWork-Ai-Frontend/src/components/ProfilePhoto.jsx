import { useRef, useState } from "react";
import { Camera } from "lucide-react";
import { apiRequest, getSession, saveSession } from "@/data/api";

const imageTypes = ["image/png", "image/jpeg", "image/webp"];
const maxImageSize = 5 * 1024 * 1024;

function ProfilePhoto() {
  const [user, setUser] = useState(() => getSession()?.user || {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef(null);

  const uploadPhoto = async (event) => {
    const input = event.currentTarget;
    const image = input.files?.[0];
    input.value = "";
    if (!image) return;

    setError("");
    if (!imageTypes.includes(image.type)) {
      setError("Choose a PNG, JPG or WEBP image.");
      return;
    }
    if (image.size > maxImageSize) {
      setError("Profile photos must be 5 MB or smaller.");
      return;
    }

    setBusy(true);
    try {
      const body = new FormData();
      body.append("image", image);
      const { user: updatedUser } = await apiRequest("/auth/profile-photo", { method: "PUT", body });
      const session = getSession();
      if (session) saveSession({ ...session, user: updatedUser });
      setUser(updatedUser);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        aria-label="Change profile photo"
        title="Change profile photo"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        className="relative flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-mist text-sm font-bold text-ink ring-2 ring-mist/20 disabled:opacity-60"
      >
        {user.avatarUrl
          ? <img src={user.avatarUrl} alt="Profile" className="h-full w-full object-cover" />
          : <span>{user.name?.[0]?.toUpperCase() || "U"}</span>}
        <span className="absolute inset-0 flex items-center justify-center bg-black/50 text-white opacity-0 transition hover:opacity-100">
          {busy ? "..." : <Camera size={15} />}
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={uploadPhoto}
        className="sr-only"
        aria-label="Choose a profile photo"
      />
      {error && <p role="alert" className="absolute right-0 top-full z-20 mt-2 w-56 rounded-lg bg-red-950 p-2 text-xs text-red-200">{error}</p>}
    </div>
  );
}

export default ProfilePhoto;
