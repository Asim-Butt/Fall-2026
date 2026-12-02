import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import multer from "multer";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import path from "path";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { promises as fsp } from "fs";
import { fileURLToPath } from "url";
import { pool } from "./db.js";

dotenv.config();

export const app = express();
const PORT = Number(process.env.PORT) || 3000;
const jwtSecretFromEnv = process.env.JWT_SECRET;

if (!jwtSecretFromEnv) {
  throw new Error("JWT_SECRET is not set. Add it to your .env file.");
}

const JWT_SECRET: string = jwtSecretFromEnv;

type AuthUser = { userId: number; username: string; email: string };
type AuthenticatedRequest = express.Request & { user?: AuthUser };

const ALLOWED_STEM_TYPES = ["Drums", "Bass", "Vocals", "Guitar", "Keys", "Percussion", "Synth", "Other"];
const REMIX_SECTIONS = ["Full track", "Intro", "Verse", "Chorus", "Bridge", "Drop", "Outro"];

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const uploadsDirectory = path.join(currentDirectory, "../uploads");

/* SECURITY: helmet security headers */

app.use(helmet());

/* SECURITY: CORS restricted to known frontend origins */

app.use(
  cors({
    origin: process.env.ALLOWED_ORIGINS?.split(",") ?? "http://localhost:5173",
  })
);

app.use(express.json());

/* SECURITY: rate limiting */

const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: { message: "Too many attempts. Try again in 15 minutes." },
});

app.use(generalLimiter);
app.use("/api/auth/login", authLimiter);
app.use("/api/auth/register", authLimiter);

app.use("/uploads", express.static(uploadsDirectory));

/* Helpers */

function fail(response: express.Response, status: number, message: string) {
  response.status(status).json({ message });
}

function toId(value: string | string[] | undefined) {
  const parsed = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function removeUpload(url: string | null | undefined) {
  if (!url) return;
  const filePath = path.join(uploadsDirectory, path.basename(url));
  fsp.unlink(filePath).catch(() => {
    /* file already gone */
  });
}

async function notify(
  userId: number | null | undefined,
  type: string,
  message: string,
  trackId: number | null
) {
  if (!userId) return;

  try {
    await pool.query(
      `
      INSERT INTO notifications (user_id, type, message, track_id)
      VALUES ($1, $2, $3, $4)
      `,
      [userId, type, message, trackId]
    );
  } catch (error) {
    console.error("Unable to create notification:", error);
  }
}

/* Authentication middleware */

function authenticateToken(
  request: AuthenticatedRequest,
  response: express.Response,
  next: express.NextFunction
) {
  const header = request.headers.authorization;
  if (!header) return fail(response, 401, "Authentication required");
  try {
    request.user = jwt.verify(header.replace("Bearer ", ""), JWT_SECRET) as AuthUser;
    next();
  } catch {
    fail(response, 401, "Invalid token");
  }
}

function optionalAuth(
  request: AuthenticatedRequest,
  _response: express.Response,
  next: express.NextFunction
) {
  const header = request.headers.authorization;
  if (header) {
    try {
      request.user = jwt.verify(header.replace("Bearer ", ""), JWT_SECRET) as AuthUser;
    } catch {
      /* treat as logged out */
    }
  }
  next();
}

/* Audio storage */

const storage = multer.diskStorage({
  destination: (_request, _file, callback) => callback(null, uploadsDirectory),
  filename: (_request, file, callback) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9.-]/g, "-");
    callback(null, `${Date.now()}-${safeName}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_request, file, callback) => {
    const allowedTypes = ["audio/mpeg", "audio/wav", "audio/x-wav", "audio/wave"];
    const name = file.originalname.toLowerCase();
    const validExtension = name.endsWith(".mp3") || name.endsWith(".wav");
    if (allowedTypes.includes(file.mimetype) || validExtension) {
      callback(null, true);
      return;
    }
    callback(new Error("Only MP3 and WAV files are allowed"));
  },
});

/* Server health */

app.get("/", (_request, response) => {
  response.json({ message: "Leep server is running" });
});

app.get("/db-test", async (_request, response) => {
  try {
    const result = await pool.query(
      "SELECT current_database() AS database, NOW() AS connected_at"
    );
    response.json({
      message: "PostgreSQL connection successful",
      database: result.rows[0].database,
      connectedAt: result.rows[0].connected_at,
    });
  } catch (error) {
    console.error("Database connection error:", error);
    fail(response, 500, "PostgreSQL connection failed");
  }
});

/* SEARCH AND FILTERING: tracks list (search, genre, sort) */

app.get("/api/tracks", async (request, response) => {
  try {
    const search =
      typeof request.query.search === "string" ? request.query.search.trim() : "";
    const genre =
      typeof request.query.genre === "string" ? request.query.genre.trim() : "";
    const sortBy =
      typeof request.query.sortBy === "string" ? request.query.sortBy : "newest";

    const conditions: string[] = [];
    const values: string[] = [];

    if (search) {
      values.push(`%${search}%`);
      const index = `$${values.length}`;
      conditions.push(
        `(tracks.title ILIKE ${index} OR tracks.artist_name ILIKE ${index})`
      );
    }

    if (genre && genre !== "All") {
      values.push(genre);
      conditions.push(`tracks.genre = $${values.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    let orderBy = "tracks.created_at DESC";
    if (sortBy === "oldest") orderBy = "tracks.created_at ASC";
    else if (sortBy === "most_remixed") orderBy = "remix_count DESC, tracks.created_at DESC";
    else if (sortBy === "most_voted") orderBy = "vote_count DESC, tracks.created_at DESC";

    const result = await pool.query(
      `
      SELECT
        tracks.*,
        COUNT(DISTINCT remixes.id)::INTEGER AS remix_count,
        COUNT(DISTINCT remix_votes.id)::INTEGER AS vote_count
      FROM tracks
      LEFT JOIN remixes
        ON remixes.track_id = tracks.id
       AND remixes.status = 'approved'
      LEFT JOIN remix_votes
        ON remix_votes.remix_id = remixes.id
      ${whereClause}
      GROUP BY tracks.id
      ORDER BY ${orderBy}
      `,
      values
    );

    response.json(result.rows);
  } catch (error) {
    console.error("Unable to retrieve tracks:", error);
    fail(response, 500, "Unable to retrieve tracks");
  }
});

