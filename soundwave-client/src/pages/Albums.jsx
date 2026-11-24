import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import Header from "../components/Header";
import MusicCard from "../components/MusicCard";
import SectionHeader from "../components/SectionHeader";
import { getPublishedAlbums } from "../api";

function albumOrder(first, second) {
  return first.artist.localeCompare(second.artist) || first.title.localeCompare(second.title);
}

export default function Albums({ onNavigate }) {
  const [request, setRequest] = useState({ loading: true, error: "", latest: [], releases: [] });

  useEffect(() => {
    let active = true;
    Promise.all([
      getPublishedAlbums({ limit: 50, sort: "recent" }),
      getPublishedAlbums({ limit: 50, sort: "release" }),
    ])
      .then(([latest, releases]) => {
        if (active) setRequest({ loading: false, error: "", latest, releases });
      })
      .catch((error) => {
        if (active) {
          setRequest({
            loading: false,
            error: error.message || "Albums are unavailable right now.",
            latest: [],
            releases: [],
          });
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const latestAlbums = request.latest.slice(0, 10);
  const latestIds = new Set(latestAlbums.map((album) => album._id));
  const recentReleases = request.releases.filter((album) => album.releaseDate).slice(0, 10);
  const exploreAlbums = request.releases
    .filter((album) => !latestIds.has(album._id))
    .sort(albumOrder)
    .slice(0, 20);
  const sections = [
    { title: "Newly Added", albums: latestAlbums },
    { title: "Recently Released", albums: recentReleases },
    { title: "Explore the Catalog", albums: exploreAlbums },
  ].filter(({ albums }) => albums.length > 0);

  return (
    <div className="page albums-page">
      <Header title="Albums" onBack={() => onNavigate("Home")} />
      {request.loading ? (
        <div className="album-page-state"><LoaderCircle className="admin-spinner" size={18} /> Loading albums</div>
      ) : request.error ? (
        <div className="album-page-state" role="alert">{request.error}</div>
      ) : sections.length ? (
        sections.map(({ title, albums }) => (
          <section className="section-block albums-page__section" key={title}>
            <SectionHeader title={title} action="" />
            <div className="horizontal-cards">
              {albums.map((album) => (
                <MusicCard
                  key={album._id}
                  item={{ ...album, subtitle: album.artist }}
                  onClick={() => onNavigate("Album", album)}
                />
              ))}
            </div>
          </section>
        ))
      ) : (
        <p className="empty-state">No albums are available yet.</p>
      )}
    </div>
  );
}
