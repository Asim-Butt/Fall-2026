import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";
import { pool } from "./db.js";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

const currentFilePath = fileURLToPath(import.meta.url);
const currentDirectory = path.dirname(currentFilePath);
const uploadsDirectory = path.join(
  currentDirectory,
  "../uploads"
);

app.use(cors());
app.use(express.json());
app.use(
  "/uploads",
  express.static(uploadsDirectory)
);

/* Audio storage */

const storage = multer.diskStorage({
  destination: (_request, _file, callback) => {
    callback(null, uploadsDirectory);
  },

  filename: (_request, file, callback) => {
    const safeName = file.originalname.replace(
      /[^a-zA-Z0-9.-]/g,
      "-"
    );

    callback(
      null,
      `${Date.now()}-${safeName}`
    );
  },
});

const upload = multer({
  storage,

  limits: {
    fileSize: 25 * 1024 * 1024,
  },

  fileFilter: (_request, file, callback) => {
    const allowedTypes = [
      "audio/mpeg",
      "audio/wav",
      "audio/x-wav",
      "audio/wave",
    ];

    const lowerCaseName =
      file.originalname.toLowerCase();

    const validExtension =
      lowerCaseName.endsWith(".mp3") ||
      lowerCaseName.endsWith(".wav");

    if (
      allowedTypes.includes(file.mimetype) ||
      validExtension
    ) {
      callback(null, true);
      return;
    }

    callback(
      new Error(
        "Only MP3 and WAV files are allowed"
      )
    );
  },
});

/* Server health */

app.get("/", (_request, response) => {
  response.json({
    message: "Leep server is running",
  });
});

/* Database test */

app.get("/db-test", async (_request, response) => {
  try {
    const result = await pool.query(
      `
      SELECT
        current_database() AS database,
        NOW() AS connected_at
      `
    );

    response.json({
      message:
        "PostgreSQL connection successful",
      database: result.rows[0].database,
      connectedAt:
        result.rows[0].connected_at,
    });
  } catch (error) {
    console.error(
      "Database connection error:",
      error
    );

    response.status(500).json({
      message:
        "PostgreSQL connection failed",
    });
  }
});

/* SWF1 and SWF2: Get tracks */

app.get(
  "/api/tracks",
  async (_request, response) => {
    try {
      const result = await pool.query(
        `
        SELECT *
        FROM tracks
        ORDER BY created_at DESC
        `
      );

      response.json(result.rows);
    } catch (error) {
      console.error(
        "Unable to retrieve tracks:",
        error
      );

      response.status(500).json({
        message:
          "Unable to retrieve tracks",
      });
    }
  }
);

/* Create track using an audio URL */

app.post(
  "/api/tracks",
  async (request, response) => {
    try {
      const {
        title,
        artistName,
        genre,
        audioUrl,
      } = request.body;

      if (
        !title?.trim() ||
        !artistName?.trim() ||
        !genre?.trim()
      ) {
        response.status(400).json({
          message:
            "Title, artist name, and genre are required",
        });

        return;
      }

      const result = await pool.query(
        `
        INSERT INTO tracks (
          title,
          artist_name,
          genre,
          audio_url
        )
        VALUES ($1, $2, $3, $4)
        RETURNING *
        `,
        [
          title.trim(),
          artistName.trim(),
          genre.trim(),
          audioUrl?.trim() || null,
        ]
      );

      response.status(201).json({
        message:
          "Track created successfully",
        track: result.rows[0],
      });
    } catch (error) {
      console.error(
        "Unable to create track:",
        error
      );

      response.status(500).json({
        message:
          "Unable to create track",
      });
    }
  }
);

/* SWF1: Upload original audio */