/* Create track using an audio URL (login required) */

app.post(
  "/api/tracks",
  authenticateToken,
  async (request: AuthenticatedRequest, response) => {
    try {
      const { title, artistName, genre, audioUrl } = request.body;
      if (!title?.trim() || !artistName?.trim() || !genre?.trim()) {
        return fail(response, 400, "Title, artist name, and genre are required");
      }
      const result = await pool.query(
        `
        INSERT INTO tracks (title, artist_name, genre, audio_url, user_id)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING *
        `,
        [title.trim(), artistName.trim(), genre.trim(), audioUrl?.trim() || null, request.user?.userId]
      );
      response.status(201).json({ message: "Track created successfully", track: result.rows[0] });
    } catch (error) {
      console.error("Unable to create track:", error);
      fail(response, 500, "Unable to create track");
    }
  }
);

/* SWF1: Upload original audio */

app.post(
  "/api/tracks/upload",
  authenticateToken,
  upload.single("audioFile"),
  async (request: AuthenticatedRequest, response) => {
    try {
      const { title, artistName, genre } = request.body;
      const userId = request.user?.userId;

      if (!userId || !title?.trim() || !artistName?.trim() || !genre?.trim() || !request.file) {
        return fail(response, 400, "Title, artist name, genre, and audio file are required");
      }

      const result = await pool.query(
        `
        INSERT INTO tracks (title, artist_name, genre, audio_url, user_id)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING *
        `,
        [title.trim(), artistName.trim(), genre.trim(), `/uploads/${request.file.filename}`, userId]
      );

      response.status(201).json({ message: "Track uploaded successfully", track: result.rows[0] });
    } catch (error) {
      console.error("Unable to upload track:", error);
      fail(response, 500, "Unable to upload track");
    }
  }
);

/* CONTENT MANAGEMENT: update track (owner only) */

app.put(
  "/api/tracks/:trackId",
  authenticateToken,
  async (request: AuthenticatedRequest, response) => {
    try {
      const trackId = toId(request.params.trackId);
      const userId = request.user?.userId;
      const { title, artistName, genre } = request.body;

      if (!trackId) return fail(response, 400, "Invalid track ID");
      if (!title?.trim() || !artistName?.trim() || !genre?.trim()) {
        return fail(response, 400, "Title, artist name, and genre are required");
      }

      const existing = await pool.query("SELECT id, user_id FROM tracks WHERE id = $1", [trackId]);
      if (existing.rows.length === 0) return fail(response, 404, "Track not found");
      if (existing.rows[0].user_id !== userId) return fail(response, 403, "You do not own this track");

      const result = await pool.query(
        `
        UPDATE tracks
        SET title = $1, artist_name = $2, genre = $3
        WHERE id = $4
        RETURNING *
        `,
        [title.trim(), artistName.trim(), genre.trim(), trackId]
      );

      response.json({ message: "Track updated successfully", track: result.rows[0] });
    } catch (error) {
      console.error("Unable to update track:", error);
      fail(response, 500, "Unable to update track");
    }
  }
);

/* AUTHORIZATION: delete track (owner only) */

app.delete(
  "/api/tracks/:trackId",
  authenticateToken,
  async (request: AuthenticatedRequest, response) => {
    try {
      const trackId = toId(request.params.trackId);
      const userId = request.user?.userId;

      if (!trackId) return fail(response, 400, "Invalid track ID");

      const trackResult = await pool.query(
        "SELECT id, user_id, audio_url FROM tracks WHERE id = $1",
        [trackId]
      );
      if (trackResult.rows.length === 0) return fail(response, 404, "Track not found");

      const track = trackResult.rows[0];
      if (track.user_id !== userId) return fail(response, 403, "You do not own this track");

      const remixFiles = await pool.query("SELECT id, remix_url FROM remixes WHERE track_id = $1", [trackId]);
      const stemFiles = await pool.query("SELECT stem_url FROM track_stems WHERE track_id = $1", [trackId]);

      await pool.query("DELETE FROM comments WHERE track_id = $1", [trackId]);

      for (const remix of remixFiles.rows) {
        await pool.query("DELETE FROM remix_votes WHERE remix_id = $1", [remix.id]);
      }

      await pool.query("DELETE FROM remixes WHERE track_id = $1", [trackId]);
      await pool.query("DELETE FROM track_stems WHERE track_id = $1", [trackId]);
      await pool.query("DELETE FROM notifications WHERE track_id = $1", [trackId]);
      await pool.query(
        "UPDATE artist_profiles SET featured_track_id = NULL WHERE featured_track_id = $1",
        [trackId]
      );
      await pool.query("DELETE FROM tracks WHERE id = $1", [trackId]);

      removeUpload(track.audio_url);
      remixFiles.rows.forEach((remix) => removeUpload(remix.remix_url));
      stemFiles.rows.forEach((stem) => removeUpload(stem.stem_url));

      response.json({ message: "Track deleted successfully" });
    } catch (error) {
      console.error("Unable to delete track:", error);
      fail(response, 500, "Unable to delete track");
    }
  }
);

