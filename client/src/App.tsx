import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import "./App.css";

type Track = {
  id: number;
  title: string;
  artist_name: string;
  genre: string;
  audio_url: string | null;
  created_at: string;
};

function App() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [title, setTitle] = useState("");
  const [artistName, setArtistName] = useState("");
  const [genre, setGenre] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [message, setMessage] = useState("");

  async function loadTracks() {
    try {
      const response = await fetch("http://localhost:3000/api/tracks");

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

    fetch("http://localhost:3000/api/tracks")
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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");

    try {
      const response = await fetch("http://localhost:3000/api/tracks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title,
          artistName,
          genre,
          audioUrl,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setMessage(data.message || "Unable to create track.");
        return;
      }

      setMessage("Track added successfully.");
      setTitle("");
      setArtistName("");
      setGenre("");
      setAudioUrl("");

      await loadTracks();
    } catch (error) {
      console.error(error);
      setMessage("Unable to connect to the backend server.");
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
        <h2>Add a track</h2>

        <form className="track-form" onSubmit={handleSubmit}>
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

          <label>
            Audio URL
            <input
              type="text"
              value={audioUrl}
              onChange={(event) => setAudioUrl(event.target.value)}
              placeholder="/uploads/example.mp3"
            />
          </label>

          <button type="submit">Add track</button>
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
          <p>No tracks have been added yet.</p>
        ) : (
          <div className="track-grid">
            {tracks.map((track) => (
              <article className="track-card" key={track.id}>
                <span className="genre">{track.genre}</span>
                <h3>{track.title}</h3>
                <p>By {track.artist_name}</p>

                {track.audio_url && (
                  <p className="audio-path">{track.audio_url}</p>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

export default App;