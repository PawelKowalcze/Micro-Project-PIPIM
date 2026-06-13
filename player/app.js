const video = document.getElementById("video");
const sourceForm = document.getElementById("source-form");
const sourceSelect = document.getElementById("source-select");
const customUrl = document.getElementById("custom-url");
const statusText = document.getElementById("status");
const statusContainer = document.getElementById("status-container");
const qualityControls = document.getElementById("quality-controls");
const requestLog = document.getElementById("request-log");
const savedPlaylistsContainer = document.getElementById("saved-playlists");

// Elementy DRM / Zabezpieczeń Mockup
const premiumAuthCheckbox = document.getElementById("premium-auth");
const geoipSimulateSelect = document.getElementById("geoip-simulate");

const metrics = {
  bitrate: document.getElementById("metric-bitrate"),
  resolution: document.getElementById("metric-resolution"),
  videoCodec: document.getElementById("metric-video-codec"),
  audioCodec: document.getElementById("metric-audio-codec"),
  buffer: document.getElementById("metric-buffer"),
  droppedFrames: document.getElementById("metric-dropped-frames")
};

let hls = null;
let activeUrl = sourceSelect.value;
let statsInterval = null;
const maxRequestRows = 50;

function setStatus(message, isError = false) {
  statusText.textContent = message;
  if (isError) {
    statusContainer.classList.add("error-state");
  } else {
    statusContainer.classList.remove("error-state");
  }
}

function resetMetrics() {
  metrics.bitrate.textContent = "-";
  metrics.resolution.textContent = "-";
  metrics.videoCodec.textContent = "-";
  metrics.audioCodec.textContent = "-";
  metrics.buffer.textContent = "0.00 s";
  metrics.droppedFrames.textContent = "0";
}

function logRequest(url) {
  if (!url) return;
  
  // Parsowanie w celu przejrzystości wyświetlania tylko nazwy pliku lub pełnego URL
  const displayUrl = url.length > 60 ? '...' + url.substring(url.length - 55) : url;

  const row = document.createElement("li");
  row.textContent = `[GET] ${displayUrl}`;
  row.title = url; // Pełny URL widoczny po najechaniu myszką
  requestLog.prepend(row);

  while (requestLog.children.length > maxRequestRows) {
    requestLog.lastElementChild.remove();
  }
}

function formatBitrate(bitsPerSecond) {
  if (!bitsPerSecond) return "-";
  if (bitsPerSecond >= 1000000) {
    return `${(bitsPerSecond / 1000000).toFixed(2)} Mbps`;
  }
  return `${Math.round(bitsPerSecond / 1000)} kbps`;
}

function levelLabel(level, index) {
  const res = level.width && level.height ? `${level.height}p` : `Layer ${index}`;
  return `${res} (${formatBitrate(level.bitrate)})`;
}

function updateMetrics(levelIndex) {
  if (!hls || !hls.levels || levelIndex < 0) {
    metrics.resolution.textContent = video.videoWidth && video.videoHeight
      ? `${video.videoWidth} x ${video.videoHeight} (Native)`
      : "-";
    return;
  }

  const level = hls.levels[levelIndex];
  if (!level) return;

  metrics.bitrate.textContent = formatBitrate(level.bitrate);
  metrics.resolution.textContent = level.width && level.height ? `${level.width} x ${level.height}` : "-";
  metrics.videoCodec.textContent = level.videoCodec || "H.264 / AVC";
  metrics.audioCodec.textContent = level.audioCodec || "AAC (Stereo)";
}