app.post(
  "/api/tracks/upload",
  upload.single("audioFile"),
  async (request, response) => {
    try {
      const {
        title,
        artistName,
        genre,
      } = request.body;

      if (
        !title?.trim() ||
        !artistName?.trim() ||
        !genre?.trim() ||
        !request.file
      ) {
        response.status(400).json({
          message:
            "Title, artist name, genre, and audio file are required",
        });

        return;
      }

      const audioUrl =
        `/uploads/${request.file.filename}`;

      const result = await pool.query(
        `
        INSERT INTO tracks (
          title,
          artist_name,
          genre,
          audio_url
        )
        VALUES ($1, $2, $3, $4)
        RETURNING *
        `,
        [
          title.trim(),
          artistName.trim(),
          genre.trim(),
          audioUrl,
        ]
      );

      response.status(201).json({
        message:
          "Track uploaded successfully",
        track: result.rows[0],
      });
    } catch (error) {
      console.error(
        "Unable to upload track:",
        error
      );

      response.status(500).json({
        message:
          "Unable to upload track",
      });
    }
  }
);

/* SWF3 and SWF5: Get remixes with votes */

app.get(
  "/api/tracks/:trackId/remixes",
  async (request, response) => {
    try {
      const trackId = Number(
        request.params.trackId
      );

      if (
        !Number.isInteger(trackId) ||
        trackId <= 0
      ) {
        response.status(400).json({
          message:
            "Invalid original track ID",
        });

        return;
      }

      const originalTrackResult =
        await pool.query(
          `
          SELECT
            id,
            title,
            artist_name
          FROM tracks
          WHERE id = $1
          `,
          [trackId]
        );

      if (
        originalTrackResult.rows.length === 0
      ) {
        response.status(404).json({
          message:
            "Original track not found",
        });

        return;
      }

      const remixResult = await pool.query(
        `
        SELECT
          remixes.id,
          remixes.track_id,
          remixes.remix_title,
          remixes.remixer_name,
          remixes.remix_url,
          remixes.created_at,
          tracks.title
            AS original_track_title,
          tracks.artist_name
            AS original_artist_name,
          COUNT(remix_votes.id)::INTEGER
            AS vote_count
        FROM remixes
        INNER JOIN tracks
          ON tracks.id = remixes.track_id
        LEFT JOIN remix_votes
          ON remix_votes.remix_id =
             remixes.id
        WHERE remixes.track_id = $1
        GROUP BY
          remixes.id,
          tracks.title,
          tracks.artist_name
        ORDER BY
          vote_count DESC,
          remixes.created_at DESC
        `,
        [trackId]
      );

      response.json(remixResult.rows);
    } catch (error) {
      console.error(
        "Unable to load remixes:",
        error
      );

      response.status(500).json({
        message:
          "Unable to load remixes",
      });
    }
  }
);

/* SWF3: Upload remix */

app.post(
  "/api/tracks/:trackId/remixes",
  upload.single("audioFile"),
  async (request, response) => {
    try {
      const trackId = Number(
        request.params.trackId
      );

      const {
        remixTitle,
        remixerName,
      } = request.body;

      if (
        !Number.isInteger(trackId) ||
        trackId <= 0
      ) {
        response.status(400).json({
          message:
            "Invalid original track ID",
        });

        return;
      }

      if (
        !remixTitle?.trim() ||
        !remixerName?.trim() ||
        !request.file
      ) {
        response.status(400).json({
          message:
            "Remix title, remixer name, and audio file are required",
        });

        return;
      }

      const originalTrackResult =
        await pool.query(
          `
          SELECT
            id,
            title,
            artist_name
          FROM tracks
          WHERE id = $1
          `,
          [trackId]
        );

      if (
        originalTrackResult.rows.length === 0
      ) {
        response.status(404).json({
          message:
            "The selected original track does not exist",
        });

        return;
      }

      const remixUrl =
        `/uploads/${request.file.filename}`;

      const remixResult = await pool.query(
        `
        INSERT INTO remixes (
          track_id,
          remix_title,
          remixer_name,
          remix_url
        )
        VALUES ($1, $2, $3, $4)
        RETURNING *
        `,
        [
          trackId,
          remixTitle.trim(),
          remixerName.trim(),
          remixUrl,
        ]
      );

      const originalTrack =
        originalTrackResult.rows[0];

      response.status(201).json({
        message:
          "Remix uploaded successfully",

        remix: {
          ...remixResult.rows[0],

          original_track_title:
            originalTrack.title,

          original_artist_name:
            originalTrack.artist_name,

          vote_count: 0,
        },

        attribution: {
          remixTitle:
            remixTitle.trim(),

          remixerName:
            remixerName.trim(),

          originalTrackId:
            originalTrack.id,

          originalTrackTitle:
            originalTrack.title,

          originalArtistName:
            originalTrack.artist_name,
        },
      });
    } catch (error) {
      console.error(
        "Unable to upload remix:",
        error
      );

      response.status(500).json({
        message:
          "Unable to upload remix",
      });
    }
  }
);