/* MULTI-STEM: list stems for a track */

app.get("/api/tracks/:trackId/stems", async (request, response) => {
  try {
    const trackId = toId(request.params.trackId);
    if (!trackId) return fail(response, 400, "Invalid track ID");

    const trackResult = await pool.query("SELECT id FROM tracks WHERE id = $1", [trackId]);
    if (trackResult.rows.length === 0) return fail(response, 404, "Track not found");

    const result = await pool.query(
      `
      SELECT id, track_id, user_id, stem_type, stem_url, created_at
      FROM track_stems
      WHERE track_id = $1
      ORDER BY created_at ASC
      `,
      [trackId]
    );

    response.json(result.rows);
  } catch (error) {
    console.error("Unable to load stems:", error);
    fail(response, 500, "Unable to load stems");
  }
});

/* MULTI-STEM: upload a stem (track owner only) */

app.post(
  "/api/tracks/:trackId/stems",
  authenticateToken,
  upload.single("audioFile"),
  async (request: AuthenticatedRequest, response) => {
    try {
      const trackId = toId(request.params.trackId);
      const userId = request.user?.userId;
      const { stemType } = request.body;

      if (!trackId) return fail(response, 400, "Invalid track ID");
      if (!userId || !request.file) return fail(response, 400, "Stem type and audio file are required");
      if (!stemType || !ALLOWED_STEM_TYPES.includes(stemType)) {
        return fail(
          response,
          400,
          "Stem type must be one of: Drums, Bass, Vocals, Guitar, Keys, Percussion, Synth, Other"
        );
      }

      const trackResult = await pool.query("SELECT id, user_id FROM tracks WHERE id = $1", [trackId]);
      if (trackResult.rows.length === 0) return fail(response, 404, "Track not found");
      if (trackResult.rows[0].user_id !== userId) {
        return fail(response, 403, "Only the track owner can add stems");
      }

      const duplicate = await pool.query(
        "SELECT id FROM track_stems WHERE track_id = $1 AND stem_type = $2",
        [trackId, stemType]
      );
      if (duplicate.rows.length > 0) {
        return fail(
          response,
          409,
          `This track already has a ${stemType} stem. Delete it first to replace it.`
        );
      }

      const result = await pool.query(
        `
        INSERT INTO track_stems (track_id, user_id, stem_type, stem_url)
        VALUES ($1, $2, $3, $4)
        RETURNING *
        `,
        [trackId, userId, stemType, `/uploads/${request.file.filename}`]
      );

      response.status(201).json({ message: "Stem uploaded successfully", stem: result.rows[0] });
    } catch (error) {
      console.error("Unable to upload stem:", error);
      fail(response, 500, "Unable to upload stem");
    }
  }
);

/* MULTI-STEM: delete a stem (owner only) */

app.delete(
  "/api/stems/:stemId",
  authenticateToken,
  async (request: AuthenticatedRequest, response) => {
    try {
      const stemId = toId(request.params.stemId);
      const userId = request.user?.userId;

      if (!stemId) return fail(response, 400, "Invalid stem ID");

      const stemResult = await pool.query(
        "SELECT id, user_id, stem_url FROM track_stems WHERE id = $1",
        [stemId]
      );
      if (stemResult.rows.length === 0) return fail(response, 404, "Stem not found");

      const stem = stemResult.rows[0];
      if (stem.user_id !== userId) return fail(response, 403, "You do not own this stem");

      await pool.query("DELETE FROM track_stems WHERE id = $1", [stemId]);
      removeUpload(stem.stem_url);

      response.json({ message: "Stem deleted successfully" });
    } catch (error) {
      console.error("Unable to delete stem:", error);
      fail(response, 500, "Unable to delete stem");
    }
  }
);

/* SWF3 and SWF5: remixes with votes (approval aware) */

app.get(
  "/api/tracks/:trackId/remixes",
  optionalAuth,
  async (request: AuthenticatedRequest, response) => {
    try {
      const trackId = toId(request.params.trackId);
      const viewerId = request.user?.userId ?? null;

      if (!trackId) return fail(response, 400, "Invalid original track ID");

      const originalTrack = await pool.query("SELECT id FROM tracks WHERE id = $1", [trackId]);
      if (originalTrack.rows.length === 0) return fail(response, 404, "Original track not found");

      const result = await pool.query(
        `
        SELECT
          remixes.id,
          remixes.track_id,
          remixes.remix_title,
          remixes.remixer_name,
          remixes.remix_url,
          remixes.user_id,
          remixes.status,
          remixes.section_label,
          remixes.created_at,
          tracks.title AS original_track_title,
          tracks.artist_name AS original_artist_name,
          COUNT(remix_votes.id)::INTEGER AS vote_count,
          BOOL_OR(remix_votes.user_id = $2) AS has_voted
        FROM remixes
        INNER JOIN tracks ON tracks.id = remixes.track_id
        LEFT JOIN remix_votes ON remix_votes.remix_id = remixes.id
        WHERE remixes.track_id = $1
          AND (
            remixes.status = 'approved'
            OR remixes.user_id = $2
            OR tracks.user_id = $2
          )
        GROUP BY remixes.id, tracks.title, tracks.artist_name
        ORDER BY vote_count DESC, remixes.created_at DESC
        `,
        [trackId, viewerId]
      );

      response.json(
        result.rows.map((row) => ({ ...row, hasVoted: row.has_voted === true }))
      );
    } catch (error) {
      console.error("Unable to load remixes:", error);
      fail(response, 500, "Unable to load remixes");
    }
  }
);

