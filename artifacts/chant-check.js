(() => {
  var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
    get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
  }) : x)(function(x) {
    if (typeof require !== "undefined") return require.apply(this, arguments);
    throw Error('Dynamic require of "' + x + '" is not supported');
  });

  // src/components/chant/ChantHomeSection.tsx
  var import_lucide_react2 = __require("lucide-react");
  var import_react4 = __require("react");

  // src/lib/audioFocus.ts
  var active = null;
  function claimAudioFocus(media) {
    if (active && active !== media) active.pause();
    active = media;
  }
  function registerAudioFocus(media) {
    media.addEventListener?.("play", () => claimAudioFocus(media));
    return media;
  }

  // src/components/TranslationAudioControl.tsx
  var import_lucide_react = __require("lucide-react");
  var import_react = __require("react");

  // src/lib/api.ts
  var import_meta = {};
  var configuredApiBaseUrl = import_meta.env?.VITE_API_BASE_URL?.trim();
  var API_BASE_URL = configuredApiBaseUrl?.replace(/\/+$/, "") ?? "";
  var TRANSLATION_AUDIO_ENDPOINT = "/api/tts/translation-audio";

  // src/lib/firebase.ts
  var import_app = __require("firebase/app");
  var import_auth = __require("firebase/auth");
  var import_meta2 = {};
  var firebaseConfig = {
    apiKey: import_meta2.env.VITE_FIREBASE_API_KEY,
    authDomain: import_meta2.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import_meta2.env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: import_meta2.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import_meta2.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import_meta2.env.VITE_FIREBASE_APP_ID,
    measurementId: import_meta2.env.VITE_FIREBASE_MEASUREMENT_ID
  };
  var app = (0, import_app.initializeApp)(firebaseConfig);
  var auth = (0, import_auth.getAuth)(app);
  var googleProvider = new import_auth.GoogleAuthProvider();

  // src/components/TranslationAudioControl.tsx
  var import_jsx_runtime = __require("react/jsx-runtime");
  function TranslationAudioControl({
    slokaId,
    language,
    translation
  }) {
    const [state, setState] = (0, import_react.useState)("idle");
    const [error, setError] = (0, import_react.useState)("");
    const audioRef = (0, import_react.useRef)(null);
    const objectUrlRef = (0, import_react.useRef)(null);
    const requestRef = (0, import_react.useRef)(null);
    const busyRef = (0, import_react.useRef)(false);
    const releaseAudio2 = (0, import_react.useCallback)(() => {
      requestRef.current?.abort();
      requestRef.current = null;
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute("src");
        audioRef.current.load();
        audioRef.current = null;
      }
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
      busyRef.current = false;
    }, []);
    (0, import_react.useEffect)(() => releaseAudio2, [releaseAudio2]);
    const playTranslation = (0, import_react.useCallback)(async () => {
      const text = typeof translation === "string" ? translation.trim() : "";
      if (!text) {
        setError("Translation is not available in this language.");
        setState("error");
        return;
      }
      if (busyRef.current) return;
      const audio = audioRef.current;
      if (audio) {
        if (audio.ended) audio.currentTime = 0;
        try {
          await audio.play();
          setError("");
          setState("playing");
        } catch {
          setError("Unable to play audio. Please try again.");
          setState("error");
        }
        return;
      }
      busyRef.current = true;
      const controller = new AbortController();
      requestRef.current = controller;
      setError("");
      setState("loading");
      try {
        const user = auth.currentUser;
        if (!user) throw new Error("Sign in to listen to translations.");
        const token = await user.getIdToken();
        const response = await fetch(TRANSLATION_AUDIO_ENDPOINT, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ slokaId, language }),
          signal: controller.signal
        });
        if (!response.ok) {
          const contentType = response.headers.get("content-type") ?? "";
          const body = contentType.includes("application/json") ? await response.json().catch(() => null) : null;
          const message = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : response.status === 404 ? "The audio function was not found. Check the Netlify function deployment and route configuration." : response.status >= 500 ? "The audio service is unavailable. Please retry; if this continues, check the function configuration and Sarvam service." : `The audio request failed (HTTP ${response.status}). Please try again.`;
          throw new Error(message);
        }
        const blob = await response.blob();
        if (!blob.size) throw new Error("No audio was returned. Please try again.");
        const objectUrl = URL.createObjectURL(blob);
        objectUrlRef.current = objectUrl;
        const player = registerAudioFocus(new Audio(objectUrl));
        audioRef.current = player;
        player.onended = () => setState("paused");
        player.onerror = () => {
          setError("Unable to play audio. Please try again.");
          setState("error");
        };
        await player.play();
        setState("playing");
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setError(cause instanceof TypeError ? "Could not reach the audio service. Check the Netlify function deployment and CORS allowlist." : cause instanceof Error ? cause.message : "Unable to generate audio. Please try again.");
        setState("error");
      } finally {
        busyRef.current = false;
        if (requestRef.current === controller) requestRef.current = null;
      }
    }, [language, slokaId, translation]);
    const handleClick = () => {
      if (state === "playing" && audioRef.current) {
        audioRef.current.pause();
        setState("paused");
        return;
      }
      void playTranslation();
    };
    const label = state === "loading" ? "Generating translation audio" : state === "playing" ? "Pause translation audio" : state === "paused" ? audioRef.current?.ended ? "Replay translation audio" : "Resume translation audio" : "Play translation audio";
    const Icon = state === "loading" ? import_lucide_react.LoaderCircle : state === "playing" ? import_lucide_react.Pause : state === "paused" && audioRef.current?.ended ? import_lucide_react.RotateCcw : state === "paused" ? import_lucide_react.Play : import_lucide_react.Volume2;
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "relative flex items-center", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "button",
        {
          type: "button",
          onClick: handleClick,
          disabled: state === "loading" || typeof translation !== "string" || !translation.trim(),
          "aria-label": label,
          title: label,
          className: "flex h-9 w-9 items-center justify-center rounded-full border border-[#f2c377]/30 bg-[#1c1b1b] text-[#f2c377] transition-colors hover:border-[#f2c377]/60 hover:bg-[#f2c377]/10 disabled:cursor-not-allowed disabled:opacity-40",
          children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Icon, { className: `h-4 w-4 ${state === "loading" ? "animate-spin" : ""}`, "aria-hidden": "true" })
        }
      ),
      error && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { role: "status", className: "absolute right-0 top-full z-[60] mt-2 w-56 rounded-lg border border-red-400/30 bg-[#1c1b1b] p-2 text-right text-[11px] text-red-300 shadow-xl", children: [
        error,
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", onClick: () => void playTranslation(), className: "ml-2 text-[#f2c377] underline", children: "Retry" })
      ] })
    ] });
  }

  // src/components/audio/audioManager.ts
  var empty = () => ({
    type: null,
    album: null,
    track: null,
    trackIndex: 0,
    isPlaying: false,
    currentSec: 0,
    durationSec: 0,
    isShuffle: false,
    isRepeat: false,
    error: null,
    loading: false,
    view: "circle",
    speed: 1,
    chantVolume: 1,
    autoPlayNext: true,
    pravachana: null
  });
  var AudioManager = class {
    constructor(createAudio = () => new Audio()) {
      this.createAudio = createAudio;
      this.audio = null;
      this.state = empty();
      this.listeners = /* @__PURE__ */ new Set();
      this.progressListeners = /* @__PURE__ */ new Set();
      this.progress = { currentSec: 0, durationSec: 0 };
      this.removeEvents = () => {
      };
      this.request = 0;
      this.fullReturnView = "circle";
      this.getSnapshot = () => this.state;
      this.subscribe = (listener) => {
        this.listeners.add(listener);
        return () => {
          this.listeners.delete(listener);
        };
      };
      this.getProgressSnapshot = () => this.progress;
      this.subscribeProgress = (listener) => {
        this.progressListeners.add(listener);
        return () => {
          this.progressListeners.delete(listener);
        };
      };
      this.update = (patch, progressOnly = false) => {
        const changed = Object.keys(patch).some((key) => this.state[key] !== patch[key]);
        if (!changed) return;
        this.state = { ...this.state, ...patch };
        if ("currentSec" in patch || "durationSec" in patch) {
          this.progress = { currentSec: this.state.currentSec, durationSec: this.state.durationSec };
          this.progressListeners.forEach((listener) => listener());
        }
        if (!progressOnly) this.listeners.forEach((listener) => listener());
      };
      this.play = (album, index) => this.select(album, index, "music", null);
      this.playChant = (album, index = 0) => this.select(album, index, "chant", null);
      this.playPravachana = (queue, index, album, speaker) => {
        const collection = {
          id: album.id,
          title: album.name,
          artist: speaker.name,
          description: album.description,
          cover_url: album.thumbnail_url || speaker.profile_image_url || "",
          status: "Public",
          track_count: queue.length,
          tracks: queue.map((track) => ({
            id: track.id,
            title: track.title,
            artist: speaker.name,
            album_id: album.id,
            language: track.language,
            duration: String(track.duration_seconds),
            is_premium: false,
            audio_url: track.audio_url,
            cover_url: track.thumbnail_url || void 0,
            status: "Active"
          }))
        };
        this.select(collection, index, "pravachana", { queue, album, speaker });
      };
      this.resume = () => {
        const audio = this.audio;
        if (!audio || !this.state.track) return;
        claimAudioFocus(audio);
        const generation = this.request;
        this.update({ loading: true, error: null });
        void audio.play().catch((error) => {
          if (generation !== this.request || error.name === "AbortError") return;
          this.update({ isPlaying: false, loading: false, error: "This audio could not play. Tap play to try again." });
        });
      };
      this.pause = () => {
        this.audio?.pause();
        this.update({ isPlaying: false, loading: false });
      };
      this.togglePlay = () => {
        if (this.audio && (!this.audio.paused || this.state.loading)) this.pause();
        else this.resume();
      };
      this.seek = (sec) => {
        if (!this.audio || !Number.isFinite(sec) || !Number.isFinite(this.audio.duration)) return;
        const position = Math.min(this.audio.duration, Math.max(0, sec));
        this.audio.currentTime = position;
        this.update({ currentSec: position }, true);
      };
      this.next = () => {
        const count = this.state.album?.tracks?.length || 0;
        if (!count) return;
        if (count === 1) {
          this.seek(0);
          this.resume();
          return;
        }
        const offset = this.state.isShuffle ? 1 + Math.floor(Math.random() * (count - 1)) : 1;
        this.move((this.state.trackIndex + offset) % count);
      };
      this.prev = () => {
        const count = this.state.album?.tracks?.length || 0;
        if (!count) return;
        if (this.state.type === "pravachana" && this.state.currentSec > 3 || count === 1) {
          this.seek(0);
          return;
        }
        this.move((this.state.trackIndex - 1 + count) % count);
      };
      this.toggleShuffle = () => this.update({ isShuffle: !this.state.isShuffle });
      this.toggleRepeat = () => this.update({ isRepeat: !this.state.isRepeat });
      this.setRepeat = (isRepeat) => this.update({ isRepeat });
      this.setAutoPlayNext = (autoPlayNext) => this.update({ autoPlayNext });
      this.setChantVolume = (volume) => {
        if (!Number.isFinite(volume)) return;
        const chantVolume = Math.min(1, Math.max(0, volume));
        if (this.audio && this.state.type === "chant") this.audio.volume = chantVolume;
        this.update({ chantVolume });
      };
      this.setSpeed = (speed) => {
        if (![0.75, 1, 1.25, 1.5, 2].includes(speed)) return;
        if (this.audio && this.state.type === "pravachana") this.audio.playbackRate = speed;
        this.update({ speed });
      };
      this.open = () => {
        if (!this.state.track || this.state.view === "full") return;
        this.fullReturnView = this.state.view;
        if (typeof window !== "undefined") {
          window.history.pushState({ ...window.history.state, globalAudioPlayer: true }, "");
        }
        this.update({ view: "full" });
      };
      this.openCompact = () => {
        if (this.state.track && this.state.view === "circle") this.update({ view: "compact" });
      };
      this.collapse = () => {
        if (this.state.view === "full") {
          this.update({ view: this.fullReturnView });
          if (typeof window !== "undefined" && window.history.state?.globalAudioPlayer) window.history.back();
        } else if (this.state.view === "compact") {
          this.update({ view: "circle" });
        }
      };
      this.navigationChanged = () => {
        if (this.state.view === "full") this.update({ view: this.fullReturnView });
      };
      this.stop = () => {
        ++this.request;
        this.removeEvents();
        if (this.audio) {
          this.audio.pause();
          this.audio.removeAttribute("src");
          this.audio.load();
        }
        this.update(empty());
      };
    }
    element() {
      if (!this.audio) {
        this.audio = registerAudioFocus(this.createAudio());
      }
      return this.audio;
    }
    bind(audio, generation) {
      this.removeEvents();
      const valid = () => generation === this.request && !!audio.getAttribute("src");
      const events = {
        timeupdate: () => {
          if (valid() && audio.readyState >= 1) this.update({ currentSec: audio.currentTime }, true);
        },
        loadedmetadata: () => {
          if (valid() && audio.readyState >= 1) this.update({ durationSec: Number.isFinite(audio.duration) ? audio.duration : 0 }, true);
        },
        playing: () => {
          if (valid() && !audio.paused) this.update({ isPlaying: true, loading: false, error: null });
        },
        waiting: () => {
          if (valid() && !audio.paused) this.update({ loading: true });
        },
        pause: () => {
          if (valid() && audio.paused) this.update({ isPlaying: false, loading: false });
        },
        error: () => {
          if (valid() && audio.error) this.update({ isPlaying: false, loading: false, error: "This audio could not load. Please try again." });
        },
        ended: () => {
          if (!valid() || !audio.ended) return;
          if (this.state.isRepeat) {
            audio.currentTime = 0;
            this.resume();
          } else if (this.state.type === "chant" && (!this.state.autoPlayNext || (this.state.album?.tracks?.length ?? 0) <= 1)) {
            this.update({ isPlaying: false, loading: false });
          } else this.next();
        }
      };
      Object.entries(events).forEach(([name, handler]) => audio.addEventListener(name, handler));
      this.removeEvents = () => Object.entries(events).forEach(([name, handler]) => audio.removeEventListener(name, handler));
    }
    select(album, index, type, pravachana) {
      const track = album.tracks?.[index];
      if (!track) return;
      if (this.state.type === type && this.state.track?.id === track.id && this.state.track.audio_url === track.audio_url) {
        if (!this.state.isPlaying && !this.state.loading) this.resume();
        return;
      }
      const audio = this.element();
      audio.volume = type === "chant" ? this.state.chantVolume : 1;
      ++this.request;
      this.removeEvents();
      audio.pause();
      claimAudioFocus(audio);
      audio.src = track.audio_url;
      audio.playbackRate = type === "pravachana" ? this.state.speed : 1;
      this.update({
        type,
        album,
        track,
        trackIndex: index,
        pravachana,
        currentSec: 0,
        durationSec: 0,
        isPlaying: false,
        loading: true,
        error: null
      });
      this.bind(audio, this.request);
      this.resume();
    }
    move(index) {
      const { album, type, pravachana } = this.state;
      if (album) this.select(album, index, type, pravachana);
    }
  };
  var audioManager = new AudioManager();

  // src/components/audio/useAudioPlayer.ts
  var import_react2 = __require("react");
  var emptyProgress = { currentSec: 0, durationSec: 0 };
  var subscribeNothing = () => () => {
  };
  var getEmptyProgress = () => emptyProgress;
  function useSharedAudioState(includeProgress = true) {
    const state = (0, import_react2.useSyncExternalStore)(audioManager.subscribe, audioManager.getSnapshot);
    const progress = (0, import_react2.useSyncExternalStore)(
      includeProgress ? audioManager.subscribeProgress : subscribeNothing,
      includeProgress ? audioManager.getProgressSnapshot : getEmptyProgress,
      includeProgress ? audioManager.getProgressSnapshot : getEmptyProgress
    );
    return includeProgress ? { ...state, ...progress } : state;
  }
  function useAudioPlayer({ includeProgress = true } = {}) {
    const state = useSharedAudioState(includeProgress);
    return {
      state,
      play: audioManager.play,
      togglePlay: audioManager.togglePlay,
      seek: audioManager.seek,
      next: audioManager.next,
      prev: audioManager.prev,
      toggleShuffle: audioManager.toggleShuffle,
      toggleRepeat: audioManager.toggleRepeat
    };
  }
  function fmtSec(s) {
    const safe = Number.isFinite(s) ? Math.max(0, s) : 0;
    return `${Math.floor(safe / 60)}:${Math.floor(safe % 60).toString().padStart(2, "0")}`;
  }

  // src/lib/chantCatalog.ts
  var CHANT_TYPE_LABELS = { mantra: "Mantra", nama_japa: "Nama Japa", stotram: "Stotram" };
  function catalogueDiagnostic(operation, code) {
    console.warn("Chant catalogue:", {
      operation,
      code: code || "UNKNOWN",
      check: "Check the configured Supabase project, publication status, published parent category and public RLS policies."
    });
  }
  function createChantCatalogue(client) {
    async function publishedChant(id) {
      const { data, error } = await client.from("chants").select("*").eq("id", id).eq("status", "published").maybeSingle();
      if (error) {
        catalogueDiagnostic("load mantra", error.code);
        throw new Error("Unable to load mantra. Please retry.");
      }
      if (!data) return null;
      if (data.category_id) {
        const category = await client.from("chant_categories").select("id").eq("id", data.category_id).eq("status", "published").maybeSingle();
        if (category.error) throw new Error("Unable to load mantra category. Please retry.");
        if (!category.data) return null;
      }
      return data;
    }
    return {
      getPublishedChant: publishedChant,
      async chantLibrary(search = "", category = "", page = 0, mantraType = "", language = "") {
        if (!Number.isSafeInteger(page) || page < 0 || page > 1e5) throw new Error("Choose a valid library page.");
        if (mantraType && !(mantraType in CHANT_TYPE_LABELS)) throw new Error("Choose a valid mantra type.");
        let query = client.from("chants").select("*").eq("status", "published").order("featured", { ascending: false }).order("sort_order").order("id");
        const term = search.replace(/[,%_*()"\\]/g, " ").trim();
        if (term) query = query.or(["title", "original_text", "transliteration", "short_description"].map((column) => `${column}.ilike."%${term}%"`).join(","));
        if (category) query = query.eq("category_id", category);
        if (mantraType) query = query.eq("mantra_type", mantraType);
        const [chants, categories] = await Promise.all([
          query.range(page * 24, page * 24 + 23),
          // Inner relation is only for category navigation: optional translations/media
          // never participate in the primary chant query or remove a mantra from it.
          client.from("chant_categories").select("*,chants!inner(id)").eq("status", "published").eq("chants.status", "published").order("sort_order").limit(1, { referencedTable: "chants" })
        ]);
        if (chants.error || categories.error) {
          catalogueDiagnostic(chants.error ? "load mantras" : "load categories", (chants.error || categories.error)?.code);
          throw new Error("The Chant library could not be loaded. Please try again.");
        }
        const visibleCategories = categories.data;
        const visibleChants = chants.data.filter((row) => !row.category_id || visibleCategories.some((item) => item.id === row.category_id));
        if (!visibleChants.length && !search && !category && !mantraType && page === 0) catalogueDiagnostic("no publicly visible published mantras", "EMPTY_VISIBLE_CATALOGUE");
        const previews = {};
        let previewError;
        if (visibleChants.length && ["en", "te", "hi", "kn", "ta", "ml"].includes(language)) {
          const translations = await client.from("chant_translations").select("*").eq("status", "published").eq("language_code", language).in("chant_id", visibleChants.map((row) => row.id));
          if (translations.error) {
            catalogueDiagnostic("load meaning previews", translations.error.code);
            previewError = "Meaning previews could not be loaded. You can still open a mantra; retry the catalogue to reload previews.";
          } else for (const translation of translations.data) {
            if (translation.chant_id) previews[translation.chant_id] = translation;
          }
        }
        return {
          chants: visibleChants,
          categories: visibleCategories,
          previews,
          previewError
        };
      },
      async chantDetails(id) {
        const chant = await publishedChant(id);
        if (!chant) throw new Error("This published chant is no longer available.");
        const [translations, media] = await Promise.all([
          client.from("chant_translations").select("*").eq("chant_id", id).eq("status", "published"),
          client.from("chant_media").select("*").eq("chant_id", id).eq("status", "published").order("is_default", { ascending: false }).order("display_order")
        ]);
        if (translations.error || media.error) throw new Error("Unable to load mantra details. Please retry.");
        return { chant, translations: translations.data, media: media.data };
      }
    };
  }

  // src/lib/supabase.ts
  var import_supabase_js = __require("@supabase/supabase-js");
  var import_meta3 = {};
  var supabaseUrl = import_meta3.env.VITE_SUPABASE_URL;
  var supabaseAnonKey = import_meta3.env.VITE_SUPABASE_ANON_KEY;
  var supabase = (0, import_supabase_js.createClient)(supabaseUrl, supabaseAnonKey);

  // src/lib/chant.ts
  var { chantLibrary, chantDetails, getPublishedChant } = createChantCatalogue(supabase);

  // src/lib/slokaMetadata.ts
  var normalizeString = (value, fallback = "") => {
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    return fallback;
  };
  function normalizeSlokaMetadata(row) {
    return {
      id: normalizeString(row.id, ""),
      chapter_id: normalizeString(row.chapter_id, ""),
      verse_number: Number(row.verse_number ?? 0),
      verse_id: normalizeString(row.verse_id ?? row.id, ""),
      json_url: normalizeString(row.json_url ?? "", ""),
      audio_url: normalizeString(row.audio_url, "") || null,
      audio_r2_key: normalizeString(row.audio_r2_key, "") || null,
      audio_r2_path: normalizeString(row.audio_r2_path, "") || null,
      audio_status: normalizeString(row.audio_status, "") || null,
      audio_duration_seconds: typeof row.audio_duration_seconds === "number" ? row.audio_duration_seconds : null,
      audio_file_size_bytes: typeof row.audio_file_size_bytes === "number" ? row.audio_file_size_bytes : null,
      audio_updated_at: normalizeString(row.audio_updated_at, "") || null,
      status: normalizeString(row.status, "")
    };
  }

  // src/lib/scriptureLibrary.ts
  var FALLBACK_SCRIPTURE_IMAGE = "https://images.unsplash.com/photo-1506126613408-eca07ce68773?auto=format&fit=crop&w=600&q=80";
  var normalizeString2 = (value, fallback = "") => {
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    return fallback;
  };
  var normalizeLanguageCode = (value) => {
    const raw = normalizeString2(value, "").trim().toLowerCase();
    return raw.replace(/[^a-z]/g, "");
  };
  var getScriptureCoverUrl = (row) => {
    const url = normalizeString2(row.cover_image_url ?? row.coverImageUrl ?? row.image_url ?? row.imageUrl ?? row.coverUrl, "");
    return url || FALLBACK_SCRIPTURE_IMAGE;
  };
  var normalizePublishedScripture = (row) => ({
    id: normalizeString2(row.id, ""),
    name: normalizeString2(row.name ?? row.title, "Untitled scripture"),
    description: normalizeString2(row.description ?? row.summary ?? row.short_description ?? "", ""),
    cover_image_url: getScriptureCoverUrl(row),
    category: normalizeString2(row.category ?? row.category_name ?? "", ""),
    status: normalizeString2(row.status, ""),
    image: getScriptureCoverUrl(row)
  });
  var normalizePublishedChapter = (row) => {
    const chapterNumber = Number(row.chapter_number ?? row.chapterNumber ?? row.number ?? 0);
    const titleText = normalizeString2(row.title ?? row.name ?? `Chapter ${chapterNumber}`, "");
    const subtitleText = normalizeString2(row.subtitle ?? row.short_title ?? row.subTitle ?? "", "");
    const imageUrl = normalizeString2(row.image_url ?? row.imageUrl ?? row.cover_image_url ?? row.coverImageUrl ?? "", "");
    const rawSlokaCount = row.sloka_count ?? row.slokaCount ?? row.total_verses ?? row.totalVerses;
    const slokaCount = rawSlokaCount === null || rawSlokaCount === void 0 || rawSlokaCount === "" ? void 0 : Number(rawSlokaCount);
    return {
      id: normalizeString2(row.id, ""),
      scripture_id: normalizeString2(row.scripture_id ?? row.scriptureId, ""),
      chapter_number: chapterNumber,
      title: titleText,
      subtitle: subtitleText,
      description: normalizeString2(row.description ?? row.summary ?? "", ""),
      image_url: imageUrl,
      sloka_count: slokaCount,
      number: chapterNumber,
      totalVerses: slokaCount,
      image: imageUrl || FALLBACK_SCRIPTURE_IMAGE,
      status: normalizeString2(row.status, "")
    };
  };
  async function fetchPublishedScriptures() {
    const { data, error } = await supabase.from("scriptures").select("*").eq("status", "Published").order("name", { ascending: true });
    if (error) {
      console.error("Scripture fetch failed:", error.message);
      throw new Error("Unable to load scriptures. Please try again.");
    }
    return (data ?? []).map(normalizePublishedScripture).filter((item) => item.id);
  }
  async function fetchPublishedChapters(scriptureId) {
    if (!scriptureId) return [];
    const { data, error } = await supabase.from("chapters").select("*").eq("scripture_id", scriptureId).eq("status", "Published").order("chapter_number", { ascending: true });
    if (error) {
      console.error("Chapter fetch failed:", error.message);
      throw new Error("Unable to load chapters. Please try again.");
    }
    return (data ?? []).map(normalizePublishedChapter).filter((item) => item.id).sort((a, b) => (a.chapter_number ?? 0) - (b.chapter_number ?? 0));
  }
  async function fetchPublishedScriptureCounts(scriptureIds) {
    const ids = [...new Set(scriptureIds.filter(Boolean))];
    if (!ids.length) return {};
    const { data, error } = await supabase.from("chapters").select("scripture_id, sloka_count").in("scripture_id", ids).eq("status", "Published");
    if (error) {
      console.error("Scripture counts fetch failed:", error.message);
      throw new Error("Unable to load scripture counts. Please try again.");
    }
    const counts = {};
    for (const id of ids) counts[id] = { chapters: 0, slokas: 0 };
    for (const row of data ?? []) {
      const count = counts[row.scripture_id];
      if (!count) continue;
      count.chapters += 1;
      if (row.sloka_count === null || row.sloka_count === void 0) count.slokas = null;
      else if (count.slokas !== null) count.slokas += Number(row.sloka_count);
    }
    return counts;
  }
  async function fetchPublishedSlokas(chapterId) {
    if (!chapterId) return [];
    const { data, error } = await supabase.from("slokas").select("id, chapter_id, verse_number, verse_id, json_url, status, audio_url, audio_r2_key, audio_r2_path, audio_status, audio_duration_seconds, audio_file_size_bytes, audio_updated_at").eq("chapter_id", chapterId).eq("status", "Published").order("verse_number", { ascending: true });
    if (error) {
      console.error("Slokas fetch failed:", error.message);
      throw new Error("Unable to load Slokas. Please try again.");
    }
    return (data ?? []).map(normalizeSlokaMetadata).filter((s) => s.id && s.json_url);
  }
  async function fetchSlokaJson(jsonUrl) {
    if (!jsonUrl) throw new Error("No json_url provided");
    const response = await fetch(jsonUrl);
    if (!response.ok) throw new Error(`R2 fetch failed: ${response.status}`);
    return response.json();
  }
  var buildVerseId = (payload, fallback) => {
    const candidate = normalizeString2(payload?.id ?? payload?.verse_id ?? payload?.verseId ?? "", "");
    return candidate || fallback;
  };
  var getLanguageData = (payload, language) => {
    if (!payload) return {};
    const normalized = normalizeLanguageCode(language);
    const candidate = payload.languages?.[normalized] ?? payload.languages?.[language] ?? payload.language?.[normalized] ?? payload.language?.[language];
    if (candidate) return candidate;
    const keys = Object.keys(payload.languages ?? {});
    if (normalized && keys.some((key) => normalizeLanguageCode(key) === normalized)) {
      return payload.languages[keys.find((key) => normalizeLanguageCode(key) === normalized)];
    }
    return payload[normalized] ?? payload[language] ?? {};
  };
  var parseVersePayload = (payload, language, fallbackId) => {
    const langData = getLanguageData(payload, language);
    const verseNumber = Number(payload?.verse_number ?? payload?.verseNumber ?? payload?.number ?? 0);
    const sanskritText = normalizeString2(
      payload?.sanskrit?.devanagari ?? payload?.sanskrit ?? payload?.devanagari ?? payload?.text ?? ""
    );
    const transliteration = normalizeString2(
      payload?.sanskrit?.transliteration ?? payload?.transliteration ?? payload?.romanized ?? ""
    );
    return {
      id: buildVerseId(payload, fallbackId),
      chapterNumber: Number(payload?.chapter_number ?? payload?.chapterNumber ?? 0),
      verseNumber,
      sanskrit: sanskritText,
      transliteration,
      translation: normalizeString2(langData.translation ?? langData.text ?? langData.meaning ?? "", ""),
      explanation: normalizeString2(langData.explanation ?? langData.commentary ?? "", ""),
      meaning: normalizeString2(langData.meaning ?? langData.translation ?? "", ""),
      example: normalizeString2(langData.example ?? "", "")
    };
  };
  async function fetchVerseJson(jsonUrl) {
    if (!jsonUrl) return null;
    const response = await fetch(jsonUrl, { cache: "force-cache" });
    if (!response.ok) {
      throw new Error(`Failed to fetch verse JSON: ${response.status}`);
    }
    return response.json();
  }
  async function loadChapterVersesForLanguage(scriptureId, chapterId, language, cache) {
    const cacheKey = `${scriptureId}:${chapterId}:${language}`;
    if (cache.has(cacheKey)) return cache.get(cacheKey);
    const { data: rows, error } = await supabase.from("slokas").select("id, chapter_id, verse_number, verse_id, json_url, status").eq("chapter_id", chapterId).eq("status", "Published").order("verse_number", { ascending: true });
    if (error) {
      console.error("Slokas fetch failed:", error.message);
      return [];
    }
    const verseResults = await Promise.all(
      (rows ?? []).map(async (row) => {
        const jsonUrl = normalizeString2(
          row.json_url ?? row.jsonUrl ?? row.url ?? row.source_url ?? ""
        );
        if (!jsonUrl) return null;
        try {
          const payload = await fetchVerseJson(jsonUrl);
          if (!payload) return null;
          return parseVersePayload(payload, language, normalizeString2(row.verse_id ?? row.id, `${chapterId}.${row.verse_number ?? ""}`));
        } catch (e) {
          console.error("Verse JSON fetch failed:", row.verse_id ?? row.id, e);
          return null;
        }
      })
    );
    const verses = verseResults.filter((item) => !!item).sort((a, b) => a.verseNumber - b.verseNumber);
    cache.set(cacheKey, verses);
    return verses;
  }

  // src/lib/slokaAudio.ts
  var import_meta4 = {};
  var successfulAudioStatuses = /* @__PURE__ */ new Set(["ready", "uploaded", "published"]);
  function isPublicHttpsUrl(value) {
    try {
      const url = new URL(value.trim());
      return url.protocol === "https:" && !url.username && !url.password;
    } catch {
      return false;
    }
  }
  function getSlokaAudioReference(source) {
    const audioUrl = source.audioUrl?.trim();
    if (audioUrl && isPublicHttpsUrl(audioUrl)) return audioUrl;
    const path = source.audioR2Path?.trim();
    if (path) return path;
    const key = source.audioR2Key?.trim();
    return key || null;
  }
  function hasSlokaAudio(source, audioStatus) {
    return Boolean(getSlokaAudioReference(source)) && successfulAudioStatuses.has(audioStatus?.trim().toLowerCase() ?? "");
  }
  function resolveSlokaAudioUrl(audioReference, publicBaseUrl) {
    const reference = audioReference.trim();
    if (!reference) throw new Error("Sloka audio path is empty.");
    if (/^https?:\/\//i.test(reference)) {
      let audioUrl;
      try {
        audioUrl = new URL(reference);
      } catch {
        throw new Error("Sloka audio URL is invalid.");
      }
      if (audioUrl.protocol !== "https:" || audioUrl.username || audioUrl.password) {
        throw new Error("Sloka audio URL must use a public HTTPS address.");
      }
      return audioUrl.href;
    }
    if (!publicBaseUrl) throw new Error("Sloka audio delivery is not configured.");
    let baseUrl;
    try {
      baseUrl = new URL(publicBaseUrl.trim());
    } catch {
      throw new Error("Sloka audio delivery is not configured.");
    }
    if (baseUrl.protocol !== "https:" || baseUrl.username || baseUrl.password) {
      throw new Error("Sloka audio delivery URL is invalid.");
    }
    const base = `${baseUrl.href.replace(/\/+$/, "")}/`;
    return new URL(reference.replace(/^\/+/, ""), base).href;
  }
  var EMPTY_STATE = { slokaId: null, status: "idle", error: null };
  var PLAYBACK_ERROR = "Couldn't play this sloka. Check that its public audio URL is accessible and try again.";
  var AUDIO_LOAD_ERROR = "Couldn't load this sloka's audio. Check the public audio URL, network, and CORS settings.";
  var r2PublicBaseUrl = import_meta4.env?.VITE_R2_PUBLIC_URL?.trim() ?? "";
  function releaseAudio(audio) {
    if (!audio) return;
    audio.onplaying = null;
    audio.onwaiting = null;
    audio.onpause = null;
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }
  var SlokaAudioPlayer = class {
    constructor(publicBaseUrl = r2PublicBaseUrl, createAudio = () => new Audio()) {
      this.publicBaseUrl = publicBaseUrl;
      this.createAudio = createAudio;
      this.audio = null;
      this.operation = 0;
      this.state = EMPTY_STATE;
      this.listeners = /* @__PURE__ */ new Set();
      this.getSnapshot = () => this.state;
      this.subscribe = (listener) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
      };
      this.toggle = async (slokaId, source) => {
        if (this.state.slokaId === slokaId) {
          if (this.state.status === "playing") {
            this.audio?.pause();
            return;
          }
          if (this.state.status === "paused" && this.audio) {
            await this.resume(slokaId);
            return;
          }
          if (this.state.status === "loading") return;
        }
        await this.start(slokaId, source);
      };
      this.stop = (slokaId) => {
        if (slokaId && this.state.slokaId !== slokaId) return;
        this.operation += 1;
        const audio = this.audio;
        this.audio = null;
        releaseAudio(audio);
        this.setState(EMPTY_STATE);
      };
    }
    async start(slokaId, source) {
      this.stop();
      const operation = ++this.operation;
      this.setState({ slokaId, status: "loading", error: null });
      let resolvedUrl;
      try {
        const audioReference = getSlokaAudioReference(source);
        if (!audioReference) throw new Error("Sloka audio source is missing.");
        resolvedUrl = resolveSlokaAudioUrl(audioReference, this.publicBaseUrl);
      } catch (cause) {
        if (operation === this.operation) {
          this.fail(
            operation,
            slokaId,
            this.audio,
            cause instanceof Error ? cause.message : PLAYBACK_ERROR
          );
        }
        return;
      }
      let audio;
      try {
        audio = this.createAudio();
      } catch {
        this.fail(operation, slokaId, null);
        return;
      }
      registerAudioFocus(audio);
      this.audio = audio;
      audio.preload = "none";
      audio.onplaying = () => {
        if (this.operation === operation && this.audio === audio) {
          this.setState({ slokaId, status: "playing", error: null });
        }
      };
      audio.onwaiting = () => {
        if (this.operation === operation && this.audio === audio) {
          this.setState({ slokaId, status: "loading", error: null });
        }
      };
      audio.onpause = () => {
        if (this.operation === operation && this.audio === audio && !audio.ended) {
          this.setState({ slokaId, status: "paused", error: null });
        }
      };
      audio.onended = () => {
        if (this.operation !== operation || this.audio !== audio) return;
        this.audio = null;
        releaseAudio(audio);
        this.setState({ slokaId, status: "completed", error: null });
      };
      audio.onerror = () => this.fail(operation, slokaId, audio, AUDIO_LOAD_ERROR);
      try {
        audio.src = resolvedUrl;
        await audio.play();
        if (operation === this.operation && this.audio === audio) {
          this.setState({ slokaId, status: "playing", error: null });
        }
      } catch {
        if (operation === this.operation) this.fail(operation, slokaId, audio);
      }
    }
    async resume(slokaId) {
      const audio = this.audio;
      if (!audio) return;
      const operation = this.operation;
      try {
        await audio.play();
        if (operation === this.operation && this.audio === audio) {
          this.setState({ slokaId, status: "playing", error: null });
        }
      } catch {
        if (operation === this.operation && this.audio === audio) {
          this.fail(operation, slokaId, audio);
        }
      }
    }
    fail(operation, slokaId, audio, message = PLAYBACK_ERROR) {
      if (operation !== this.operation) return;
      if (this.audio === audio) this.audio = null;
      releaseAudio(audio);
      this.setState({ slokaId, status: "error", error: message });
    }
    setState(state) {
      this.state = state;
      this.listeners.forEach((listener) => listener());
    }
  };
  var slokaAudioPlayer = new SlokaAudioPlayer();

  // src/lib/chantExperienceSettings.ts
  var CHANT_EXPERIENCE_LANGUAGES = {
    en: "English",
    te: "Telugu",
    hi: "Hindi",
    kn: "Kannada",
    ta: "Tamil",
    ml: "Malayalam"
  };
  var DEFAULT_CHANT_SETTINGS = {
    textSize: "medium",
    script: "devanagari",
    theme: "temple-gold",
    volume: 1,
    showTransliteration: true,
    showMeaning: true,
    showTranslation: true,
    highlightWhilePlaying: true,
    autoPlayNext: true,
    repeatSloka: false,
    language: "en"
  };
  function normalizeChantSettings(value, fallbackLanguage = "en") {
    if (!value || typeof value !== "object") {
      return {
        ...DEFAULT_CHANT_SETTINGS,
        language: CHANT_EXPERIENCE_LANGUAGES[fallbackLanguage] ? fallbackLanguage : "en"
      };
    }
    const saved = value;
    const language = typeof saved.language === "string" && CHANT_EXPERIENCE_LANGUAGES[saved.language] ? saved.language : CHANT_EXPERIENCE_LANGUAGES[fallbackLanguage] ? fallbackLanguage : "en";
    return {
      textSize: saved.textSize === "small" || saved.textSize === "large" ? saved.textSize : "medium",
      script: saved.script === "transliteration" ? "transliteration" : "devanagari",
      theme: saved.theme === "midnight" ? "midnight" : "temple-gold",
      volume: typeof saved.volume === "number" && Number.isFinite(saved.volume) ? Math.min(1, Math.max(0, saved.volume)) : 1,
      showTransliteration: saved.showTransliteration !== false,
      showMeaning: saved.showMeaning !== false,
      showTranslation: saved.showTranslation !== false,
      highlightWhilePlaying: saved.highlightWhilePlaying !== false,
      autoPlayNext: saved.autoPlayNext !== false,
      repeatSloka: saved.repeatSloka === true,
      language
    };
  }

  // src/lib/androidBack.ts
  var import_react3 = __require("react");
  var handlers = /* @__PURE__ */ new Map();
  var nextId = 0;
  var sequence = 0;
  function registerAndroidBackHandler(handler, priority = 0) {
    const id = ++nextId;
    handlers.set(id, { handler, priority, sequence: ++sequence });
    return () => {
      handlers.delete(id);
    };
  }
  function useAndroidBackHandler(handler, enabled = true, priority = 0) {
    const latestHandler = (0, import_react3.useRef)(handler);
    latestHandler.current = handler;
    (0, import_react3.useEffect)(() => {
      if (!enabled) return;
      return registerAndroidBackHandler(() => latestHandler.current(), priority);
    }, [enabled, priority]);
  }

  // src/components/chant/ChantHomeSection.tsx
  var import_jsx_runtime2 = __require("react/jsx-runtime");
  var SETTINGS_KEY = "harived:chant:settings:v1";
  var SUPPORTED_SCREENS = /* @__PURE__ */ new Set([
    "home",
    "scriptures",
    "chapters",
    "slokas",
    "player",
    "chant-list",
    "chant-detail",
    "audio-settings",
    "my-chanting",
    "settings"
  ]);
  function readSettings(storageKey, fallbackLanguage) {
    try {
      const stored = localStorage.getItem(storageKey);
      return {
        settings: stored ? normalizeChantSettings(JSON.parse(stored), fallbackLanguage) : { ...DEFAULT_CHANT_SETTINGS, language: CHANT_EXPERIENCE_LANGUAGES[fallbackLanguage] ? fallbackLanguage : "en" },
        error: null
      };
    } catch {
      return {
        settings: { ...DEFAULT_CHANT_SETTINGS, language: CHANT_EXPERIENCE_LANGUAGES[fallbackLanguage] ? fallbackLanguage : "en" },
        error: "Chanting preferences could not be read from this device."
      };
    }
  }
  function readSavedItems(storageKey) {
    try {
      const stored = localStorage.getItem(storageKey);
      if (!stored) return { items: [], error: null };
      const parsed = JSON.parse(stored);
      if (!Array.isArray(parsed)) throw new Error("Stored items are invalid.");
      const items = parsed.filter((item) => !!item && typeof item === "object" && typeof item.key === "string" && (item.kind === "sloka" || item.kind === "chant") && typeof item.itemId === "string" && typeof item.title === "string" && typeof item.subtitle === "string" && typeof item.artwork === "string" && typeof item.audioUrl === "string" && typeof item.currentSec === "number" && typeof item.durationSec === "number" && typeof item.updatedAt === "string");
      return { items, error: null };
    } catch {
      return { items: [], error: "Saved Chanting items could not be read from this device." };
    }
  }
  function imageIsAvailable(url) {
    return !!url && url !== FALLBACK_SCRIPTURE_IMAGE;
  }
  function isPublicAudioUrl(value) {
    try {
      const url = new URL(value.trim());
      return url.protocol === "https:" && !url.username && !url.password;
    } catch {
      return false;
    }
  }
  function slokaAudioSource(sloka) {
    return {
      audioUrl: sloka.audio_url,
      audioR2Path: sloka.audio_r2_path,
      audioR2Key: sloka.audio_r2_key
    };
  }
  function languageData(payload, language) {
    if (!payload || typeof payload !== "object") return {};
    const row = payload;
    const exact = row.languages?.[language];
    if (exact && typeof exact === "object") return exact;
    return {};
  }
  function keyLearnings(payload, language) {
    const row = languageData(payload, language);
    const value = row.key_learnings ?? row.keyLearnings ?? row.learning_points;
    if (typeof value === "string" && value.trim()) return [value.trim()];
    if (Array.isArray(value)) return value.filter((item) => typeof item === "string" && !!item.trim());
    return [];
  }
  function createSlokaAlbum(scripture, chapter, slokas) {
    const tracks = slokas.filter((sloka) => hasSlokaAudio(slokaAudioSource(sloka), sloka.audio_status)).map((sloka) => {
      const reference = getSlokaAudioReference(slokaAudioSource(sloka));
      if (!reference) return null;
      try {
        return {
          id: sloka.id,
          title: `Sloka ${sloka.verse_number}`,
          artist: scripture.name,
          album_id: chapter.id,
          language: "sa",
          duration: String(sloka.audio_duration_seconds ?? ""),
          is_premium: false,
          audio_url: resolveSlokaAudioUrl(reference),
          cover_url: imageIsAvailable(scripture.cover_image_url) ? scripture.cover_image_url : void 0,
          status: "Active"
        };
      } catch {
        return null;
      }
    }).filter((track) => !!track);
    if (!tracks.length) return null;
    return {
      album: {
        id: chapter.id,
        title: scripture.name,
        artist: chapter.title,
        description: `Chapter ${chapter.chapter_number} \xB7 ${chapter.title}`,
        cover_url: imageIsAvailable(scripture.cover_image_url) ? scripture.cover_image_url : "",
        status: "Public",
        track_count: tracks.length,
        tracks
      },
      ids: tracks.map((track) => track.id)
    };
  }
  function Artwork({ url, title, className = "" }) {
    const [failed, setFailed] = (0, import_react4.useState)(false);
    (0, import_react4.useEffect)(() => setFailed(false), [url]);
    return imageIsAvailable(url) && !failed ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("img", { className: `chant-exp-art ${className}`, src: url, alt: `${title} artwork`, loading: "lazy", onError: () => setFailed(true) }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: `chant-exp-art chant-exp-art-placeholder ${className}`, "aria-label": `${title} artwork unavailable`, children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { "aria-hidden": "true", children: "\u0950" }) });
  }
  function EmptyState({ title, detail }) {
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-empty", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Sparkles, { size: 24, "aria-hidden": "true" }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h3", { children: title }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: detail })
    ] });
  }
  function Header({
    title,
    onBack,
    onClose,
    isHome = false
  }) {
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("header", { className: "chant-exp-header", children: [
      isHome ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-brand", "aria-label": "Harived", children: "HARIVED" }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "chant-exp-icon-button", onClick: onBack, "aria-label": "Go back", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.ArrowLeft, { size: 20 }) }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h1", { children: title }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "chant-exp-icon-button", onClick: onClose, "aria-label": "Close Chanting", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.X, { size: 20 }) })
    ] });
  }
  function ToggleRow({
    label,
    detail,
    checked,
    onChange,
    disabled = false
  }) {
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
      "button",
      {
        type: "button",
        role: "switch",
        "aria-checked": checked,
        disabled,
        className: "chant-exp-toggle-row",
        onClick: onChange,
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: label }),
            detail && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("small", { children: detail })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: `chant-exp-switch${checked ? " is-on" : ""}`, "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("i", {}) })
        ]
      }
    );
  }
  function ChantHomeSection({
    onClose,
    userId,
    readingProgress,
    preferredLanguage,
    onPreferredLanguageChange,
    bookmarks,
    onToggleBookmark,
    notes = {},
    onSaveNote
  }) {
    const userKey = encodeURIComponent(userId || "authenticated-user");
    const settingsStorageKey = `${SETTINGS_KEY}:${userKey}`;
    const historyStorageKey = `harived:chant:history:v1:${userKey}`;
    const favouritesStorageKey = `harived:chant:favourites:v1:${userKey}`;
    const [storedSettings] = (0, import_react4.useState)(() => readSettings(settingsStorageKey, preferredLanguage));
    const [settings, setSettings] = (0, import_react4.useState)(storedSettings.settings);
    const [storageError, setStorageError] = (0, import_react4.useState)(storedSettings.error);
    const [historyItems, setHistoryItems] = (0, import_react4.useState)([]);
    const [favouriteItems, setFavouriteItems] = (0, import_react4.useState)([]);
    const [screen, setScreen] = (0, import_react4.useState)("home");
    const [playerTab, setPlayerTab] = (0, import_react4.useState)("lyrics");
    const [noteDraft, setNoteDraft] = (0, import_react4.useState)("");
    const [noteSaved, setNoteSaved] = (0, import_react4.useState)(false);
    const [myTab, setMyTab] = (0, import_react4.useState)("history");
    const [scriptures, setScriptures] = (0, import_react4.useState)([]);
    const [scriptureCounts, setScriptureCounts] = (0, import_react4.useState)({});
    const [homeChants, setHomeChants] = (0, import_react4.useState)([]);
    const [categories, setCategories] = (0, import_react4.useState)([]);
    const [selectedScripture, setSelectedScripture] = (0, import_react4.useState)(null);
    const [selectedChapter, setSelectedChapter] = (0, import_react4.useState)(null);
    const [selectedSloka, setSelectedSloka] = (0, import_react4.useState)(null);
    const [chapters, setChapters] = (0, import_react4.useState)([]);
    const [slokas, setSlokas] = (0, import_react4.useState)([]);
    const [verses, setVerses] = (0, import_react4.useState)([]);
    const [rawVerse, setRawVerse] = (0, import_react4.useState)(null);
    const [rawVerseError, setRawVerseError] = (0, import_react4.useState)("");
    const [continuation, setContinuation] = (0, import_react4.useState)(null);
    const [scriptureSearch, setScriptureSearch] = (0, import_react4.useState)("");
    const [scriptureCategory, setScriptureCategory] = (0, import_react4.useState)("all");
    const [scriptureDetailsTab, setScriptureDetailsTab] = (0, import_react4.useState)("chapters");
    const [chantListType, setChantListType] = (0, import_react4.useState)("");
    const [chantSearch, setChantSearch] = (0, import_react4.useState)("");
    const [chantCategory, setChantCategory] = (0, import_react4.useState)("");
    const [chantPage, setChantPage] = (0, import_react4.useState)(0);
    const [listedChants, setListedChants] = (0, import_react4.useState)([]);
    const [selectedChant, setSelectedChant] = (0, import_react4.useState)(null);
    const [chantMedia, setChantMedia] = (0, import_react4.useState)([]);
    const [chantTranslations, setChantTranslations] = (0, import_react4.useState)([]);
    const [meaningLanguage, setMeaningLanguage] = (0, import_react4.useState)(preferredLanguage);
    const [audioLanguage, setAudioLanguage] = (0, import_react4.useState)("original");
    const [loading, setLoading] = (0, import_react4.useState)(true);
    const [homeRetry, setHomeRetry] = (0, import_react4.useState)(0);
    const [chantRetry, setChantRetry] = (0, import_react4.useState)(0);
    const [homeError, setHomeError] = (0, import_react4.useState)("");
    const [contentError, setContentError] = (0, import_react4.useState)("");
    const [contentLoading, setContentLoading] = (0, import_react4.useState)(false);
    const [verseLoading, setVerseLoading] = (0, import_react4.useState)(false);
    const [playerEntry, setPlayerEntry] = (0, import_react4.useState)(null);
    const { state: playerState } = useAudioPlayer();
    const playerStateRef = (0, import_react4.useRef)(playerState);
    const verseCache = (0, import_react4.useRef)(/* @__PURE__ */ new Map());
    const trackItems = (0, import_react4.useRef)(/* @__PURE__ */ new Map());
    const historyRef = (0, import_react4.useRef)([]);
    const favouritesRef = (0, import_react4.useRef)([]);
    const lastHistoryCheckpoint = (0, import_react4.useRef)("");
    const popHandlerRef = (0, import_react4.useRef)(() => {
    });
    playerStateRef.current = playerState;
    (0, import_react4.useEffect)(() => {
      const savedHistory = readSavedItems(historyStorageKey);
      const savedFavourites = readSavedItems(favouritesStorageKey);
      historyRef.current = savedHistory.items;
      favouritesRef.current = savedFavourites.items;
      setHistoryItems(savedHistory.items);
      setFavouriteItems(savedFavourites.items);
      setStorageError(savedHistory.error || savedFavourites.error || storedSettings.error);
    }, [favouritesStorageKey, historyStorageKey, storedSettings.error]);
    (0, import_react4.useEffect)(() => {
      try {
        localStorage.setItem(settingsStorageKey, JSON.stringify(settings));
        setStorageError((current) => current === "Chanting preferences could not be saved on this device." ? null : current);
      } catch {
        setStorageError("Chanting preferences could not be saved on this device.");
      }
    }, [settings, settingsStorageKey]);
    (0, import_react4.useEffect)(() => {
      audioManager.setChantVolume(settings.volume);
      audioManager.setAutoPlayNext(settings.autoPlayNext);
      if (playerStateRef.current.type === "chant") audioManager.setRepeat(settings.repeatSloka);
    }, [settings.autoPlayNext, settings.repeatSloka, settings.volume]);
    const saveHistory = (0, import_react4.useCallback)((item) => {
      const next = [item, ...historyRef.current.filter((saved) => saved.key !== item.key)].slice(0, 30);
      historyRef.current = next;
      setHistoryItems(next);
      try {
        localStorage.setItem(historyStorageKey, JSON.stringify(next));
        setStorageError(null);
      } catch {
        setStorageError("Listening history could not be saved on this device.");
      }
    }, [historyStorageKey]);
    const saveFavourites = (0, import_react4.useCallback)((next) => {
      favouritesRef.current = next;
      setFavouriteItems(next);
      try {
        localStorage.setItem(favouritesStorageKey, JSON.stringify(next));
        setStorageError(null);
      } catch {
        setStorageError("Favourites could not be saved on this device.");
      }
    }, [favouritesStorageKey]);
    const updateSettings = (0, import_react4.useCallback)((patch) => {
      setSettings((current) => ({ ...current, ...patch }));
    }, []);
    const navigate = (0, import_react4.useCallback)((next) => {
      window.history.pushState(
        { ...window.history.state, chantingExperience: true, chantingScreen: next },
        ""
      );
      setScreen(next);
    }, []);
    const closeOrBack = (0, import_react4.useCallback)(() => {
      if (window.history.state?.chantingExperience) window.history.back();
      else onClose();
    }, [onClose]);
    popHandlerRef.current = () => {
      const state = window.history.state;
      if (!state?.chantingExperience) {
        onClose();
        return;
      }
      setScreen(state.chantingScreen && SUPPORTED_SCREENS.has(state.chantingScreen) ? state.chantingScreen : "home");
    };
    (0, import_react4.useEffect)(() => {
      const onPopState = () => popHandlerRef.current();
      window.addEventListener("popstate", onPopState);
      return () => window.removeEventListener("popstate", onPopState);
    }, []);
    useAndroidBackHandler(() => {
      closeOrBack();
      return true;
    }, true, 1200);
    (0, import_react4.useEffect)(() => {
      let active2 = true;
      setLoading(true);
      setHomeError("");
      void Promise.all([
        fetchPublishedScriptures(),
        chantLibrary("", "", 0, "", settings.language)
      ]).then(async ([scriptureRows, chantRows]) => {
        if (!active2) return;
        setScriptures(scriptureRows);
        setHomeChants(chantRows.chants);
        setCategories(chantRows.categories);
        try {
          const counts = await fetchPublishedScriptureCounts(scriptureRows.map((row) => row.id));
          if (active2) setScriptureCounts(counts);
        } catch (error) {
          if (active2) setHomeError(error instanceof Error ? error.message : "Scripture counts could not be loaded.");
        }
      }).catch((error) => {
        if (active2) setHomeError(error instanceof Error ? error.message : "Chanting content could not be loaded.");
      }).finally(() => {
        if (active2) setLoading(false);
      });
      return () => {
        active2 = false;
      };
    }, [settings.language, homeRetry]);
    (0, import_react4.useEffect)(() => {
      const progress = readingProgress;
      if (!progress?.scripture_id || !progress.chapter_id) {
        setContinuation(null);
        return;
      }
      const scripture = scriptures.find((item) => item.id === progress.scripture_id);
      if (!scripture) return;
      let active2 = true;
      void fetchPublishedChapters(scripture.id).then((rows) => {
        const chapter = rows.find((item) => item.id === progress.chapter_id);
        if (active2 && chapter) setContinuation({ scripture, chapter });
      }).catch((error) => {
        if (active2) setHomeError(error instanceof Error ? error.message : "Reading progress could not be loaded.");
      });
      return () => {
        active2 = false;
      };
    }, [readingProgress?.scripture_id, readingProgress?.chapter_id, scriptures]);
    (0, import_react4.useEffect)(() => {
      if (screen !== "chant-list") return;
      let active2 = true;
      setContentLoading(true);
      setContentError("");
      void chantLibrary(chantSearch, chantCategory, chantPage, chantListType, settings.language).then((result) => {
        if (!active2) return;
        setListedChants(result.chants);
        setCategories(result.categories);
      }).catch((error) => {
        if (active2) setContentError(error instanceof Error ? error.message : "The Chant library could not be loaded.");
      }).finally(() => {
        if (active2) setContentLoading(false);
      });
      return () => {
        active2 = false;
      };
    }, [screen, chantSearch, chantCategory, chantPage, chantListType, settings.language, chantRetry]);
    (0, import_react4.useEffect)(() => {
      if (!selectedScripture || !selectedChapter || !slokas.length) {
        setVerses([]);
        return;
      }
      let active2 = true;
      const cacheKey = `${selectedScripture.id}:${selectedChapter.id}:${settings.language}`;
      setVerseLoading(true);
      void loadChapterVersesForLanguage(
        selectedScripture.id,
        selectedChapter.id,
        settings.language,
        verseCache.current
      ).then((rows) => {
        if (active2) setVerses(rows);
      }).catch((error) => {
        if (active2) setContentError(error instanceof Error ? error.message : "Sloka text could not be loaded.");
      }).finally(() => {
        if (active2) setVerseLoading(false);
      });
      return () => {
        active2 = false;
        if (!verseCache.current.has(cacheKey)) setVerseLoading(false);
      };
    }, [selectedScripture, selectedChapter, slokas, settings.language]);
    (0, import_react4.useEffect)(() => {
      if (!selectedSloka) {
        setRawVerse(null);
        setRawVerseError("");
        return;
      }
      let active2 = true;
      setRawVerse(null);
      setRawVerseError("");
      void fetchSlokaJson(selectedSloka.json_url).then((payload) => {
        if (active2) setRawVerse(payload);
      }).catch(() => {
        if (active2) setRawVerseError("This Sloka text is temporarily unavailable.");
      });
      return () => {
        active2 = false;
      };
    }, [selectedSloka]);
    (0, import_react4.useEffect)(() => {
      if (playerState.type !== "chant" || !playerState.track || !playerState.isPlaying && playerState.currentSec <= 0) return;
      const activeItem = trackItems.current.get(playerState.track.id);
      if (!activeItem) return;
      const key = `${activeItem.key}:${Math.floor(playerState.currentSec / 5)}:${playerState.isPlaying}`;
      if (lastHistoryCheckpoint.current === key) return;
      lastHistoryCheckpoint.current = key;
      saveHistory({
        ...activeItem,
        currentSec: playerState.currentSec,
        durationSec: playerState.durationSec || activeItem.durationSec,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      });
    }, [playerState.currentSec, playerState.durationSec, playerState.isPlaying, playerState.track, playerState.type, saveHistory]);
    (0, import_react4.useEffect)(() => {
      if (playerState.type !== "chant" || !playerState.track) return;
      const item = trackItems.current.get(playerState.track.id);
      if (!item) return;
      setPlayerEntry(item);
      if (item.kind === "sloka") {
        const activeSloka = slokas.find((sloka) => sloka.id === item.itemId);
        if (activeSloka) setSelectedSloka(activeSloka);
      }
    }, [playerState.track, playerState.type, slokas]);
    const scriptureCategories = (0, import_react4.useMemo)(() => [...new Set(
      scriptures.map((item) => item.category?.trim()).filter((value) => !!value)
    )], [scriptures]);
    const visibleScriptures = (0, import_react4.useMemo)(() => scriptures.filter(
      (item) => (scriptureCategory === "all" || item.category === scriptureCategory) && `${item.name} ${item.description}`.toLowerCase().includes(scriptureSearch.trim().toLowerCase())
    ), [scriptures, scriptureCategory, scriptureSearch]);
    const currentVerse = (0, import_react4.useMemo)(() => {
      if (!selectedSloka) return null;
      return verses.find((verse) => verse.verseNumber === selectedSloka.verse_number) ?? verses.find((verse) => verse.id === selectedSloka.verse_id || verse.id === selectedSloka.id) ?? null;
    }, [selectedSloka, verses]);
    const selectedTranslation = chantTranslations.find((item) => item.language_code === meaningLanguage) ?? null;
    const audioTracks = chantMedia.filter((item) => item.media_type === "audio" && !!item.public_url?.trim());
    const availableChantLanguages = Array.from(new Set(
      audioTracks.map((item) => item.language_code || "original")
    ));
    const chosenChantAudio = audioTracks.find(
      (item) => audioLanguage === "original" ? !item.language_code || item.language_code.toLowerCase() === "sa" : item.language_code === audioLanguage
    ) ?? audioTracks.find((item) => item.is_default) ?? audioTracks[0] ?? null;
    const chantCategoryName = categories.find((item) => item.id === selectedChant?.category_id)?.name ?? "";
    const availableSlokaLanguages = Object.keys(
      (rawVerse && typeof rawVerse === "object" && "languages" in rawVerse ? rawVerse.languages : {}) ?? {}
    ).filter((language) => language in CHANT_EXPERIENCE_LANGUAGES);
    const favoriteSlokaId = selectedSloka?.verse_id || selectedSloka?.id || "";
    const isSlokaFavourite = !!favoriteSlokaId && (bookmarks.includes(favoriteSlokaId) || favouriteItems.some((item) => item.key === `sloka:${favoriteSlokaId}`));
    const selectedChantFavoriteKey = selectedChant ? `chant:${selectedChant.id}` : "";
    const isChantFavourite = !!selectedChantFavoriteKey && favouriteItems.some((item) => item.key === selectedChantFavoriteKey);
    const getVerseRecord = (sloka) => verses.find((verse) => verse.verseNumber === sloka.verse_number) ?? verses.find((verse) => verse.id === sloka.verse_id || verse.id === sloka.id) ?? null;
    const openScriptureList = (0, import_react4.useCallback)(() => {
      setScriptureSearch("");
      setScriptureCategory("all");
      navigate("scriptures");
    }, [navigate]);
    const openChantList = (0, import_react4.useCallback)((type) => {
      setChantListType(type);
      setChantSearch("");
      setChantCategory("");
      setChantPage(0);
      navigate("chant-list");
    }, [navigate]);
    const openScripture = (0, import_react4.useCallback)(async (scripture) => {
      setSelectedScripture(scripture);
      setSelectedChant(null);
      setChantMedia([]);
      setChantTranslations([]);
      setSelectedChapter(null);
      setSelectedSloka(null);
      setChapters([]);
      setContentError("");
      setContentLoading(true);
      setScriptureDetailsTab("chapters");
      navigate("chapters");
      try {
        setChapters(await fetchPublishedChapters(scripture.id));
      } catch (error) {
        setContentError(error instanceof Error ? error.message : "Unable to load chapters.");
      } finally {
        setContentLoading(false);
      }
    }, [navigate]);
    const openChapter = (0, import_react4.useCallback)(async (chapter) => {
      if (!selectedScripture) return;
      setSelectedChapter(chapter);
      setSelectedSloka(null);
      setSlokas([]);
      setVerses([]);
      setContentError("");
      setContentLoading(true);
      navigate("slokas");
      try {
        setSlokas(await fetchPublishedSlokas(chapter.id));
      } catch (error) {
        setContentError(error instanceof Error ? error.message : "Unable to load Slokas.");
      } finally {
        setContentLoading(false);
      }
    }, [navigate, selectedScripture]);
    const openSloka = (0, import_react4.useCallback)((sloka) => {
      setSelectedChant(null);
      setSelectedSloka(sloka);
      setPlayerTab("lyrics");
      setMeaningLanguage(settings.language);
      navigate("player");
    }, [navigate, settings.language]);
    const openChant = (0, import_react4.useCallback)(async (chant) => {
      setSelectedScripture(null);
      setSelectedChapter(null);
      setSelectedSloka(null);
      setSlokas([]);
      setSelectedChant(chant);
      setChantMedia([]);
      setChantTranslations([]);
      setContentError("");
      setContentLoading(true);
      setPlayerTab("lyrics");
      setAudioLanguage("original");
      setMeaningLanguage(settings.language);
      navigate("chant-detail");
      try {
        const detail = await chantDetails(chant.id);
        setSelectedChant(detail.chant);
        setChantMedia(detail.media);
        setChantTranslations(detail.translations);
      } catch (error) {
        setContentError(error instanceof Error ? error.message : "Unable to load this Chant.");
      } finally {
        setContentLoading(false);
      }
    }, [navigate, settings.language]);
    const makeSlokaSavedItem = (0, import_react4.useCallback)((sloka, audioUrl = "") => ({
      key: `sloka:${sloka.verse_id || sloka.id}`,
      kind: "sloka",
      itemId: sloka.id,
      title: selectedScripture?.name || "Scripture Sloka",
      subtitle: `${selectedChapter?.title || `Chapter ${selectedChapter?.chapter_number ?? ""}`} \xB7 Sloka ${sloka.verse_number}`,
      artwork: imageIsAvailable(selectedScripture?.cover_image_url) ? selectedScripture.cover_image_url : "",
      audioUrl,
      currentSec: 0,
      durationSec: sloka.audio_duration_seconds ?? 0,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    }), [selectedChapter, selectedScripture]);
    const makeChantSavedItem = (0, import_react4.useCallback)((chant, audioUrl = "") => ({
      key: `chant:${chant.id}`,
      kind: "chant",
      itemId: chant.id,
      title: chant.title,
      subtitle: chantCategoryName || chant.short_description || "Chanting",
      artwork: imageIsAvailable(chant.cover_image_url) ? chant.cover_image_url : "",
      audioUrl,
      currentSec: 0,
      durationSec: 0,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    }), [chantCategoryName]);
    const playSloka = (0, import_react4.useCallback)((sloka) => {
      if (!selectedScripture || !selectedChapter || !hasSlokaAudio(slokaAudioSource(sloka), sloka.audio_status)) return;
      const reference = getSlokaAudioReference(slokaAudioSource(sloka));
      if (!reference) return;
      try {
        resolveSlokaAudioUrl(reference);
      } catch (error) {
        setContentError(error instanceof Error ? error.message : "Sloka audio delivery is unavailable.");
        return;
      }
      let albumData;
      try {
        albumData = createSlokaAlbum(selectedScripture, selectedChapter, slokas);
      } catch {
        setContentError("This Sloka audio could not be prepared. Please try again.");
        return;
      }
      if (!albumData) {
        setContentError("No published audio is available for this chapter.");
        return;
      }
      const index = albumData.ids.indexOf(sloka.id);
      if (index < 0 || !albumData.album.tracks?.[index]) return;
      const track = albumData.album.tracks[index];
      try {
        const savedItem = makeSlokaSavedItem(sloka, track.audio_url);
        for (const queuedTrack of albumData.album.tracks ?? []) {
          const queuedSloka = slokas.find((item) => item.id === queuedTrack.id);
          if (queuedSloka) trackItems.current.set(queuedTrack.id, makeSlokaSavedItem(queuedSloka, queuedTrack.audio_url));
        }
        setPlayerEntry(savedItem);
        audioManager.setChantVolume(settings.volume);
        audioManager.setAutoPlayNext(settings.autoPlayNext);
        audioManager.setRepeat(settings.repeatSloka);
        audioManager.playChant(albumData.album, index);
      } catch {
        setContentError("This Sloka audio could not be prepared. Please try again.");
      }
    }, [makeSlokaSavedItem, selectedChapter, selectedScripture, settings.autoPlayNext, settings.repeatSloka, settings.volume, slokas]);
    const playChantAudio = (0, import_react4.useCallback)((chant, media = chosenChantAudio) => {
      const url = media?.public_url?.trim();
      if (!url || !isPublicAudioUrl(url)) {
        setContentError("Audio is unavailable for the selected language.");
        return;
      }
      const trackId = `chant:${chant.id}:${media.id}`;
      const album = {
        id: chant.id,
        title: chant.title,
        artist: chantCategoryName || "Harived Chanting",
        description: chant.short_description || "",
        cover_url: imageIsAvailable(chant.cover_image_url) ? chant.cover_image_url : "",
        status: "Public",
        track_count: 1,
        tracks: [{
          id: trackId,
          title: media.title || chant.title,
          artist: chantCategoryName || "Harived",
          album_id: chant.id,
          language: media.language_code || "original",
          duration: "",
          is_premium: false,
          audio_url: url,
          cover_url: imageIsAvailable(chant.cover_image_url) ? chant.cover_image_url : void 0,
          status: "Active"
        }]
      };
      const savedItem = makeChantSavedItem(chant, url);
      trackItems.current.set(trackId, savedItem);
      setPlayerEntry(savedItem);
      audioManager.setChantVolume(settings.volume);
      audioManager.setAutoPlayNext(settings.autoPlayNext);
      audioManager.setRepeat(settings.repeatSloka);
      audioManager.playChant(album, 0);
    }, [chosenChantAudio, chantCategoryName, makeChantSavedItem, settings.autoPlayNext, settings.repeatSloka, settings.volume]);
    const continueReading = (0, import_react4.useCallback)(async () => {
      if (!readingProgress) return;
      const scripture = scriptures.find((item) => item.id === readingProgress.scripture_id);
      if (!scripture) {
        setContentError("Your saved scripture is no longer available.");
        return;
      }
      setContentError("");
      setContentLoading(true);
      try {
        const chapterRows = await fetchPublishedChapters(scripture.id);
        const chapter = chapterRows.find((item) => item.id === readingProgress.chapter_id);
        if (!chapter) throw new Error("Your saved chapter is no longer available.");
        const slokaRows = await fetchPublishedSlokas(chapter.id);
        const sloka = slokaRows.find((item) => item.verse_number === readingProgress.verse_number);
        if (!sloka) throw new Error("Your saved Sloka is no longer available.");
        setSelectedScripture(scripture);
        setSelectedChant(null);
        setChantMedia([]);
        setChantTranslations([]);
        setSelectedChapter(chapter);
        setChapters(chapterRows);
        setSlokas(slokaRows);
        setSelectedSloka(sloka);
        setPlayerTab("lyrics");
        navigate("player");
      } catch (error) {
        setContentError(error instanceof Error ? error.message : "Your saved Sloka could not be opened.");
      } finally {
        setContentLoading(false);
      }
    }, [navigate, readingProgress, scriptures]);
    const toggleFavourite = (0, import_react4.useCallback)((item) => {
      const existing = favouritesRef.current.some((saved) => saved.key === item.key);
      const next = existing ? favouritesRef.current.filter((saved) => saved.key !== item.key) : [{ ...item, updatedAt: (/* @__PURE__ */ new Date()).toISOString() }, ...favouritesRef.current].slice(0, 100);
      saveFavourites(next);
      if (item.kind === "sloka" && !bookmarks.includes(item.key.slice("sloka:".length))) {
        if (!existing) onToggleBookmark(item.key.slice("sloka:".length));
      } else if (item.kind === "sloka" && existing && bookmarks.includes(item.key.slice("sloka:".length))) {
        onToggleBookmark(item.key.slice("sloka:".length));
      }
    }, [bookmarks, onToggleBookmark, saveFavourites]);
    const playSavedItem = (0, import_react4.useCallback)((item) => {
      if (!item.audioUrl || !isPublicAudioUrl(item.audioUrl)) {
        setContentError("Audio is not available for this saved item.");
        return;
      }
      const album = {
        id: item.itemId,
        title: item.title,
        artist: "Harived Chanting",
        description: item.subtitle,
        cover_url: item.artwork,
        status: "Public",
        track_count: 1,
        tracks: [{
          id: item.kind === "sloka" ? item.itemId : `chant:${item.itemId}:saved`,
          title: item.subtitle,
          artist: "Harived",
          album_id: item.itemId,
          language: "original",
          duration: String(item.durationSec || ""),
          is_premium: false,
          audio_url: item.audioUrl,
          cover_url: item.artwork || void 0,
          status: "Active"
        }]
      };
      const savedTrack = item;
      trackItems.current.set(album.tracks[0].id, savedTrack);
      setPlayerEntry(savedTrack);
      audioManager.setChantVolume(settings.volume);
      audioManager.setAutoPlayNext(settings.autoPlayNext);
      audioManager.setRepeat(settings.repeatSloka);
      audioManager.playChant(album, 0);
      if (item.kind === "sloka") {
        setSelectedChant(null);
        const sloka = slokas.find((row) => row.id === item.itemId);
        if (sloka) {
          setSelectedSloka(sloka);
          setPlayerTab("lyrics");
          navigate("player");
        }
      } else {
        const chant = [...listedChants, ...homeChants].find((row) => row.id === item.itemId);
        if (chant) {
          setSelectedChant(chant);
          setPlayerTab("lyrics");
          navigate("chant-detail");
          void chantDetails(chant.id).then((detail) => {
            setSelectedChant(detail.chant);
            setChantMedia(detail.media);
            setChantTranslations(detail.translations);
          }).catch((error) => setContentError(error instanceof Error ? error.message : "Unable to load this Chant."));
        }
      }
    }, [homeChants, listedChants, navigate, settings.autoPlayNext, settings.repeatSloka, settings.volume, slokas]);
    const updateLanguage = (language) => {
      if (!(language in CHANT_EXPERIENCE_LANGUAGES)) return;
      updateSettings({ language });
      setMeaningLanguage(language);
      onPreferredLanguageChange(language);
    };
    const currentAudioMatches = playerState.type === "chant" && !!playerState.track && (selectedChant ? playerState.album?.id === selectedChant.id : selectedSloka ? playerState.track.id === selectedSloka.id : false);
    const currentAudioIsPlaying = currentAudioMatches && playerState.isPlaying;
    const currentAudioAvailable = selectedChant ? !!chosenChantAudio : !!selectedSloka && hasSlokaAudio(slokaAudioSource(selectedSloka), selectedSloka.audio_status);
    const noteKey = selectedChant ? `chant:${selectedChant.id}` : selectedSloka?.verse_id || selectedSloka?.id || "";
    (0, import_react4.useEffect)(() => {
      setNoteDraft(notes[noteKey] || "");
      setNoteSaved(false);
    }, [noteKey, notes[noteKey]]);
    (0, import_react4.useEffect)(() => {
      document.querySelector(".chant-exp-root")?.scrollTo?.(0, 0);
    }, [screen, playerTab]);
    const sizeValue = settings.textSize === "small" ? "1.12rem" : settings.textSize === "large" ? "1.65rem" : "1.38rem";
    const style = { "--chant-reader-size": sizeValue };
    const homeHeroArt = homeChants.find((chant) => chant.featured && imageIsAvailable(chant.cover_image_url)) ?? homeChants.find((chant) => imageIsAvailable(chant.cover_image_url));
    const savedItemRow = (item, index, favourite = false) => {
      const progress = item.durationSec > 0 ? Math.min(100, Math.round(item.currentSec / item.durationSec * 100)) : 0;
      return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("article", { className: "chant-exp-saved-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Artwork, { url: item.artwork, title: item.title }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-saved-copy", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: item.title }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: item.subtitle }),
          !favourite && item.durationSec > 0 && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { children: [
            fmtSec(item.currentSec),
            " / ",
            fmtSec(item.durationSec)
          ] }),
          !favourite && item.durationSec > 0 && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-progress", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("i", { style: { width: `${progress}%` } }) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
          "button",
          {
            type: "button",
            className: "chant-exp-icon-button",
            onClick: () => playSavedItem(item),
            "aria-label": `Play ${item.title}`,
            disabled: !item.audioUrl,
            children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Play, { size: 18, fill: "currentColor" })
          }
        ),
        favourite && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
          "button",
          {
            type: "button",
            className: "chant-exp-icon-button",
            onClick: () => toggleFavourite(item),
            "aria-label": `Remove ${item.title} from favourites`,
            children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Heart, { size: 18, fill: "currentColor" })
          }
        )
      ] }, `${item.key}:${index}`);
    };
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "chant-exp-root", "data-theme": settings.theme, "data-screen": screen, "data-player-tab": playerTab, "data-highlight": settings.highlightWhilePlaying && currentAudioIsPlaying, style, role: "dialog", "aria-modal": "true", "aria-label": "Chanting", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-shell", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
        Header,
        {
          title: screen === "home" ? "Chanting" : screen === "scriptures" ? "Slokas \xB7 Scriptures" : screen === "chapters" ? selectedScripture?.name || "Scripture" : screen === "slokas" ? `Chapter ${selectedChapter?.chapter_number ?? ""}` : screen === "player" || screen === "chant-detail" ? selectedChant?.title || `Chapter ${selectedChapter?.chapter_number ?? ""} ? Sloka ${selectedSloka?.verse_number ?? ""}` : screen === "chant-list" ? chantListType === "stotram" ? "Stotras" : chantListType === "mantra" ? "Mantras" : "Chanting" : screen === "audio-settings" ? "Audio & Language" : screen === "my-chanting" ? "My Chanting" : "Chanting Settings",
          isHome: screen === "home",
          onBack: closeOrBack,
          onClose: closeOrBack
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("main", { className: "chant-exp-content", children: [
        (homeError || contentError || storageError) && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { role: "alert", className: "chant-exp-alert", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: contentError || homeError || storageError }),
          (contentError || homeError) && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", onClick: () => {
            if (screen === "scriptures" || screen === "home") setHomeRetry((value) => value + 1);
            else if (screen === "chapters" && selectedScripture) void openScripture(selectedScripture);
            else if (screen === "slokas" && selectedChapter) void openChapter(selectedChapter);
            else if (screen === "chant-list") setChantRetry((value) => value + 1);
            else if (screen === "chant-detail" && selectedChant) void openChant(selectedChant);
            else setHomeError("");
            setContentError("");
          }, children: "Retry" }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", "aria-label": "Dismiss message", onClick: () => {
            setHomeError("");
            setContentError("");
            setStorageError(null);
          }, children: "\xD7" })
        ] }),
        screen === "home" && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-hero chant-exp-hero--ch", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "chant-exp-hero-ch-bg", "aria-hidden": "true" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "chant-exp-hero-ch-overlay", "aria-hidden": "true" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-hero-ch-text", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Flower2, { size: 30, "aria-hidden": "true" }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h2", { children: "Chanting" }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "chant-exp-hero-ch-sub", children: "Slokas ? Stotras ? Mantras ? Scriptures" })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-hero-rule chant-exp-hero-ch-rule" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("section", { className: "chant-exp-section", "aria-label": "Chanting categories", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "chant-exp-category-grid", children: [
            { label: "Slokas", icon: import_lucide_react2.BookOpen, action: openScriptureList, detail: "Scripture verses" },
            { label: "Stotras", icon: import_lucide_react2.Sparkles, action: () => openChantList("stotram"), detail: "Devotional hymns" },
            { label: "Mantras", icon: import_lucide_react2.Languages, action: () => openChantList("mantra"), detail: "Sacred chants" },
            { label: "Scriptures", icon: import_lucide_react2.ListMusic, action: openScriptureList, detail: "Browse the library" }
          ].map((card) => {
            const Icon = card.icon;
            return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("button", { type: "button", className: "chant-exp-category-card", onClick: card.action, children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-category-icon", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Icon, { size: 21 }) }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: card.label }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("small", { children: card.detail })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.ChevronRight, { size: 17, "aria-hidden": "true" })
            ] }, card.label);
          }) }) }),
          continuation && readingProgress && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-section", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-section-heading", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-eyebrow", children: "YOUR JOURNEY" }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h2", { children: "Continue Chanting" })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "chant-exp-text-button", onClick: () => {
                setMyTab("history");
                navigate("my-chanting");
              }, children: "View All" })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("button", { type: "button", className: "chant-exp-continue", onClick: () => void continueReading(), children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Artwork, { url: continuation.scripture.cover_image_url, title: continuation.scripture.name }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "chant-exp-continue-copy", children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: continuation.scripture.name }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("small", { children: [
                  "Chapter ",
                  continuation.chapter.chapter_number,
                  " \xB7 Sloka ",
                  readingProgress.verse_number
                ] }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-progress", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("i", { style: { width: `${Math.min(100, Math.round(readingProgress.verse_number / Math.max(continuation.chapter.sloka_count || 1, 1) * 100))}%` } }) })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.ChevronRight, { size: 18, "aria-hidden": "true" })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-section", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-section-heading", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-eyebrow", children: "PICK UP WHERE YOU LEFT OFF" }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h2", { children: continuation ? "Recently played" : "Continue Chanting" })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "chant-exp-text-button", onClick: () => {
                setMyTab("history");
                navigate("my-chanting");
              }, children: "View all" })
            ] }),
            historyItems[0] ? savedItemRow(historyItems[0], 0) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "chant-exp-muted", children: "Your played Chanting will appear here on this device." })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-section", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-section-heading", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-eyebrow", children: "SELECTED FOR YOU" }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h2", { children: "Popular Chantings" })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "chant-exp-text-button", onClick: () => openChantList(""), children: "View all" })
            ] }),
            loading ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { role: "status", className: "chant-exp-muted", children: "Loading published Chanting\u2026" }) : homeChants.filter((chant) => chant.featured).length ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "chant-exp-content-list", children: homeChants.filter((chant) => chant.featured).slice(0, 4).map((chant) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("button", { type: "button", className: "chant-exp-list-card", onClick: () => void openChant(chant), children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Artwork, { url: chant.cover_image_url, title: chant.title }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: chant.title }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("small", { children: chant.short_description || "Published Chanting" })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.ChevronRight, { size: 18 })
            ] }, chant.id)) }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(EmptyState, { title: "No featured Chantings yet", detail: "Published featured content will appear here when available." })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-section chant-exp-shortcuts", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("button", { type: "button", onClick: () => {
              setMyTab("history");
              navigate("my-chanting");
            }, children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Heart, { size: 18 }),
              " My Chanting"
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("button", { type: "button", onClick: () => navigate("settings"), children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Settings, { size: 18 }),
              " Settings"
            ] })
          ] })
        ] }),
        screen === "scriptures" && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "chant-exp-filter-row", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: "chant-exp-search", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Search, { size: 17 }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("input", { type: "search", value: scriptureSearch, onChange: (event) => setScriptureSearch(event.target.value), placeholder: "Search scriptures", "aria-label": "Search scriptures" })
          ] }) }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "chant-exp-filter-pills", role: "group", "aria-label": "Scripture categories", children: ["all", ...scriptureCategories].map((category) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", "aria-pressed": scriptureCategory === category, onClick: () => setScriptureCategory(category), children: category === "all" ? "All" : category }, category)) }),
          loading && !scriptures.length ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { role: "status", className: "chant-exp-muted", children: "Loading published scriptures\u2026" }) : visibleScriptures.length ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "chant-exp-scripture-grid", children: visibleScriptures.map((scripture) => {
            const counts = scriptureCounts[scripture.id];
            return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("button", { type: "button", className: "chant-exp-scripture-card", onClick: () => void openScripture(scripture), children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Artwork, { url: scripture.cover_image_url, title: scripture.name }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "chant-exp-scripture-copy", children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: scripture.name }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("small", { children: scripture.description || "Published scripture" }),
                counts && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { children: [
                  counts.chapters,
                  " chapters \xB7 ",
                  counts.slokas === null ? "Sloka count unavailable" : `${counts.slokas} Slokas`
                ] })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.ChevronRight, { size: 18, "aria-hidden": "true" })
            ] }, scripture.id);
          }) }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(EmptyState, { title: "No scriptures found", detail: scriptureSearch || scriptureCategory !== "all" ? "Try another search or category." : "Published scriptures will appear here when available." })
        ] }),
        screen === "chapters" && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
          selectedScripture && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-scripture-banner", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Artwork, { url: selectedScripture.cover_image_url, title: selectedScripture.name }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: selectedScripture.name }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("small", { children: selectedScripture.description || "Scripture" })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-tabs", role: "tablist", "aria-label": "Scripture details", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("button", { type: "button", role: "tab", "aria-selected": scriptureDetailsTab === "chapters", className: scriptureDetailsTab === "chapters" ? "is-selected" : "", onClick: () => setScriptureDetailsTab("chapters"), children: [
              "Chapters",
              !contentLoading && ` (${chapters.length})`
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", role: "tab", "aria-selected": scriptureDetailsTab === "about", className: scriptureDetailsTab === "about" ? "is-selected" : "", onClick: () => setScriptureDetailsTab("about"), children: "About" })
          ] }),
          scriptureDetailsTab === "about" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-reading-card", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-eyebrow", children: "ABOUT THIS SCRIPTURE" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: selectedScripture?.description || "No description is available for this scripture." })
          ] }) : contentLoading ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { role: "status", className: "chant-exp-muted", children: "Loading published chapters\u2026" }) : chapters.length ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "chant-exp-content-list", children: chapters.map((chapter) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("button", { type: "button", className: "chant-exp-chapter-row", onClick: () => void openChapter(chapter), children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-number", children: chapter.chapter_number }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: chapter.title }),
              chapter.subtitle && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("small", { children: chapter.subtitle }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("small", { children: chapter.sloka_count === null || chapter.sloka_count === void 0 ? "Sloka count unavailable" : `${chapter.sloka_count} Slokas` })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.ChevronRight, { size: 18 })
          ] }, chapter.id)) }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(EmptyState, { title: "No published chapters", detail: "Published chapters will appear here when available." })
        ] }),
        screen === "slokas" && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-chapter-summary", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "chant-exp-eyebrow", children: [
              selectedScripture?.name || "SCRIPTURE",
              " \xB7 CHAPTER ",
              selectedChapter?.chapter_number
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h2", { children: selectedChapter?.title || "Slokas" }),
            selectedChapter?.description && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: selectedChapter.description }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { children: [
              slokas.length,
              " published Slokas"
            ] })
          ] }),
          contentLoading ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { role: "status", className: "chant-exp-muted", children: "Loading published Slokas\u2026" }) : slokas.length ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "chant-exp-content-list", children: slokas.map((sloka) => {
            const verse = getVerseRecord(sloka);
            const availableAudio = hasSlokaAudio(slokaAudioSource(sloka), sloka.audio_status);
            const isPlaying = playerState.type === "chant" && playerState.track?.id === sloka.id && currentAudioIsPlaying;
            return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("article", { className: "chant-exp-sloka-row", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("button", { type: "button", className: "chant-exp-sloka-copy", onClick: () => openSloka(sloka), children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-number", children: sloka.verse_number }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { children: [
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("strong", { children: [
                    "Sloka ",
                    sloka.verse_number
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("small", { className: "chant-exp-sanskrit-preview", children: verse?.sanskrit || "Sanskrit text is unavailable." }),
                  availableAudio && sloka.audio_duration_seconds && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("small", { children: fmtSec(sloka.audio_duration_seconds) })
                ] })
              ] }),
              availableAudio && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                "button",
                {
                  type: "button",
                  className: "chant-exp-icon-button",
                  "aria-label": `${isPlaying ? "Pause" : "Play"} Sloka ${sloka.verse_number}`,
                  onClick: () => {
                    setSelectedChant(null);
                    setSelectedSloka(sloka);
                    setPlayerTab("lyrics");
                    navigate("player");
                    playSloka(sloka);
                  },
                  children: isPlaying ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Pause, { size: 18 }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Play, { size: 18, fill: "currentColor" })
                }
              )
            ] }, sloka.id);
          }) }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(EmptyState, { title: "No published Slokas", detail: "Slokas for this chapter will appear here when available." }),
          verseLoading && slokas.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { role: "status", className: "chant-exp-muted", children: "Loading Sanskrit previews\u2026" })
        ] }),
        (screen === "player" || screen === "chant-detail") && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-player-art", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
              Artwork,
              {
                url: selectedChant?.cover_image_url || selectedScripture?.cover_image_url,
                title: selectedChant?.title || selectedScripture?.name || "Chanting"
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-eyebrow", children: selectedChant ? chantCategoryName || "CHANTING" : selectedScripture?.name || "SCRIPTURE" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h2", { children: selectedChant?.title || selectedChapter?.title || "Sloka" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: selectedChant?.short_description || (selectedChapter && selectedSloka ? `Chapter ${selectedChapter.chapter_number} \xB7 Sloka ${selectedSloka.verse_number}` : selectedScripture?.name || "") }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
              "button",
              {
                type: "button",
                className: "chant-exp-icon-button chant-exp-favourite",
                "aria-label": selectedChant ? isChantFavourite ? "Remove from favourites" : "Add to favourites" : isSlokaFavourite ? "Remove from favourites" : "Add to favourites",
                "aria-pressed": selectedChant ? isChantFavourite : isSlokaFavourite,
                onClick: () => {
                  if (selectedChant) toggleFavourite(makeChantSavedItem(selectedChant, chosenChantAudio?.public_url || ""));
                  else if (selectedSloka) {
                    const reference = getSlokaAudioReference(slokaAudioSource(selectedSloka));
                    let audioUrl = "";
                    if (reference) {
                      try {
                        audioUrl = resolveSlokaAudioUrl(reference);
                      } catch {
                        audioUrl = "";
                      }
                    }
                    toggleFavourite(makeSlokaSavedItem(selectedSloka, audioUrl));
                  }
                },
                children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Heart, { size: 20, fill: (selectedChant ? isChantFavourite : isSlokaFavourite) ? "currentColor" : "none" })
              }
            )
          ] }),
          playerTab === "lyrics" && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-reading-card", "aria-label": "Lyrics", children: [
            selectedChant ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "chant-exp-lyrics", lang: "sa", children: selectedChant.original_text || "Original text is not available." }),
              settings.showTransliteration && selectedChant.transliteration && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "chant-exp-transliteration", children: selectedChant.transliteration }),
              settings.showTranslation && selectedTranslation?.meaning && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "chant-exp-meaning", children: selectedTranslation.meaning })
            ] }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
              settings.script === "transliteration" && currentVerse?.transliteration ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "chant-exp-lyrics chant-exp-transliteration", children: currentVerse.transliteration }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "chant-exp-lyrics", lang: "sa", children: currentVerse?.sanskrit || "Sanskrit text is not available." }),
              settings.showTransliteration && settings.script !== "transliteration" && currentVerse?.transliteration && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "chant-exp-transliteration", children: currentVerse.transliteration }),
              settings.showTranslation && currentVerse?.translation && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "chant-exp-meaning", children: currentVerse.translation }),
              selectedSloka && hasSlokaAudio(slokaAudioSource(selectedSloka), selectedSloka.audio_status) && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("button", { type: "button", className: "chant-exp-inline-play", onClick: () => playSloka(selectedSloka), children: [
                playerState.track?.id === selectedSloka.id && currentAudioIsPlaying ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Pause, { size: 17 }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Play, { size: 17, fill: "currentColor" }),
                playerState.track?.id === selectedSloka.id && currentAudioIsPlaying ? "Pause original audio" : "Play original audio"
              ] })
            ] }),
            rawVerseError && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { role: "status", className: "chant-exp-muted", children: rawVerseError }),
            selectedSloka && !rawVerse && !rawVerseError && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { role: "status", className: "chant-exp-muted", children: "Loading Sloka text\u2026" })
          ] }),
          playerTab === "meaning" && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-reading-card", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: "chant-exp-language-select", children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Languages, { size: 17 }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: "Meaning language" }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("select", { value: meaningLanguage, onChange: (event) => updateLanguage(event.target.value), children: Object.entries(CHANT_EXPERIENCE_LANGUAGES).map(([code, label]) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("option", { value: code, children: label }, code)) })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("h3", { children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.BookOpen, { size: 19 }),
                " Meaning"
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: selectedChant ? selectedTranslation?.meaning || "Meaning is not available in this language." : currentVerse?.meaning || currentVerse?.translation || "Meaning is not available in this language." })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-reading-card", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("h3", { children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.BookOpen, { size: 19 }),
                " Explanation"
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: selectedChant ? selectedTranslation?.explanation || "Explanation is not available in this language." : currentVerse?.explanation || "Explanation is not available in this language." }),
              selectedChant && selectedTranslation?.life_context && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-eyebrow", children: "LIFE CONTEXT" }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: selectedTranslation.life_context })
              ] }),
              !selectedChant && selectedSloka && currentVerse?.translation && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(TranslationAudioControl, { slokaId: selectedSloka.id, language: meaningLanguage, translation: currentVerse.translation })
            ] })
          ] }),
          playerTab === "reference" && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-reading-card", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("h3", { children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.ScrollText, { size: 19 }),
                " Reference"
              ] }),
              selectedChant ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: selectedChant.source_title || "No source title is available." }),
                selectedChant.source_reference && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: selectedChant.source_reference })
              ] }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: selectedScripture?.name || "Scripture information unavailable" }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: selectedChapter ? `Chapter ${selectedChapter.chapter_number} \xB7 ${selectedChapter.title}` : "Chapter information unavailable" }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: selectedSloka ? `Sloka ${selectedSloka.verse_number} \xB7 ${selectedSloka.verse_id}` : "Sloka information unavailable" }),
                selectedChapter && selectedSloka && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-related", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-eyebrow", children: "RELATED SLOKAS IN THIS CHAPTER" }),
                  slokas.filter((item) => Math.abs(item.verse_number - selectedSloka.verse_number) === 1).map((item) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("button", { type: "button", onClick: () => openSloka(item), children: [
                    "Sloka ",
                    item.verse_number,
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.ChevronRight, { size: 16 })
                  ] }, item.id)),
                  !slokas.some((item) => Math.abs(item.verse_number - selectedSloka.verse_number) === 1) && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "chant-exp-muted", children: "No adjacent published Slokas are available." })
                ] })
              ] })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-reading-card", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("h3", { children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Sparkles, { size: 19 }),
                " Key Learnings"
              ] }),
              selectedSloka && keyLearnings(rawVerse, settings.language).length ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("ul", { children: keyLearnings(rawVerse, settings.language).map((learning, index) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("li", { children: learning }, `${index}:${learning}`)) }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "chant-exp-muted", children: "No key learnings are included in this content." })
            ] })
          ] }),
          playerTab === "notes" && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-reading-card", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("h3", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.NotebookPen, { size: 19 }),
              " My Notes"
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { htmlFor: "chant-note", children: [
              "Your reflection on this ",
              selectedChant ? "chant" : "Sloka"
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("textarea", { id: "chant-note", value: noteDraft, maxLength: 5e3, onChange: (event) => {
              setNoteDraft(event.target.value);
              setNoteSaved(false);
            }, placeholder: "Write a reflection?" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "chant-exp-save-note", disabled: !onSaveNote || !noteKey, onClick: () => {
              onSaveNote?.(noteKey, noteDraft.trim());
              setNoteSaved(true);
            }, children: "Save Note" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { role: "status", children: noteSaved ? "Note saved on this device." : "Notes are saved with your existing profile on this device." })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-player-controls", "aria-label": "Audio player", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-player-track", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: playerState.track?.id === selectedSloka?.id || playerState.track?.id?.startsWith(`chant:${selectedChant?.id}:`) ? playerState.track.title : selectedChant ? chosenChantAudio?.title || "Audio unavailable" : "Original Sloka audio" }),
              playerState.type === "chant" && playerState.error && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("small", { role: "alert", children: playerState.error })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
              "input",
              {
                "aria-label": "Audio progress",
                type: "range",
                min: "0",
                max: currentAudioMatches ? playerState.durationSec || 0 : 0,
                value: currentAudioMatches ? Math.min(playerState.currentSec, playerState.durationSec || 0) : 0,
                disabled: !currentAudioMatches || !playerState.durationSec,
                onChange: (event) => audioManager.seek(Number(event.target.value))
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-time", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: fmtSec(currentAudioMatches ? playerState.currentSec : 0) }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: fmtSec(currentAudioMatches ? playerState.durationSec : selectedSloka?.audio_duration_seconds || 0) })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-controls", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", "aria-label": "Shuffle", disabled: !currentAudioMatches, "aria-pressed": playerState.isShuffle, onClick: audioManager.toggleShuffle, children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Shuffle, { size: 18 }) }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", "aria-label": "Previous Sloka", disabled: !currentAudioMatches, onClick: audioManager.prev, children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.SkipBack, { size: 20 }) }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                "button",
                {
                  type: "button",
                  className: "chant-exp-play-button",
                  "aria-label": currentAudioIsPlaying ? "Pause" : "Play",
                  disabled: !currentAudioAvailable,
                  onClick: () => {
                    if (currentAudioMatches) audioManager.togglePlay();
                    else if (selectedChant) playChantAudio(selectedChant);
                    else if (selectedSloka) playSloka(selectedSloka);
                  },
                  children: currentAudioIsPlaying ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Pause, { size: 23, fill: "currentColor" }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Play, { size: 23, fill: "currentColor" })
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", "aria-label": "Next Sloka", disabled: !currentAudioMatches, onClick: audioManager.next, children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.SkipForward, { size: 20 }) }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", "aria-label": "Repeat Sloka", disabled: !currentAudioMatches, "aria-pressed": playerState.isRepeat, onClick: () => {
                const repeatSloka = !playerState.isRepeat;
                audioManager.setRepeat(repeatSloka);
                updateSettings({ repeatSloka });
              }, children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Repeat2, { size: 18 }) })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-player-actions", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("button", { type: "button", onClick: () => navigate("audio-settings"), children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.SlidersHorizontal, { size: 16 }),
                " Audio & Language"
              ] }),
              selectedChant && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Languages, { size: 15 }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("select", { "aria-label": "Audio language", value: audioLanguage, onChange: (event) => {
                  setAudioLanguage(event.target.value);
                  const media = audioTracks.find((item) => (item.language_code || "original") === event.target.value);
                  if (media) playChantAudio(selectedChant, media);
                }, children: availableChantLanguages.map((language) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("option", { value: language, children: language === "original" ? "Original" : CHANT_EXPERIENCE_LANGUAGES[language] || language.toUpperCase() }, language)) })
              ] })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("nav", { className: "chant-exp-tabs chant-exp-player-tabs", role: "tablist", "aria-label": "Player content", children: [{ id: "lyrics", label: "Lyrics", Icon: import_lucide_react2.BookOpen }, { id: "meaning", label: "Meaning", Icon: import_lucide_react2.Flower2 }, { id: "reference", label: "Reference", Icon: import_lucide_react2.ScrollText }, { id: "notes", label: "Notes", Icon: import_lucide_react2.NotebookPen }].map(({ id, label, Icon }) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("button", { type: "button", role: "tab", "aria-selected": playerTab === id, className: playerTab === id ? "is-selected" : "", onClick: () => setPlayerTab(id), children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Icon, { size: 18 }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: label })
          ] }, id)) })
        ] }),
        screen === "chant-list" && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-filter-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: "chant-exp-search", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Search, { size: 17 }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("input", { type: "search", value: chantSearch, onChange: (event) => {
                setChantSearch(event.target.value);
                setChantPage(0);
              }, placeholder: `Search ${chantListType === "stotram" ? "Stotras" : chantListType === "mantra" ? "Mantras" : "Chanting"}`, "aria-label": "Search Chanting" })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("label", { className: "sr-only", htmlFor: "chant-category", children: "Filter by category" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("select", { id: "chant-category", value: chantCategory, onChange: (event) => {
              setChantCategory(event.target.value);
              setChantPage(0);
            }, children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("option", { value: "", children: "All categories" }),
              categories.map((category) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("option", { value: category.id, children: category.name }, category.id))
            ] })
          ] }),
          contentLoading ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { role: "status", className: "chant-exp-muted", children: "Loading published content\u2026" }) : listedChants.length ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "chant-exp-content-list", children: listedChants.map((chant) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("button", { type: "button", className: "chant-exp-list-card", onClick: () => void openChant(chant), children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Artwork, { url: chant.cover_image_url, title: chant.title }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: chant.title }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("small", { children: categories.find((category) => category.id === chant.category_id)?.name || chant.short_description || "Published Chanting" })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.ChevronRight, { size: 18 })
          ] }, chant.id)) }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(EmptyState, { title: `No published ${chantListType === "stotram" ? "Stotras" : chantListType === "mantra" ? "Mantras" : "Chanting"} found`, detail: "Try another search or check back when more content is published." }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-pagination", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", disabled: chantPage === 0 || contentLoading, onClick: () => setChantPage((page) => Math.max(0, page - 1)), children: "Previous" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { children: [
              "Page ",
              chantPage + 1
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", disabled: listedChants.length < 24 || contentLoading, onClick: () => setChantPage((page) => page + 1), children: "Next" })
          ] })
        ] }),
        screen === "audio-settings" && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-settings-card", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-eyebrow", children: "AVAILABLE AUDIO" }),
            selectedChant ? availableChantLanguages.length ? availableChantLanguages.map((language) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
              "button",
              {
                type: "button",
                className: "chant-exp-language-row",
                "aria-pressed": audioLanguage === language,
                onClick: () => {
                  setAudioLanguage(language);
                  const media = audioTracks.find((item) => (item.language_code || "original") === language);
                  if (media) playChantAudio(selectedChant, media);
                },
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { children: [
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: language === "original" ? "Original" : CHANT_EXPERIENCE_LANGUAGES[language] || language.toUpperCase() }),
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("small", { children: audioTracks.find((item) => (item.language_code || "original") === language)?.title || "Published audio" })
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "chant-exp-availability", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Check, { size: 15 }),
                    " Available"
                  ] })
                ]
              },
              language
            )) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "chant-exp-muted", children: "No published audio is available for this Chant." }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
                "button",
                {
                  type: "button",
                  className: "chant-exp-language-row",
                  disabled: !selectedSloka || !hasSlokaAudio(slokaAudioSource(selectedSloka), selectedSloka.audio_status),
                  onClick: () => selectedSloka && playSloka(selectedSloka),
                  children: [
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { children: [
                      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: "Original Sanskrit" }),
                      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("small", { children: "Recorded Sloka audio" })
                    ] }),
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-availability", children: selectedSloka && hasSlokaAudio(slokaAudioSource(selectedSloka), selectedSloka.audio_status) ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
                      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Check, { size: 15 }),
                      " Available"
                    ] }) : "Unavailable" })
                  ]
                }
              ),
              Object.entries(CHANT_EXPERIENCE_LANGUAGES).map(([language, label]) => {
                const rawTranslation = languageData(rawVerse, language).translation;
                const text = typeof rawTranslation === "string" ? rawTranslation : "";
                const translationExists = availableSlokaLanguages.includes(language) && !!text;
                return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-language-row", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { children: [
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: label }),
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("small", { children: translationExists ? "Generated translation audio requires sign-in." : "Translation audio unavailable for this Sloka." })
                  ] }),
                  translationExists && selectedSloka ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(TranslationAudioControl, { slokaId: selectedSloka.id, language, translation: text }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-unavailable", children: "Unavailable" })
                ] }, language);
              })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-settings-card", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-eyebrow", children: "PLAYBACK OPTIONS" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
              ToggleRow,
              {
                label: "Auto Play Next",
                detail: "Continue to the next published audio item.",
                checked: settings.autoPlayNext,
                onChange: () => updateSettings({ autoPlayNext: !settings.autoPlayNext })
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
              ToggleRow,
              {
                label: "Repeat Sloka",
                detail: "Repeat the current audio item.",
                checked: settings.repeatSloka,
                onChange: () => updateSettings({ repeatSloka: !settings.repeatSloka })
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
              ToggleRow,
              {
                label: "Highlight While Playing",
                detail: "Highlight the current verse while its recording plays.",
                checked: settings.highlightWhilePlaying,
                onChange: () => updateSettings({ highlightWhilePlaying: !settings.highlightWhilePlaying })
              }
            )
          ] })
        ] }),
        screen === "my-chanting" && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "chant-exp-tabs", role: "tablist", "aria-label": "My Chanting", children: ["history", "favourites", "downloads"].map((tab) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            "button",
            {
              type: "button",
              role: "tab",
              "aria-selected": myTab === tab,
              className: myTab === tab ? "is-selected" : "",
              onClick: () => setMyTab(tab),
              children: tab === "history" ? "History" : tab === "favourites" ? "Favourites" : "Downloads"
            },
            tab
          )) }),
          myTab === "history" ? historyItems.length ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "chant-exp-content-list", children: historyItems.map((item, index) => savedItemRow(item, index)) }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(EmptyState, { title: "No listening history yet", detail: "Chanting played on this device will appear here." }) : myTab === "favourites" ? favouriteItems.length || bookmarks.length ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-content-list", children: [
            favouriteItems.map((item, index) => savedItemRow(item, index, true)),
            bookmarks.filter((id) => !favouriteItems.some((item) => item.kind === "sloka" && item.key === `sloka:${id}`)).map((id) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("article", { className: "chant-exp-saved-row", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "chant-exp-number", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_lucide_react2.Heart, { size: 17 }) }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-saved-copy", children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: "Saved scripture Sloka" }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: id })
              ] })
            ] }, `bookmark:${id}`))
          ] }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(EmptyState, { title: "No favourites yet", detail: "Save a Sloka or Chant with the heart button to find it here." }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(EmptyState, { title: "Downloads are unavailable", detail: "Offline downloads are not supported by the current media service. Audio will play when available online." })
        ] }),
        screen === "settings" && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-settings-card", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-eyebrow", children: "DISPLAY" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-setting-control", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: "Text size" }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "chant-exp-choice-row", children: ["small", "medium", "large"].map((size) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: settings.textSize === size ? "is-selected" : "", onClick: () => updateSettings({ textSize: size }), "aria-label": `Text size ${size}`, children: size === "small" ? "A?" : size === "large" ? "A+" : "A" }, size)) })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-setting-control", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: "Script selection" }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-choice-row", children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: settings.script === "devanagari" ? "is-selected" : "", onClick: () => updateSettings({ script: "devanagari" }), children: "Devanagari" }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: settings.script === "transliteration" ? "is-selected" : "", onClick: () => updateSettings({ script: "transliteration" }), children: "Roman" })
              ] })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-setting-control", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: "Theme" }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-choice-row", children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: settings.theme === "temple-gold" ? "is-selected" : "", onClick: () => updateSettings({ theme: "temple-gold" }), children: "Temple Gold" }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: settings.theme === "midnight" ? "is-selected" : "", onClick: () => updateSettings({ theme: "midnight" }), children: "Midnight" })
              ] })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-settings-card", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h3", { children: "Audio" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { className: "chant-exp-volume", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: "Chanting volume" }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("input", { type: "range", min: "0", max: "1", step: "0.05", value: settings.volume, onChange: (event) => updateSettings({ volume: Number(event.target.value) }) })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "chant-exp-settings-card", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "chant-exp-eyebrow", children: "AUDIO & CONTENT" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ToggleRow, { label: "Show Translation", checked: settings.showTranslation, onChange: () => updateSettings({ showTranslation: !settings.showTranslation }) }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ToggleRow, { label: "Show Transliteration", checked: settings.showTransliteration, onChange: () => updateSettings({ showTransliteration: !settings.showTransliteration }) }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ToggleRow, { label: "Show Meaning", checked: settings.showMeaning, onChange: () => updateSettings({ showMeaning: !settings.showMeaning }) }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ToggleRow, { label: "Auto Play Next", checked: settings.autoPlayNext, onChange: () => updateSettings({ autoPlayNext: !settings.autoPlayNext }) }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ToggleRow, { label: "Repeat Sloka", checked: settings.repeatSloka, onChange: () => updateSettings({ repeatSloka: !settings.repeatSloka }) }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "chant-exp-setting-control", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: "Meaning language" }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("select", { value: settings.language, onChange: (event) => updateLanguage(event.target.value), children: Object.entries(CHANT_EXPERIENCE_LANGUAGES).map(([language, label]) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("option", { value: language, children: label }, language)) })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "chant-exp-muted", children: "Preferences are saved on this device for your signed-in account." })
          ] })
        ] }),
        contentLoading && (screen === "chant-detail" || screen === "player") && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { role: "status", className: "chant-exp-muted", children: "Loading content\u2026" })
      ] })
    ] }) });
  }
})();