/* SWF4: Get all EPK profiles */

app.get(
  "/api/profiles",
  async (_request, response) => {
    try {
      const result = await pool.query(
        `
        SELECT
          artist_profiles.id,
          artist_profiles.artist_name,
          artist_profiles.bio,
          artist_profiles.social_link,
          artist_profiles.featured_track_id,
          artist_profiles.created_at,
          artist_profiles.updated_at,
          tracks.title
            AS featured_track_title,
          tracks.artist_name
            AS featured_track_artist,
          tracks.audio_url
            AS featured_track_audio_url
        FROM artist_profiles
        LEFT JOIN tracks
          ON tracks.id =
             artist_profiles.featured_track_id
        ORDER BY
          artist_profiles.updated_at DESC
        `
      );

      response.json(result.rows);
    } catch (error) {
      console.error(
        "Unable to retrieve profiles:",
        error
      );

      response.status(500).json({
        message:
          "Unable to retrieve artist profiles",
      });
    }
  }
);

/* SWF4: Get one EPK profile */

app.get(
  "/api/profiles/:profileId",
  async (request, response) => {
    try {
      const profileId = Number(
        request.params.profileId
      );

      if (
        !Number.isInteger(profileId) ||
        profileId <= 0
      ) {
        response.status(400).json({
          message: "Invalid profile ID",
        });

        return;
      }

      const result = await pool.query(
        `
        SELECT
          artist_profiles.id,
          artist_profiles.artist_name,
          artist_profiles.bio,
          artist_profiles.social_link,
          artist_profiles.featured_track_id,
          artist_profiles.created_at,
          artist_profiles.updated_at,
          tracks.title
            AS featured_track_title,
          tracks.artist_name
            AS featured_track_artist,
          tracks.audio_url
            AS featured_track_audio_url
        FROM artist_profiles
        LEFT JOIN tracks
          ON tracks.id =
             artist_profiles.featured_track_id
        WHERE artist_profiles.id = $1
        `,
        [profileId]
      );

      if (result.rows.length === 0) {
        response.status(404).json({
          message:
            "Artist profile not found",
        });

        return;
      }

      response.json(result.rows[0]);
    } catch (error) {
      console.error(
        "Unable to retrieve profile:",
        error
      );

      response.status(500).json({
        message:
          "Unable to retrieve artist profile",
      });
    }
  }
);

/* SWF4: Create EPK profile */