/* SWF3: upload remix (pending unless uploaded by the track owner) */

app.post(
  "/api/tracks/:trackId/remixes",
  authenticateToken,
  upload.single("audioFile"),
  async (request: AuthenticatedRequest, response) => {
    try {
      const trackId = toId(request.params.trackId);
      const { remixTitle, remixerName, sectionLabel } = request.body;
      const userId = request.user?.userId;

      if (!trackId) return fail(response, 400, "Invalid original track ID");

      if (!userId || !remixTitle?.trim() || !remixerName?.trim() || !request.file) {
        return fail(response, 400, "Remix title, remixer name, and audio file are required");
      }

      const selectedSection = sectionLabel || "Full track";
      if (!REMIX_SECTIONS.includes(selectedSection)) {
        return fail(response, 400, "Invalid remix section");
      }

      const originalResult = await pool.query(
        "SELECT id, title, artist_name, user_id FROM tracks WHERE id = $1",
        [trackId]
      );
      if (originalResult.rows.length === 0) {
        return fail(response, 404, "The selected original track does not exist");
      }

      const original = originalResult.rows[0];
      const initialStatus = original.user_id === userId ? "approved" : "pending";

      const remixResult = await pool.query(
        `
        INSERT INTO remixes (
          track_id, remix_title, remixer_name, remix_url, user_id, status, section_label
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING *
        `,
        [
          trackId,
          remixTitle.trim(),
          remixerName.trim(),
          `/uploads/${request.file.filename}`,
          userId,
          initialStatus,
          selectedSection,
        ]
      );

      if (initialStatus === "pending") {
        await notify(
          original.user_id,
          "remix_submitted",
          `${remixerName.trim()} submitted the remix "${remixTitle.trim()}" on your track "${original.title}". Review it in the remixes list.`,
          trackId
        );
      }

      response.status(201).json({
        message: "Remix uploaded successfully",
        remix: {
          ...remixResult.rows[0],
          original_track_title: original.title,
          original_artist_name: original.artist_name,
          vote_count: 0,
        },
        attribution: {
          remixTitle: remixTitle.trim(),
          remixerName: remixerName.trim(),
          originalTrackId: original.id,
          originalTrackTitle: original.title,
          originalArtistName: original.artist_name,
        },
      });
    } catch (error) {
      console.error("Unable to upload remix:", error);
      fail(response, 500, "Unable to upload remix");
    }
  }
);

/* CONTENT MANAGEMENT: update remix (owner only) */

app.put(
  "/api/remixes/:remixId",
  authenticateToken,
  async (request: AuthenticatedRequest, response) => {
    try {
      const remixId = toId(request.params.remixId);
      const userId = request.user?.userId;
      const { remixTitle, remixerName } = request.body;

      if (!remixId) return fail(response, 400, "Invalid remix ID");
      if (!remixTitle?.trim() || !remixerName?.trim()) {
        return fail(response, 400, "Remix title and remixer name are required");
      }

      const existing = await pool.query("SELECT id, user_id FROM remixes WHERE id = $1", [remixId]);
      if (existing.rows.length === 0) return fail(response, 404, "Remix not found");
      if (existing.rows[0].user_id !== userId) return fail(response, 403, "You do not own this remix");

      const result = await pool.query(
        `
        UPDATE remixes
        SET remix_title = $1, remixer_name = $2
        WHERE id = $3
        RETURNING *
        `,
        [remixTitle.trim(), remixerName.trim(), remixId]
      );

      response.json({ message: "Remix updated successfully", remix: result.rows[0] });
    } catch (error) {
      console.error("Unable to update remix:", error);
      fail(response, 500, "Unable to update remix");
    }
  }
);

/* APPROVAL WORKFLOW: approve or reject a remix (track owner only) */

