import { useEffect, useState } from "react";
import SearchBar from "../components/SearchBar";
import TrackRow from "../components/TrackRow";
import MusicCard from "../components/MusicCard";
import SectionHeader from "../components/SectionHeader";
import { getArtists, getPublishedAlbums, getPublishedTracks } from "../api";

const pageSize = 50;
const categories = ["All", "Artists", "Albums", "Songs"];

function appendUnique(current, added) {
  const ids = new Set(current.map((item) => item._id));
  return [...current, ...added.filter((item) => !ids.has(item._id))];
}

export default function Search({ onPlay, onNavigate }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [songs, setSongs] = useState([]);
  const [artists, setArtists] = useState([]);
  const [albums, setAlbums] = useState([]);
  const [pages, setPages] = useState({ Songs: 1, Artists: 1, Albums: 1 });
  const [hasMore, setHasMore] = useState({ Songs: false, Artists: false, Albums: false });
  const [loadingMore, setLoadingMore] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchRequestId, setSearchRequestId] = useState(0);

  function updateQuery(value) {
    setSearchRequestId((current) => current + 1);
    setLoadingMore(null);
    setQuery(value);
  }

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      setError("");
      Promise.all([
        getPublishedTracks({ query, limit: pageSize }),
        getArtists({ query, limit: pageSize }),
        getPublishedAlbums({ query, limit: pageSize }),
      ])
        .then(([nextSongs, nextArtists, nextAlbums]) => {
          if (!active) return;
          setSongs(nextSongs);
          setArtists(nextArtists);
          setAlbums(nextAlbums);
          setPages({ Songs: 1, Artists: 1, Albums: 1 });
          setHasMore({
            Songs: nextSongs.length === pageSize,
            Artists: nextArtists.length === pageSize,
            Albums: nextAlbums.length === pageSize,
          });
        })
        .catch((requestError) => {
          if (active) setError(requestError.message || "Search is unavailable right now.");
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 200);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  async function loadMore(kind) {
    if (loadingMore?.requestId === searchRequestId || !hasMore[kind]) return;

    const requestId = searchRequestId;
    const page = pages[kind] + 1;
    setLoadingMore({ kind, requestId });
    try {
      const results = kind === "Songs"
        ? await getPublishedTracks({ query, limit: pageSize, page })
        : kind === "Artists"
          ? await getArtists({ query, limit: pageSize, page })
          : await getPublishedAlbums({ query, limit: pageSize, page });
      if (requestId !== searchRequestId) return;
      if (kind === "Songs") setSongs((current) => appendUnique(current, results));
      if (kind === "Artists") setArtists((current) => appendUnique(current, results));
      if (kind === "Albums") setAlbums((current) => appendUnique(current, results));
      setPages((current) => ({ ...current, [kind]: page }));
      setHasMore((current) => ({ ...current, [kind]: results.length === pageSize }));
    } catch (requestError) {
      if (requestId === searchRequestId) {
        setError(requestError.message || `Could not load more ${kind.toLowerCase()}.`);
      }
    } finally {
      setLoadingMore((current) => current?.requestId === requestId ? null : current);
    }
  }

  const playFromSearch = (selectedTrack) => {
    const selectedArtistIds = new Set((selectedTrack.artistIds || []).map((artist) => String(artist._id || artist)));
    const artistTracks = songs.filter((song) => {
      if (selectedArtistIds.size) {
        return song.artistIds?.some((artist) => selectedArtistIds.has(String(artist._id || artist)));
      }
      return song.artist?.toLowerCase() === selectedTrack.artist?.toLowerCase();
    });
    const sameAlbum = artistTracks
      .filter((song) => selectedTrack.albumId?._id && song.albumId?._id === selectedTrack.albumId._id && song._id !== selectedTrack._id)
      .sort((first, second) => (first.trackNumber ?? 0) - (second.trackNumber ?? 0));
    const selectedAlbumId = selectedTrack.albumId?._id;
    const otherArtistTracks = artistTracks.filter((song) => (
      song._id !== selectedTrack._id && (!selectedAlbumId || song.albumId?._id !== selectedAlbumId)
    ));
    onPlay(selectedTrack, {
      queue: [selectedTrack, ...sameAlbum, ...otherArtistTracks],
      queueName: `${selectedTrack.artist || "Artist"} radio`,
      context: "search",
      returnPage: "Search",
    });
  };

  const sections = [
    { title: "Artists", kind: "Artists", items: artists },
    { title: "Albums", kind: "Albums", items: albums },
    { title: "Songs", kind: "Songs", items: songs },
  ].filter(({ kind }) => category === "All" || category === kind);
  const hasResults = sections.some(({ items }) => items.length);

  return (
    <div className="page">
      <header className="page-title-row"><h1>Search</h1></header>
      <SearchBar value={query} onChange={updateQuery} placeholder="Search songs, artists, albums..." />
      <div className="filter-pills" role="group" aria-label="Search result type">
        {categories.map((item) => (
          <button
            key={item}
            className={`filter-pill ${category === item ? "is-selected" : ""}`}
            onClick={() => setCategory(item)}
            aria-pressed={category === item}
          >
            {item}
          </button>
        ))}
      </div>
      <h2 className="subheading">{query.trim() ? "Search results" : "Browse catalog"}</h2>
      {loading && <p className="empty-state">Searching the catalog...</p>}
      {!loading && error && <p className="empty-state" role="alert">Search unavailable: {error}</p>}
      {!loading && !error && sections.map(({ title, kind, items }) => items.length > 0 && (
        <section className="section-block search-result-section" key={kind}>
          <SectionHeader title={title} action="" />
          {kind === "Songs" ? (
            <div className="published-tracks">
              {items.map((song) => <TrackRow key={song._id} track={song} onPlay={playFromSearch} />)}
            </div>
          ) : (
            <div className="horizontal-cards">
              {items.map((item) => (
                <MusicCard
                  key={item._id}
                  item={kind === "Artists"
                    ? { ...item, title: item.name, subtitle: "Artist", image: item.imageUrl || "" }
                    : { ...item, subtitle: item.artist }}
                  onClick={() => onNavigate(kind === "Artists" ? "Artist" : "Album", kind === "Artists"
                    ? { ...item, title: item.name, image: item.imageUrl || "" }
                    : item)}
                />
              ))}
            </div>
          )}
          {hasMore[kind] && (
            <button
              className="search-load-more"
              onClick={() => loadMore(kind)}
              disabled={loadingMore?.requestId === searchRequestId}
            >
              {loadingMore?.requestId === searchRequestId && loadingMore.kind === kind
                ? "Loading..."
                : `Load more ${kind.toLowerCase()}`}
            </button>
          )}
        </section>
      ))}
      {!loading && !error && !hasResults && (
        <p className="empty-state">{query.trim() ? "No matches found. Try another search." : "No published catalog items yet."}</p>
      )}
    </div>
  );
}
