import { useEffect, useRef, useState } from "react";
import { Camera, LogOut, UserRound } from "lucide-react";
import { useNavigate } from "react-router-dom";
import Header from "../components/Header";
import Button from "../components/Button";
import { apiRequest, getCurrentUser, updateCurrentUser, uploadProfilePhoto } from "../api";

const allowedPhotoTypes = new Set(["image/avif", "image/jpeg", "image/png", "image/webp"]);

export default function Profile({ onNavigate }) {
  const navigate = useNavigate();
  const photoInput = useRef(null);
  const [user, setUser] = useState(null);
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    getCurrentUser()
      .then((currentUser) => {
        if (!active) return;
        setUser(currentUser);
        setDisplayName(currentUser.displayName || "");
        setUsername(currentUser.username || "");
      })
      .catch((requestError) => {
        if (!active) return;
        if (requestError.status === 401) {
          navigate("/login", { replace: true });
          return;
        }
        setError(requestError.message || "Your profile could not be loaded.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  async function saveProfile(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    setSaving(true);
    try {
      const updatedUser = await updateCurrentUser({
        displayName: displayName.trim(),
        username: username.trim(),
      });
      setUser(updatedUser);
      setDisplayName(updatedUser.displayName || "");
      setUsername(updatedUser.username || "");
      setNotice("Profile saved.");
    } catch (requestError) {
      setError(requestError.message || "Your profile could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  async function choosePhoto(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    setNotice("");
    if (!allowedPhotoTypes.has(file.type)) {
      setError("Choose a JPEG, PNG, WebP, or AVIF image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("Profile photo must be 5 MB or smaller.");
      return;
    }

    setUploading(true);
    try {
      const updatedUser = await uploadProfilePhoto(file);
      setUser(updatedUser);
      setNotice("Profile photo updated.");
    } catch (requestError) {
      setError(requestError.message || "Your profile photo could not be uploaded.");
    } finally {
      setUploading(false);
    }
  }

  async function signOut() {
    setError("");
    setSigningOut(true);
    try {
      await apiRequest("/api/auth/logout", { method: "POST" });
      onNavigate("Welcome");
    } catch (requestError) {
      setError(requestError.message || "You could not be signed out.");
      setSigningOut(false);
    }
  }

  return (
    <div className="page profile-page">
      <Header title="Your profile" onBack={() => onNavigate("Home")} action={<span className="page-header__spacer" />} />
      {loading ? (
        <p className="profile-status">Loading your profile...</p>
      ) : (
        <>
          <section className="profile-identity">
            <div className="profile-avatar">
              {user?.avatarUrl
                ? <img src={user.avatarUrl} alt={`${user.displayName || "Your"} profile`} />
                : <UserRound size={38} aria-hidden="true" />}
            </div>
            <button
              className="profile-photo-button"
              type="button"
              onClick={() => photoInput.current?.click()}
              disabled={uploading}
            >
              <Camera size={16} />
              {uploading ? "Uploading..." : "Change photo"}
            </button>
            <input
              ref={photoInput}
              className="visually-hidden"
              type="file"
              accept="image/avif,image/jpeg,image/png,image/webp"
              onChange={choosePhoto}
              aria-label="Choose profile photo"
            />
            <p>Make your profile yours</p>
          </section>

          <form className="profile-form" onSubmit={saveProfile}>
            <label>
              Display name
              <input
                autoComplete="name"
                maxLength={80}
                required
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
              />
            </label>
            <label>
              Username
              <span className="profile-field-hint">Optional · 3 to 30 letters, numbers, or underscores</span>
              <input
                autoComplete="username"
                maxLength={30}
                minLength={username ? 3 : undefined}
                pattern="[A-Za-z0-9_]{3,30}"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
              />
            </label>
            <label>
              Email
              <input value={user?.email || ""} readOnly aria-readonly="true" />
              <span className="profile-field-hint">Email address cannot be changed here.</span>
            </label>
            {error && <p className="profile-message profile-message--error" role="alert">{error}</p>}
            {notice && <p className="profile-message" role="status">{notice}</p>}
            <Button type="submit" className="full-width" disabled={saving || uploading}>
              {saving ? "Saving..." : "Save changes"}
            </Button>
          </form>

          <section className="profile-settings">
            <h2>Account</h2>
            <button type="button" className="profile-setting-row" onClick={() => onNavigate("Onboarding")}>
              <span><strong>Music preferences</strong><small>Update the genres and artists you enjoy</small></span>
              <span aria-hidden="true">›</span>
            </button>
            <button type="button" className="profile-signout" onClick={signOut} disabled={signingOut}>
              <LogOut size={17} />
              {signingOut ? "Signing out..." : "Sign out"}
            </button>
          </section>
        </>
      )}
    </div>
  );
}
