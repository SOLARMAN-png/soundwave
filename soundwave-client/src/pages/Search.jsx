import { useEffect, useMemo, useState } from "react";
import SearchBar from "../components/SearchBar";
import TrackRow from "../components/TrackRow";
import { getPublishedTracks } from "../api";

export default function Search({ onPlay }) {
	const [query, setQuery] = useState("");
	const [songs, setSongs] = useState([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");

	useEffect(() => {
		let active = true;
		getPublishedTracks({ limit: 50 })
			.then((tracks) => {
				if (active) setSongs(tracks);
			})
			.catch((requestError) => {
				if (active) setError(requestError.message);
			})
			.finally(() => {
				if (active) setLoading(false);
			});

		return () => {
			active = false;
		};
	}, []);

	const results = useMemo(() => {
		const term = query.trim().toLowerCase();
		if (!term) return songs;
		return songs.filter((song) =>
			`${song.title} ${song.artist} ${song.genre || ""} ${song.albumId?.title || ""}`
				.toLowerCase()
				.includes(term),
		);
	}, [query, songs]);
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

	return (
		<div className="page">
			<header className="page-title-row"><h1>Search</h1></header>
			<SearchBar value={query} onChange={setQuery} placeholder="Search songs, artists, albums..." />
			<div className="filter-pills">{["All", "Playlists", "Artists", "Albums", "Songs"].map((item, index) => <button key={item} className={`filter-pill ${index === 0 ? "is-selected" : ""}`}>{item}</button>)}</div>
			<h2 className="subheading">{query ? "Search results" : "Published songs"}</h2>
			{loading && <p className="empty-state">Loading the catalog...</p>}
			{!loading && error && <p className="empty-state">Catalog unavailable: {error}</p>}
			{!loading && !error && results.map((song) => <TrackRow key={song._id} track={song} onPlay={playFromSearch} />)}
			{!loading && !error && !results.length && <p className="empty-state">{songs.length ? "No matches found. Try another search." : "No published songs yet."}</p>}
		</div>
	);
}