// Funkcja zbierająca statystyki wideo i bufora w czasie rzeczywistym
function startStatsMonitoring() {
  stopStatsMonitoring();
  statsInterval = setInterval(() => {
    // 1. Monitorowanie głębokości bufora
    if (video.buffered && video.buffered.length > 0) {
      const currentTime = video.currentTime;
      let bufferLen = 0;
      for (let i = 0; i < video.buffered.length; i++) {
        if (currentTime >= video.buffered.start(i) && currentTime <= video.buffered.end(i)) {
          bufferLen = video.buffered.end(i) - currentTime;
          break;
        }
      }
      metrics.buffer.textContent = `${bufferLen.toFixed(2)} s`;
    } else {
      metrics.buffer.textContent = "0.00 s";
    }

    // 2. Monitorowanie gubionych klatek dekodera (Dropped Frames)
    if (video.getVideoPlaybackQuality) {
      const quality = video.getVideoPlaybackQuality();
      metrics.droppedFrames.textContent = quality.droppedVideoFrames;
    }
  }, 500);
}

function stopStatsMonitoring() {
  if (statsInterval) {
    clearInterval(statsInterval);
    statsInterval = null;
  }
}

function renderQualityControls() {
  qualityControls.replaceChildren();

  const autoButton = document.createElement("button");
  autoButton.type = "button";
  autoButton.textContent = "Auto Mode (ABR)";
  autoButton.classList.toggle("active", !hls || hls.loadLevel === -1);
  autoButton.addEventListener("click", () => {
    if (!hls) return;
    hls.loadLevel = -1; // Włączenie trybu automatycznego dopasowania pasma
    setStatus("ABR Mode activated (Auto selection)");
    renderQualityControls();
  });
  qualityControls.append(autoButton);

  if (!hls || !hls.levels || hls.levels.length === 0) return;

  hls.levels.forEach((level, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = levelLabel(level, index);
    button.classList.toggle("active", hls.loadLevel === index);
    button.addEventListener("click", () => {
      hls.loadLevel = index; // Wymuszenie sztywnej warstwy bitowej
      setStatus(`Manual override: ${levelLabel(level, index)}`);
      updateMetrics(index);
      renderQualityControls();
    });
    qualityControls.append(button);
  });
}

// Zarządzanie trwałą biblioteką linków użytkownika (LocalStorage)
function saveUrlToLocalStorage(url) {
  if (!url || url.includes("streams/sample")) return; // Nie zapisujemy lokalnych wzorców
  let saved = JSON.parse(localStorage.getItem("amipac_playlists")) || [];
  if (!saved.includes(url)) {
    saved.push(url);
    localStorage.setItem("amipac_playlists", JSON.stringify(saved));
    renderSavedPlaylists();
  }
}

function renderSavedPlaylists() {
  savedPlaylistsContainer.replaceChildren();
  const saved = JSON.parse(localStorage.getItem("amipac_playlists")) || [];
  
  if (saved.length === 0) {
    const span = document.createElement("span");
    span.className = "muted-text";
    span.textContent = "No custom streams saved yet.";
    savedPlaylistsContainer.append(span);
    return;
  }

  saved.forEach(url => {
    const chip = document.createElement("div");
    chip.className = "playlist-chip";
    chip.textContent = url;
    chip.title = "Click to load this stream";
    chip.addEventListener("click", () => {
      customUrl.value = url;
      loadSource(url);
    });
    savedPlaylistsContainer.append(chip);
  });
}

