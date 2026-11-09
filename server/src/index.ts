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

const storage = multer.diskStorage({
  destination: (_request, _file, callback) => {
    callback(null, uploadsDirectory);
  },

  filename: (_request, file, callback) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9.-]/g, "-");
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

    if (allowedTypes.includes(file.mimetype)) {
      callback(null, true);
      return;
    }

    callback(new Error("Only MP3 and WAV files are allowed"));
  },
});

app.get("/", (_request, response) => {
  response.json({
    message: "Leep server is running",
  });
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
    console.error("Database error:", error);

    response.status(500).json({
      message: "PostgreSQL connection failed",
    });
  }
});

/* Get all tracks */
app.get("/api/tracks", async (_request, response) => {
  try {
    const result = await pool.query(
      "SELECT * FROM tracks ORDER BY created_at DESC"
    );

    response.json(result.rows);
  } catch (error) {
    console.error("Unable to retrieve tracks:", error);

    response.status(500).json({
      message: "Unable to retrieve tracks",
    });
  }
});

/* Create a track using an audio URL */
app.post("/api/tracks", async (request, response) => {
  try {
    const { title, artistName, genre, audioUrl } = request.body;

    if (!title || !artistName || !genre) {
      response.status(400).json({
        message: "Title, artist name, and genre are required",
      });
      return;
    }

    const result = await pool.query(
      `INSERT INTO tracks (title, artist_name, genre, audio_url)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [title, artistName, genre, audioUrl || null]
    );

    response.status(201).json({
      message: "Track created successfully",
      track: result.rows[0],
    });
  } catch (error) {
    console.error("Unable to create track:", error);

    response.status(500).json({
      message: "Unable to create track",
    });
  }
});

/* Upload a real MP3 or WAV file */
app.post(
  "/api/tracks/upload",
  upload.single("audioFile"),
  async (request, response) => {
    try {
      const { title, artistName, genre } = request.body;

      if (!title || !artistName || !genre || !request.file) {
        response.status(400).json({
          message: "Title, artist name, genre, and audio file are required",
        });
        return;
      }

      const audioUrl = `/uploads/${request.file.filename}`;

      const result = await pool.query(
        `INSERT INTO tracks (title, artist_name, genre, audio_url)
         VALUES ($1, $2, $3, $4)
         RETURNING *`,
        [title, artistName, genre, audioUrl]
      );

      response.status(201).json({
        message: "Track uploaded successfully",
        track: result.rows[0],
      });
    } catch (error) {
      console.error("Unable to upload track:", error);

      response.status(500).json({
        message: "Unable to upload track",
      });
    }
  }
);

/* Handle Multer file errors */
app.use(
  (
    error: unknown,
    _request: express.Request,
    response: express.Response,
    _next: express.NextFunction
  ) => {
    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        response.status(400).json({
          message: "Audio file must be 25 MB or smaller",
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
  console.log(`Leep server running at http://localhost:${PORT}`);
});