import { useState } from "react";
import { Sparkles } from "lucide-react";
import Header from "../components/Header";
import Button from "../components/Button";
import { generateMoodPlaylist } from "../api";

const prompts = [
  "Focus & Productivity",
  "Workout Energy",
  "Chill & Relax",
  "Road Trip",
  "Party Vibes",
  "Sad / Emotional",
];

export default function AIPlaylistGenerator({ onNavigate }) {
  const [mood, setMood] = useState("");
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (!mood.trim() || submitting) return;

    setError("");
    setSubmitting(true);
    try {
      const playlist = await generateMoodPlaylist(mood.trim());
      onNavigate("Playlist", playlist);
    } catch (requestError) {
      setError(requestError.message || "Could not generate a playlist. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page">
      <Header title="AI Playlist Generator" onBack={() => onNavigate("Home")} />
      <span className="beta-label">BETA</span>
      <div className="ai-intro">
        <span className="ai-intro__icon"><Sparkles size={26} /></span>
        <h1>Find your sound.</h1>
        <p>Describe your mood, activity or vibe, and shape a playlist around it.</p>
      </div>
      <form onSubmit={submit}>
        <label className="field-label" htmlFor="ai-playlist-mood">
          Describe your mood, activity or vibe...
          <textarea
            id="ai-playlist-mood"
            className="text-field text-field--area ai-textarea"
            value={mood}
            onChange={(event) => {
              setMood(event.target.value);
              setSelected("");
              setError("");
            }}
            placeholder="e.g. My top 10 most listened to Afrobeat songs"
            maxLength={1000}
            required
          />
        </label>
        {error && <p className="playlist-error" role="alert">{error}</p>}
        <Button type="submit" className="full-width" disabled={!mood.trim() || submitting}>
          <Sparkles size={17} /> {submitting ? "Finding your sound..." : "Generate Playlist"}
        </Button>
      </form>
      <h2 className="subheading">Popular Prompts</h2>
      <div className="prompt-chips">
        {prompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className={`prompt-chip ${selected === prompt ? "is-selected" : ""}`}
            onClick={() => {
              setSelected(prompt);
              setMood(prompt);
              setError("");
            }}
            disabled={submitting}
          >
            {prompt}
          </button>
        ))}
      </div>
    </div>
  );
}
