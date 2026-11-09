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
  vote_count: number;
};

type ArtistProfile = {
  id: number;
  artist_name: string;
  bio: string;
  social_link: string | null;
  featured_track_id: number | null;
  featured_track_title: string | null;
  featured_track_artist: string | null;
  featured_track_audio_url: string | null;
  created_at: string;
  updated_at: string;
};

type TrackComment = {
  id: number;
  track_id: number;
  author_name: string;
  comment_text: string;
  created_at: string;
};

type ApiMessage = {
  message?: string;
  voteCount?: number;
};

const API_URL = "http://localhost:3000";
const MAXIMUM_FILE_SIZE = 25 * 1024 * 1024;

const allowedFileTypes = [
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
];

function getVoterKey() {
  let voterKey = localStorage.getItem(
    "leep-voter-key"
  );

  if (!voterKey) {
    voterKey = crypto.randomUUID();

    localStorage.setItem(
      "leep-voter-key",
      voterKey
    );
  }

  return voterKey;
}

function App() {
  /* SWF1 and SWF2 state */

  const [tracks, setTracks] = useState<Track[]>([]);

  const [title, setTitle] = useState("");
  const [artistName, setArtistName] =
    useState("");
  const [genre, setGenre] = useState("");

  const [audioFile, setAudioFile] =
    useState<File | null>(null);

  const [message, setMessage] = useState("");
  const [isUploading, setIsUploading] =
    useState(false);
  const [isDragging, setIsDragging] =
    useState(false);

  /* SWF3 remix state */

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

  /* SWF4 profile state */

  const [profiles, setProfiles] =
    useState<ArtistProfile[]>([]);

  const [
    profileArtistName,
    setProfileArtistName,
  ] = useState("");

  const [profileBio, setProfileBio] =
    useState("");

  const [
    profileSocialLink,
    setProfileSocialLink,
  ] = useState("");

  const [
    profileFeaturedTrackId,
    setProfileFeaturedTrackId,
  ] = useState("");

  const [profileMessage, setProfileMessage] =
    useState("");

  const [isSavingProfile, setIsSavingProfile] =
    useState(false);

  /* SWF5 feedback and voting state */

  const [comments, setComments] = useState<
    Record<number, TrackComment[]>
  >({});

  const [feedbackTrackId, setFeedbackTrackId] =
    useState<number | null>(null);

  const [commentAuthor, setCommentAuthor] =
    useState("");

  const [commentText, setCommentText] =
    useState("");

  const [feedbackMessage, setFeedbackMessage] =
    useState("");

  const [votedRemixes, setVotedRemixes] =
    useState<Set<number>>(new Set());

  /* File input references */

  const fileInputRef =
    useRef<HTMLInputElement | null>(null);

  const remixFileInputRef =
    useRef<HTMLInputElement | null>(null);

  async function readJson(response: Response) {
    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.message || "Request failed"
      );
    }

    return data;
  }

  async function loadTracks() {
    try {
      const response = await fetch(
        `${API_URL}/api/tracks`
      );

      const data = await readJson(response);

      setTracks(data as Track[]);
    } catch (error) {
      console.error(error);

      setMessage(
        "Unable to load tracks. Make sure the backend is running."
      );
    }
  }

  async function loadProfiles() {
    try {
      const response = await fetch(
        `${API_URL}/api/profiles`
      );

      const data = await readJson(response);

      setProfiles(data as ArtistProfile[]);
    } catch (error) {
      console.error(error);

      setProfileMessage(
        "Unable to load artist profiles."
      );
    }
  }

  async function loadRemixes(trackId: number) {
    try {
      const response = await fetch(
        `${API_URL}/api/tracks/${trackId}/remixes`
      );

      const data = await readJson(response);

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

  async function loadComments(trackId: number) {
    try {
      const response = await fetch(
        `${API_URL}/api/tracks/${trackId}/comments`
      );

      const data = await readJson(response);

      setComments((previous) => ({
        ...previous,
        [trackId]: data as TrackComment[],
      }));
    } catch (error) {
      console.error(error);

      setFeedbackMessage(
        "Unable to load feedback."
      );
    }
  }

  useEffect(() => {
    let cancelled = false;

    Promise.all([
      fetch(`${API_URL}/api/tracks`).then(
        async (response) => {
          const data = await readJson(response);
          return data as Track[];
        }
      ),

      fetch(`${API_URL}/api/profiles`).then(
        async (response) => {
          const data = await readJson(response);
          return data as ArtistProfile[];
        }
      ),
    ])
      .then(([trackData, profileData]) => {
        if (!cancelled) {
          setTracks(trackData);
          setProfiles(profileData);
        }
      })
      .catch((error: unknown) => {
        console.error(error);

        if (!cancelled) {
          setMessage(
            "Unable to load application data. Make sure the backend is running."
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  function isValidAudioFile(file: File) {
    const fileName = file.name.toLowerCase();

    return (
      allowedFileTypes.includes(file.type) ||
      fileName.endsWith(".mp3") ||
      fileName.endsWith(".wav")
    );
  }

  function chooseOriginalFile(
    file: File | null
  ) {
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

  function chooseRemixFile(
    file: File | null
  ) {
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
    setRemixMessage(
      `Selected: ${file.name}`
    );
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

    chooseOriginalFile(droppedFile);
  }

  function handleRemixFileChange(
    event: ChangeEvent<HTMLInputElement>
  ) {
    const selectedFile =
      event.target.files?.[0] ?? null;

    chooseRemixFile(selectedFile);
  }

  async function handleTrackSubmit(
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
    formData.append(
      "artistName",
      artistName
    );
    formData.append("genre", genre);
    formData.append(
      "audioFile",
      audioFile
    );

    try {
      setIsUploading(true);

      const response = await fetch(
        `${API_URL}/api/tracks/upload`,
        {
          method: "POST",
          body: formData,
        }
      );

      await readJson(response);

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
        error instanceof Error
          ? error.message
          : "Unable to upload track."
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

    if (
      !Number.isInteger(trackId) ||
      trackId <= 0
    ) {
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

      await readJson(response);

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
        error instanceof Error
          ? error.message
          : "Unable to upload remix."
      );
    } finally {
      setIsUploadingRemix(false);
    }
  }

  async function handleProfileSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    setProfileMessage("");

    if (!profileArtistName.trim()) {
      setProfileMessage(
        "Artist name is required."
      );

      return;
    }

    if (!profileBio.trim()) {
      setProfileMessage(
        "Artist bio is required."
      );

      return;
    }

    if (
      profileSocialLink &&
      !profileSocialLink.startsWith(
        "http://"
      ) &&
      !profileSocialLink.startsWith(
        "https://"
      )
    ) {
      setProfileMessage(
        "Social link must begin with http:// or https://"
      );

      return;
    }

    try {
      setIsSavingProfile(true);

      const response = await fetch(
        `${API_URL}/api/profiles`,
        {
          method: "POST",

          headers: {
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify({
            artistName:
              profileArtistName.trim(),

            bio: profileBio.trim(),

            socialLink:
              profileSocialLink.trim(),

            featuredTrackId:
              profileFeaturedTrackId ||
              null,
          }),
        }
      );

      await readJson(response);

      setProfileMessage(
        "Artist EPK profile created successfully."
      );

      setProfileArtistName("");
      setProfileBio("");
      setProfileSocialLink("");
      setProfileFeaturedTrackId("");

      await loadProfiles();
    } catch (error) {
      console.error(error);

      setProfileMessage(
        error instanceof Error
          ? error.message
          : "Unable to create profile."
      );
    } finally {
      setIsSavingProfile(false);
    }
  }

  async function submitComment(
    event: FormEvent<HTMLFormElement>,
    trackId: number
  ) {
    event.preventDefault();
    setFeedbackMessage("");

    if (!commentAuthor.trim()) {
      setFeedbackMessage(
        "Enter your name before posting feedback."
      );

      return;
    }

    if (!commentText.trim()) {
      setFeedbackMessage(
        "Enter feedback before posting."
      );

      return;
    }

    try {
      const response = await fetch(
        `${API_URL}/api/tracks/${trackId}/comments`,
        {
          method: "POST",

          headers: {
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify({
            authorName:
              commentAuthor.trim(),

            commentText:
              commentText.trim(),
          }),
        }
      );

      await readJson(response);

      setCommentText("");

      setFeedbackMessage(
        "Feedback submitted successfully."
      );

      await loadComments(trackId);
    } catch (error) {
      console.error(error);

      setFeedbackMessage(
        error instanceof Error
          ? error.message
          : "Unable to submit feedback."
      );
    }
  }

  async function toggleVote(
    trackId: number,
    remixId: number
  ) {
    const alreadyVoted =
      votedRemixes.has(remixId);

    try {
      const response = await fetch(
        `${API_URL}/api/remixes/${remixId}/votes`,
        {
          method: alreadyVoted
            ? "DELETE"
            : "POST",

          headers: {
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify({
            voterKey: getVoterKey(),
          }),
        }
      );

      await readJson(response);

      setVotedRemixes((previous) => {
        const next = new Set(previous);

        if (alreadyVoted) {
          next.delete(remixId);
        } else {
          next.add(remixId);
        }

        return next;
      });

      await loadRemixes(trackId);
    } catch (error) {
      console.error(error);

      setFeedbackMessage(
        error instanceof Error
          ? error.message
          : "Unable to update vote."
      );
    }
  }

  async function toggleRemixes(
    trackId: number
  ) {
    if (expandedTrackId === trackId) {
      setExpandedTrackId(null);
      return;
    }

    setExpandedTrackId(trackId);

    await loadRemixes(trackId);
  }

  async function toggleFeedback(
    trackId: number
  ) {
    if (feedbackTrackId === trackId) {
      setFeedbackTrackId(null);
      return;
    }

    setFeedbackTrackId(trackId);

    await loadComments(trackId);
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
          Share tracks, submit remixes, build
          an EPK, give feedback, and vote.
        </p>
      </header>

      {/* SWF1: Upload original track */}

      <section className="panel">
        <p className="eyebrow">SWF1</p>
        <h2>Upload an original track</h2>

        <form
          className="track-form"
          onSubmit={handleTrackSubmit}
          encType="multipart/form-data"
        >
          <label>
            Track title

            <input
              type="text"
              value={title}
              onChange={(event) =>
                setTitle(
                  event.target.value
                )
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
                setArtistName(
                  event.target.value
                )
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
                setGenre(
                  event.target.value
                )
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
              onChange={(event) =>
                chooseOriginalFile(
                  event.target.files?.[0] ??
                    null
                )
              }
            />

            <span className="file-help">
              MP3 or WAV only. Maximum file
              size: 25 MB.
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

      {/* SWF3: Remix submission */}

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
              onChange={
                handleRemixFileChange
              }
              required
            />

            <span className="file-help">
              MP3 or WAV only. Maximum file
              size: 25 MB.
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

      {/* SWF4: Artist EPK */}

      <section className="panel">
        <p className="eyebrow">SWF4</p>
        <h2>Create an Artist EPK</h2>

        <form
          className="track-form"
          onSubmit={handleProfileSubmit}
        >
          <label>
            Artist name

            <input
              type="text"
              value={profileArtistName}
              onChange={(event) =>
                setProfileArtistName(
                  event.target.value
                )
              }
              placeholder="Leep Artist"
              required
            />
          </label>

          <label>
            Social link

            <input
              type="url"
              value={profileSocialLink}
              onChange={(event) =>
                setProfileSocialLink(
                  event.target.value
                )
              }
              placeholder="https://instagram.com/artist"
            />
          </label>

          <label className="profile-bio-field">
            Artist bio

            <textarea
              value={profileBio}
              onChange={(event) =>
                setProfileBio(
                  event.target.value
                )
              }
              placeholder="Describe the artist, musical style, influences, and current projects."
              rows={5}
              maxLength={1000}
              required
            />

            <span className="file-help">
              {profileBio.length}/1000
              characters
            </span>
          </label>

          <label>
            Featured track

            <select
              value={
                profileFeaturedTrackId
              }
              onChange={(event) =>
                setProfileFeaturedTrackId(
                  event.target.value
                )
              }
            >
              <option value="">
                No featured track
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

          <button
            type="submit"
            disabled={isSavingProfile}
          >
            {isSavingProfile
              ? "Saving profile..."
              : "Create EPK profile"}
          </button>
        </form>

        {profileMessage && (
          <p className="message">
            {profileMessage}
          </p>
        )}

        <div className="section-heading profile-heading">
          <div>
            <p className="eyebrow">
              ARTIST DIRECTORY
            </p>

            <h2>Artist profiles</h2>
          </div>

          <button
            type="button"
            className="secondary"
            onClick={() =>
              void loadProfiles()
            }
          >
            Refresh profiles
          </button>
        </div>

        {profiles.length === 0 ? (
          <p>
            No artist profiles created yet.
          </p>
        ) : (
          <div className="profile-grid">
            {profiles.map((profile) => {
              const featuredAudio =
                profile.featured_track_audio_url
                  ? `${API_URL}${profile.featured_track_audio_url}`
                  : null;

              return (
                <article
                  className="profile-card"
                  key={profile.id}
                >
                  <div className="profile-avatar">
                    {profile.artist_name
                      .charAt(0)
                      .toUpperCase()}
                  </div>

                  <span className="epk-label">
                    ARTIST EPK
                  </span>

                  <h3>
                    {profile.artist_name}
                  </h3>

                  <p className="profile-bio">
                    {profile.bio}
                  </p>

                  {profile.social_link && (
                    <a
                      className="social-link"
                      href={
                        profile.social_link
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open social profile
                    </a>
                  )}

                  {profile.featured_track_title ? (
                    <div className="featured-track">
                      <span className="featured-label">
                        FEATURED TRACK
                      </span>

                      <h4>
                        {
                          profile.featured_track_title
                        }
                      </h4>

                      <p>
                        By{" "}
                        {
                          profile.featured_track_artist
                        }
                      </p>

                      {featuredAudio && (
                        <audio
                          className="audio-player"
                          controls
                          preload="metadata"
                        >
                          <source
                            src={
                              featuredAudio
                            }
                          />

                          Your browser does not
                          support audio playback.
                        </audio>
                      )}
                    </div>
                  ) : (
                    <p className="no-featured-track">
                      No featured track selected.
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* SWF5: Feedback and voting */}

      <section className="panel">
        <p className="eyebrow">SWF5</p>

        <div className="section-heading">
          <div>
            <h2>
              Community tracks, feedback,
              and voting
            </h2>
          </div>

          <button
            type="button"
            className="secondary"
            onClick={() =>
              void loadTracks()
            }
          >
            Refresh tracks
          </button>
        </div>

        {tracks.length === 0 ? (
          <p>
            No tracks have been uploaded yet.
          </p>
        ) : (
          <div className="track-grid">
            {tracks.map((track) => {
              const trackRemixes =
                remixes[track.id] ?? [];

              const trackComments =
                comments[track.id] ?? [];

              const remixesAreVisible =
                expandedTrackId === track.id;

              const feedbackIsVisible =
                feedbackTrackId === track.id;

              const trackAudioSource =
                track.audio_url
                  ? `${API_URL}${track.audio_url}`
                  : null;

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

                  {trackAudioSource ? (
                    <audio
                      className="audio-player"
                      controls
                      preload="metadata"
                    >
                      <source
                        src={
                          trackAudioSource
                        }
                      />

                      Your browser does not
                      support audio playback.
                    </audio>
                  ) : (
                    <p>
                      No audio file available.
                    </p>
                  )}

                  <div className="track-actions">
                    <button
                      type="button"
                      className="secondary"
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

                    <button
                      type="button"
                      className="secondary"
                      onClick={() =>
                        void toggleFeedback(
                          track.id
                        )
                      }
                    >
                      {feedbackIsVisible
                        ? "Hide feedback"
                        : "Show feedback"}
                    </button>
                  </div>

                  {remixesAreVisible && (
                    <div className="remix-list">
                      <h4>
                        Remixes of{" "}
                        {track.title}
                      </h4>

                      {trackRemixes.length ===
                      0 ? (
                        <p>
                          No remixes submitted
                          yet.
                        </p>
                      ) : (
                        trackRemixes.map(
                          (remix) => {
                            const hasVoted =
                              votedRemixes.has(
                                remix.id
                              );

                            return (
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

                                <button
                                  type="button"
                                  className={`vote-button ${
                                    hasVoted
                                      ? "voted"
                                      : ""
                                  }`}
                                  onClick={() =>
                                    void toggleVote(
                                      track.id,
                                      remix.id
                                    )
                                  }
                                >
                                  {hasVoted
                                    ? "Remove vote"
                                    : "Upvote"}

                                  {" · "}

                                  {remix.vote_count ??
                                    0}
                                </button>
                              </div>
                            );
                          }
                        )
                      )}
                    </div>
                  )}

                  {feedbackIsVisible && (
                    <div className="feedback-panel">
                      <h4>
                        Feedback for{" "}
                        {track.title}
                      </h4>

                      <form
                        className="feedback-form"
                        onSubmit={(event) =>
                          void submitComment(
                            event,
                            track.id
                          )
                        }
                      >
                        <input
                          type="text"
                          placeholder="Your name"
                          value={commentAuthor}
                          onChange={(event) =>
                            setCommentAuthor(
                              event.target.value
                            )
                          }
                          maxLength={100}
                          required
                        />

                        <textarea
                          placeholder="Write constructive feedback"
                          value={commentText}
                          onChange={(event) =>
                            setCommentText(
                              event.target.value
                            )
                          }
                          maxLength={500}
                          rows={4}
                          required
                        />

                        <small>
                          {commentText.length}
                          /500 characters
                        </small>

                        <button type="submit">
                          Post feedback
                        </button>
                      </form>

                      {feedbackMessage && (
                        <p className="message">
                          {feedbackMessage}
                        </p>
                      )}

                      <div className="comment-list">
                        {trackComments.length ===
                        0 ? (
                          <p>
                            No feedback posted
                            yet.
                          </p>
                        ) : (
                          trackComments.map(
                            (comment) => (
                              <div
                                className="comment-card"
                                key={
                                  comment.id
                                }
                              >
                                <strong>
                                  {
                                    comment.author_name
                                  }
                                </strong>

                                <p>
                                  {
                                    comment.comment_text
                                  }
                                </p>

                                <time>
                                  {new Date(
                                    comment.created_at
                                  ).toLocaleString()}
                                </time>
                              </div>
                            )
                          )
                        )}
                      </div>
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