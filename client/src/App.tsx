import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, FormEvent } from "react";
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from "react-router";
import { AnimatePresence, motion } from "framer-motion";
import Navbar from "./components/Navbar";
import "./App.css";

type Track = {
  id: number;
  title: string;
  artist_name: string;
  genre: string;
  audio_url: string | null;
  user_id: number | null;
  created_at: string;
};

type Remix = {
  id: number;
  track_id: number;
  remix_title: string;
  remixer_name: string;
  remix_url: string;
  user_id: number | null;
  status: "pending" | "approved" | "rejected";
  section_label: string;
  created_at: string;
  original_track_title?: string;
  original_artist_name?: string;
  vote_count: number;
  hasVoted?: boolean;
};

type ArtistProfile = {
  id: number;
  artist_name: string;
  bio: string;
  social_link: string | null;
  featured_track_id: number | null;
  user_id: number | null;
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
  user_id: number | null;
  created_at: string;
};

type TrackStem = {
  id: number;
  track_id: number;
  user_id: number;
  stem_type: string;
  stem_url: string;
  created_at: string;
};

type AppNotification = {
  id: number;
  type: string;
  message: string;
  track_id: number | null;
  is_read: boolean;
  created_at: string;
};

type ApiMessage = {
  message?: string;
  voteCount?: number;
};

type CurrentUser = {
  id: number;
  username: string;
  email: string;
};
const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3000";
const MAXIMUM_FILE_SIZE = 25 * 1024 * 1024;

const allowedFileTypes = ["audio/mpeg", "audio/wav", "audio/x-wav", "audio/wave"];

const GENRES = ["Hip-Hop", "R&B", "Pop", "Rock", "Electronic", "Other"];

const STEM_TYPES = ["Drums", "Bass", "Vocals", "Guitar", "Keys", "Percussion", "Synth", "Other"];

const REMIX_SECTIONS = ["Full track", "Intro", "Verse", "Chorus", "Bridge", "Drop", "Outro"];

function authHeaders(json = false) {
  const headers: Record<string, string> = {};
  const token = localStorage.getItem("leep_token");

  if (token) headers.Authorization = `Bearer ${token}`;
  if (json) headers["Content-Type"] = "application/json";

  return headers;
}

function errorText(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

async function readJson(response: Response) {
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || "Request failed");
  }

  return data;
}

function buildTracksUrl(search: string, genre: string, sort: string) {
  const queryParams = new URLSearchParams();

  if (search.trim()) queryParams.set("search", search.trim());
  if (genre !== "All") queryParams.set("genre", genre);
  queryParams.set("sortBy", sort);

  return `${API_URL}/api/tracks?${queryParams.toString()}`;
}

function isValidAudioFile(file: File) {
  const fileName = file.name.toLowerCase();

  return (
    allowedFileTypes.includes(file.type) ||
    fileName.endsWith(".mp3") ||
    fileName.endsWith(".wav")
  );
}

/* ADVANCED REMIX: waveform drawn from the audio file */

function Waveform({ src }: { src: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    const audioContext = new OfflineAudioContext(1, 1, 44100);

    fetch(src)
      .then((response) => response.arrayBuffer())
      .then((buffer) => audioContext.decodeAudioData(buffer))
      .then((audioBuffer) => {
        const canvas = canvasRef.current;
        if (cancelled || !canvas) return;

        const context = canvas.getContext("2d");
        if (!context) return;

        const { width, height } = canvas;
        const data = audioBuffer.getChannelData(0);
        const bars = 120;
        const step = Math.floor(data.length / bars);
        const barWidth = width / bars;

        context.clearRect(0, 0, width, height);
        context.fillStyle = "#a78bfa";

        for (let i = 0; i < bars; i++) {
          let peak = 0;

          for (let j = 0; j < step; j += 50) {
            const value = Math.abs(data[i * step + j] ?? 0);
            if (value > peak) peak = value;
          }

          const barHeight = Math.max(2, peak * height);
          context.fillRect(i * barWidth, (height - barHeight) / 2, barWidth - 1, barHeight);
        }
      })
      .catch(() => {
        /* waveform is optional */
      });

    return () => {
      cancelled = true;
    };
  }, [src]);

  return <canvas ref={canvasRef} className="waveform" width={600} height={60} />;
}