function attachHlsEvents(instance) {
  instance.on(Hls.Events.MANIFEST_LOADING, (_event, data) => {
    logRequest(data.url);
    setStatus("Fetching master playlist...");
  });

  instance.on(Hls.Events.LEVEL_LOADING, (_event, data) => {
    logRequest(data.url);
  });

  instance.on(Hls.Events.FRAG_LOADING, (_event, data) => {
    logRequest(data.frag && data.frag.url);
  });

  instance.on(Hls.Events.MANIFEST_PARSED, () => {
    setStatus("Manifest parsed successfully. Starting stream...");
    renderQualityControls();
    updateMetrics(instance.currentLevel);
    saveUrlToLocalStorage(activeUrl);
    
    video.play().catch(() => {
      setStatus("Stream prepared. Click play on the canvas to begin.");
    });
  });

  instance.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
    updateMetrics(data.level);
    renderQualityControls();
  });

  // Inteligentna, czytelna obsługa błędów (CORS, 404, Fatal Network)
  instance.on(Hls.Events.ERROR, (_event, data) => {
    let friendlyMessage = `HLS Stream Error: ${data.details}`;
    
    if (data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR) {
      friendlyMessage = "Failed to load playlist. Check file path (404) or missing CORS cross-origin headers on the target server.";
    } else if (data.details === Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT) {
      friendlyMessage = "Network timeout. Manifest server took too long to respond.";
    } else if (data.details === Hls.ErrorDetails.FRAG_LOAD_ERROR) {
      friendlyMessage = "Warning: Media segment (.ts) failed to load. The player is attempting a stream retry...";
    }

    if (data.fatal) {
      friendlyMessage = `CRITICAL FAILURE: ${friendlyMessage}. Attempting automated recovery...`;
      setStatus(friendlyMessage, true);
      switch (data.type) {
        case Hls.ErrorTypes.NETWORK_ERROR:
          instance.startLoad();
          break;
        case Hls.ErrorTypes.MEDIA_ERROR:
          instance.recoverMediaError();
          break;
        default:
          destroyHls();
          break;
      }
    } else {
      setStatus(friendlyMessage, true);
    }
  });
}

function destroyHls() {
  stopStatsMonitoring();
  if (hls) {
    hls.destroy();
    hls = null;
  }
}

function loadSource(url) {
  // --- MAKIETA KONTROLI DOSTĘPU PREMIUM I GEOLOKACJI (Geo-IP) ---
  if (geoipSimulateSelect.value === "RESTRICTED") {
    destroyHls();
    resetMetrics();
    setStatus("ACCESS DENIED: Content is geofenced. Your simulated IP is restricted in this region.", true);
    return;
  }
  
  let targetUrl = url;
  if (premiumAuthCheckbox.checked) {
    // Symulacja wstrzykiwania bezpiecznego tokenu sesyjnego CDN
    targetUrl = url + "?premium-token=amipac_secure_session_token_2026";
    setStatus("Injecting secure DRM session token to network requests...");
  }

  activeUrl = url;
  destroyHls();
  resetMetrics();
  requestLog.replaceChildren();
  video.removeAttribute("src");
  video.load();

  // Wsparcie dla Media Source Extensions w nowoczesnych przeglądarkach
  if (window.Hls && Hls.isSupported()) {
    hls = new Hls({
      capLevelToPlayerSize: true, // Automatyczne blokowanie zbyt wysokiej jakości dla małych ekranów
      enableWorker: true,
      lowLatencyMode: false
    });
    attachHlsEvents(hls);
    hls.loadSource(targetUrl);
    hls.attachMedia(video);
    renderQualityControls();
    startStatsMonitoring();
    return;
  }

  // Fallback dla Safari (Natywne odtwarzanie Apple HLS)
  if (video.canPlayType("application/vnd.apple.mpegurl")) {
    video.src = targetUrl;
    logRequest(targetUrl);
    setStatus("MSE not supported. Using browser native HLS layer.");
    video.play().catch(() => {
      setStatus("Native source ready. Trigger manual canvas play.");
    });
    renderQualityControls();
    startStatsMonitoring();
    return;
  }

  setStatus("Fatal Error: Your web browser completely lacks HLS decoding support.", true);
  renderQualityControls();
}

sourceForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const url = customUrl.value.trim() || sourceSelect.value;
  loadSource(url);
});

sourceSelect.addEventListener("change", () => {
  customUrl.value = "";
  loadSource(sourceSelect.value);
});

geoipSimulateSelect.addEventListener("change", () => {
  const url = customUrl.value.trim() || sourceSelect.value;
  loadSource(url);
});

video.addEventListener("loadedmetadata", () => {
  if (!hls) {
    metrics.resolution.textContent = `${video.videoWidth} x ${video.videoHeight} (Native Container)`;
  }
});

video.addEventListener("error", () => {
  setStatus("HTML5 Video Element threw a decoder exception.", true);
});

// Inicjalizacja interfejsu
renderSavedPlaylists();
loadSource(activeUrl);