app.put(
  "/api/remixes/:remixId/status",
  authenticateToken,
  async (request: AuthenticatedRequest, response) => {
    try {
      const remixId = toId(request.params.remixId);
      const userId = request.user?.userId;
      const { status } = request.body;

      if (!remixId) return fail(response, 400, "Invalid remix ID");
      if (status !== "approved" && status !== "rejected") {
        return fail(response, 400, "Status must be approved or rejected");
      }

      const remixResult = await pool.query(
        `
        SELECT
          remixes.id,
          remixes.user_id AS remixer_id,
          remixes.remix_title,
          remixes.track_id,
          tracks.title AS track_title,
          tracks.user_id AS track_owner_id
        FROM remixes
        INNER JOIN tracks ON tracks.id = remixes.track_id
        WHERE remixes.id = $1
        `,
        [remixId]
      );
      if (remixResult.rows.length === 0) return fail(response, 404, "Remix not found");

      const remix = remixResult.rows[0];

      if (remix.track_owner_id !== userId) {
        return fail(response, 403, "Only the original track owner can approve or reject remixes");
      }

      const result = await pool.query(
        "UPDATE remixes SET status = $1 WHERE id = $2 RETURNING *",
        [status, remixId]
      );

      if (remix.remixer_id !== userId) {
        await notify(
          remix.remixer_id,
          `remix_${status}`,
          `Your remix "${remix.remix_title}" on "${remix.track_title}" was ${status}.`,
          remix.track_id
        );
      }

      response.json({ message: `Remix ${status} successfully`, remix: result.rows[0] });
    } catch (error) {
      console.error("Unable to update remix status:", error);
      fail(response, 500, "Unable to update remix status");
    }
  }
);

/* AUTHORIZATION: delete remix (owner only) */

app.delete(
  "/api/remixes/:remixId",
  authenticateToken,
  async (request: AuthenticatedRequest, response) => {
    try {
      const remixId = toId(request.params.remixId);
      const userId = request.user?.userId;

      if (!remixId) return fail(response, 400, "Invalid remix ID");

      const remixResult = await pool.query(
        "SELECT id, user_id, remix_url FROM remixes WHERE id = $1",
        [remixId]
      );
      if (remixResult.rows.length === 0) return fail(response, 404, "Remix not found");

      const remix = remixResult.rows[0];
      if (remix.user_id !== userId) return fail(response, 403, "You do not own this remix");

      await pool.query("DELETE FROM remix_votes WHERE remix_id = $1", [remixId]);
      await pool.query("DELETE FROM remixes WHERE id = $1", [remixId]);
      removeUpload(remix.remix_url);

      response.json({ message: "Remix deleted successfully" });
    } catch (error) {
      console.error("Unable to delete remix:", error);
      fail(response, 500, "Unable to delete remix");
    }
  }
);

/* SWF4: artist EPK profiles */

const PROFILE_SELECT = `
  SELECT
    artist_profiles.id,
    artist_profiles.artist_name,
    artist_profiles.bio,
    artist_profiles.social_link,
    artist_profiles.featured_track_id,
    artist_profiles.user_id,
    artist_profiles.created_at,
    artist_profiles.updated_at,
    tracks.title AS featured_track_title,
    tracks.artist_name AS featured_track_artist,
    tracks.audio_url AS featured_track_audio_url
  FROM artist_profiles
  LEFT JOIN tracks ON tracks.id = artist_profiles.featured_track_id
`;

app.get("/api/profiles", async (_request, response) => {
  try {
    const result = await pool.query(
      `${PROFILE_SELECT} ORDER BY artist_profiles.updated_at DESC`
    );
    response.json(result.rows);
  } catch (error) {
    console.error("Unable to retrieve profiles:", error);
    fail(response, 500, "Unable to retrieve artist profiles");
  }
});

app.get("/api/profiles/:profileId", async (request, response) => {
  try {
    const profileId = toId(request.params.profileId);
    if (!profileId) return fail(response, 400, "Invalid profile ID");

    const result = await pool.query(
      `${PROFILE_SELECT} WHERE artist_profiles.id = $1`,
      [profileId]
    );
    if (result.rows.length === 0) return fail(response, 404, "Artist profile not found");

    response.json(result.rows[0]);
  } catch (error) {
    console.error("Unable to retrieve profile:", error);
    fail(response, 500, "Unable to retrieve artist profile");
  }
});

app.post(
  "/api/profiles",
  authenticateToken,
  async (request: AuthenticatedRequest, response) => {
    try {
      const { artistName, bio, socialLink, featuredTrackId } = request.body;
      const userId = request.user?.userId;

      if (!userId || !artistName?.trim() || !bio?.trim()) {
        return fail(response, 400, "Artist name and bio are required");
      }

      if (socialLink && !socialLink.startsWith("http://") && !socialLink.startsWith("https://")) {
        return fail(response, 400, "Social link must begin with http:// or https://");
      }

      let selectedTrackId: number | null = null;

      if (featuredTrackId) {
        selectedTrackId = Number(featuredTrackId);
        if (!Number.isInteger(selectedTrackId) || selectedTrackId <= 0) {
          return fail(response, 400, "Invalid featured track ID");
        }
        const trackResult = await pool.query("SELECT id FROM tracks WHERE id = $1", [selectedTrackId]);
        if (trackResult.rows.length === 0) return fail(response, 404, "Featured track does not exist");
      }

      const result = await pool.query(
        `
        INSERT INTO artist_profiles (artist_name, bio, social_link, featured_track_id, user_id)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING *
        `,
        [artistName.trim(), bio.trim(), socialLink?.trim() || null, selectedTrackId, userId]
      );

      response.status(201).json({
        message: "Artist profile created successfully",
        profile: result.rows[0],
      });
    } catch (error: unknown) {
      console.error("Unable to create profile:", error);
      if ((error as { code?: string }).code === "23505") {
        return fail(response, 409, "A profile already exists for this artist name");
      }
      fail(response, 500, "Unable to create artist profile");
    }
  }
);

/* CONTENT MANAGEMENT: update profile (owner only) */