function App() {
  const navigate = useNavigate();
  const location = useLocation();

  /* Tracks and upload */

  const [tracks, setTracks] = useState<Track[]>([]);
  const [title, setTitle] = useState("");
  const [artistName, setArtistName] = useState("");
  const [genre, setGenre] = useState("");
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [message, setMessage] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  /* Authentication */

  const [registerUsername, setRegisterUsername] = useState("");
  const [registerEmail, setRegisterEmail] = useState("");
  const [registerPassword, setRegisterPassword] = useState("");
  const [registerMessage, setRegisterMessage] = useState("");
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginMessage, setLoginMessage] = useState("");

  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(() => {
    const savedUser = localStorage.getItem("leep_user");
    if (!savedUser) return null;

    try {
      return JSON.parse(savedUser);
    } catch {
      return null;
    }
  });

  /* Remixes */

  const [selectedTrackId, setSelectedTrackId] = useState("");
  const [remixTitle, setRemixTitle] = useState("");
  const [remixerName, setRemixerName] = useState("");
  const [remixSection, setRemixSection] = useState("Full track");
  const [remixFile, setRemixFile] = useState<File | null>(null);
  const [remixMessage, setRemixMessage] = useState("");
  const [isUploadingRemix, setIsUploadingRemix] = useState(false);
  const [remixes, setRemixes] = useState<Record<number, Remix[]>>({});
  const [expandedTrackId, setExpandedTrackId] = useState<number | null>(null);

  /* Profiles */

  const [profiles, setProfiles] = useState<ArtistProfile[]>([]);
  const [profileArtistName, setProfileArtistName] = useState("");
  const [profileBio, setProfileBio] = useState("");
  const [profileSocialLink, setProfileSocialLink] = useState("");
  const [profileFeaturedTrackId, setProfileFeaturedTrackId] = useState("");
  const [profileMessage, setProfileMessage] = useState("");
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  /* Feedback and voting */

  const [comments, setComments] = useState<Record<number, TrackComment[]>>({});
  const [feedbackTrackId, setFeedbackTrackId] = useState<number | null>(null);
  const [commentAuthor, setCommentAuthor] = useState("");
  const [commentText, setCommentText] = useState("");
  const [feedbackMessage, setFeedbackMessage] = useState("");
  const [votedRemixes, setVotedRemixes] = useState<Set<number>>(new Set());

  /* Search and filtering */

  const [searchQuery, setSearchQuery] = useState("");
  const [genreFilter, setGenreFilter] = useState("All");
  const [sortBy, setSortBy] = useState("newest");
  const [loadedKey, setLoadedKey] = useState("");
  const currentKey = `${searchQuery}|${genreFilter}|${sortBy}`;
  const isLoadingTracks = loadedKey !== currentKey;

  /* Content management: edit state */

  const [editingTrackId, setEditingTrackId] = useState<number | null>(null);
  const [editTrackTitle, setEditTrackTitle] = useState("");
  const [editTrackArtist, setEditTrackArtist] = useState("");
  const [editTrackGenre, setEditTrackGenre] = useState("");

  const [editingRemixId, setEditingRemixId] = useState<number | null>(null);
  const [editRemixTitle, setEditRemixTitle] = useState("");
  const [editRemixerName, setEditRemixerName] = useState("");

  const [editingCommentId, setEditingCommentId] = useState<number | null>(null);
  const [editCommentText, setEditCommentText] = useState("");

  const [editingProfileId, setEditingProfileId] = useState<number | null>(null);
  const [editProfileName, setEditProfileName] = useState("");
  const [editProfileBio, setEditProfileBio] = useState("");
  const [editProfileLink, setEditProfileLink] = useState("");
  const [editProfileTrackId, setEditProfileTrackId] = useState("");

  /* Multi-stem */

  const [stems, setStems] = useState<Record<number, TrackStem[]>>({});
  const [stemsOpenTrackId, setStemsOpenTrackId] = useState<number | null>(null);
  const [stemType, setStemType] = useState("");
  const [stemFile, setStemFile] = useState<File | null>(null);
  const [stemMessage, setStemMessage] = useState("");
  const [isUploadingStem, setIsUploadingStem] = useState(false);
  const [mutedStems, setMutedStems] = useState<Set<number>>(new Set());
  const [soloStemId, setSoloStemId] = useState<number | null>(null);

  /* Notifications */

  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  /* Element references */

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const remixFileInputRef = useRef<HTMLInputElement | null>(null);
  const stemFileInputRef = useRef<HTMLInputElement | null>(null);
  const stemAudioRefs = useRef<Record<number, HTMLAudioElement | null>>({});

  /* Loaders */

  async function loadTracks() {
    try {
      const response = await fetch(buildTracksUrl(searchQuery, genreFilter, sortBy));
      setTracks((await readJson(response)) as Track[]);
    } catch (error) {
      console.error(error);
      setMessage("Unable to load tracks. Make sure the backend is running.");
    }
  }

  async function loadProfiles() {
    try {
      const response = await fetch(`${API_URL}/api/profiles`);
      setProfiles((await readJson(response)) as ArtistProfile[]);
    } catch (error) {
      console.error(error);
      setProfileMessage("Unable to load artist profiles.");
    }
  }

  async function loadRemixes(trackId: number) {
    try {
      const response = await fetch(`${API_URL}/api/tracks/${trackId}/remixes`, {
        headers: authHeaders(),
      });
      const data = (await readJson(response)) as Remix[];

      setRemixes((previous) => ({ ...previous, [trackId]: data }));

      setVotedRemixes(
        new Set(data.filter((remix) => remix.hasVoted).map((remix) => remix.id))
      );
    } catch (error) {
      console.error(error);
      setRemixMessage("Unable to load remixes for this track.");
    }
  }

  async function loadComments(trackId: number) {
    try {
      const response = await fetch(`${API_URL}/api/tracks/${trackId}/comments`);
      const data = (await readJson(response)) as TrackComment[];
      setComments((previous) => ({ ...previous, [trackId]: data }));
    } catch (error) {
      console.error(error);
      setFeedbackMessage("Unable to load feedback.");
    }
  }

  async function loadStems(trackId: number) {
    try {
      const response = await fetch(`${API_URL}/api/tracks/${trackId}/stems`);
      const data = (await readJson(response)) as TrackStem[];
      setStems((previous) => ({ ...previous, [trackId]: data }));
    } catch (error) {
      console.error(error);
      setStemMessage("Unable to load stems.");
    }
  }

  /* Reload tracks whenever search, genre, or sort changes */

  useEffect(() => {
    let cancelled = false;
    const key = `${searchQuery}|${genreFilter}|${sortBy}`;

    fetch(buildTracksUrl(searchQuery, genreFilter, sortBy))
      .then(async (response) => {
        const data = await readJson(response);
        if (!cancelled) {
          setTracks(data as Track[]);
          setLoadedKey(key);
        }
      })
      .catch((error: unknown) => {
        console.error(error);
        if (!cancelled) {
          setMessage("Unable to load tracks. Make sure the backend is running.");
          setLoadedKey(key);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [searchQuery, genreFilter, sortBy]);

  /* Load profiles once */

  useEffect(() => {
    let cancelled = false;

    fetch(`${API_URL}/api/profiles`)
      .then(async (response) => {
        const data = await readJson(response);
        if (!cancelled) setProfiles(data as ArtistProfile[]);
      })
      .catch((error: unknown) => {
        console.error(error);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  /* Poll notifications every 15 seconds while logged in */

  useEffect(() => {
    if (!currentUser) return;

    let cancelled = false;

    const poll = () => {
      fetch(`${API_URL}/api/notifications`, { headers: authHeaders() })
        .then(async (response) => {
          const data = await readJson(response);
          if (!cancelled) {
            setNotifications(data.notifications as AppNotification[]);
          }
        })
        .catch((error: unknown) => {
          console.error(error);
        });
    };

    poll();
    const timer = window.setInterval(poll, 15000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [currentUser]);

  /* File selection */

  function chooseOriginalFile(file: File | null) {
    setMessage("");

    if (!file) {
      setAudioFile(null);
      return;
    }

    if (!isValidAudioFile(file)) {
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

  function chooseRemixFile(file: File | null) {
    setRemixMessage("");

    if (!file) {
      setRemixFile(null);
      return;
    }

    if (!isValidAudioFile(file)) {
      setRemixFile(null);
      setRemixMessage("Only MP3 and WAV remix files are allowed.");
      return;
    }

    if (file.size > MAXIMUM_FILE_SIZE) {
      setRemixFile(null);
      setRemixMessage("The remix file must be 25 MB or smaller.");
      return;
    }

    setRemixFile(file);
    setRemixMessage(`Selected: ${file.name}`);
  }

  function chooseStemFile(file: File | null) {
    setStemMessage("");

    if (!file) {
      setStemFile(null);
      return;
    }

    if (!isValidAudioFile(file)) {
      setStemFile(null);
      setStemMessage("Only MP3 and WAV stem files are allowed.");
      return;
    }

    if (file.size > MAXIMUM_FILE_SIZE) {
      setStemFile(null);
      setStemMessage("The stem file must be 25 MB or smaller.");
      return;
    }

    setStemFile(file);
    setStemMessage(`Selected: ${file.name}`);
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
    chooseOriginalFile(event.dataTransfer.files?.[0] ?? null);
  }

  function handleRemixFileChange(event: ChangeEvent<HTMLInputElement>) {
    chooseRemixFile(event.target.files?.[0] ?? null);
  }

  /* Authentication handlers */

  async function handleRegisterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRegisterMessage("");

    try {
      const response = await fetch(`${API_URL}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: registerUsername,
          email: registerEmail,
          password: registerPassword,
        }),
      });

      const data = (await response.json()) as ApiMessage;

      if (!response.ok) {
        throw new Error(data.message || "Registration failed");
      }

      setRegisterMessage("Account created successfully.");
      setLoginMessage("Account created. You can log in now.");
      navigate("/login");
      setRegisterUsername("");
      setRegisterEmail("");
      setRegisterPassword("");
    } catch (error) {
      setRegisterMessage(errorText(error, "Registration failed."));
    }
  }

  async function handleLoginSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginMessage("");

    try {
      const response = await fetch(`${API_URL}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });

      const data = (await response.json()) as {
        token: string;
        user: CurrentUser;
        message: string;
      };

      if (!response.ok) {
        throw new Error(data.message || "Login failed");
      }

      localStorage.setItem("leep_token", data.token);
      localStorage.setItem("leep_user", JSON.stringify(data.user));
      setCurrentUser(data.user);
      navigate("/tracks");
      setLoginMessage(`Welcome ${data.user.username}`);
      setLoginEmail("");
      setLoginPassword("");
    } catch (error) {
      setLoginMessage(errorText(error, "Login failed"));
    }
  }

  function handleLogout() {
    localStorage.removeItem("leep_token");
    localStorage.removeItem("leep_user");
    setCurrentUser(null);
    setNotifications([]);
    setLoginMessage("Logged out successfully.");
    navigate("/");
  }

  /* Upload handlers */

  async function handleTrackSubmit(event: FormEvent<HTMLFormElement>) {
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
        headers: authHeaders(),
        body: formData,
      });

      await readJson(response);

      setMessage("Track uploaded successfully.");
      setTitle("");
      setArtistName("");
      setGenre("");
      setAudioFile(null);

      if (fileInputRef.current) fileInputRef.current.value = "";

      await loadTracks();
    } catch (error) {
      console.error(error);
      setMessage(errorText(error, "Unable to upload track."));
    } finally {
      setIsUploading(false);
    }
  }

  async function handleRemixSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRemixMessage("");

    const trackId = Number(selectedTrackId);

    if (!Number.isInteger(trackId) || trackId <= 0) {
      setRemixMessage("Please select an original track.");
      return;
    }

    if (!remixTitle.trim()) {
      setRemixMessage("Please enter a remix title.");
      return;
    }

    if (!remixerName.trim()) {
      setRemixMessage("Please enter the remixer name.");
      return;
    }

    if (!remixFile) {
      setRemixMessage("Please select an MP3 or WAV remix file.");
      return;
    }

    const formData = new FormData();
    formData.append("remixTitle", remixTitle.trim());
    formData.append("remixerName", remixerName.trim());
    formData.append("sectionLabel", remixSection);
    formData.append("audioFile", remixFile);

    try {
      setIsUploadingRemix(true);

      const response = await fetch(`${API_URL}/api/tracks/${trackId}/remixes`, {
        method: "POST",
        headers: authHeaders(),
        body: formData,
      });

      const data = await readJson(response);

      setRemixMessage(
        data.remix?.status === "pending"
          ? "Remix uploaded. It is pending approval by the original track owner."
          : "Remix uploaded and approved."
      );

      setRemixTitle("");
      setRemixerName("");
      setRemixSection("Full track");
      setRemixFile(null);

      if (remixFileInputRef.current) remixFileInputRef.current.value = "";

      await loadRemixes(trackId);
      setExpandedTrackId(trackId);
    } catch (error) {
      console.error(error);
      setRemixMessage(errorText(error, "Unable to upload remix."));
    } finally {
      setIsUploadingRemix(false);
    }
  }

  async function handleProfileSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfileMessage("");

    if (!profileArtistName.trim()) {
      setProfileMessage("Artist name is required.");
      return;
    }

    if (!profileBio.trim()) {
      setProfileMessage("Artist bio is required.");
      return;
    }

    if (
      profileSocialLink &&
      !profileSocialLink.startsWith("http://") &&
      !profileSocialLink.startsWith("https://")
    ) {
      setProfileMessage("Social link must begin with http:// or https://");
      return;
    }

    try {
      setIsSavingProfile(true);

      const response = await fetch(`${API_URL}/api/profiles`, {
        method: "POST",
        headers: authHeaders(true),
        body: JSON.stringify({
          artistName: profileArtistName.trim(),
          bio: profileBio.trim(),
          socialLink: profileSocialLink.trim(),
          featuredTrackId: profileFeaturedTrackId || null,
        }),
      });

      await readJson(response);

      setProfileMessage("Artist EPK profile created successfully.");
      setProfileArtistName("");
      setProfileBio("");
      setProfileSocialLink("");
      setProfileFeaturedTrackId("");

      await loadProfiles();
    } catch (error) {
      console.error(error);
      setProfileMessage(errorText(error, "Unable to create profile."));
    } finally {
      setIsSavingProfile(false);
    }
  }

  async function submitComment(event: FormEvent<HTMLFormElement>, trackId: number) {
    event.preventDefault();
    setFeedbackMessage("");

    if (!commentAuthor.trim()) {
      setFeedbackMessage("Enter your name before posting feedback.");
      return;
    }

    if (!commentText.trim()) {
      setFeedbackMessage("Enter feedback before posting.");
      return;
    }

    try {
      const response = await fetch(`${API_URL}/api/tracks/${trackId}/comments`, {
        method: "POST",
        headers: authHeaders(true),
        body: JSON.stringify({
          authorName: commentAuthor.trim(),
          commentText: commentText.trim(),
        }),
      });

      await readJson(response);

      setCommentText("");
      setFeedbackMessage("Feedback submitted successfully.");
      await loadComments(trackId);
    } catch (error) {
      console.error(error);
      setFeedbackMessage(errorText(error, "Unable to submit feedback."));
    }
  }

  async function handleStemSubmit(event: FormEvent<HTMLFormElement>, trackId: number) {
    event.preventDefault();
    setStemMessage("");

    if (!stemType) {
      setStemMessage("Choose a stem type.");
      return;
    }

    if (!stemFile) {
      setStemMessage("Select an MP3 or WAV stem file.");
      return;
    }

    const formData = new FormData();
    formData.append("stemType", stemType);
    formData.append("audioFile", stemFile);

    try {
      setIsUploadingStem(true);

      const response = await fetch(`${API_URL}/api/tracks/${trackId}/stems`, {
        method: "POST",
        headers: authHeaders(),
        body: formData,
      });

      await readJson(response);

      setStemMessage("Stem uploaded successfully.");
      setStemType("");
      setStemFile(null);

      if (stemFileInputRef.current) stemFileInputRef.current.value = "";

      await loadStems(trackId);
    } catch (error) {
      console.error(error);
      setStemMessage(errorText(error, "Unable to upload stem."));
    } finally {
      setIsUploadingStem(false);
    }
  }

  /* Authorization: delete handlers */

  async function deleteTrack(trackId: number) {
    setMessage("");

    try {
      const response = await fetch(`${API_URL}/api/tracks/${trackId}`, {
        method: "DELETE",
        headers: authHeaders(),
      });

      await readJson(response);

      setMessage("Track deleted successfully.");
      setTracks((previous) => previous.filter((track) => track.id !== trackId));
    } catch (error) {
      console.error(error);
      setMessage(errorText(error, "Unable to delete track."));
    }
  }

  async function deleteRemix(trackId: number, remixId: number) {
    setRemixMessage("");

    try {
      const response = await fetch(`${API_URL}/api/remixes/${remixId}`, {
        method: "DELETE",
        headers: authHeaders(),
      });

      await readJson(response);

      setRemixMessage("Remix deleted successfully.");
      setRemixes((previous) => ({
        ...previous,
        [trackId]: (previous[trackId] ?? []).filter((remix) => remix.id !== remixId),
      }));
    } catch (error) {
      console.error(error);
      setRemixMessage(errorText(error, "Unable to delete remix."));
    }
  }

  async function deleteComment(trackId: number, commentId: number) {
    setFeedbackMessage("");

    try {
      const response = await fetch(`${API_URL}/api/comments/${commentId}`, {
        method: "DELETE",
        headers: authHeaders(),
      });

      await readJson(response);

      setFeedbackMessage("Comment deleted successfully.");
      setComments((previous) => ({
        ...previous,
        [trackId]: (previous[trackId] ?? []).filter((comment) => comment.id !== commentId),
      }));
    } catch (error) {
      console.error(error);
      setFeedbackMessage(errorText(error, "Unable to delete comment."));
    }
  }

  async function deleteProfile(profileId: number) {
    setProfileMessage("");

    try {
      const response = await fetch(`${API_URL}/api/profiles/${profileId}`, {
        method: "DELETE",
        headers: authHeaders(),
      });

      await readJson(response);

      setProfileMessage("Artist profile deleted successfully.");
      setProfiles((previous) => previous.filter((profile) => profile.id !== profileId));
    } catch (error) {
      console.error(error);
      setProfileMessage(errorText(error, "Unable to delete profile."));
    }
  }

  async function deleteStem(trackId: number, stemId: number) {
    setStemMessage("");

    try {
      const response = await fetch(`${API_URL}/api/stems/${stemId}`, {
        method: "DELETE",
        headers: authHeaders(),
      });

      await readJson(response);

      setStemMessage("Stem deleted successfully.");
      await loadStems(trackId);
    } catch (error) {
      console.error(error);
      setStemMessage(errorText(error, "Unable to delete stem."));
    }
  }

  /* Content management: edit handlers */

  function startEditTrack(track: Track) {
    setEditingTrackId(track.id);
    setEditTrackTitle(track.title);
    setEditTrackArtist(track.artist_name);
    setEditTrackGenre(track.genre);
  }

  async function saveTrackEdit(trackId: number) {
    setMessage("");

    try {
      const response = await fetch(`${API_URL}/api/tracks/${trackId}`, {
        method: "PUT",
        headers: authHeaders(true),
        body: JSON.stringify({
          title: editTrackTitle,
          artistName: editTrackArtist,
          genre: editTrackGenre,
        }),
      });

      const data = await readJson(response);

      setTracks((previous) =>
        previous.map((track) => (track.id === trackId ? { ...track, ...data.track } : track))
      );
      setEditingTrackId(null);
      setMessage("Track updated successfully.");
    } catch (error) {
      console.error(error);
      setMessage(errorText(error, "Unable to update track."));
    }
  }

  function startEditRemix(remix: Remix) {
    setEditingRemixId(remix.id);
    setEditRemixTitle(remix.remix_title);
    setEditRemixerName(remix.remixer_name);
  }

  async function saveRemixEdit(trackId: number, remixId: number) {
    setRemixMessage("");

    try {
      const response = await fetch(`${API_URL}/api/remixes/${remixId}`, {
        method: "PUT",
        headers: authHeaders(true),
        body: JSON.stringify({
          remixTitle: editRemixTitle,
          remixerName: editRemixerName,
        }),
      });

      const data = await readJson(response);

      setRemixes((previous) => ({
        ...previous,
        [trackId]: (previous[trackId] ?? []).map((remix) =>
          remix.id === remixId ? { ...remix, ...data.remix } : remix
        ),
      }));
      setEditingRemixId(null);
      setRemixMessage("Remix updated successfully.");
    } catch (error) {
      console.error(error);
      setRemixMessage(errorText(error, "Unable to update remix."));
    }
  }

  function startEditComment(comment: TrackComment) {
    setEditingCommentId(comment.id);
    setEditCommentText(comment.comment_text);
  }

  async function saveCommentEdit(trackId: number, commentId: number) {
    setFeedbackMessage("");

    try {
      const response = await fetch(`${API_URL}/api/comments/${commentId}`, {
        method: "PUT",
        headers: authHeaders(true),
        body: JSON.stringify({ commentText: editCommentText }),
      });

      const data = await readJson(response);

      setComments((previous) => ({
        ...previous,
        [trackId]: (previous[trackId] ?? []).map((comment) =>
          comment.id === commentId ? { ...comment, ...data.comment } : comment
        ),
      }));
      setEditingCommentId(null);
      setFeedbackMessage("Comment updated successfully.");
    } catch (error) {
      console.error(error);
      setFeedbackMessage(errorText(error, "Unable to update comment."));
    }
  }

  function startEditProfile(profile: ArtistProfile) {
    setEditingProfileId(profile.id);
    setEditProfileName(profile.artist_name);
    setEditProfileBio(profile.bio);
    setEditProfileLink(profile.social_link ?? "");
    setEditProfileTrackId(profile.featured_track_id ? String(profile.featured_track_id) : "");
  }

  async function saveProfileEdit(profileId: number) {
    setProfileMessage("");

    try {
      const response = await fetch(`${API_URL}/api/profiles/${profileId}`, {
        method: "PUT",
        headers: authHeaders(true),
        body: JSON.stringify({
          artistName: editProfileName,
          bio: editProfileBio,
          socialLink: editProfileLink,
          featuredTrackId: editProfileTrackId || null,
        }),
      });

      await readJson(response);

      setEditingProfileId(null);
      setProfileMessage("Artist profile updated successfully.");
      await loadProfiles();
    } catch (error) {
      console.error(error);
      setProfileMessage(errorText(error, "Unable to update profile."));
    }
  }

  /* Approval workflow */

  async function updateRemixStatus(
    trackId: number,
    remixId: number,
    status: "approved" | "rejected"
  ) {
    setRemixMessage("");

    try {
      const response = await fetch(`${API_URL}/api/remixes/${remixId}/status`, {
        method: "PUT",
        headers: authHeaders(true),
        body: JSON.stringify({ status }),
      });

      await readJson(response);

      setRemixMessage(`Remix ${status} successfully.`);
      await loadRemixes(trackId);
      await loadTracks();
    } catch (error) {
      console.error(error);
      setRemixMessage(errorText(error, "Unable to update remix status."));
    }
  }

  /* Multi-stem: playback controls */

  function getStemAudios(trackId: number) {
    return (stems[trackId] ?? [])
      .map((stem) => stemAudioRefs.current[stem.id])
      .filter((audio): audio is HTMLAudioElement => Boolean(audio));
  }

  function playAllStems(trackId: number) {
    const audios = getStemAudios(trackId);
    if (audios.length === 0) return;

    const startAt = audios[0].currentTime;
    audios.forEach((audio) => {
      audio.currentTime = startAt;
    });

    void Promise.all(audios.map((audio) => audio.play())).catch((error: unknown) => {
      console.error(error);
    });
  }

  function pauseAllStems(trackId: number) {
    getStemAudios(trackId).forEach((audio) => audio.pause());
  }

  function restartAllStems(trackId: number) {
    const audios = getStemAudios(trackId);

    audios.forEach((audio) => {
      audio.currentTime = 0;
    });

    void Promise.all(audios.map((audio) => audio.play())).catch((error: unknown) => {
      console.error(error);
    });
  }

  function toggleMuteStem(stemId: number) {
    setMutedStems((previous) => {
      const next = new Set(previous);

      if (next.has(stemId)) next.delete(stemId);
      else next.add(stemId);

      return next;
    });
  }

  function toggleSolo(stemId: number) {
    setSoloStemId((previous) => (previous === stemId ? null : stemId));
  }

  /* Notification actions */

  async function markNotificationRead(notificationId: number) {
    try {
      const response = await fetch(
        `${API_URL}/api/notifications/${notificationId}/read`,
        { method: "PUT", headers: authHeaders() }
      );

      await readJson(response);

      setNotifications((previous) =>
        previous.map((item) =>
          item.id === notificationId ? { ...item, is_read: true } : item
        )
      );
    } catch (error) {
      console.error(error);
    }
  }

  async function markAllNotificationsRead() {
    try {
      const response = await fetch(`${API_URL}/api/notifications/read-all`, {
        method: "PUT",
        headers: authHeaders(),
      });

      await readJson(response);

      setNotifications((previous) =>
        previous.map((item) => ({ ...item, is_read: true }))
      );
    } catch (error) {
      console.error(error);
    }
  }

  async function dismissNotification(notificationId: number) {
    try {
      const response = await fetch(
        `${API_URL}/api/notifications/${notificationId}`,
        { method: "DELETE", headers: authHeaders() }
      );

      await readJson(response);

      setNotifications((previous) =>
        previous.filter((item) => item.id !== notificationId)
      );
    } catch (error) {
      console.error(error);
    }
  }

  /* Voting (SECURITY: login required, one vote per user account) */

  async function toggleVote(trackId: number, remixId: number) {
    if (!currentUser) {
      setFeedbackMessage("Login required to vote.");
      return;
    }

    const alreadyVoted = votedRemixes.has(remixId);

    try {
      const response = await fetch(`${API_URL}/api/remixes/${remixId}/votes`, {
        method: alreadyVoted ? "DELETE" : "POST",
        headers: authHeaders(),
      });

      await readJson(response);

      setVotedRemixes((previous) => {
        const next = new Set(previous);

        if (alreadyVoted) next.delete(remixId);
        else next.add(remixId);

        return next;
      });

      await loadRemixes(trackId);
    } catch (error) {
      console.error(error);
      setFeedbackMessage(errorText(error, "Unable to update vote."));
    }
  }

  /* Panel toggles */

  async function toggleRemixes(trackId: number) {
    if (expandedTrackId === trackId) {
      setExpandedTrackId(null);
      return;
    }

    setExpandedTrackId(trackId);
    await loadRemixes(trackId);
  }

  async function toggleFeedback(trackId: number) {
    if (feedbackTrackId === trackId) {
      setFeedbackTrackId(null);
      return;
    }

    setFeedbackTrackId(trackId);
    await loadComments(trackId);
  }

  async function toggleStems(trackId: number) {
    if (stemsOpenTrackId === trackId) {
      setStemsOpenTrackId(null);
      return;
    }

    setStemsOpenTrackId(trackId);
    await loadStems(trackId);
  }

  const unreadCount = notifications.filter((item) => !item.is_read).length;

  const loginNotice = currentUser ? null : (
    <section className="panel">
      <p className="message">
        Login required to upload tracks, submit remixes, create profiles, and post
        feedback. <Link to="/login">Log in</Link> or{" "}
        <Link to="/register">create an account</Link>.
      </p>
    </section>
  );

  return (
    <>
      <Navbar
        username={currentUser?.username ?? null}
        unreadCount={unreadCount}
        onLogout={handleLogout}
      />

      <main className="app">
        <AnimatePresence mode="wait">
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.25, ease: "easeOut" }}
        >
        <Routes location={location}>
        <Route
          path="/"
          element={
            <div className="page">
              <header className="hero">
                <p className="eyebrow">LEEP MUSIC COLLABORATION</p>
                <h1>Upload. Discover. Collaborate.</h1>
                <p>Share tracks, submit remixes, build an EPK, give feedback, and vote.</p>

                <div className="cta-row">
                  <Link className="cta-primary" to="/tracks">
                    Browse tracks
                  </Link>

                  <Link className="cta-secondary" to={currentUser ? "/upload" : "/register"}>
                    {currentUser ? "Upload a track" : "Join Leep"}
                  </Link>
                </div>
              </header>

              <div className="stat-row">
                <div className="stat-card">
                  <strong>{tracks.length}</strong>
                  <span>Tracks</span>
                </div>

                <div className="stat-card">
                  <strong>{profiles.length}</strong>
                  <span>Artists</span>
                </div>

                <div className="stat-card">
                  <strong>{currentUser ? currentUser.username : "Guest"}</strong>
                  <span>{currentUser ? "Signed in" : "Not signed in"}</span>
                </div>
              </div>

              <div className="feature-grid">
                <div className="feature-card">
                  <h3>Upload</h3>
                  <p>Share original tracks and split them into stems for others to use.</p>
                </div>

                <div className="feature-card">
                  <h3>Remix</h3>
                  <p>Submit a remix of any track. The original owner approves it before it goes live.</p>
                </div>

                <div className="feature-card">
                  <h3>Vote</h3>
                  <p>Upvote the best approved remixes and leave feedback for artists.</p>
                </div>
              </div>

              <section className="panel">
                <div className="section-heading">
                  <div>
                    <p className="eyebrow">FRESH</p>
                    <h2>Latest tracks</h2>
                  </div>

                  <Link className="secondary link-button" to="/tracks">
                    See all tracks
                  </Link>
                </div>

                {tracks.length === 0 ? (
                  <p>No tracks have been uploaded yet.</p>
                ) : (
                  <div className="track-grid">
                    {tracks.slice(0, 3).map((track) => (
                      <article className="track-card" key={track.id}>
                        <span className="genre">{track.genre}</span>
                        <h3>{track.title}</h3>
                        <p>Original artist: {track.artist_name}</p>

                        {track.audio_url && (
                          <audio className="audio-player" controls preload="metadata">
                            <source src={`${API_URL}${track.audio_url}`} />
                            Your browser does not support audio playback.
                          </audio>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          }
        />

        <Route
          path="/tracks"
          element={
            <div className="page">
              <header className="page-header">
                <p className="eyebrow">BROWSE</p>
                <h1>Community tracks</h1>
                <p>Search, listen, remix, give feedback and vote.</p>
              </header>

                  <section className="panel">
                    <p className="eyebrow">COMMUNITY</p>

                    <div className="section-heading">
                      <div>
                        <h2>Community tracks, feedback, and voting</h2>
                      </div>

                      <button type="button" className="secondary" onClick={() => void loadTracks()}>
                        Refresh tracks
                      </button>
                    </div>

                    <div className="track-filter-bar">
                      <input
                        type="text"
                        className="search-input"
                        placeholder="Search by track title or artist name"
                        value={searchQuery}
                        onChange={(event) => setSearchQuery(event.target.value)}
                      />

                      <select
                        className="genre-filter"
                        value={genreFilter}
                        onChange={(event) => setGenreFilter(event.target.value)}
                      >
                        <option value="All">All genres</option>
                        {GENRES.map((item) => (
                          <option key={item} value={item}>
                            {item}
                          </option>
                        ))}
                      </select>

                      <select
                        className="sort-select"
                        value={sortBy}
                        onChange={(event) => setSortBy(event.target.value)}
                      >
                        <option value="newest">Newest tracks</option>
                        <option value="oldest">Oldest tracks</option>
                        <option value="most_remixed">Most remixed</option>
                        <option value="most_voted">Most voted</option>
                      </select>
                    </div>

                    {isLoadingTracks ? (
                      <div className="track-grid">
                        {[1, 2, 3].map((n) => (
                          <div className="track-card skeleton-card" key={n}>
                            <div className="skeleton skeleton-pill" />
                            <div className="skeleton skeleton-title" />
                            <div className="skeleton skeleton-line" />
                            <div className="skeleton skeleton-player" />
                          </div>
                        ))}
                      </div>
                    ) : tracks.length === 0 ? (
                      <p>No tracks match your search or filters.</p>
                    ) : (
                      <div className="track-grid">
                        {tracks.map((track) => {
                          const trackRemixes = remixes[track.id] ?? [];
                          const trackComments = comments[track.id] ?? [];
                          const trackStems = stems[track.id] ?? [];
                          const remixesAreVisible = expandedTrackId === track.id;
                          const feedbackIsVisible = feedbackTrackId === track.id;
                          const stemsAreVisible = stemsOpenTrackId === track.id;
                          const trackAudioSource = track.audio_url ? `${API_URL}${track.audio_url}` : null;
                          const ownsTrack = track.user_id !== null && track.user_id === currentUser?.id;

                          return (
                            <article className="track-card" key={track.id}>
                              <span className="genre">{track.genre}</span>

                              <h3>{track.title}</h3>

                              <p>Original artist: {track.artist_name}</p>

                              {trackAudioSource ? (
                                <>
                                  <audio className="audio-player" controls preload="metadata">
                                    <source src={trackAudioSource} />
                                    Your browser does not support audio playback.
                                  </audio>

                                  <Waveform src={trackAudioSource} />
                                </>
                              ) : (
                                <p>No audio file available.</p>
                              )}

                              <div className="track-actions">
                                <button
                                  type="button"
                                  className="secondary"
                                  onClick={() => void toggleRemixes(track.id)}
                                >
                                  {remixesAreVisible ? "Hide remixes" : "Show remixes"}
                                </button>

                                <button
                                  type="button"
                                  className="secondary"
                                  onClick={() => void toggleFeedback(track.id)}
                                >
                                  {feedbackIsVisible ? "Hide feedback" : "Show feedback"}
                                </button>

                                <button
                                  type="button"
                                  className="secondary"
                                  onClick={() => void toggleStems(track.id)}
                                >
                                  {stemsAreVisible ? "Hide stems" : "Show stems"}
                                </button>

                                {ownsTrack && (
                                  <button
                                    type="button"
                                    className="secondary"
                                    onClick={() => startEditTrack(track)}
                                  >
                                    Edit track
                                  </button>
                                )}

                                {ownsTrack && (
                                  <button
                                    type="button"
                                    className="danger"
                                    onClick={() => void deleteTrack(track.id)}
                                  >
                                    Delete track
                                  </button>
                                )}
                              </div>

                              {ownsTrack && editingTrackId === track.id && (
                                <div className="edit-form">
                                  <input
                                    type="text"
                                    value={editTrackTitle}
                                    onChange={(event) => setEditTrackTitle(event.target.value)}
                                    placeholder="Track title"
                                  />

                                  <input
                                    type="text"
                                    value={editTrackArtist}
                                    onChange={(event) => setEditTrackArtist(event.target.value)}
                                    placeholder="Artist name"
                                  />

                                  <select
                                    value={editTrackGenre}
                                    onChange={(event) => setEditTrackGenre(event.target.value)}
                                  >
                                    {GENRES.map((item) => (
                                      <option key={item} value={item}>
                                        {item}
                                      </option>
                                    ))}
                                  </select>

                                  <button type="button" onClick={() => void saveTrackEdit(track.id)}>
                                    Save
                                  </button>

                                  <button
                                    type="button"
                                    className="secondary"
                                    onClick={() => setEditingTrackId(null)}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              )}

                              {stemsAreVisible && (
                                <div className="stem-panel">
                                  <h4>Stems for {track.title}</h4>

                                  {trackStems.length > 0 && (
                                    <div className="stem-controls">
                                      <button type="button" onClick={() => playAllStems(track.id)}>
                                        Play all
                                      </button>

                                      <button
                                        type="button"
                                        className="secondary"
                                        onClick={() => pauseAllStems(track.id)}
                                      >
                                        Pause all
                                      </button>

                                      <button
                                        type="button"
                                        className="secondary"
                                        onClick={() => restartAllStems(track.id)}
                                      >
                                        Restart all
                                      </button>
                                    </div>
                                  )}

                                  {trackStems.length === 0 ? (
                                    <p>No stems uploaded yet.</p>
                                  ) : (
                                    trackStems.map((stem) => {
                                      const ownsStem = stem.user_id === currentUser?.id;
                                      const isMuted = mutedStems.has(stem.id);
                                      const silencedBySolo = soloStemId !== null && soloStemId !== stem.id;

                                      return (
                                        <div className="stem-card" key={stem.id}>
                                          <span className="stem-type">{stem.stem_type}</span>

                                          <audio
                                            ref={(element) => {
                                              stemAudioRefs.current[stem.id] = element;
                                            }}
                                            className="audio-player"
                                            controls
                                            preload="metadata"
                                            muted={isMuted || silencedBySolo}
                                            src={`${API_URL}${stem.stem_url}`}
                                          />

                                          <Waveform src={`${API_URL}${stem.stem_url}`} />

                                          <button
                                            type="button"
                                            className="secondary"
                                            onClick={() => toggleMuteStem(stem.id)}
                                          >
                                            {isMuted ? "Unmute" : "Mute"}
                                          </button>

                                          <button
                                            type="button"
                                            className={soloStemId === stem.id ? "" : "secondary"}
                                            onClick={() => toggleSolo(stem.id)}
                                          >
                                            {soloStemId === stem.id ? "Unsolo" : "Solo"}
                                          </button>

                                          {ownsStem && (
                                            <button
                                              type="button"
                                              className="danger"
                                              onClick={() => void deleteStem(track.id, stem.id)}
                                            >
                                              Delete stem
                                            </button>
                                          )}
                                        </div>
                                      );
                                    })
                                  )}

                                  {ownsTrack && (
                                    <form
                                      className="stem-form"
                                      onSubmit={(event) => void handleStemSubmit(event, track.id)}
                                      encType="multipart/form-data"
                                    >
                                      <h5>Add a stem</h5>

                                      <select
                                        value={stemType}
                                        onChange={(event) => setStemType(event.target.value)}
                                        required
                                      >
                                        <option value="">Choose stem type</option>
                                        {STEM_TYPES.map((item) => (
                                          <option key={item} value={item}>
                                            {item}
                                          </option>
                                        ))}
                                      </select>

                                      <input
                                        ref={stemFileInputRef}
                                        type="file"
                                        accept=".mp3,.wav,audio/mpeg,audio/wav"
                                        onChange={(event) => chooseStemFile(event.target.files?.[0] ?? null)}
                                        required
                                      />

                                      <button type="submit" disabled={isUploadingStem}>
                                        {isUploadingStem ? "Uploading stem..." : "Upload stem"}
                                      </button>
                                    </form>
                                  )}

                                  {stemMessage && <p className="message">{stemMessage}</p>}
                                </div>
                              )}

                              {remixesAreVisible && (
                                <div className="remix-list">
                                  <h4>Remixes of {track.title}</h4>

                                  {trackRemixes.length === 0 ? (
                                    <p>No remixes submitted yet.</p>
                                  ) : (
                                    trackRemixes.map((remix) => {
                                      const ownsRemix =
                                        remix.user_id !== null && remix.user_id === currentUser?.id;

                                      return (
                                        <div className="remix-card" key={remix.id}>
                                          <span className="remix-label">REMIX</span>

                                          <span className={`status-badge status-${remix.status}`}>
                                            {remix.status}
                                          </span>

                                          <span className="section-pill">{remix.section_label}</span>

                                          <h4>{remix.remix_title}</h4>

                                          <p>Remixed by: {remix.remixer_name}</p>

                                          <p className="attribution">
                                            Based on “{track.title}” by {track.artist_name}
                                          </p>

                                          <audio className="audio-player" controls preload="metadata">
                                            <source src={`${API_URL}${remix.remix_url}`} />
                                            Your browser does not support audio playback.
                                          </audio>

                                          <button
                                            type="button"
                                            className={`vote-button ${remix.hasVoted ? "voted" : ""}`}
                                            disabled={remix.status !== "approved" || !currentUser}
                                            onClick={() => void toggleVote(track.id, remix.id)}
                                          >
                                            {remix.hasVoted ? "Remove vote" : "Upvote"}
                                            {" · "}
                                            {remix.vote_count ?? 0}
                                          </button>

                                          {ownsTrack && remix.status !== "approved" && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                void updateRemixStatus(track.id, remix.id, "approved")
                                              }
                                            >
                                              Approve
                                            </button>
                                          )}

                                          {ownsTrack && remix.status !== "rejected" && (
                                            <button
                                              type="button"
                                              className="danger"
                                              onClick={() =>
                                                void updateRemixStatus(track.id, remix.id, "rejected")
                                              }
                                            >
                                              Reject
                                            </button>
                                          )}

                                          {ownsRemix && (
                                            <button
                                              type="button"
                                              className="danger"
                                              onClick={() => void deleteRemix(track.id, remix.id)}
                                            >
                                              Delete remix
                                            </button>
                                          )}

                                          {ownsRemix && (
                                            <button
                                              type="button"
                                              className="secondary"
                                              onClick={() => startEditRemix(remix)}
                                            >
                                              Edit remix
                                            </button>
                                          )}

                                          {ownsRemix && editingRemixId === remix.id && (
                                            <div className="edit-form">
                                              <input
                                                type="text"
                                                value={editRemixTitle}
                                                onChange={(event) => setEditRemixTitle(event.target.value)}
                                                placeholder="Remix title"
                                              />

                                              <input
                                                type="text"
                                                value={editRemixerName}
                                                onChange={(event) => setEditRemixerName(event.target.value)}
                                                placeholder="Remixer name"
                                              />

                                              <button
                                                type="button"
                                                onClick={() => void saveRemixEdit(track.id, remix.id)}
                                              >
                                                Save
                                              </button>

                                              <button
                                                type="button"
                                                className="secondary"
                                                onClick={() => setEditingRemixId(null)}
                                              >
                                                Cancel
                                              </button>
                                            </div>
                                          )}
                                        </div>
                                      );
                                    })
                                  )}
                                </div>
                              )}

                              {feedbackIsVisible && (
                                <div className="feedback-panel">
                                  <h4>Feedback for {track.title}</h4>

                                  <form
                                    className="feedback-form"
                                    onSubmit={(event) => void submitComment(event, track.id)}
                                  >
                                    <input
                                      type="text"
                                      placeholder="Your name"
                                      value={commentAuthor}
                                      onChange={(event) => setCommentAuthor(event.target.value)}
                                      maxLength={100}
                                      required
                                    />

                                    <textarea
                                      placeholder="Write constructive feedback"
                                      value={commentText}
                                      onChange={(event) => setCommentText(event.target.value)}
                                      maxLength={500}
                                      rows={4}
                                      required
                                    />

                                    <small>{commentText.length}/500 characters</small>

                                    <button type="submit">Post feedback</button>
                                  </form>

                                  {feedbackMessage && <p className="message">{feedbackMessage}</p>}

                                  <div className="comment-list">
                                    {trackComments.length === 0 ? (
                                      <p>No feedback posted yet.</p>
                                    ) : (
                                      trackComments.map((comment) => {
                                        const ownsComment =
                                          comment.user_id !== null && comment.user_id === currentUser?.id;

                                        return (
                                          <div className="comment-card" key={comment.id}>
                                            <strong>{comment.author_name}</strong>

                                            <p>{comment.comment_text}</p>

                                            <time>{new Date(comment.created_at).toLocaleString()}</time>

                                            {ownsComment && (
                                              <button
                                                type="button"
                                                className="danger"
                                                onClick={() => void deleteComment(track.id, comment.id)}
                                              >
                                                Delete comment
                                              </button>
                                            )}

                                            {ownsComment && (
                                              <button
                                                type="button"
                                                className="secondary"
                                                onClick={() => startEditComment(comment)}
                                              >
                                                Edit comment
                                              </button>
                                            )}

                                            {ownsComment && editingCommentId === comment.id && (
                                              <div className="edit-form">
                                                <textarea
                                                  value={editCommentText}
                                                  onChange={(event) => setEditCommentText(event.target.value)}
                                                  maxLength={500}
                                                  rows={3}
                                                />

                                                <button
                                                  type="button"
                                                  onClick={() => void saveCommentEdit(track.id, comment.id)}
                                                >
                                                  Save
                                                </button>

                                                <button
                                                  type="button"
                                                  className="secondary"
                                                  onClick={() => setEditingCommentId(null)}
                                                >
                                                  Cancel
                                                </button>
                                              </div>
                                            )}
                                          </div>
                                        );
                                      })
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
            </div>
          }
        />

        <Route
          path="/upload"
          element={
            <div className="page">
              <header className="page-header">
                <p className="eyebrow">CREATE</p>
                <h1>Upload and remix</h1>
                <p>Share an original track or submit a remix of someone else's.</p>
              </header>

            {loginNotice}

                  <section className="panel">
                    <p className="eyebrow">NEW TRACK</p>
                    <h2>Upload an original track</h2>

                    <form className="track-form" onSubmit={handleTrackSubmit} encType="multipart/form-data">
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
                        <select value={genre} onChange={(event) => setGenre(event.target.value)} required>
                          <option value="">Choose a genre</option>
                          {GENRES.map((item) => (
                            <option key={item} value={item}>
                              {item}
                            </option>
                          ))}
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
                            {isDragging ? "Drop the audio file here" : "Drag and drop an MP3 or WAV here"}
                          </strong>

                          <span>or click to choose a file</span>

                          {audioFile && <span className="selected-file">Selected: {audioFile.name}</span>}
                        </div>

                        <input
                          ref={fileInputRef}
                          className="hidden-file-input"
                          type="file"
                          accept=".mp3,.wav,audio/mpeg,audio/wav"
                          onChange={(event) => chooseOriginalFile(event.target.files?.[0] ?? null)}
                        />

                        <span className="file-help">MP3 or WAV only. Maximum file size: 25 MB.</span>
                      </div>

                      <button type="submit" disabled={isUploading}>
                        {isUploading ? "Uploading..." : "Upload track"}
                      </button>
                    </form>

                    {message && <p className="message">{message}</p>}
                  </section>

                  <section className="panel">
                    <p className="eyebrow">COLLABORATE</p>
                    <h2>Submit a remix</h2>

                    <form className="track-form" onSubmit={handleRemixSubmit} encType="multipart/form-data">
                      <label>
                        Original track
                        <select
                          value={selectedTrackId}
                          onChange={(event) => setSelectedTrackId(event.target.value)}
                          required
                        >
                          <option value="">Select the original track</option>
                          {tracks.map((track) => (
                            <option key={track.id} value={track.id}>
                              {track.title} by {track.artist_name}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label>
                        Remix title
                        <input
                          type="text"
                          value={remixTitle}
                          onChange={(event) => setRemixTitle(event.target.value)}
                          placeholder="Midnight Flow Remix"
                          required
                        />
                      </label>

                      <label>
                        Remixer name
                        <input
                          type="text"
                          value={remixerName}
                          onChange={(event) => setRemixerName(event.target.value)}
                          placeholder="DJ Leep"
                          required
                        />
                      </label>

                      <label>
                        Remix section
                        <select value={remixSection} onChange={(event) => setRemixSection(event.target.value)}>
                          {REMIX_SECTIONS.map((section) => (
                            <option key={section} value={section}>
                              {section}
                            </option>
                          ))}
                        </select>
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

                        <span className="file-help">MP3 or WAV only. Maximum file size: 25 MB.</span>

                        {remixFile && (
                          <span className="selected-remix-file">Selected: {remixFile.name}</span>
                        )}
                      </label>

                      <button type="submit" disabled={isUploadingRemix}>
                        {isUploadingRemix ? "Uploading remix..." : "Submit remix"}
                      </button>
                    </form>

                    {remixMessage && <p className="message">{remixMessage}</p>}
                  </section>
            </div>
          }
        />

        <Route
          path="/artists"
          element={
            <div className="page">
              <header className="page-header">
                <p className="eyebrow">ARTISTS</p>
                <h1>Artist profiles</h1>
                <p>Create your EPK and discover other artists.</p>
              </header>

            {loginNotice}

                  <section className="panel">
                    <p className="eyebrow">ARTIST EPK</p>
                    <h2>Create an Artist EPK</h2>

                    <form className="track-form" onSubmit={handleProfileSubmit}>
                      <label>
                        Artist name
                        <input
                          type="text"
                          value={profileArtistName}
                          onChange={(event) => setProfileArtistName(event.target.value)}
                          placeholder="Leep Artist"
                          required
                        />
                      </label>

                      <label>
                        Social link
                        <input
                          type="url"
                          value={profileSocialLink}
                          onChange={(event) => setProfileSocialLink(event.target.value)}
                          placeholder="https://instagram.com/artist"
                        />
                      </label>

                      <label className="profile-bio-field">
                        Artist bio
                        <textarea
                          value={profileBio}
                          onChange={(event) => setProfileBio(event.target.value)}
                          placeholder="Describe the artist, musical style, influences, and current projects."
                          rows={5}
                          maxLength={1000}
                          required
                        />

                        <span className="file-help">{profileBio.length}/1000 characters</span>
                      </label>

                      <label>
                        Featured track
                        <select
                          value={profileFeaturedTrackId}
                          onChange={(event) => setProfileFeaturedTrackId(event.target.value)}
                        >
                          <option value="">No featured track</option>
                          {tracks.map((track) => (
                            <option key={track.id} value={track.id}>
                              {track.title} by {track.artist_name}
                            </option>
                          ))}
                        </select>
                      </label>

                      <button type="submit" disabled={isSavingProfile}>
                        {isSavingProfile ? "Saving profile..." : "Create EPK profile"}
                      </button>
                    </form>

                    {profileMessage && <p className="message">{profileMessage}</p>}

                    <div className="section-heading profile-heading">
                      <div>
                        <p className="eyebrow">ARTIST DIRECTORY</p>
                        <h2>Artist profiles</h2>
                      </div>

                      <button type="button" className="secondary" onClick={() => void loadProfiles()}>
                        Refresh profiles
                      </button>
                    </div>

                    {profiles.length === 0 ? (
                      <p>No artist profiles created yet.</p>
                    ) : (
                      <div className="profile-grid">
                        {profiles.map((profile) => {
                          const featuredAudio = profile.featured_track_audio_url
                            ? `${API_URL}${profile.featured_track_audio_url}`
                            : null;

                          const ownsProfile =
                            profile.user_id !== null && profile.user_id === currentUser?.id;

                          return (
                            <article className="profile-card" key={profile.id}>
                              <div className="profile-avatar">
                                {profile.artist_name.charAt(0).toUpperCase()}
                              </div>

                              <span className="epk-label">ARTIST EPK</span>

                              <h3>{profile.artist_name}</h3>

                              <p className="profile-bio">{profile.bio}</p>

                              {profile.social_link && (
                                <a
                                  className="social-link"
                                  href={profile.social_link}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  Open social profile
                                </a>
                              )}

                              {ownsProfile && (
                                <button
                                  type="button"
                                  className="danger"
                                  onClick={() => void deleteProfile(profile.id)}
                                >
                                  Delete profile
                                </button>
                              )}

                              {ownsProfile && (
                                <button
                                  type="button"
                                  className="secondary"
                                  onClick={() => startEditProfile(profile)}
                                >
                                  Edit profile
                                </button>
                              )}

                              {ownsProfile && editingProfileId === profile.id && (
                                <div className="edit-form">
                                  <input
                                    type="text"
                                    value={editProfileName}
                                    onChange={(event) => setEditProfileName(event.target.value)}
                                    placeholder="Artist name"
                                  />

                                  <input
                                    type="url"
                                    value={editProfileLink}
                                    onChange={(event) => setEditProfileLink(event.target.value)}
                                    placeholder="https://..."
                                  />

                                  <textarea
                                    value={editProfileBio}
                                    onChange={(event) => setEditProfileBio(event.target.value)}
                                    rows={4}
                                    maxLength={1000}
                                  />

                                  <select
                                    value={editProfileTrackId}
                                    onChange={(event) => setEditProfileTrackId(event.target.value)}
                                  >
                                    <option value="">No featured track</option>
                                    {tracks.map((item) => (
                                      <option key={item.id} value={item.id}>
                                        {item.title} by {item.artist_name}
                                      </option>
                                    ))}
                                  </select>

                                  <button type="button" onClick={() => void saveProfileEdit(profile.id)}>
                                    Save
                                  </button>

                                  <button
                                    type="button"
                                    className="secondary"
                                    onClick={() => setEditingProfileId(null)}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              )}

                              {profile.featured_track_title ? (
                                <div className="featured-track">
                                  <span className="featured-label">FEATURED TRACK</span>

                                  <h4>{profile.featured_track_title}</h4>

                                  <p>By {profile.featured_track_artist}</p>

                                  {featuredAudio && (
                                    <audio className="audio-player" controls preload="metadata">
                                      <source src={featuredAudio} />
                                      Your browser does not support audio playback.
                                    </audio>
                                  )}
                                </div>
                              ) : (
                                <p className="no-featured-track">No featured track selected.</p>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </section>
            </div>
          }
        />

        <Route
          path="/notifications"
          element={
            <div className="page">
              <header className="page-header">
                <p className="eyebrow">INBOX</p>
                <h1>Notifications</h1>
                <p>Remix requests, approvals and updates.</p>
              </header>

            {currentUser ? (
              <section className="panel notifications-panel">
                <div className="section-heading">
                  <div>
                    <p className="eyebrow">INBOX</p>

                    <h2>
                      Your notifications
                      {unreadCount > 0 && (
                        <span className="notification-count">{unreadCount}</span>
                      )}
                    </h2>
                  </div>

                  <div className="notification-actions">
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => void markAllNotificationsRead()}
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                </div>

                {notifications.length === 0 ? (
                  <p>No notifications yet.</p>
                ) : (
                  <div className="notification-list">
                    {notifications.map((item) => (
                      <div
                        className={`notification-card ${item.is_read ? "read" : "unread"}`}
                        key={item.id}
                      >
                        <p>{item.message}</p>

                        <time>{new Date(item.created_at).toLocaleString()}</time>

                        <div className="notification-buttons">
                          {!item.is_read && (
                            <button
                              type="button"
                              className="secondary"
                              onClick={() => void markNotificationRead(item.id)}
                            >
                              Mark read
                            </button>
                          )}

                          <button
                            type="button"
                            className="danger"
                            onClick={() => void dismissNotification(item.id)}
                          >
                            Dismiss
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            ) : (
              loginNotice
            )}
            </div>
          }
        />

        <Route
          path="/login"
          element={
            <div className="page">
              <header className="page-header">
                <p className="eyebrow">ACCOUNT</p>
                <h1>Log in or register</h1>
                <p>Log in to upload, remix, vote and give feedback.</p>
              </header>

              <div className="auth-wrap">
                <div className="auth-tabs">
                  <Link to="/login" className="auth-tab active">
                    Log in
                  </Link>

                  <Link to="/register" className="auth-tab">
                    Register
                  </Link>
                </div>

                  <section className="panel">
                    <p className="eyebrow">AUTHENTICATION</p>
                    <h2>Welcome back</h2>

                    {currentUser && (
                      <>
                        <p className="message">Logged in as {currentUser.username}</p>

                        <button type="button" className="secondary" onClick={handleLogout}>
                          Logout
                        </button>
                      </>
                    )}

                    <form className="track-form" onSubmit={handleLoginSubmit}>
                      <label>
                        Email
                        <input
                          type="email"
                          value={loginEmail}
                          onChange={(event) => setLoginEmail(event.target.value)}
                          required
                        />
                      </label>

                      <label>
                        Password
                        <input
                          type="password"
                          value={loginPassword}
                          onChange={(event) => setLoginPassword(event.target.value)}
                          required
                        />
                      </label>

                      <button type="submit">Login</button>
                    </form>

                    {loginMessage && <p className="message">{loginMessage}</p>}
                    <p className="auth-switch">
                      New to Leep? <Link to="/register">Create an account</Link>
                    </p>
                  </section>
              </div>
            </div>
          }
        />

        <Route
          path="/register"
          element={
            <div className="page">
              <header className="page-header">
                <p className="eyebrow">ACCOUNT</p>
                <h1>Log in or register</h1>
                <p>Create a free account to upload, remix, vote and give feedback.</p>
              </header>

              <div className="auth-wrap">
                <div className="auth-tabs">
                  <Link to="/login" className="auth-tab">
                    Log in
                  </Link>

                  <Link to="/register" className="auth-tab active">
                    Register
                  </Link>
                </div>

                  <section className="panel">
                    <p className="eyebrow">AUTHENTICATION</p>
                    <h2>Create your account</h2>

                    <form className="track-form" onSubmit={handleRegisterSubmit}>
                      <label>
                        Username
                        <input
                          type="text"
                          value={registerUsername}
                          onChange={(event) => setRegisterUsername(event.target.value)}
                          required
                        />
                      </label>

                      <label>
                        Email
                        <input
                          type="email"
                          value={registerEmail}
                          onChange={(event) => setRegisterEmail(event.target.value)}
                          required
                        />
                      </label>

                      <label>
                        Password
                        <input
                          type="password"
                          value={registerPassword}
                          onChange={(event) => setRegisterPassword(event.target.value)}
                          required
                        />
                      </label>

                      <button type="submit">Register</button>
                    </form>

                    {registerMessage && <p className="message">{registerMessage}</p>}
                    <p className="auth-switch">
                      Already have an account? <Link to="/login">Log in</Link>
                    </p>
                  </section>
              </div>
            </div>
          }
        />

          <Route path="/account" element={<Navigate to="/login" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </motion.div>
        </AnimatePresence>
      </main>

      <footer className="footer">
        <span>LEEP</span> · Upload. Discover. Collaborate.
      </footer>
    </>
  );
}

export default App;
