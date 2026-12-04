import { useEffect, useState } from "react";
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import AppLayout from "./components/AppLayout";
import Welcome from "./pages/Welcome";
import Home from "./pages/Home";
import AlbumPage from "./pages/AlbumPage";
import Albums from "./pages/Albums";
import Search from "./pages/Search";
import Playlist from "./pages/Playlist";
import Artist from "./pages/Artist";
import Player from "./pages/Player";
import Library from "./pages/Library";
import CreatePlaylist from "./pages/CreatePlaylist";
import AIPlaylistGenerator from "./pages/AIPlaylistGenerator";
import AdminDashboard from "./pages/AdminDashboard";
import AuthPage from "./pages/AuthPage";
import Onboarding from "./pages/Onboarding";
import VerifyEmail from "./pages/VerifyEmail";
import Analytics from "./pages/Analytics";
import Profile from "./pages/Profile";
import { getPublishedTracks, recordPlayback, updatePlaybackMetrics } from "./api";

const track = { title: "Blinding Lights", artist: "The Weeknd", image: "https://images.unsplash.com/photo-1516280440614-37939bbacd81?auto=format&fit=crop&w=900&q=85" };
const pagePaths = {
  Welcome: "/welcome",
  Login: "/login",
  Signup: "/signup",
  Home: "/home",
  Profile: "/profile",
  Onboarding: "/onboarding",
  Search: "/search",
  Artist: "/artist",
  Player: "/player",
  Library: "/library",
  Albums: "/albums",
  Analytics: "/analytics",
  CreatePlaylist: "/create-playlist",
  AIPlaylistGenerator: "/ai-playlist-generator",
};
const pagesByPath = Object.fromEntries(Object.entries(pagePaths).map(([page, path]) => [path, page]));