app.put(
  "/api/profiles/:profileId",
  authenticateToken,
  async (request: AuthenticatedRequest, response) => {
    try {
      const profileId = toId(request.params.profileId);
      const userId = request.user?.userId;
      const { artistName, bio, socialLink, featuredTrackId } = request.body;

      if (!profileId) return fail(response, 400, "Invalid profile ID");
      if (!artistName?.trim() || !bio?.trim()) {
        return fail(response, 400, "Artist name and bio are required");
      }
      if (socialLink && !socialLink.startsWith("http://") && !socialLink.startsWith("https://")) {
        return fail(response, 400, "Social link must begin with http:// or https://");
      }

      let selectedTrackId: number | null = null;

      if (featuredTrackId) {
        selectedTrackId = Number(featuredTrackId);
        if (!Number.isInteger(selectedTrackId) || selectedTrackId <= 0) {
          return fail(response, 400, "Invalid featured track ID");
        }
      }

      const existing = await pool.query(
        "SELECT id, user_id FROM artist_profiles WHERE id = $1",
        [profileId]
      );
      if (existing.rows.length === 0) return fail(response, 404, "Artist profile not found");
      if (existing.rows[0].user_id !== userId) return fail(response, 403, "You do not own this profile");

      const result = await pool.query(
        `
        UPDATE artist_profiles
        SET
          artist_name = $1,
          bio = $2,
          social_link = $3,
          featured_track_id = $4,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $5
        RETURNING *
        `,
        [artistName.trim(), bio.trim(), socialLink?.trim() || null, selectedTrackId, profileId]
      );

      response.json({
        message: "Artist profile updated successfully",
        profile: result.rows[0],
      });
    } catch (error: unknown) {
      console.error("Unable to update profile:", error);
      if ((error as { code?: string }).code === "23505") {
        return fail(response, 409, "A profile already exists for this artist name");
      }
      fail(response, 500, "Unable to update artist profile");
    }
  }
);

/* AUTHORIZATION: delete profile (owner only) */

app.delete(
  "/api/profiles/:profileId",
  authenticateToken,
  async (request: AuthenticatedRequest, response) => {
    try {
      const profileId = toId(request.params.profileId);
      const userId = request.user?.userId;

      if (!profileId) return fail(response, 400, "Invalid profile ID");

      const profileResult = await pool.query(
        "SELECT id, user_id FROM artist_profiles WHERE id = $1",
        [profileId]
      );
      if (profileResult.rows.length === 0) return fail(response, 404, "Artist profile not found");
      if (profileResult.rows[0].user_id !== userId) {
        return fail(response, 403, "You do not own this profile");
      }

      await pool.query("DELETE FROM artist_profiles WHERE id = $1", [profileId]);

      response.json({ message: "Artist profile deleted successfully" });
    } catch (error) {
      console.error("Unable to delete profile:", error);
      fail(response, 500, "Unable to delete artist profile");
    }
  }
);

/* SWF5: track feedback (comments) */

app.get("/api/tracks/:trackId/comments", async (request, response) => {
  try {
    const trackId = toId(request.params.trackId);
    if (!trackId) return fail(response, 400, "Invalid track ID");

    const trackResult = await pool.query("SELECT id FROM tracks WHERE id = $1", [trackId]);
    if (trackResult.rows.length === 0) return fail(response, 404, "Track not found");

    const result = await pool.query(
      `
      SELECT id, track_id, author_name, comment_text, user_id, created_at
      FROM comments
      WHERE track_id = $1
      ORDER BY created_at DESC
      `,
      [trackId]
    );

    response.json(result.rows);
  } catch (error) {
    console.error("Unable to retrieve comments:", error);
    fail(response, 500, "Unable to retrieve comments");
  }
});

app.post(
  "/api/tracks/:trackId/comments",
  authenticateToken,
  async (request: AuthenticatedRequest, response) => {
    try {
      const trackId = toId(request.params.trackId);
      const { authorName, commentText } = request.body;
      const userId = request.user?.userId;

      if (!trackId) return fail(response, 400, "Invalid track ID");
      if (!userId || !authorName?.trim() || !commentText?.trim()) {
        return fail(response, 400, "Author name and comment are required");
      }
      if (authorName.trim().length > 100) {
        return fail(response, 400, "Author name must be 100 characters or fewer");
      }
      if (commentText.trim().length > 500) {
        return fail(response, 400, "Comment must be 500 characters or fewer");
      }

      const trackResult = await pool.query(
        "SELECT id, user_id, title FROM tracks WHERE id = $1",
        [trackId]
      );
      if (trackResult.rows.length === 0) return fail(response, 404, "Track not found");

      const result = await pool.query(
        `
        INSERT INTO comments (track_id, author_name, comment_text, user_id)
        VALUES ($1, $2, $3, $4)
        RETURNING *
        `,
        [trackId, authorName.trim(), commentText.trim(), userId]
      );

      const commentedTrack = trackResult.rows[0];

      if (commentedTrack.user_id !== userId) {
        await notify(
          commentedTrack.user_id,
          "new_comment",
          `${authorName.trim()} left feedback on your track "${commentedTrack.title}".`,
          trackId
        );
      }

      response.status(201).json({
        message: "Feedback submitted successfully",
        comment: result.rows[0],
      });
    } catch (error) {
      console.error("Unable to submit feedback:", error);
      fail(response, 500, "Unable to submit feedback");
    }
  }
);

/* CONTENT MANAGEMENT: update comment (owner only) */

