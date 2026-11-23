import mongoose from "mongoose";
import type { Request, RequestHandler, Response } from "express";
import { uploadImage } from "../../config/cloudinary.js";
import {
  ArtistModel,
  PlaybackEventModel,
  PlaylistModel,
  PlaylistTrackModel,
  TrackModel,
} from "../../models/index.js";
import {
  addPlaylistTrackSchema,
  createPlaylistSchema,
  generateMoodPlaylistSchema,
  playlistIdSchema,
  playlistListQuerySchema,
  reorderPlaylistTracksSchema,
  updatePlaylistSchema,
} from "./playlist.validation.js";

function validationError(response: Response, issues: { path: PropertyKey[]; message: string }[]) {
  response.status(400).json({
    error: "Invalid request",
    details: issues.map(({ path, message }) => ({ path, message })),
  });
}

function parseId(input: unknown, response: Response, label: string) {
  const result = playlistIdSchema.safeParse(input);
  if (!result.success) {
    response.status(400).json({ error: `Invalid ${label} ID` });
    return null;
  }

  return result.data;
}

function currentUserId(request: Request) {
  const id: unknown = request.authenticatedUser?.id;
  if (typeof id !== "string" || !mongoose.isValidObjectId(id)) {
    throw new Error("Authenticated user is missing a valid ID");
  }
  return new mongoose.Types.ObjectId(id);
}

async function findOwnedPlaylist(id: string, ownerId: mongoose.Types.ObjectId) {
  return PlaylistModel.findOne({ _id: id, ownerId }).exec();
}

async function getPlaylistResponse(playlistId: mongoose.Types.ObjectId) {
  const playlist = await PlaylistModel.findById(playlistId)
    .select("ownerId name description artworkUrl visibility source generation createdAt updatedAt")
    .populate({ path: "ownerId", select: "displayName username avatarUrl" })
    .lean()
    .exec();

  if (!playlist) return null;

  const tracks = await PlaylistTrackModel.find({ playlistId })
    .sort({ position: 1 })
    .select("position addedAt")
    .populate({
      path: "trackId",
      select: "title artistIds albumId durationSeconds explicit audioUrl artworkUrl previewUrl",
      populate: [
        { path: "artistIds", select: "name imageUrl" },
        { path: "albumId", select: "title artworkUrl releaseDate" },
      ],
    })
    .lean()
    .exec();

  return { ...playlist, tracks };
}

export const createPlaylist: RequestHandler = async (request, response) => {
  const parsed = createPlaylistSchema.safeParse(request.body);
  if (!parsed.success) {
    validationError(response, parsed.error.issues);
    return;
  }

  const playlist = await PlaylistModel.create({
    name: parsed.data.name,
    visibility: parsed.data.visibility,
    ...(parsed.data.description !== undefined
      ? { description: parsed.data.description }
      : {}),
    ...(parsed.data.artworkUrl !== undefined ? { artworkUrl: parsed.data.artworkUrl } : {}),
    ownerId: currentUserId(request),
    source: "user",
  });

  response.status(201).json({
    data: {
      id: playlist._id.toString(),
      name: playlist.name,
      description: playlist.description,
      artworkUrl: playlist.artworkUrl,
      visibility: playlist.visibility,
      source: playlist.source,
      createdAt: playlist.createdAt,
      updatedAt: playlist.updatedAt,
      tracks: [],
    },
  });
};

