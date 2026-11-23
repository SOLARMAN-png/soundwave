import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Heart,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Speaker,
  Plus,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { getLikedTracks, setTrackLiked } from "../api";
import { usePlayback } from "../components/PlaybackContext";

function formatTime(seconds) {
  const safeSeconds = Number.isFinite(seconds) ? Math.floor(seconds) : 0;
  return `${Math.floor(safeSeconds / 60)}:${String(safeSeconds % 60).padStart(2, "0")}`;
}

export default function Player({
  track,
  queueName,
  queue = [],
  queueIndex = -1,
  playedQueueKeys = [],
  availableTracks = [],
  shuffled,
  repeatMode = "off",
  onRepeatModeChange,
  onShuffleChange,
  canGoPrevious,
  canGoNext,
  onPreviousTrack,
  onNextTrack,
  onPlayQueueTrack,
  onRemoveQueueTrack,
  onMoveQueueTrack,
  onAddQueueTrack,
  onNavigate,
}) {
  const [likedTrackId, setLikedTrackId] = useState(null);
  const [likeBusy, setLikeBusy] = useState(false);
  const [playbackError, setPlaybackError] = useState("");
  const [queueOpen, setQueueOpen] = useState(false);
  const [showAddTracks, setShowAddTracks] = useState(false);
  const {
    playing,
    currentTime,
    duration,
    playbackError: audioError,
    historyError,
    togglePlayback,
    seekTo,
  } = usePlayback();
  const liked = track?._id === likedTrackId;

  useEffect(() => {
    let active = true;
    if (!track?._id) return () => {
      active = false;
    };

    getLikedTracks()
      .then((tracks) => {
        if (active) {
          setPlaybackError("");
          setLikedTrackId(tracks.some((likedTrack) => likedTrack._id === track._id) ? track._id : null);
        }
      })
      .catch((error) => {
        if (active) setPlaybackError(`Could not load liked songs: ${error.message}`);
      });

    return () => {
      active = false;
    };
  }, [track?._id]);

  function handleRepeat() {
    onRepeatModeChange();
  }

  async function toggleLiked() {
    if (!track?._id || likeBusy) {
      setPlaybackError("This song cannot be added to your liked songs.");
      return;
    }

    setLikeBusy(true);
    setPlaybackError("");
    try {
      await setTrackLiked(track._id, !liked);
      setLikedTrackId(liked ? null : track._id);
    } catch (error) {
      setPlaybackError(`Could not update liked songs: ${error.message}`);
    } finally {
      setLikeBusy(false);
    }
  }

  return (
    <div className="page player-page">
      <header className="player-header">
        <button className="icon-button" onClick={() => onNavigate("Home")} aria-label="Close player"><ArrowDown /></button>
        <div><small>NOW PLAYING</small><strong>{queueName || "SoundWave"}</strong></div>
        <button className="icon-button" aria-label="Audio settings"><SlidersHorizontal /></button>
      </header>
      <div className="player-artwork"><img src={track?.image || track?.artworkUrl || ""} alt="" /></div>
      <div className="player-track-heading">
        <div><h1>{track?.title || "Blinding Lights"}</h1><p>{track?.artist || "The Weeknd"}</p></div>
        <button className={`icon-button ${liked ? "is-liked" : ""}`} onClick={toggleLiked} disabled={likeBusy} aria-label={liked ? "Remove from liked songs" : "Add to liked songs"} aria-pressed={liked}><Heart fill={liked ? "currentColor" : "none"} /></button>
      </div>
      <input
        className="progress-slider"
        type="range"
        min="0"
        max={duration}
        step="0.1"
        value={Math.min(currentTime, duration)}
        onChange={(event) => seekTo(Number(event.target.value))}
        aria-label="Track progress"
      />
      <div className="time-labels"><span>{formatTime(currentTime)}</span><span>{formatTime(duration)}</span></div>
      {audioError && <p className="admin-alert" role="alert">{audioError}</p>}
      {playbackError && <p className="admin-alert" role="alert">{playbackError}</p>}
      {historyError && <p className="admin-alert" role="alert">{historyError}</p>}
      <div className="player-controls">
        <button className={`icon-button ${shuffled ? "is-active" : ""}`} onClick={onShuffleChange} aria-label="Shuffle" aria-pressed={shuffled}><Shuffle /></button>
        <button className="icon-button" onClick={onPreviousTrack} disabled={!canGoPrevious} aria-label="Play previous song"><SkipBack /></button>
        <button className="main-play" onClick={togglePlayback} aria-label={playing ? "Pause" : "Play"}>{playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}</button>
        <button className="icon-button" onClick={() => onNextTrack(shuffled)} disabled={!canGoNext} aria-label="Play next song"><SkipForward /></button>
        <button className={`icon-button ${repeatMode !== "off" ? "is-active" : ""}`} onClick={handleRepeat} aria-label={repeatMode === "one" ? "Repeat one" : repeatMode === "all" ? "Repeat queue" : "Repeat"} aria-pressed={repeatMode !== "off"} title={repeatMode === "one" ? "Repeat one (click for repeat queue)" : repeatMode === "all" ? "Repeat queue (click to turn off)" : "Repeat off"}>{repeatMode === "one" ? <Repeat1 /> : <Repeat />}</button>
      </div>
      <div className="player-footer">
        <button className="icon-button" aria-label="Devices"><Speaker /></button>
        <span><Volume2 size={16} /> Devices Available</span>
        <button className="icon-button" aria-label="Queue" aria-expanded={queueOpen} aria-controls="playback-queue" onClick={() => setQueueOpen((open) => !open)}><ListMusic /></button>
      </div>
      {queueOpen && (
        <section className="playback-queue" id="playback-queue" aria-label="Playback queue">
          <div className="playback-queue__header">
            <div><h2>Up next</h2><p>{queueName || "For you"} · {queue.length} songs</p></div>
            <button type="button" className="icon-button" aria-label="Close queue" onClick={() => setQueueOpen(false)}><X size={19} /></button>
          </div>
          <div className="playback-queue__list">
            {queue.map((queuedTrack, index) => {
              const isCurrent = index === queueIndex;
              const queueKey = queuedTrack._id || `${queuedTrack.audioUrl || ""}:${queuedTrack.title || ""}:${queuedTrack.artist || ""}`;
              const isPlayed = !isCurrent && playedQueueKeys.includes(queueKey);
              return (
                <article className={`playback-queue__row ${isCurrent ? "is-current" : ""} ${isPlayed ? "is-played" : ""}`} key={queuedTrack._id || `${queuedTrack.title}-${index}`}>
                  <button type="button" className="playback-queue__track" onClick={() => onPlayQueueTrack(index)} aria-current={isCurrent ? "true" : undefined}>
                    <img src={queuedTrack.image || queuedTrack.artworkUrl || ""} alt="" loading="lazy" />
                    <span><strong>{queuedTrack.title}</strong><small>{queuedTrack.artist || queuedTrack.subtitle}</small></span>
                  </button>
                  {isCurrent ? <span className="playback-queue__now">NOW</span> : (
                    <div className="playback-queue__actions">
                      {!isPlayed && <button type="button" className="icon-button" onClick={() => onMoveQueueTrack(index, -1)} disabled={index === 0 || index - 1 === queueIndex} aria-label={`Move ${queuedTrack.title} up`}><ArrowUp size={15} /></button>}
                      {!isPlayed && <button type="button" className="icon-button" onClick={() => onMoveQueueTrack(index, 1)} disabled={index === queue.length - 1 || index + 1 === queueIndex} aria-label={`Move ${queuedTrack.title} down`}><ArrowDown size={15} /></button>}
                      {!isPlayed && <button type="button" className="icon-button" onClick={() => onRemoveQueueTrack(index)} aria-label={`Remove ${queuedTrack.title} from queue`}><Trash2 size={15} /></button>}
                    </div>
                  )}
                </article>
              );
            })}
            {!queue.length && <p className="playback-queue__empty">Your queue is empty.</p>}
          </div>
          <div className="playback-queue__add">
            <button type="button" className="playback-queue__add-toggle" aria-expanded={showAddTracks} onClick={() => setShowAddTracks((show) => !show)}>
              <Plus size={16} /> Add songs
            </button>
            {showAddTracks && (
              <div className="playback-queue__catalog">
                {availableTracks
                  .filter((candidate) => !queue.some((queuedTrack) => queuedTrack._id === candidate._id))
                  .slice(0, 20)
                  .map((candidate) => (
                    <div className="playback-queue__catalog-row" key={candidate._id}>
                      <img src={candidate.image || ""} alt="" loading="lazy" />
                      <span><strong>{candidate.title}</strong><small>{candidate.artist}</small></span>
                      <button type="button" className="icon-button" onClick={() => onAddQueueTrack(candidate)} aria-label={`Add ${candidate.title} to queue`}><Plus size={17} /></button>
                    </div>
                  ))}
                {!availableTracks.some((candidate) => !queue.some((queuedTrack) => queuedTrack._id === candidate._id)) && (
                  <p className="playback-queue__empty">All available songs are already in your queue.</p>
                )}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
