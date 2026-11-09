import { useEffect, useRef, useState } from "react";
import type {
  ChangeEvent,
  DragEvent,
  FormEvent,
} from "react";
import "./App.css";

type Track = {
  id: number;
  title: string;
  artist_name: string;
  genre: string;
  audio_url: string | null;
  created_at: string;
};

type Remix = {
  id: number;
  track_id: number;
  remix_title: string;
  remixer_name: string;
  remix_url: string;
  created_at: string;
  original_track_title?: string;
  original_artist_name?: string;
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
  const [audioFile, setAudioFile] =
    useState<File | null>(null);

  const [message, setMessage] = useState("");
  const [isUploading, setIsUploading] =
    useState(false);
  const [isDragging, setIsDragging] =
    useState(false);

  const [selectedTrackId, setSelectedTrackId] =
    useState("");
  const [remixTitle, setRemixTitle] =
    useState("");
  const [remixerName, setRemixerName] =
    useState("");
  const [remixFile, setRemixFile] =
    useState<File | null>(null);
  const [remixMessage, setRemixMessage] =
    useState("");
  const [isUploadingRemix, setIsUploadingRemix] =
    useState(false);

  const [remixes, setRemixes] = useState<
    Record<number, Remix[]>
  >({});

  const [expandedTrackId, setExpandedTrackId] =
    useState<number | null>(null);

  const fileInputRef =
    useRef<HTMLInputElement | null>(null);

  const remixFileInputRef =
    useRef<HTMLInputElement | null>(null);

  async function loadTracks() {
    try {
      const response = await fetch(
        `${API_URL}/api/tracks`
      );

      if (!response.ok) {
        throw new Error("Unable to load tracks");
      }

      const data: Track[] = await response.json();
      setTracks(data);
    } catch (error) {
      console.error(error);

      setMessage(
        "Unable to load tracks. Make sure the backend is running."
      );
    }
  }

  async function loadRemixes(trackId: number) {
    try {
      const response = await fetch(
        `${API_URL}/api/tracks/${trackId}/remixes`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || "Unable to load remixes"
        );
      }

      setRemixes((previous) => ({
        ...previous,
        [trackId]: data as Remix[],
      }));
    } catch (error) {
      console.error(error);

      setRemixMessage(
        "Unable to load remixes for this track."
      );
    }
  }

  useEffect(() => {
    let cancelled = false;

    fetch(`${API_URL}/api/tracks`)
      .then((response) => {
        if (!response.ok) {
          throw new Error(
            "Unable to load tracks"
          );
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

  function isValidAudioFile(file: File) {
    const fileName = file.name.toLowerCase();

    const validExtension =
      fileName.endsWith(".mp3") ||
      fileName.endsWith(".wav");

    return (
      allowedFileTypes.includes(file.type) ||
      validExtension
    );
  }

  function selectAudioFile(file: File | null) {
    setMessage("");

    if (!file) {
      setAudioFile(null);
      return;
    }

    if (!isValidAudioFile(file)) {
      setAudioFile(null);
      setMessage(
        "Only MP3 and WAV files are allowed."
      );
      return;
    }

    if (file.size > MAXIMUM_FILE_SIZE) {
      setAudioFile(null);
      setMessage(
        "The audio file must be 25 MB or smaller."
      );
      return;
    }

    setAudioFile(file);
    setMessage(`Selected: ${file.name}`);
  }

  function selectRemixFile(file: File | null) {
    setRemixMessage("");

    if (!file) {
      setRemixFile(null);
      return;
    }

    if (!isValidAudioFile(file)) {
      setRemixFile(null);
      setRemixMessage(
        "Only MP3 and WAV remix files are allowed."
      );
      return;
    }

    if (file.size > MAXIMUM_FILE_SIZE) {
      setRemixFile(null);
      setRemixMessage(
        "The remix file must be 25 MB or smaller."
      );
      return;
    }

    setRemixFile(file);
    setRemixMessage(`Selected: ${file.name}`);
  }

  function handleDragOver(
    event: DragEvent<HTMLDivElement>
  ) {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(true);
  }

  function handleDragLeave(
    event: DragEvent<HTMLDivElement>
  ) {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  }

  function handleDrop(
    event: DragEvent<HTMLDivElement>
  ) {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);

    const droppedFile =
      event.dataTransfer.files?.[0] ?? null;

    selectAudioFile(droppedFile);
  }

  function handleRemixFileChange(
    event: ChangeEvent<HTMLInputElement>
  ) {
    const selectedFile =
      event.target.files?.[0] ?? null;

    selectRemixFile(selectedFile);
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    setMessage("");

    if (!audioFile) {
      setMessage(
        "Please select or drop an MP3 or WAV audio file."
      );
      return;
    }

    const formData = new FormData();

    formData.append("title", title);
    formData.append("artistName", artistName);
    formData.append("genre", genre);
    formData.append("audioFile", audioFile);

    try {
      setIsUploading(true);

      const response = await fetch(
        `${API_URL}/api/tracks/upload`,
        {
          method: "POST",
          body: formData,
        }
      );

      const data =
        (await response.json()) as ApiMessage;

      if (!response.ok) {
        setMessage(
          data.message ||
            "Unable to upload track."
        );
        return;
      }

      setMessage(
        "Track uploaded successfully."
      );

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

      setMessage(
        "Unable to connect to the backend server."
      );
    } finally {
      setIsUploading(false);
    }
  }

  async function handleRemixSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    setRemixMessage("");

    const trackId = Number(selectedTrackId);

    if (!Number.isInteger(trackId) || trackId <= 0) {
      setRemixMessage(
        "Please select an original track."
      );
      return;
    }

    if (!remixTitle.trim()) {
      setRemixMessage(
        "Please enter a remix title."
      );
      return;
    }

    if (!remixerName.trim()) {
      setRemixMessage(
        "Please enter the remixer name."
      );
      return;
    }

    if (!remixFile) {
      setRemixMessage(
        "Please select an MP3 or WAV remix file."
      );
      return;
    }

    const formData = new FormData();

    formData.append(
      "remixTitle",
      remixTitle.trim()
    );

    formData.append(
      "remixerName",
      remixerName.trim()
    );

    formData.append(
      "audioFile",
      remixFile
    );

    try {
      setIsUploadingRemix(true);

      const response = await fetch(
        `${API_URL}/api/tracks/${trackId}/remixes`,
        {
          method: "POST",
          body: formData,
        }
      );

      const data =
        (await response.json()) as ApiMessage;

      if (!response.ok) {
        setRemixMessage(
          data.message ||
            "Unable to upload remix."
        );
        return;
      }

      setRemixMessage(
        "Remix uploaded and linked successfully."
      );

      setRemixTitle("");
      setRemixerName("");
      setRemixFile(null);

      if (remixFileInputRef.current) {
        remixFileInputRef.current.value = "";
      }

      await loadRemixes(trackId);
      setExpandedTrackId(trackId);
    } catch (error) {
      console.error(error);

      setRemixMessage(
        "Unable to connect to the backend server."
      );
    } finally {
      setIsUploadingRemix(false);
    }
  }

  async function toggleRemixes(trackId: number) {
    if (expandedTrackId === trackId) {
      setExpandedTrackId(null);
      return;
    }

    setExpandedTrackId(trackId);
    await loadRemixes(trackId);
  }

  return (
    <main className="app">
      <header className="hero">
        <p className="eyebrow">
          LEEP MUSIC COLLABORATION
        </p>

        <h1>
          Upload. Discover. Collaborate.
        </h1>

        <p>
          Share original tracks, discover new
          music, and submit attributed remixes.
        </p>
      </header>

      <section className="panel">
        <h2>Upload an original track</h2>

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
              onChange={(event) =>
                setTitle(event.target.value)
              }
              placeholder="Midnight Flow"
              required
            />
          </label>

          <label>
            Artist name

            <input
              type="text"
              value={artistName}
              onChange={(event) =>
                setArtistName(event.target.value)
              }
              placeholder="Leep Artist"
              required
            />
          </label>

          <label>
            Genre

            <select
              value={genre}
              onChange={(event) =>
                setGenre(event.target.value)
              }
              required
            >
              <option value="">
                Choose a genre
              </option>

              <option value="Hip-Hop">
                Hip-Hop
              </option>

              <option value="R&B">
                R&amp;B
              </option>

              <option value="Pop">
                Pop
              </option>

              <option value="Rock">
                Rock
              </option>

              <option value="Electronic">
                Electronic
              </option>

              <option value="Other">
                Other
              </option>
            </select>
          </label>

          <div className="audio-upload-field">
            <span className="audio-upload-label">
              Audio file
            </span>

            <div
              className={`drop-zone ${
                isDragging ? "dragging" : ""
              }`}
              onDragOver={handleDragOver}
              onDragEnter={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() =>
                fileInputRef.current?.click()
              }
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" ||
                  event.key === " "
                ) {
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

              <span>
                or click to choose a file
              </span>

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
                const selectedFile =
                  event.target.files?.[0] ??
                  null;

                selectAudioFile(selectedFile);
              }}
            />

            <span className="file-help">
              MP3 or WAV only. Maximum file size:
              25 MB.
            </span>
          </div>

          <button
            type="submit"
            disabled={isUploading}
          >
            {isUploading
              ? "Uploading..."
              : "Upload track"}
          </button>
        </form>

        {message && (
          <p className="message">
            {message}
          </p>
        )}
      </section>

      <section className="panel">
        <p className="eyebrow">SWF3</p>
        <h2>Submit a remix</h2>

        <form
          className="track-form"
          onSubmit={handleRemixSubmit}
          encType="multipart/form-data"
        >
          <label>
            Original track

            <select
              value={selectedTrackId}
              onChange={(event) =>
                setSelectedTrackId(
                  event.target.value
                )
              }
              required
            >
              <option value="">
                Select the original track
              </option>

              {tracks.map((track) => (
                <option
                  key={track.id}
                  value={track.id}
                >
                  {track.title} by{" "}
                  {track.artist_name}
                </option>
              ))}
            </select>
          </label>

          <label>
            Remix title

            <input
              type="text"
              value={remixTitle}
              onChange={(event) =>
                setRemixTitle(
                  event.target.value
                )
              }
              placeholder="Midnight Flow Remix"
              required
            />
          </label>

          <label>
            Remixer name

            <input
              type="text"
              value={remixerName}
              onChange={(event) =>
                setRemixerName(
                  event.target.value
                )
              }
              placeholder="DJ Leep"
              required
            />
          </label>

          <label>
            Remix audio file

            <input
              ref={remixFileInputRef}
              type="file"
              accept=".mp3,.wav,audio/mpeg,audio/wav"
              onChange={handleRemixFileChange}
              required
            />

            <span className="file-help">
              MP3 or WAV only. Maximum file size:
              25 MB.
            </span>

            {remixFile && (
              <span className="selected-remix-file">
                Selected: {remixFile.name}
              </span>
            )}
          </label>

          <button
            type="submit"
            disabled={isUploadingRemix}
          >
            {isUploadingRemix
              ? "Uploading remix..."
              : "Submit remix"}
          </button>
        </form>

        {remixMessage && (
          <p className="message">
            {remixMessage}
          </p>
        )}
      </section>

      <section className="panel">
        <div className="section-heading">
          <div>
            <p className="eyebrow">
              DISCOVER
            </p>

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
          <p>
            No tracks have been uploaded yet.
          </p>
        ) : (
          <div className="track-grid">
            {tracks.map((track) => {
              const audioSource =
                track.audio_url
                  ? `${API_URL}${track.audio_url}`
                  : null;

              const trackRemixes =
                remixes[track.id] ?? [];

              const remixesAreVisible =
                expandedTrackId === track.id;

              return (
                <article
                  className="track-card"
                  key={track.id}
                >
                  <span className="genre">
                    {track.genre}
                  </span>

                  <h3>{track.title}</h3>

                  <p>
                    Original artist:{" "}
                    {track.artist_name}
                  </p>

                  {audioSource ? (
                    <audio
                      className="audio-player"
                      controls
                      preload="metadata"
                    >
                      <source src={audioSource} />

                      Your browser does not
                      support audio playback.
                    </audio>
                  ) : (
                    <p>
                      No audio file available.
                    </p>
                  )}

                  <button
                    type="button"
                    className="secondary remix-toggle"
                    onClick={() =>
                      void toggleRemixes(
                        track.id
                      )
                    }
                  >
                    {remixesAreVisible
                      ? "Hide remixes"
                      : "Show remixes"}
                  </button>

                  {remixesAreVisible && (
                    <div className="remix-list">
                      <h4>
                        Remixes of {track.title}
                      </h4>

                      {trackRemixes.length ===
                      0 ? (
                        <p>
                          No remixes submitted yet.
                        </p>
                      ) : (
                        trackRemixes.map(
                          (remix) => (
                            <div
                              className="remix-card"
                              key={remix.id}
                            >
                              <span className="remix-label">
                                REMIX
                              </span>

                              <h4>
                                {
                                  remix.remix_title
                                }
                              </h4>

                              <p>
                                Remixed by:{" "}
                                {
                                  remix.remixer_name
                                }
                              </p>

                              <p className="attribution">
                                Based on “
                                {track.title}” by{" "}
                                {
                                  track.artist_name
                                }
                              </p>

                              <audio
                                className="audio-player"
                                controls
                                preload="metadata"
                              >
                                <source
                                  src={`${API_URL}${remix.remix_url}`}
                                />

                                Your browser does
                                not support audio
                                playback.
                              </audio>
                            </div>
                          )
                        )
                      )}
                    </div>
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