const moodProfiles = [
  {
    label: "Focus & Productivity",
    cues: ["focus", "productivity", "study", "studying", "work", "working", "concentrate", "concentration"],
    genres: ["ambient", "classical", "instrumental", "jazz", "lo-fi", "lofi"],
    keywords: ["piano", "instrumental", "ambient", "study", "focus", "lo-fi", "lofi"],
    colors: ["#172554", "#7046a8", "#9ae6d0"],
  },
  {
    label: "Workout Energy",
    cues: ["workout", "work out", "exercise", "running", "run", "gym", "energetic", "energy", "pump", "fast", "intense", "adrenaline"],
    genres: ["rock", "pop", "electronic", "dance", "hip-hop", "metal"],
    keywords: ["energy", "power", "run", "workout", "strong", "pump"],
    colors: ["#7f1d2d", "#e15b32", "#ffd166"],
  },
  {
    label: "Chill & Relax",
    cues: ["chill", "relax", "relaxing", "calm", "unwind", "peaceful", "sleep", "wind down", "mellow", "gentle", "quiet"],
    genres: ["ambient", "acoustic", "jazz", "r&b", "soul", "chill"],
    keywords: ["calm", "quiet", "peace", "slow", "soft", "acoustic"],
    colors: ["#123a49", "#338b91", "#a4e6d5"],
  },
  {
    label: "Road Trip",
    cues: ["road trip", "driving", "drive", "travel", "long ride", "car"],
    genres: ["rock", "pop", "indie", "country", "folk"],
    keywords: ["road", "drive", "travel", "highway", "journey"],
    colors: ["#392445", "#d2603b", "#ffd38a"],
  },
  {
    label: "Party Vibes",
    cues: ["party", "celebrate", "celebration", "dance", "dancing", "friends", "going out"],
    genres: ["pop", "dance", "electronic", "hip-hop", "disco", "afrobeats", "afrobeat", "afropop", "afro-pop", "amapiano", "afro house"],
    keywords: ["party", "dance", "club", "celebrate", "tonight"],
    colors: ["#31165f", "#c02d89", "#ffd166"],
  },
  {
    label: "Sad / Emotional",
    cues: ["sad", "sadness", "emotional", "heartbreak", "heartbroken", "lonely", "breakup", "melancholy"],
    genres: ["soul", "r&b", "indie", "acoustic", "blues"],
    keywords: ["sad", "tears", "lonely", "heartbreak", "miss", "goodbye"],
    colors: ["#172244", "#5865a9", "#a6c8ed"],
  },
  {
    label: "Happy & Uplifting",
    cues: ["happy", "happiness", "joy", "joyful", "uplifting", "hopeful", "optimistic", "good mood", "upbeat", "cheerful", "positive"],
    genres: ["pop", "soul", "funk", "disco", "dance"],
    keywords: ["happy", "joy", "smile", "sunshine", "celebrate", "good", "upbeat"],
    colors: ["#74421a", "#e58d35", "#ffe17b"],
  },
  {
    label: "Romantic",
    cues: ["romantic", "romance", "love", "date night", "intimate"],
    genres: ["r&b", "soul", "jazz", "pop", "acoustic"],
    keywords: ["love", "romance", "kiss", "forever", "heart"],
    colors: ["#5a1d44", "#c85480", "#ffc3d5"],
  },
] as const;

const promptStopWords = new Set([
  "about", "after", "and", "are", "for", "from", "have", "into", "like", "looking",
  "make", "music", "need", "some", "that", "the", "this", "want", "with",
]);

const numberWordValues: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
};

const nonArtistPromptWords = new Set([
  ...promptStopWords,
  ...Object.keys(numberWordValues),
  "all", "analytics", "based", "best", "by", "create", "exactly", "favorite", "favourites",
  "give", "generate", "groove", "history", "listened", "listening", "make", "mine", "mix",
  "most", "morning", "music", "my", "night", "only", "party", "played", "playlist",
  "song", "songs", "sunset", "time", "to", "top", "track", "tracks",
  "vibe", "vibes",
  ...moodProfiles.flatMap((profile) => [
    ...profile.cues,
    ...profile.genres,
    ...profile.keywords,
  ].flatMap(normalizedWords)),
]);

function normalizedWords(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9&]+/g, " ").trim().split(/\s+/).filter(Boolean);
}

function requestedTrackCount(prompt: string) {
  const numberPattern = `(${[...Object.keys(numberWordValues), "\\d{1,3}"].join("|")})`;
  const normalizedPrompt = prompt.toLowerCase();
  const match = normalizedPrompt.match(new RegExp(`\\b(?:top|best|exactly|only)\\s+${numberPattern}\\b`))
    ?? normalizedPrompt.match(new RegExp(`\\b${numberPattern}\\s+(?:songs?|tracks?)\\b`))
    ?? normalizedPrompt.match(new RegExp(`\\b(?:playlist|mix)\\s+(?:of|with)\\s+${numberPattern}\\b`));
  if (!match?.[1]) return 15;

  const count = numberWordValues[match[1]] ?? Number(match[1]);
  return Math.min(Math.max(count, 1), 50);
}

function requestsListeningHistory(prompt: string) {
  const personalRequest = /\b(?:my|mine|favorite|favourite)\b/i.test(prompt)
    && /\b(?:top|most listened|most played|listened|played|favorites?|favourites?)\b/i.test(prompt);
  return personalRequest || /\bmost\s+(?:listened|played)\b/i.test(prompt);
}