app.post(
  "/api/profiles",
  async (request, response) => {
    try {
      const {
        artistName,
        bio,
        socialLink,
        featuredTrackId,
      } = request.body;

      if (
        !artistName?.trim() ||
        !bio?.trim()
      ) {
        response.status(400).json({
          message:
            "Artist name and bio are required",
        });

        return;
      }

      if (
        socialLink &&
        !socialLink.startsWith("http://") &&
        !socialLink.startsWith("https://")
      ) {
        response.status(400).json({
          message:
            "Social link must begin with http:// or https://",
        });

        return;
      }

      let selectedTrackId: number | null =
        null;

      if (featuredTrackId) {
        selectedTrackId = Number(
          featuredTrackId
        );

        if (
          !Number.isInteger(
            selectedTrackId
          ) ||
          selectedTrackId <= 0
        ) {
          response.status(400).json({
            message:
              "Invalid featured track ID",
          });

          return;
        }

        const trackResult =
          await pool.query(
            `
            SELECT id
            FROM tracks
            WHERE id = $1
            `,
            [selectedTrackId]
          );

        if (
          trackResult.rows.length === 0
        ) {
          response.status(404).json({
            message:
              "Featured track does not exist",
          });

          return;
        }
      }

      const result = await pool.query(
        `
        INSERT INTO artist_profiles (
          artist_name,
          bio,
          social_link,
          featured_track_id
        )
        VALUES ($1, $2, $3, $4)
        RETURNING *
        `,
        [
          artistName.trim(),
          bio.trim(),
          socialLink?.trim() || null,
          selectedTrackId,
        ]
      );

      response.status(201).json({
        message:
          "Artist profile created successfully",
        profile: result.rows[0],
      });
    } catch (error: unknown) {
      console.error(
        "Unable to create profile:",
        error
      );

      const databaseError =
        error as {
          code?: string;
        };

      if (
        databaseError.code === "23505"
      ) {
        response.status(409).json({
          message:
            "A profile already exists for this artist name",
        });

        return;
      }

      response.status(500).json({
        message:
          "Unable to create artist profile",
      });
    }
  }
);

/* SWF4: Update EPK profile */

app.put(
  "/api/profiles/:profileId",
  async (request, response) => {
    try {
      const profileId = Number(
        request.params.profileId
      );

      const {
        artistName,
        bio,
        socialLink,
        featuredTrackId,
      } = request.body;

      if (
        !Number.isInteger(profileId) ||
        profileId <= 0
      ) {
        response.status(400).json({
          message: "Invalid profile ID",
        });

        return;
      }

      if (
        !artistName?.trim() ||
        !bio?.trim()
      ) {
        response.status(400).json({
          message:
            "Artist name and bio are required",
        });

        return;
      }

      if (
        socialLink &&
        !socialLink.startsWith("http://") &&
        !socialLink.startsWith("https://")
      ) {
        response.status(400).json({
          message:
            "Social link must begin with http:// or https://",
        });

        return;
      }

      let selectedTrackId: number | null =
        null;

      if (featuredTrackId) {
        selectedTrackId = Number(
          featuredTrackId
        );

        if (
          !Number.isInteger(
            selectedTrackId
          ) ||
          selectedTrackId <= 0
        ) {
          response.status(400).json({
            message:
              "Invalid featured track ID",
          });

          return;
        }
      }

      const result = await pool.query(
        `
        UPDATE artist_profiles
        SET
          artist_name = $1,
          bio = $2,
          social_link = $3,
          featured_track_id = $4,
          updated_at =
            CURRENT_TIMESTAMP
        WHERE id = $5
        RETURNING *
        `,
        [
          artistName.trim(),
          bio.trim(),
          socialLink?.trim() || null,
          selectedTrackId,
          profileId,
        ]
      );

      if (result.rows.length === 0) {
        response.status(404).json({
          message:
            "Artist profile not found",
        });

        return;
      }

      response.json({
        message:
          "Artist profile updated successfully",
        profile: result.rows[0],
      });
    } catch (error) {
      console.error(
        "Unable to update profile:",
        error
      );

      response.status(500).json({
        message:
          "Unable to update artist profile",
      });
    }
  }
);

/* SWF5: Get track comments */