app.put(
  "/api/comments/:commentId",
  authenticateToken,
  async (request: AuthenticatedRequest, response) => {
    try {
      const commentId = toId(request.params.commentId);
      const userId = request.user?.userId;
      const { commentText } = request.body;

      if (!commentId) return fail(response, 400, "Invalid comment ID");
      if (!commentText?.trim()) return fail(response, 400, "Comment is required");
      if (commentText.trim().length > 500) {
        return fail(response, 400, "Comment must be 500 characters or fewer");
      }

      const existing = await pool.query("SELECT id, user_id FROM comments WHERE id = $1", [commentId]);
      if (existing.rows.length === 0) return fail(response, 404, "Comment not found");
      if (existing.rows[0].user_id !== userId) return fail(response, 403, "You do not own this comment");

      const result = await pool.query(
        "UPDATE comments SET comment_text = $1 WHERE id = $2 RETURNING *",
        [commentText.trim(), commentId]
      );

      response.json({ message: "Comment updated successfully", comment: result.rows[0] });
    } catch (error) {
      console.error("Unable to update comment:", error);
      fail(response, 500, "Unable to update comment");
    }
  }
);

/* AUTHORIZATION: delete comment (owner only) */

app.delete(
  "/api/comments/:commentId",
  authenticateToken,
  async (request: AuthenticatedRequest, response) => {
    try {
      const commentId = toId(request.params.commentId);
      const userId = request.user?.userId;

      if (!commentId) return fail(response, 400, "Invalid comment ID");

      const commentResult = await pool.query(
        "SELECT id, user_id FROM comments WHERE id = $1",
        [commentId]
      );
      if (commentResult.rows.length === 0) return fail(response, 404, "Comment not found");
      if (commentResult.rows[0].user_id !== userId) {
        return fail(response, 403, "You do not own this comment");
      }

      await pool.query("DELETE FROM comments WHERE id = $1", [commentId]);

      response.json({ message: "Comment deleted successfully" });
    } catch (error) {
      console.error("Unable to delete comment:", error);
      fail(response, 500, "Unable to delete comment");
    }
  }
);

/* SWF5: remix votes (SECURITY: login required, one vote per user) */

app.get(
  "/api/remixes/:remixId/votes",
  optionalAuth,
  async (request: AuthenticatedRequest, response) => {
    try {
      const remixId = toId(request.params.remixId);
      if (!remixId) return fail(response, 400, "Invalid remix ID");

      const remixResult = await pool.query("SELECT id FROM remixes WHERE id = $1", [remixId]);
      if (remixResult.rows.length === 0) return fail(response, 404, "Remix not found");

      const countResult = await pool.query(
        "SELECT COUNT(*)::INTEGER AS vote_count FROM remix_votes WHERE remix_id = $1",
        [remixId]
      );

      let hasVoted = false;
      if (request.user?.userId) {
        const voted = await pool.query(
          "SELECT id FROM remix_votes WHERE remix_id = $1 AND user_id = $2",
          [remixId, request.user.userId]
        );
        hasVoted = voted.rows.length > 0;
      }

      response.json({ remixId, voteCount: countResult.rows[0].vote_count, hasVoted });
    } catch (error) {
      console.error("Unable to retrieve votes:", error);
      fail(response, 500, "Unable to retrieve votes");
    }
  }
);

app.post(
  "/api/remixes/:remixId/votes",
  authenticateToken,
  async (request: AuthenticatedRequest, response) => {
    try {
      const remixId = toId(request.params.remixId);
      const userId = request.user?.userId;

      if (!remixId) return fail(response, 400, "Invalid remix ID");

      const remixResult = await pool.query("SELECT id, status FROM remixes WHERE id = $1", [remixId]);
      if (remixResult.rows.length === 0) return fail(response, 404, "Remix not found");
      if (remixResult.rows[0].status !== "approved") {
        return fail(response, 400, "Only approved remixes can be voted on");
      }

      await pool.query(
        "INSERT INTO remix_votes (remix_id, user_id) VALUES ($1, $2)",
        [remixId, userId]
      );

      const countResult = await pool.query(
        "SELECT COUNT(*)::INTEGER AS vote_count FROM remix_votes WHERE remix_id = $1",
        [remixId]
      );

      response.status(201).json({
        message: "Vote submitted successfully",
        remixId,
        voteCount: countResult.rows[0].vote_count,
      });
    } catch (error: unknown) {
      console.error("Unable to submit vote:", error);
      if ((error as { code?: string }).code === "23505") {
        return fail(response, 409, "You have already voted for this remix");
      }
      fail(response, 500, "Unable to submit vote");
    }
  }
);

app.delete(
  "/api/remixes/:remixId/votes",
  authenticateToken,
  async (request: AuthenticatedRequest, response) => {
    try {
      const remixId = toId(request.params.remixId);

      if (!remixId) return fail(response, 400, "Invalid remix ID");

      const deleteResult = await pool.query(
        "DELETE FROM remix_votes WHERE remix_id = $1 AND user_id = $2 RETURNING id",
        [remixId, request.user?.userId]
      );

      const countResult = await pool.query(
        "SELECT COUNT(*)::INTEGER AS vote_count FROM remix_votes WHERE remix_id = $1",
        [remixId]
      );

      response.json({
        message:
          deleteResult.rows.length > 0
            ? "Vote removed successfully"
            : "No existing vote was found",
        remixId,
        voteCount: countResult.rows[0].vote_count,
      });
    } catch (error) {
      console.error("Unable to remove vote:", error);
      fail(response, 500, "Unable to remove vote");
    }
  }
);