export default function App() {
  const [currentTrack, setCurrentTrack] = useState(track);
  const [availableTracks, setAvailableTracks] = useState([]);
  const [playbackHistory, setPlaybackHistory] = useState([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [activeQueue, setActiveQueue] = useState(null);
  const [hasActiveTrack, setHasActiveTrack] = useState(false);
  const [playRequest, setPlayRequest] = useState(0);
  const [shuffled, setShuffled] = useState(false);
  const [repeatMode, setRepeatMode] = useState("off");
  const location = useLocation();
  const routerNavigate = useNavigate();
  const activePage = location.pathname.startsWith("/playlists/")
    ? "Playlist"
    : location.pathname.startsWith("/albums/")
      ? "Album"
      : pagesByPath[location.pathname] || "Home";
  const item = location.state?.item ?? null;

  useEffect(() => {
    let active = true;
    getPublishedTracks({ limit: 50 })
      .then((tracks) => {
        if (active) setAvailableTracks(tracks);
      })
      .catch((error) => {
        console.error("Could not load tracks for playback:", error);
      });

    return () => {
      active = false;
    };
  }, []);

  const navigate = (page, selected = null) => {
    if (page === "Onboarding") {
      routerNavigate("/onboarding?edit=true");
      return;
    }
    if (page === "Album" && selected?._id) {
      routerNavigate(`/albums/${encodeURIComponent(selected._id)}`, { state: { item: selected } });
      return;
    }
    if (page === "Playlist") {
      const playlistId = selected?.id ?? selected?._id;
      if (playlistId) {
        routerNavigate(`/playlists/${encodeURIComponent(playlistId)}`, { state: { item: selected } });
      } else {
        routerNavigate(pagePaths.Library);
      }
      return;
    }
    const path = pagePaths[page];
    if (!path) throw new Error(`Unknown page: ${page}`);
    routerNavigate(path, selected ? { state: { item: selected } } : undefined);
  };
  const sameTrack = (first, second) =>
    first?._id && second?._id
      ? first._id === second._id
      : first?.audioUrl === second?.audioUrl &&
        first?.title === second?.title &&
        first?.artist === second?.artist;
  const trackKey = (selected) => selected?._id || `${selected?.audioUrl || ""}:${selected?.title || ""}:${selected?.artist || ""}`;
  const sameRelatedId = (first, second) => {
    const firstId = first?._id || first;
    const secondId = second?._id || second;
    return firstId && secondId && String(firstId) === String(secondId);
  };
  const sharesArtist = (first, second) => {
    const firstIds = (first?.artistIds || []).map((artist) => String(artist?._id || artist));
    if (firstIds.length) {
      return (second?.artistIds || []).some((artist) => firstIds.includes(String(artist?._id || artist)));
    }
    return Boolean(first?.artist && second?.artist && first.artist.toLowerCase() === second.artist.toLowerCase());
  };

  const selectTrack = (selected, { addToHistory = true, queueIndex } = {}) => {
    const selectedTrack = {
      ...selected,
      title: selected?.title || track.title,
      artist: selected?.artist || selected?.subtitle || track.artist,
      image: selected?.image || track.image,
      audioUrl: selected?.audioUrl,
    };
    setHasActiveTrack(true);
    setCurrentTrack(selectedTrack);
    setPlayRequest((request) => request + 1);
    if (addToHistory) {
      const nextHistory = playbackHistory.slice(0, historyIndex + 1);
      if (!sameTrack(nextHistory[historyIndex], selectedTrack)) {
        nextHistory.push(selectedTrack);
        setPlaybackHistory(nextHistory);
        setHistoryIndex(nextHistory.length - 1);
      }
    }
    if (activeQueue && Number.isInteger(queueIndex)) {
      setActiveQueue((current) => current ? {
        ...current,
        index: queueIndex,
        historyIndices: current.historyIndices[current.historyPosition] === queueIndex
          ? current.historyIndices
          : [...current.historyIndices.slice(0, current.historyPosition + 1), queueIndex],
        historyPosition: current.historyIndices[current.historyPosition] === queueIndex
          ? current.historyPosition
          : current.historyPosition + 1,
        playedTrackKeys: [...new Set([...current.playedTrackKeys, trackKey(selectedTrack)])],
      } : current);
    }
    routerNavigate(pagePaths.Player);
  };
  const play = (selected, options = {}) => {
    const isAlbumQueue = options.context === "album";
    const sourceTracks = isAlbumQueue
      ? (options.queue?.length ? options.queue : [selected])
      : options.queue?.length ? options.queue : availableTracks;
    const albumTracks = isAlbumQueue && selected?.albumId
      ? sourceTracks.filter((queuedTrack) => sameRelatedId(queuedTrack.albumId, selected.albumId))
      : sourceTracks;
    const selectedSourceIndex = albumTracks.findIndex((queuedTrack) => sameTrack(queuedTrack, selected));
    const orderedTracks = selectedSourceIndex >= 0
      ? [selected, ...albumTracks.slice(selectedSourceIndex + 1)]
      : [selected, ...albumTracks];
    const tracks = orderedTracks
      .filter((queuedTrack, index, list) => list.findIndex((candidate) => sameTrack(candidate, queuedTrack)) === index);
    const queueIndex = 0;
    const initialQueue = {
      tracks,
      index: queueIndex,
      historyIndices: [queueIndex],
      historyPosition: 0,
      playedTrackKeys: [trackKey(selected)],
      name: options.queueName || (options.context === "search" ? `${selected.artist || "Artist"} radio` : "For you"),
      context: options.context || "general",
      returnPage: options.returnPage || (options.queue?.length ? "Library" : activePage),
      returnItem: options.returnItem || null,
    };
    setActiveQueue(initialQueue);
    selectTrack(selected);
  };
  const playPrevious = () => {
    if (activeQueue) {
      const previousPosition = activeQueue.historyPosition - 1;
      if (previousPosition < 0) return;
      const previousIndex = activeQueue.historyIndices[previousPosition];
      setActiveQueue({
        ...activeQueue,
        index: previousIndex,
        historyPosition: previousPosition,
        playedTrackKeys: [...new Set([...activeQueue.playedTrackKeys, trackKey(activeQueue.tracks[previousIndex])])],
      });
      selectTrack(activeQueue.tracks[previousIndex]);
      return;
    }
    if (historyIndex <= 0) return;
    const previousIndex = historyIndex - 1;
    setHistoryIndex(previousIndex);
    selectTrack(playbackHistory[previousIndex], { addToHistory: false });
  };
  const playNext = (shuffle = false, repeatQueue = repeatMode === "all") => {
    if (activeQueue) {
      const { tracks, index, playedTrackKeys } = activeQueue;
      let candidates = tracks
        .map((candidate, candidateIndex) => ({ candidate, candidateIndex }))
        .filter(({ candidate }) => (
          !playedTrackKeys.includes(trackKey(candidate)) &&
          !sameTrack(candidate, currentTrack)
        ));
      if (!candidates.length && repeatQueue && tracks.length) {
        candidates = tracks
          .map((candidate, candidateIndex) => ({ candidate, candidateIndex }))
          .filter(({ candidate }) => !sameTrack(candidate, currentTrack));
        if (!candidates.length) {
          candidates = tracks.map((candidate, candidateIndex) => ({ candidate, candidateIndex }));
        }
        setActiveQueue((queue) => queue
          ? { ...queue, playedTrackKeys: [trackKey(currentTrack)] }
          : queue);
      }
      if (shuffle && !candidates.length) return;
      const nextCandidate = shuffle
        ? candidates[Math.floor(Math.random() * candidates.length)]
        : candidates.find(({ candidateIndex }) => candidateIndex > index) || candidates[0];
      if (!nextCandidate) return;
      const nextIndex = nextCandidate.candidateIndex;
      if (nextIndex < 0 || nextIndex >= tracks.length) return;
      selectTrack(tracks[nextIndex], { queueIndex: nextIndex });
      return;
    }
    if (shuffle) {
      const candidates = availableTracks.filter((candidate) => !sameTrack(candidate, currentTrack));
      if (candidates.length) {
        selectTrack(candidates[Math.floor(Math.random() * candidates.length)]);
        return;
      }
    }
    if (historyIndex < playbackHistory.length - 1) {
      const nextIndex = historyIndex + 1;
      setHistoryIndex(nextIndex);
      selectTrack(playbackHistory[nextIndex], { addToHistory: false });
      return;
    }

    const candidates = availableTracks.filter((candidate) => !sameTrack(candidate, currentTrack));
    if (!candidates.length) return;

    let nextTrack;
    if (shuffle) {
      nextTrack = candidates[Math.floor(Math.random() * candidates.length)];
    } else {
      const currentIndex = availableTracks.findIndex((candidate) => sameTrack(candidate, currentTrack));
      nextTrack = availableTracks[(Math.max(currentIndex, -1) + 1) % availableTracks.length];
    }
    selectTrack(nextTrack);
  };
  const canGoNext = activeQueue
    ? repeatMode === "all" || activeQueue.tracks.some((candidate) => (
        !activeQueue.playedTrackKeys.includes(trackKey(candidate)) &&
        !sameTrack(candidate, currentTrack)
      ))
    : availableTracks.some((candidate) => !sameTrack(candidate, currentTrack)) || historyIndex < playbackHistory.length - 1;
  const playQueueTrack = (queueIndex) => {
    if (!activeQueue?.tracks[queueIndex]) return;
    selectTrack(activeQueue.tracks[queueIndex], { queueIndex });
  };
  const removeQueueTrack = (queueIndex) => {
    setActiveQueue((queue) => {
      if (!queue || queueIndex === queue.index || queueIndex < 0 || queueIndex >= queue.tracks.length) return queue;
      const tracks = queue.tracks.filter((_, index) => index !== queueIndex);
      return {
        ...queue,
        tracks,
        index: queueIndex < queue.index ? queue.index - 1 : queue.index,
        historyIndices: queue.historyIndices
          .filter((index) => index !== queueIndex)
          .map((index) => index > queueIndex ? index - 1 : index),
        historyPosition: Math.min(
          queue.historyPosition - (queue.historyIndices.slice(0, queue.historyPosition + 1).includes(queueIndex) ? 1 : 0),
          queue.historyIndices.filter((index) => index !== queueIndex).length - 1,
        ),
        playedTrackKeys: queue.playedTrackKeys.filter((key) => key !== trackKey(queue.tracks[queueIndex])),
      };
    });
  };
  const moveQueueTrack = (queueIndex, direction) => {
    setActiveQueue((queue) => {
      const targetIndex = queueIndex + direction;
      if (
        !queue ||
        queueIndex === queue.index ||
        targetIndex === queue.index ||
        targetIndex < 0 ||
        targetIndex >= queue.tracks.length ||
        queue.playedTrackKeys.includes(trackKey(queue.tracks[queueIndex])) ||
        queue.playedTrackKeys.includes(trackKey(queue.tracks[targetIndex]))
      ) return queue;
      const tracks = [...queue.tracks];
      [tracks[queueIndex], tracks[queueIndex + direction]] = [tracks[queueIndex + direction], tracks[queueIndex]];
      return { ...queue, tracks };
    });
  };
  const addQueueTrack = (selected) => {
    setActiveQueue((queue) => {
      if (!queue || queue.tracks.some((candidate) => sameTrack(candidate, selected))) return queue;
      if (queue.context === "album" && !sameRelatedId(queue.tracks[0]?.albumId, selected.albumId)) return queue;
      if (queue.context === "search" && !sharesArtist(queue.tracks[0], selected)) return queue;
      return { ...queue, tracks: [...queue.tracks, selected] };
    });
  };
  const queueAddCandidates = activeQueue
    ? availableTracks.filter((candidate) => (
        activeQueue.context === "album"
          ? sameRelatedId(activeQueue.tracks[0]?.albumId, candidate.albumId)
          : activeQueue.context === "search"
            ? sharesArtist(activeQueue.tracks[0], candidate)
            : true
      ))
    : availableTracks;

  return (
    <Routes>
      <Route path="/admin" element={<AdminDashboard />} />
      <Route path="/welcome" element={<Welcome onNavigate={navigate} />} />
      <Route path={pagePaths.Login} element={<AuthPage mode="login" />} />
      <Route path={pagePaths.Signup} element={<AuthPage mode="signup" />} />
      <Route path="/verify-email" element={<VerifyEmail />} />
      <Route path="/onboarding" element={<Onboarding />} />
      <Route
        element={
          <AppLayout
            activePage={activePage}
            onNavigate={navigate}
            currentTrack={currentTrack}
            hasActiveTrack={hasActiveTrack}
            playRequest={playRequest}
            onPlaybackStart={(playedTrack) => recordPlayback(playedTrack._id)}
            onPlaybackProgress={updatePlaybackMetrics}
            repeatMode={repeatMode}
            onRepeatModeChange={setRepeatMode}
            onTrackEnded={() => playNext(shuffled, repeatMode === "all")}
          >
            <Outlet />
          </AppLayout>
        }
      >
        <Route path="/" element={<Navigate to={pagePaths.Home} replace />} />
        <Route path={pagePaths.Home} element={<Home onNavigate={navigate} onPlay={play} />} />
        <Route path={pagePaths.Profile} element={<Profile onNavigate={navigate} />} />
        <Route path={pagePaths.Albums} element={<Albums onNavigate={navigate} />} />
        <Route path="/albums/:id" element={<AlbumPage onNavigate={navigate} onPlay={play} />} />
        <Route path={pagePaths.Search} element={<Search onPlay={play} onNavigate={navigate} />} />
        <Route path="/playlists/:id" element={<Playlist item={item} onNavigate={navigate} onPlay={play} />} />
        <Route path={pagePaths.Artist} element={<Artist item={item} onNavigate={navigate} onPlay={play} />} />
        <Route path={pagePaths.Player} element={<Player track={currentTrack} playRequest={playRequest} queueName={activeQueue?.name} queue={activeQueue?.tracks || []} queueIndex={activeQueue?.index ?? -1} playedQueueKeys={activeQueue?.playedTrackKeys || []} availableTracks={queueAddCandidates} shuffled={shuffled} onShuffleChange={() => setShuffled((current) => !current)} repeatMode={repeatMode} onRepeatModeChange={() => setRepeatMode((mode) => mode === "off" ? "one" : mode === "one" ? "all" : "off")} onPlayQueueTrack={playQueueTrack} onRemoveQueueTrack={removeQueueTrack} onMoveQueueTrack={moveQueueTrack} onAddQueueTrack={addQueueTrack} canGoPrevious={activeQueue ? activeQueue.historyPosition > 0 : historyIndex > 0} canGoNext={canGoNext} onPreviousTrack={playPrevious} onNextTrack={playNext} onNavigate={activeQueue?.returnPage ? () => navigate(activeQueue.returnPage, activeQueue.returnItem) : navigate} />} />
        <Route path={pagePaths.Library} element={<Library item={item} onNavigate={navigate} onPlay={play} />} />
        <Route path={pagePaths.Analytics} element={<Analytics onNavigate={navigate} onPlay={play} />} />
        <Route path={pagePaths.CreatePlaylist} element={<CreatePlaylist onNavigate={navigate} />} />
        <Route path={pagePaths.AIPlaylistGenerator} element={<AIPlaylistGenerator onNavigate={navigate} />} />
      </Route>
      <Route path="*" element={<Navigate to={pagePaths.Home} replace />} />
    </Routes>
  );
}