app.get(
  "/api/tracks/:trackId/comments",
  async (request, response) => {
    try {
      const trackId = Number(
        request.params.trackId
      );

      if (
        !Number.isInteger(trackId) ||
        trackId <= 0
      ) {
        response.status(400).json({
          message: "Invalid track ID",
        });

        return;
      }

      const trackResult = await pool.query(
        `
        SELECT id
        FROM tracks
        WHERE id = $1
        `,
        [trackId]
      );

      if (
        trackResult.rows.length === 0
      ) {
        response.status(404).json({
          message: "Track not found",
        });

        return;
      }

      const result = await pool.query(
        `
        SELECT
          id,
          track_id,
          author_name,
          comment_text,
          created_at
        FROM comments
        WHERE track_id = $1
        ORDER BY created_at DESC
        `,
        [trackId]
      );

      response.json(result.rows);
    } catch (error) {
      console.error(
        "Unable to retrieve comments:",
        error
      );

      response.status(500).json({
        message:
          "Unable to retrieve comments",
      });
    }
  }
);

/* SWF5: Submit track feedback */

app.post(
  "/api/tracks/:trackId/comments",
  async (request, response) => {
    try {
      const trackId = Number(
        request.params.trackId
      );

      const {
        authorName,
        commentText,
      } = request.body;

      if (
        !Number.isInteger(trackId) ||
        trackId <= 0
      ) {
        response.status(400).json({
          message: "Invalid track ID",
        });

        return;
      }

      if (
        !authorName?.trim() ||
        !commentText?.trim()
      ) {
        response.status(400).json({
          message:
            "Author name and comment are required",
        });

        return;
      }

      if (
        authorName.trim().length > 100
      ) {
        response.status(400).json({
          message:
            "Author name must be 100 characters or fewer",
        });

        return;
      }

      if (
        commentText.trim().length > 500
      ) {
        response.status(400).json({
          message:
            "Comment must be 500 characters or fewer",
        });

        return;
      }

      const trackResult = await pool.query(
        `
        SELECT id
        FROM tracks
        WHERE id = $1
        `,
        [trackId]
      );

      if (
        trackResult.rows.length === 0
      ) {
        response.status(404).json({
          message: "Track not found",
        });

        return;
      }

      const result = await pool.query(
        `
        INSERT INTO comments (
          track_id,
          author_name,
          comment_text
        )
        VALUES ($1, $2, $3)
        RETURNING *
        `,
        [
          trackId,
          authorName.trim(),
          commentText.trim(),
        ]
      );

      response.status(201).json({
        message:
          "Feedback submitted successfully",
        comment: result.rows[0],
      });
    } catch (error) {
      console.error(
        "Unable to submit feedback:",
        error
      );

      response.status(500).json({
        message:
          "Unable to submit feedback",
      });
    }
  }
);

/* SWF5: Get remix vote count */

app.get(
  "/api/remixes/:remixId/votes",
  async (request, response) => {
    try {
      const remixId = Number(
        request.params.remixId
      );

      if (
        !Number.isInteger(remixId) ||
        remixId <= 0
      ) {
        response.status(400).json({
          message: "Invalid remix ID",
        });

        return;
      }

      const remixResult = await pool.query(
        `
        SELECT id
        FROM remixes
        WHERE id = $1
        `,
        [remixId]
      );

      if (
        remixResult.rows.length === 0
      ) {
        response.status(404).json({
          message: "Remix not found",
        });

        return;
      }

      const result = await pool.query(
        `
        SELECT
          COUNT(*)::INTEGER
            AS vote_count
        FROM remix_votes
        WHERE remix_id = $1
        `,
        [remixId]
      );

      response.json({
        remixId,
        voteCount:
          result.rows[0].vote_count,
      });
    } catch (error) {
      console.error(
        "Unable to retrieve votes:",
        error
      );

      response.status(500).json({
        message:
          "Unable to retrieve votes",
      });
    }
  }
);

/* SWF5: Upvote remix */