/* NOTIFICATIONS */

app.get(
  "/api/notifications",
  authenticateToken,
  async (request: AuthenticatedRequest, response) => {
    try {
      const userId = request.user?.userId;

      const result = await pool.query(
        `
        SELECT id, user_id, type, message, track_id, is_read, created_at
        FROM notifications
        WHERE user_id = $1
        ORDER BY created_at DESC
        LIMIT 50
        `,
        [userId]
      );

      const unread = await pool.query(
        `
        SELECT COUNT(*)::INTEGER AS unread_count
        FROM notifications
        WHERE user_id = $1 AND is_read = FALSE
        `,
        [userId]
      );

      response.json({
        notifications: result.rows,
        unreadCount: unread.rows[0].unread_count,
      });
    } catch (error) {
      console.error("Unable to load notifications:", error);
      fail(response, 500, "Unable to load notifications");
    }
  }
);

app.put(
  "/api/notifications/read-all",
  authenticateToken,
  async (request: AuthenticatedRequest, response) => {
    try {
      await pool.query(
        "UPDATE notifications SET is_read = TRUE WHERE user_id = $1",
        [request.user?.userId]
      );

      response.json({ message: "All notifications marked as read" });
    } catch (error) {
      console.error("Unable to update notifications:", error);
      fail(response, 500, "Unable to update notifications");
    }
  }
);

app.put(
  "/api/notifications/:notificationId/read",
  authenticateToken,
  async (request: AuthenticatedRequest, response) => {
    try {
      const notificationId = toId(request.params.notificationId);
      if (!notificationId) return fail(response, 400, "Invalid notification ID");

      const result = await pool.query(
        `
        UPDATE notifications
        SET is_read = TRUE
        WHERE id = $1 AND user_id = $2
        RETURNING id
        `,
        [notificationId, request.user?.userId]
      );
      if (result.rows.length === 0) return fail(response, 404, "Notification not found");

      response.json({ message: "Notification marked as read" });
    } catch (error) {
      console.error("Unable to update notification:", error);
      fail(response, 500, "Unable to update notification");
    }
  }
);

app.delete(
  "/api/notifications/:notificationId",
  authenticateToken,
  async (request: AuthenticatedRequest, response) => {
    try {
      const notificationId = toId(request.params.notificationId);
      if (!notificationId) return fail(response, 400, "Invalid notification ID");

      const result = await pool.query(
        "DELETE FROM notifications WHERE id = $1 AND user_id = $2 RETURNING id",
        [notificationId, request.user?.userId]
      );
      if (result.rows.length === 0) return fail(response, 404, "Notification not found");

      response.json({ message: "Notification deleted" });
    } catch (error) {
      console.error("Unable to delete notification:", error);
      fail(response, 500, "Unable to delete notification");
    }
  }
);

/* AUTH: login */

app.post("/api/auth/login", async (request, response) => {
  try {
    const { email, password } = request.body;

    if (!email?.trim() || !password) {
      return fail(response, 400, "Email and password are required");
    }

    const result = await pool.query(
      "SELECT id, username, email, password_hash FROM users WHERE LOWER(email) = LOWER($1)",
      [email.trim()]
    );
    if (result.rows.length === 0) return fail(response, 401, "Invalid email or password");

    const user = result.rows[0];
    const passwordMatches = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatches) return fail(response, 401, "Invalid email or password");

    const token = jwt.sign(
      { userId: user.id, username: user.username, email: user.email },
      JWT_SECRET,
      { expiresIn: "7d" }
    );

    response.json({
      message: "Login successful",
      token,
      user: { id: user.id, username: user.username, email: user.email },
    });
  } catch (error) {
    console.error("Login error:", error);
    fail(response, 500, "Unable to login");
  }
});

/* AUTH: register */

app.post("/api/auth/register", async (request, response) => {
  try {
    const { username, email, password } = request.body;

    if (!username?.trim() || !email?.trim() || !password) {
      return fail(response, 400, "Username, email, and password are required");
    }

    const existingUser = await pool.query(
      "SELECT id FROM users WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($2)",
      [username.trim(), email.trim()]
    );
    if (existingUser.rows.length > 0) {
      return fail(response, 409, "Username or email already exists");
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const result = await pool.query(
      `
      INSERT INTO users (username, email, password_hash)
      VALUES ($1, $2, $3)
      RETURNING id, username, email, created_at
      `,
      [username.trim(), email.trim().toLowerCase(), passwordHash]
    );

    response.status(201).json({
      message: "Account created successfully",
      user: result.rows[0],
    });
  } catch (error) {
    console.error("Registration error:", error);
    fail(response, 500, "Unable to create account");
  }
});

/* File upload and general error handler */

app.use(
  (
    error: unknown,
    _request: express.Request,
    response: express.Response,
    _next: express.NextFunction
  ) => {
    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return fail(response, 400, "Audio file must be 25 MB or smaller");
      }
      return fail(response, 400, error.message);
    }

    if (error instanceof Error) return fail(response, 400, error.message);

    fail(response, 500, "Unexpected server error");
  }
);

if (process.env.NODE_ENV !== "test") {
  app.listen(PORT, () => {
    console.log(`Leep server running at http://localhost:${PORT}`);
  });
}
