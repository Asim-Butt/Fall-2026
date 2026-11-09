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
const uploadsDirectory = path.join(currentDirectory, "../uploads");

app.use(cors());
app.use(express.json());
app.use("/uploads", express.static(uploadsDirectory));

/* Audio file storage configuration */
const storage = multer.diskStorage({
  destination: (_request, _file, callback) => {
    callback(null, uploadsDirectory);
  },

  filename: (_request, file, callback) => {
    const safeName = file.originalname.replace(
      /[^a-zA-Z0-9.-]/g,
      "-"
    );

    const uniqueName = `${Date.now()}-${safeName}`;

    callback(null, uniqueName);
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

    const validExtension =
      file.originalname.toLowerCase().endsWith(".mp3") ||
      file.originalname.toLowerCase().endsWith(".wav");

    if (
      allowedTypes.includes(file.mimetype) ||
      validExtension
    ) {
      callback(null, true);
      return;
    }

    callback(
      new Error("Only MP3 and WAV files are allowed")
    );
  },
});

/* Server health route */
app.get("/", (_request, response) => {
  response.json({
    message: "Leep server is running",
  });
});

/* PostgreSQL connection test */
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
      message: "PostgreSQL connection successful",
      database: result.rows[0].database,
      connectedAt: result.rows[0].connected_at,
    });
  } catch (error) {
    console.error("Database error:", error);

    response.status(500).json({
      message: "PostgreSQL connection failed",
    });
  }
});

/* Get all original tracks */
app.get("/api/tracks", async (_request, response) => {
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
      message: "Unable to retrieve tracks",
    });
  }
});

/* Create a track using an audio URL */
app.post("/api/tracks", async (request, response) => {
  try {
    const {
      title,
      artistName,
      genre,
      audioUrl,
    } = request.body;

    if (!title || !artistName || !genre) {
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
        title,
        artistName,
        genre,
        audioUrl || null,
      ]
    );

    response.status(201).json({
      message: "Track created successfully",
      track: result.rows[0],
    });
  } catch (error) {
    console.error(
      "Unable to create track:",
      error
    );

    response.status(500).json({
      message: "Unable to create track",
    });
  }
});

/* Upload an original MP3 or WAV track */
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
        !title ||
        !artistName ||
        !genre ||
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
          title,
          artistName,
          genre,
          audioUrl,
        ]
      );

      response.status(201).json({
        message: "Track uploaded successfully",
        track: result.rows[0],
      });
    } catch (error) {
      console.error(
        "Unable to upload track:",
        error
      );

      response.status(500).json({
        message: "Unable to upload track",
      });
    }
  }
);

/* SWF3: Get all remixes linked to an original track */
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
          message: "Invalid original track ID",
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
          message: "Original track not found",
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
          tracks.title AS original_track_title,
          tracks.artist_name AS original_artist_name
        FROM remixes
        INNER JOIN tracks
          ON tracks.id = remixes.track_id
        WHERE remixes.track_id = $1
        ORDER BY remixes.created_at DESC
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
        message: "Unable to load remixes",
      });
    }
  }
);

/* SWF3: Upload a remix and link it to an original track */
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
          message: "Invalid original track ID",
        });

        return;
      }

      if (
        !remixTitle ||
        !remixerName ||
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
          remixTitle,
          remixerName,
          remixUrl,
        ]
      );

      const originalTrack =
        originalTrackResult.rows[0];

      response.status(201).json({
        message: "Remix uploaded successfully",

        remix: {
          ...remixResult.rows[0],
          original_track_title:
            originalTrack.title,
          original_artist_name:
            originalTrack.artist_name,
        },

        attribution: {
          remixTitle,
          remixerName,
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
        message: "Unable to upload remix",
      });
    }
  }
);

/*
  Error handler must remain after all routes.
  This handles unsupported files and oversized uploads.
*/
app.use(
  (
    error: unknown,
    _request: express.Request,
    response: express.Response,
    _next: express.NextFunction
  ) => {
    if (
      error instanceof multer.MulterError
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
      message: "Unexpected server error",
    });
  }
);

app.listen(PORT, () => {
  console.log(
    `Leep server running at http://localhost:${PORT}`
  );
});