app.post(
  "/api/remixes/:remixId/votes",
  async (request, response) => {
    try {
      const remixId = Number(
        request.params.remixId
      );

      const {
        voterKey,
      } = request.body;

      if (
        !Number.isInteger(remixId) ||
        remixId <= 0
      ) {
        response.status(400).json({
          message: "Invalid remix ID",
        });

        return;
      }

      if (!voterKey?.trim()) {
        response.status(400).json({
          message:
            "Voter key is required",
        });

        return;
      }

      if (voterKey.trim().length > 100) {
        response.status(400).json({
          message:
            "Voter key must be 100 characters or fewer",
        });

        return;
      }

      const remixResult = await pool.query(
        `
        SELECT id
        FROM remixes
        WHERE id = $1
        `,
        [remixId]
      );

      if (
        remixResult.rows.length === 0
      ) {
        response.status(404).json({
          message: "Remix not found",
        });

        return;
      }

      await pool.query(
        `
        INSERT INTO remix_votes (
          remix_id,
          voter_key
        )
        VALUES ($1, $2)
        `,
        [
          remixId,
          voterKey.trim(),
        ]
      );

      const countResult =
        await pool.query(
          `
          SELECT
            COUNT(*)::INTEGER
              AS vote_count
          FROM remix_votes
          WHERE remix_id = $1
          `,
          [remixId]
        );

      response.status(201).json({
        message:
          "Vote submitted successfully",
        remixId,
        voteCount:
          countResult.rows[0].vote_count,
      });
    } catch (error: unknown) {
      console.error(
        "Unable to submit vote:",
        error
      );

      const databaseError =
        error as {
          code?: string;
        };

      if (
        databaseError.code === "23505"
      ) {
        response.status(409).json({
          message:
            "This browser has already voted for this remix",
        });

        return;
      }

      response.status(500).json({
        message:
          "Unable to submit vote",
      });
    }
  }
);

/* SWF5: Remove remix vote */

app.delete(
  "/api/remixes/:remixId/votes",
  async (request, response) => {
    try {
      const remixId = Number(
        request.params.remixId
      );

      const {
        voterKey,
      } = request.body;

      if (
        !Number.isInteger(remixId) ||
        remixId <= 0 ||
        !voterKey?.trim()
      ) {
        response.status(400).json({
          message:
            "Valid remix ID and voter key are required",
        });

        return;
      }

      const deleteResult =
        await pool.query(
          `
          DELETE FROM remix_votes
          WHERE remix_id = $1
            AND voter_key = $2
          RETURNING id
          `,
          [
            remixId,
            voterKey.trim(),
          ]
        );

      const countResult =
        await pool.query(
          `
          SELECT
            COUNT(*)::INTEGER
              AS vote_count
          FROM remix_votes
          WHERE remix_id = $1
          `,
          [remixId]
        );

      response.json({
        message:
          deleteResult.rows.length > 0
            ? "Vote removed successfully"
            : "No existing vote was found",

        remixId,

        voteCount:
          countResult.rows[0].vote_count,
      });
    } catch (error) {
      console.error(
        "Unable to remove vote:",
        error
      );

      response.status(500).json({
        message:
          "Unable to remove vote",
      });
    }
  }
);

/* File upload and general error handler */

app.use(
  (
    error: unknown,
    _request: express.Request,
    response: express.Response,
    _next: express.NextFunction
  ) => {
    if (
      error instanceof
      multer.MulterError
    ) {
      if (
        error.code === "LIMIT_FILE_SIZE"
      ) {
        response.status(400).json({
          message:
            "Audio file must be 25 MB or smaller",
        });

        return;
      }

      response.status(400).json({
        message: error.message,
      });

      return;
    }

    if (error instanceof Error) {
      response.status(400).json({
        message: error.message,
      });

      return;
    }

    response.status(500).json({
      message:
        "Unexpected server error",
    });
  }
);

app.listen(PORT, () => {
  console.log(
    `Leep server running at http://localhost:${PORT}`
  );
});