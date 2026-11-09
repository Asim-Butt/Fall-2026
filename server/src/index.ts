import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { pool } from "./db.js";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(cors());
app.use(express.json());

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

/* Create a track */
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

app.listen(PORT, () => {
  console.log(`Leep server running at http://localhost:${PORT}`);
});