function normalizedGenreWords(value: string) {
  return normalizedWords(value)
    .map((word) => word.length > 4 && word.endsWith("s") ? word.slice(0, -1) : word)
    .join(" ")
    .replace(/\bafro beat\b/g, "afrobeat")
    .split(" ")
    .filter(Boolean);
}

function isExplicitArtistRequest(prompt: string) {
  const byOrFrom = prompt.match(/\b(?:by|from)\s+([a-z0-9&]+)/i)?.[1]?.toLowerCase();
  if (byOrFrom && !/^\d/.test(byOrFrom) && !nonArtistPromptWords.has(byOrFrom)) return true;
  const beforeSongs = normalizedWords(prompt).join(" ").match(/\b([a-z0-9&]+)\s+(?:songs?|tracks?)\b/);
  return Boolean(
    beforeSongs?.[1] &&
    !/^\d/.test(beforeSongs[1]) &&
    !nonArtistPromptWords.has(beforeSongs[1]),
  );
}

function escapeXml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&apos;",
  })[character] ?? character);
}

function createMoodCoverArt(prompt: string, mood: string, colors: readonly [string, string, string]) {
  const [background, foreground, accent] = colors;
  const caption = escapeXml(
    prompt.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40),
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${background}"/><stop offset="1" stop-color="${foreground}"/></linearGradient><radialGradient id="glow"><stop stop-color="${accent}" stop-opacity=".65"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient></defs><rect width="640" height="640" fill="url(#bg)"/><circle cx="488" cy="176" r="220" fill="url(#glow)"/><circle cx="488" cy="176" r="136" fill="none" stroke="${accent}" stroke-opacity=".35" stroke-width="2"/><circle cx="488" cy="176" r="174" fill="none" stroke="${accent}" stroke-opacity=".2" stroke-width="2"/><path d="M0 370C118 310 180 430 290 366s180-20 350-100M0 416c125-62 180 55 300-5s185-35 340-98" fill="none" stroke="${accent}" stroke-opacity=".48" stroke-width="3"/><text x="54" y="492" fill="white" font-family="Arial,sans-serif" font-size="17" font-weight="700" letter-spacing="4">SOUNDWAVE MIX</text><text x="54" y="540" fill="white" font-family="Arial,sans-serif" font-size="34" font-weight="700">${escapeXml(mood)}</text><text x="54" y="576" fill="white" fill-opacity=".78" font-family="Arial,sans-serif" font-size="17">${caption}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

export const generateMoodPlaylist: RequestHandler = async (request, response) => {
  const parsed = generateMoodPlaylistSchema.safeParse(request.body);
  if (!parsed.success) {
    validationError(response, parsed.error.issues);
    return;
  }

  const prompt = parsed.data.prompt;
  const normalizedPrompt = normalizedWords(prompt).join(" ");
  const requestedCount = requestedTrackCount(prompt);
  const matchingProfiles = moodProfiles.filter(({ cues }) =>
    cues.some((cue) => ` ${normalizedPrompt} `.includes(` ${normalizedWords(cue).join(" ")} `)),
  );
  const artistSearchTerms = normalizedWords(prompt)
    .filter((word) => word.length > 1 && !nonArtistPromptWords.has(word))
    .join(" ");
  const mentionedArtists = artistSearchTerms
    ? await ArtistModel.find({ $text: { $search: artistSearchTerms } })
      .select("_id name")
      .limit(100)
      .lean()
      .exec()
    : [];
  const requestedArtists = mentionedArtists.filter(({ name }) => {
    const normalizedName = normalizedWords(name).join(" ");
    return normalizedName && ` ${normalizedPrompt} `.includes(` ${normalizedName} `);
  });
  if (isExplicitArtistRequest(prompt) && !requestedArtists.length) {
    response.status(422).json({ error: "No matching artist was found in the music catalog." });
    return;
  }
  const requestedArtistIds = requestedArtists.map(({ _id }) => _id);
  const promptTerms = new Set(
    normalizedWords(prompt).filter((word) => word.length > 2 && !promptStopWords.has(word)),
  );
  const ownerId = currentUserId(request);
  const listeningHistoryRequested = requestsListeningHistory(prompt);
  const listeningTotals = listeningHistoryRequested
    ? await PlaybackEventModel.aggregate<{
        _id: mongoose.Types.ObjectId;
        plays: number;
        listeningSeconds: number;
      }>([
        { $match: { userId: ownerId } },
        {
          $group: {
            _id: "$trackId",
            plays: { $sum: 1 },
            listeningSeconds: { $sum: "$secondsPlayed" },
          },
        },
        { $sort: { plays: -1, listeningSeconds: -1 } },
      ]).exec()
    : [];
  if (listeningHistoryRequested && !listeningTotals.length) {
    response.status(422).json({ error: "No listening history is available to personalize this playlist." });
    return;
  }

  let matchingGenres: string[] = [];
  if (listeningHistoryRequested) {
    const availableGenres = (await TrackModel.distinct("genre", { published: { $ne: false } }).exec())
      .filter((genre): genre is string => typeof genre === "string" && Boolean(genre.trim()));
    const knownGenreWords = new Set(
      [...availableGenres, ...moodProfiles.flatMap((profile) => profile.genres)]
        .flatMap(normalizedGenreWords),
    );
    const requestedGenreWords = new Set(
      normalizedGenreWords(prompt).filter((word) => knownGenreWords.has(word)),
    );
    matchingGenres = availableGenres.filter((genre) =>
      normalizedGenreWords(genre).some((word) => requestedGenreWords.has(word)),
    );
    if (requestedGenreWords.size && !matchingGenres.length) {
      response.status(422).json({ error: "No songs were found for the requested genre in the catalog." });
      return;
    }
  }

  const trackQuery = TrackModel.find({
    published: { $ne: false },
    audioUrl: { $type: "string", $ne: "" },
    ...(requestedArtistIds.length ? { artistIds: { $in: requestedArtistIds } } : {}),
    ...(listeningHistoryRequested
      ? { _id: { $in: listeningTotals.map(({ _id }) => _id) } }
      : {}),
    ...(matchingGenres.length ? { genre: { $in: matchingGenres } } : {}),
  })
    .select("_id title artistIds genre")
    .populate({ path: "artistIds", select: "name" });
  if (!listeningHistoryRequested) trackQuery.sort({ createdAt: -1 }).limit(500);
  const tracks = await trackQuery.lean().exec();

  if (!tracks.length) {
    response.status(422).json({
      error: listeningHistoryRequested
        ? "No listened-to playable songs match the requested genre or artist."
        : requestedArtistIds.length
          ? "No playable songs were found for the requested artist."
          : "There are no playable songs available to generate a playlist.",
    });
    return;
  }

  const listeningTotalsByTrackId = new Map(
    listeningTotals.map((totals) => [totals._id.toString(), totals]),
  );
  const rankedTracks = tracks
    .map((track) => {
      const genre = track.genre.toLowerCase();
      const trackText = normalizedWords([
        track.title,
        genre,
        ...track.artistIds.map((artist) =>
          typeof artist === "object" && artist !== null && "name" in artist && typeof artist.name === "string"
            ? artist.name
            : "",
        ),
      ].join(" ")).join(" ");
      const trackWords = new Set(trackText.split(" "));
      const score = matchingProfiles.reduce((total, profile) => {
        const normalizedGenre = normalizedWords(genre).join(" ");
        const genreMatches = profile.genres.some((candidate) =>
          ` ${normalizedGenre} `.includes(` ${normalizedWords(candidate).join(" ")} `),
        );
        const keywordMatches = profile.keywords.filter((keyword) =>
          ` ${trackText} `.includes(` ${normalizedWords(keyword).join(" ")} `),
        ).length;
        return total + (genreMatches ? 5 : 0) + keywordMatches * 2;
      }, 0) + [...promptTerms].filter((term) => trackWords.has(term)).length;
      const firstArtist = track.artistIds[0];
      const artistName = typeof firstArtist === "object" && firstArtist !== null &&
        "name" in firstArtist && typeof firstArtist.name === "string"
        ? firstArtist.name.toLowerCase()
        : String(firstArtist ?? track._id);
      const totals = listeningTotalsByTrackId.get(track._id.toString());

      return {
        track,
        score,
        artistName,
        plays: totals?.plays ?? 0,
        listeningSeconds: totals?.listeningSeconds ?? 0,
      };
    })
    .sort((first, second) => listeningHistoryRequested
      ? second.plays - first.plays ||
        second.listeningSeconds - first.listeningSeconds ||
        second.score - first.score ||
        first.track.title.localeCompare(second.track.title)
      : second.score - first.score || first.track.title.localeCompare(second.track.title));

  const selectedTracks: typeof rankedTracks = [];
  const selectedIds = new Set<string>();
  const selectedArtists = new Set<string>();
  for (const candidate of rankedTracks) {
    const id = candidate.track._id.toString();
    if (selectedTracks.length >= requestedCount) break;
    if (
      selectedIds.has(id) ||
      (!listeningHistoryRequested && selectedArtists.has(candidate.artistName))
    ) continue;
    selectedTracks.push(candidate);
    selectedIds.add(id);
    selectedArtists.add(candidate.artistName);
  }
  for (const candidate of rankedTracks) {
    if (selectedTracks.length >= requestedCount) break;
    const id = candidate.track._id.toString();
    if (selectedIds.has(id)) continue;
    selectedTracks.push(candidate);
    selectedIds.add(id);
  }

  const session = await mongoose.startSession();
  let createdPlaylistId: mongoose.Types.ObjectId | null = null;
  const moodProfile = matchingProfiles[0];
  const mood = moodProfile?.label ?? "Your Mood";
  const artworkUrl = createMoodCoverArt(
    prompt,
    mood,
    moodProfile?.colors ?? ["#1d2242", "#66509d", "#9bd5dc"],
  );
  try {
    await session.withTransaction(async () => {
      const [playlist] = await PlaylistModel.create(
        [{
          ownerId,
          name: `${mood} Mix`,
          description: `Generated from your mood: ${prompt}`.slice(0, 1000),
          artworkUrl,
          visibility: "private",
          source: "ai",
          generation: { prompt, mood, generatedAt: new Date() },
        }],
        { session },
      );
      if (!playlist) throw new Error("Generated playlist was not created");

      await PlaylistTrackModel.insertMany(
        selectedTracks.map(({ track }, position) => ({
          playlistId: playlist._id,
          trackId: track._id,
          position,
          addedBy: ownerId,
        })),
        { session },
      );
      createdPlaylistId = playlist._id;
    });
  } finally {
    await session.endSession();
  }

  if (!createdPlaylistId) throw new Error("Generated playlist transaction completed without a result");
  const playlist = await getPlaylistResponse(createdPlaylistId);
  if (!playlist) throw new Error("Generated playlist could not be loaded");

  response.status(201).json({ data: { ...playlist, isOwner: true } });
};

export const uploadPlaylistCover: RequestHandler = async (request, response) => {
  if (!request.file) {
    response.status(400).json({ error: "Choose an image file" });
    return;
  }

  const artworkUrl = await uploadImage(request.file.buffer);
  response.status(201).json({ data: { artworkUrl } });
};

export const listPlaylists: RequestHandler = async (request, response) => {
  const parsed = playlistListQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    validationError(response, parsed.error.issues);
    return;
  }

  const ownerId = currentUserId(request);
  const { page, limit } = parsed.data;
  const filter = { ownerId };
  const [playlists, total] = await Promise.all([
    PlaylistModel.find(filter)
      .select("name description artworkUrl visibility source createdAt updatedAt")
      .sort({ updatedAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean()
      .exec(),
    PlaylistModel.countDocuments(filter).exec(),
  ]);
  const playlistIds = playlists.map((playlist) => playlist._id);
  const counts = await PlaylistTrackModel.aggregate([
    { $match: { playlistId: { $in: playlistIds } } },
    { $group: { _id: "$playlistId", trackCount: { $sum: 1 } } },
  ]).exec();
  const countsByPlaylistId = new Map(
    counts.map((item) => [item._id.toString(), item.trackCount as number]),
  );

  response.status(200).json({
    data: playlists.map((playlist) => ({
      ...playlist,
      trackCount: countsByPlaylistId.get(playlist._id.toString()) ?? 0,
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
};

export const getPlaylist: RequestHandler = async (request, response) => {
  const id = parseId(request.params.id, response, "playlist");
  if (!id) return;

  const playlist = await PlaylistModel.findById(id)
    .select("ownerId visibility")
    .lean()
    .exec();
  if (!playlist) {
    response.status(404).json({ error: "Playlist not found" });
    return;
  }

  const requesterId = request.authenticatedUser?.id;
  if (
    playlist.visibility === "private" &&
    (typeof requesterId !== "string" || !playlist.ownerId.equals(requesterId))
  ) {
    response.status(404).json({ error: "Playlist not found" });
    return;
  }

  const data = await getPlaylistResponse(playlist._id);
  response.status(200).json({
    data: {
      ...data,
      isOwner: typeof requesterId === "string" && playlist.ownerId.equals(requesterId),
    },
  });
};

export const updatePlaylist: RequestHandler = async (request, response) => {
  const id = parseId(request.params.id, response, "playlist");
  if (!id) return;

  const parsed = updatePlaylistSchema.safeParse(request.body);
  if (!parsed.success) {
    validationError(response, parsed.error.issues);
    return;
  }

  const playlist = await PlaylistModel.findOneAndUpdate(
    { _id: id, ownerId: currentUserId(request) },
    { $set: parsed.data },
    { new: true, runValidators: true, projection: "name description artworkUrl visibility source createdAt updatedAt" },
  )
    .lean()
    .exec();

  if (!playlist) {
    response.status(404).json({ error: "Playlist not found" });
    return;
  }

  response.status(200).json({ data: playlist });
};

export const deletePlaylist: RequestHandler = async (request, response) => {
  const id = parseId(request.params.id, response, "playlist");
  if (!id) return;

  const ownerId = currentUserId(request);
  const playlistId = new mongoose.Types.ObjectId(id);
  const session = await mongoose.startSession();
  let deleted = false;

  try {
    await session.withTransaction(async () => {
      const playlist = await PlaylistModel.findOne({ _id: playlistId, ownerId })
        .session(session)
        .exec();
      if (!playlist) return;

      await PlaylistTrackModel.deleteMany({ playlistId }).session(session).exec();
      await playlist.deleteOne({ session });
      deleted = true;
    });
  } finally {
    await session.endSession();
  }

  if (!deleted) {
    response.status(404).json({ error: "Playlist not found" });
    return;
  }

  response.status(204).end();
};

export const addTrackToPlaylist: RequestHandler = async (request, response) => {
  const id = parseId(request.params.id, response, "playlist");
  if (!id) return;

  const parsed = addPlaylistTrackSchema.safeParse(request.body);
  if (!parsed.success) {
    validationError(response, parsed.error.issues);
    return;
  }

  const ownerId = currentUserId(request);
  const playlistId = new mongoose.Types.ObjectId(id);
  const session = await mongoose.startSession();
  let result:
    | { status: 201; data: { playlistId: string; trackId: string; position: number } }
    | { status: 404; error: string }
    | { status: 400 | 409; error: string }
    | { status: 422; error: string }
    | undefined;

  try {
    await session.withTransaction(async () => {
      const playlist = await PlaylistModel.findOne({ _id: playlistId, ownerId })
        .session(session)
        .exec();
      if (!playlist) {
        result = { status: 404, error: "Playlist not found" };
        return;
      }

      const trackId = new mongoose.Types.ObjectId(parsed.data.trackId);
      const trackExists = await TrackModel.exists({ _id: trackId }).session(session);
      if (!trackExists) {
        result = { status: 422, error: "Track not found" };
        return;
      }

      const existing = await PlaylistTrackModel.findOne({ playlistId, trackId })
        .session(session)
        .exec();
      if (existing) {
        result = { status: 409, error: "Track is already in this playlist" };
        return;
      }

      const entries = await PlaylistTrackModel.find({ playlistId })
        .sort({ position: 1 })
        .session(session)
        .exec();
      const position = parsed.data.position ?? entries.length;
      if (position > entries.length) {
        result = {
          status: 400,
          error: "Position must be between 0 and the playlist track count",
        };
        return;
      }

      for (let index = entries.length - 1; index >= position; index -= 1) {
        const entry = entries[index];
        if (!entry) continue;
        entry.position += 1;
        await entry.save({ session });
      }

      await PlaylistTrackModel.create(
        [{ playlistId, trackId, position, addedBy: ownerId }],
        { session },
      );
      await PlaylistModel.updateOne({ _id: playlistId }, { $set: { updatedAt: new Date() } })
        .session(session)
        .exec();

      result = {
        status: 201,
        data: { playlistId: id, trackId: parsed.data.trackId, position },
      };
    });
  } finally {
    await session.endSession();
  }

  if (!result) throw new Error("Playlist track operation completed without a result");
  if ("error" in result) {
    response.status(result.status).json({ error: result.error });
    return;
  }
  response.status(result.status).json({ data: result.data });
};

export const removeTrackFromPlaylist: RequestHandler = async (request, response) => {
  const id = parseId(request.params.id, response, "playlist");
  if (!id) return;
  const trackId = parseId(request.params.trackId, response, "track");
  if (!trackId) return;

  const ownerId = currentUserId(request);
  const playlistId = new mongoose.Types.ObjectId(id);
  const trackObjectId = new mongoose.Types.ObjectId(trackId);
  const session = await mongoose.startSession();
  let result: { status: 204 } | { status: 404; error: string } | undefined;

  try {
    await session.withTransaction(async () => {
      const playlist = await PlaylistModel.findOne({ _id: playlistId, ownerId })
        .session(session)
        .exec();
      if (!playlist) {
        result = { status: 404, error: "Playlist not found" };
        return;
      }

      const entry = await PlaylistTrackModel.findOne({ playlistId, trackId: trackObjectId })
        .session(session)
        .exec();
      if (!entry) {
        result = { status: 404, error: "Track not found in playlist" };
        return;
      }

      const removedPosition = entry.position;
      await entry.deleteOne({ session });
      const followingEntries = await PlaylistTrackModel.find({
        playlistId,
        position: { $gt: removedPosition },
      })
        .sort({ position: 1 })
        .session(session)
        .exec();

      for (const followingEntry of followingEntries) {
        followingEntry.position -= 1;
        await followingEntry.save({ session });
      }

      await PlaylistModel.updateOne({ _id: playlistId }, { $set: { updatedAt: new Date() } })
        .session(session)
        .exec();
      result = { status: 204 };
    });
  } finally {
    await session.endSession();
  }

  if (!result) throw new Error("Playlist track removal completed without a result");
  if ("error" in result) {
    response.status(result.status).json({ error: result.error });
    return;
  }
  response.status(204).end();
};

export const reorderPlaylistTracks: RequestHandler = async (request, response) => {
  const id = parseId(request.params.id, response, "playlist");
  if (!id) return;

  const parsed = reorderPlaylistTracksSchema.safeParse(request.body);
  if (!parsed.success) {
    validationError(response, parsed.error.issues);
    return;
  }

  const ownerId = currentUserId(request);
  const playlistId = new mongoose.Types.ObjectId(id);
  const session = await mongoose.startSession();
  let result:
    | { status: 200; data: { playlistId: string; trackIds: string[] } }
    | { status: 404; error: string }
    | { status: 400; error: string }
    | undefined;

  try {
    await session.withTransaction(async () => {
      const playlist = await PlaylistModel.findOne({ _id: playlistId, ownerId })
        .session(session)
        .exec();
      if (!playlist) {
        result = { status: 404, error: "Playlist not found" };
        return;
      }

      const entries = await PlaylistTrackModel.find({ playlistId })
        .session(session)
        .exec();
      const currentIds = new Set(entries.map((entry) => entry.trackId.toString()));
      if (
        entries.length !== parsed.data.trackIds.length ||
        parsed.data.trackIds.some((trackId) => !currentIds.has(trackId))
      ) {
        result = {
          status: 400,
          error: "trackIds must contain every playlist track exactly once",
        };
        return;
      }

      const entriesByTrackId = new Map(
        entries.map((entry) => [entry.trackId.toString(), entry]),
      );
      for (const [index, trackId] of parsed.data.trackIds.entries()) {
        const entry = entriesByTrackId.get(trackId);
        if (!entry) continue;
        await PlaylistTrackModel.updateOne(
          { _id: entry._id },
          { $set: { position: -(index + 1) } },
          { session },
        ).exec();
      }
      for (const [position, trackId] of parsed.data.trackIds.entries()) {
        const entry = entriesByTrackId.get(trackId);
        if (!entry) continue;
        await PlaylistTrackModel.updateOne(
          { _id: entry._id },
          { $set: { position } },
          { session, runValidators: true },
        ).exec();
      }

      await PlaylistModel.updateOne({ _id: playlistId }, { $set: { updatedAt: new Date() } })
        .session(session)
        .exec();
      result = {
        status: 200,
        data: { playlistId: id, trackIds: parsed.data.trackIds },
      };
    });
  } finally {
    await session.endSession();
  }

  if (!result) throw new Error("Playlist track reorder completed without a result");
  if ("error" in result) {
    response.status(result.status).json({ error: result.error });
    return;
  }
  response.status(result.status).json({ data: result.data });
};
