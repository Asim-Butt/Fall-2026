import { useEffect, useRef, useState } from "react";
import type { DragEvent, FormEvent } from "react";
import "./App.css";

type Track = {
  id: number;
  title: string;
  artist_name: string;
  genre: string;
  audio_url: string | null;
  created_at: string;
};

type ApiMessage = {
  message?: string;
};

const API_URL = "http://localhost:3000";
const MAXIMUM_FILE_SIZE = 25 * 1024 * 1024;

const allowedFileTypes = [
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
];

function App() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [title, setTitle] = useState("");
  const [artistName, setArtistName] = useState("");
  const [genre, setGenre] = useState("");
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [message, setMessage] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function loadTracks() {
    try {
      const response = await fetch(`${API_URL}/api/tracks`);

      if (!response.ok) {
        throw new Error("Unable to load tracks");
      }

      const data: Track[] = await response.json();
      setTracks(data);
    } catch (error) {
      console.error(error);
      setMessage("Unable to load tracks. Make sure the backend is running.");
    }
  }

  useEffect(() => {
    let cancelled = false;

    fetch(`${API_URL}/api/tracks`)
      .then((response) => {
        if (!response.ok) {
          throw new Error("Unable to load tracks");
        }

        return response.json() as Promise<Track[]>;
      })
      .then((data) => {
        if (!cancelled) {
          setTracks(data);
        }
      })
      .catch((error: unknown) => {
        console.error(error);

        if (!cancelled) {
          setMessage(
            "Unable to load tracks. Make sure the backend is running."
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  function selectAudioFile(file: File | null) {
    setMessage("");

    if (!file) {
      setAudioFile(null);
      return;
    }

    const fileName = file.name.toLowerCase();
    const validExtension =
      fileName.endsWith(".mp3") || fileName.endsWith(".wav");

    const validType =
      allowedFileTypes.includes(file.type) || validExtension;

    if (!validType) {
      setAudioFile(null);
      setMessage("Only MP3 and WAV files are allowed.");
      return;
    }

    if (file.size > MAXIMUM_FILE_SIZE) {
      setAudioFile(null);
      setMessage("The audio file must be 25 MB or smaller.");
      return;
    }

    setAudioFile(file);
    setMessage(`Selected: ${file.name}`);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);

    const droppedFile = event.dataTransfer.files?.[0] ?? null;
    selectAudioFile(droppedFile);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");

    if (!audioFile) {
      setMessage("Please select or drop an MP3 or WAV audio file.");
      return;
    }

    const formData = new FormData();

    formData.append("title", title);
    formData.append("artistName", artistName);
    formData.append("genre", genre);
    formData.append("audioFile", audioFile);

    try {
      setIsUploading(true);

      const response = await fetch(`${API_URL}/api/tracks/upload`, {
        method: "POST",
        body: formData,
      });

      const data = (await response.json()) as ApiMessage;

      if (!response.ok) {
        setMessage(data.message || "Unable to upload track.");
        return;
      }

      setMessage("Track uploaded successfully.");
      setTitle("");
      setArtistName("");
      setGenre("");
      setAudioFile(null);

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      await loadTracks();
    } catch (error) {
      console.error(error);
      setMessage("Unable to connect to the backend server.");
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <main className="app">
      <header className="hero">
        <p className="eyebrow">LEEP MUSIC COLLABORATION</p>
        <h1>Upload. Discover. Collaborate.</h1>

        <p>
          Share original tracks and discover music created by other artists.
        </p>
      </header>

      <section className="panel">
        <h2>Upload a track</h2>

        <form
          className="track-form"
          onSubmit={handleSubmit}
          encType="multipart/form-data"
        >
          <label>
            Track title
            <input
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Midnight Flow"
              required
            />
          </label>

          <label>
            Artist name
            <input
              type="text"
              value={artistName}
              onChange={(event) => setArtistName(event.target.value)}
              placeholder="Leep Artist"
              required
            />
          </label>

          <label>
            Genre
            <select
              value={genre}
              onChange={(event) => setGenre(event.target.value)}
              required
            >
              <option value="">Choose a genre</option>
              <option value="Hip-Hop">Hip-Hop</option>
              <option value="R&B">R&amp;B</option>
              <option value="Pop">Pop</option>
              <option value="Rock">Rock</option>
              <option value="Electronic">Electronic</option>
              <option value="Other">Other</option>
            </select>
          </label>

          <div className="audio-upload-field">
            <span className="audio-upload-label">Audio file</span>

            <div
              className={`drop-zone ${isDragging ? "dragging" : ""}`}
              onDragOver={handleDragOver}
              onDragEnter={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              role="button"
              tabIndex={0}
            >
              <strong>
                {isDragging
                  ? "Drop the audio file here"
                  : "Drag and drop an MP3 or WAV here"}
              </strong>

              <span>or click to choose a file</span>

              {audioFile && (
                <span className="selected-file">
                  Selected: {audioFile.name}
                </span>
              )}
            </div>

            <input
              ref={fileInputRef}
              className="hidden-file-input"
              type="file"
              accept=".mp3,.wav,audio/mpeg,audio/wav"
              onChange={(event) => {
                const selectedFile = event.target.files?.[0] ?? null;
                selectAudioFile(selectedFile);
              }}
            />

            <span className="file-help">
              MP3 or WAV only. Maximum file size: 25 MB.
            </span>
          </div>

          <button type="submit" disabled={isUploading}>
            {isUploading ? "Uploading..." : "Upload track"}
          </button>
        </form>

        {message && <p className="message">{message}</p>}
      </section>

      <section className="panel">
        <div className="section-heading">
          <div>
            <p className="eyebrow">DISCOVER</p>
            <h2>Community tracks</h2>
          </div>

          <button
            type="button"
            className="secondary"
            onClick={() => void loadTracks()}
          >
            Refresh
          </button>
        </div>

        {tracks.length === 0 ? (
          <p>No tracks have been uploaded yet.</p>
        ) : (
          <div className="track-grid">
            {tracks.map((track) => {
              const audioSource = track.audio_url
                ? `${API_URL}${track.audio_url}`
                : null;

              return (
                <article className="track-card" key={track.id}>
                  <span className="genre">{track.genre}</span>
                  <h3>{track.title}</h3>
                  <p>By {track.artist_name}</p>

                  {audioSource ? (
                    <audio className="audio-player" controls preload="metadata">
                      <source src={audioSource} />
                      Your browser does not support audio playback.
                    </audio>
                  ) : (
                    <p>No audio file available.</p>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}

export default App;