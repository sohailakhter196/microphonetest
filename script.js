// DOM Elements
const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const downloadBtn = document.getElementById("downloadBtn");
const playback = document.getElementById("playback");
const volumeBar = document.getElementById("volumeBar");
const volumeLevel = document.getElementById("volumeLevel");
const timerEl = document.getElementById("timer");
const statusEl = document.getElementById("status");
const statusIndicator = document.getElementById("statusIndicator");
// REMOVED: gainControl and gainValue
const loopbackToggle = document.getElementById("loopbackToggle");
// REMOVED: noiseToggle
const micSelect = document.getElementById("micSelect");

// Audio Variables
let mediaStream = null;
let audioContext = null;
let analyser = null;
// REMOVED: gainNode
let source = null;
let recorder = null;
let dataChunks = [];
let recordingStartTime = 0;
let recordingTimer = null;
let selectedDeviceId = null;
const volumeHistory = new Array(60).fill(0);

// Canvas Elements
const spectrumCanvas = document.getElementById("spectrum");
const spCtx = spectrumCanvas.getContext("2d");

// Initialize microphone list (without requesting permission)
async function populateMicrophoneList() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    micSelect.innerHTML = "";
    const mics = devices.filter((d) => d.kind === "audioinput");

    if (mics.length === 0) {
      micSelect.innerHTML = '<option value="">No microphones found</option>';
      return;
    }

    mics.forEach((mic, index) => {
      const option = document.createElement("option");
      option.value = mic.deviceId;
      option.textContent = mic.label || `Microphone ${index + 1}`;
      micSelect.appendChild(option);
    });

    selectedDeviceId = mics[0].deviceId;
    micSelect.value = selectedDeviceId;
  } catch (err) {
    console.error("Error enumerating devices:", err);
    micSelect.innerHTML =
      '<option value="">Microphone list unavailable</option>';
  }
}

// Set canvas dimensions
function resizeCanvases() {
  spectrumCanvas.width = spectrumCanvas.offsetWidth * window.devicePixelRatio;
  spectrumCanvas.height = spectrumCanvas.offsetHeight * window.devicePixelRatio;
  spCtx.scale(window.devicePixelRatio, window.devicePixelRatio);
}

// Toggle loopback functionality - KEPT
function toggleLoopback(enable) {
  if (!audioContext || !analyser) return;

  // Disconnect analyser from destination if connected
  try {
    analyser.disconnect(audioContext.destination);
  } catch(e) {
    // Ignore if not connected
  }

  if (enable) {
    analyser.connect(audioContext.destination);
  }
}

// Visualizer drawing - only frequency spectrum
function drawVisualizer() {
  if (!analyser) return;

  const bufferLength = analyser.frequencyBinCount;
  const spectrumData = new Uint8Array(bufferLength);

  analyser.getByteFrequencyData(spectrumData);

  // Calculate volume
  const volume = Math.max(...spectrumData) / 255;
  volumeHistory.shift();
  volumeHistory.push(volume);
  const avgVolume =
    volumeHistory.reduce((a, b) => a + b, 0) / volumeHistory.length;

  // Update volume display
  const volumePercent = Math.round(avgVolume * 100);
  volumeBar.style.width = `${volumePercent}%`;
  volumeLevel.textContent = `${volumePercent}%`;

  // Clear canvas
  spCtx.clearRect(0, 0, spectrumCanvas.width, spectrumCanvas.height);

  // Draw spectrum
  const barWidth =
    (spectrumCanvas.width / bufferLength / window.devicePixelRatio) * 2.5;
  let barX = 0;

  for (let i = 0; i < bufferLength; i++) {
    const barHeight =
      (spectrumData[i] / 255) *
      (spectrumCanvas.height / window.devicePixelRatio);

    const gradient = spCtx.createLinearGradient(
      0,
      spectrumCanvas.height / window.devicePixelRatio - barHeight,
      0,
      spectrumCanvas.height / window.devicePixelRatio
    );
    gradient.addColorStop(0, "#948979");
    gradient.addColorStop(1, "#393E46");

    spCtx.fillStyle = gradient;
    spCtx.fillRect(
      barX,
      spectrumCanvas.height / window.devicePixelRatio - barHeight,
      barWidth,
      barHeight
    );

    barX += barWidth + 1;
  }

  requestAnimationFrame(drawVisualizer);
}

// Update timer display
function updateTimer() {
  const elapsed = Math.floor((Date.now() - recordingStartTime) / 1000);
  const mins = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const secs = String(elapsed % 60).padStart(2, "0");
  timerEl.textContent = `${mins}:${secs}`;
}

// Start recording - NO noise suppression or gain control
startBtn.onclick = async () => {
  try {
    startBtn.disabled = true;
    startBtn.innerHTML =
      '<span class="spinner-border spinner-border-sm me-2" role="status"></span>Connecting...';
    statusEl.textContent = "Connecting...";
    statusIndicator.className = "status-indicator blinking";

    // REMOVED: noiseSuppression and autoGainControl
    const constraints = {
      audio: {
        deviceId: selectedDeviceId ? { exact: selectedDeviceId } : undefined,
        echoCancellation: false,
        // noiseSuppression: REMOVED
        // autoGainControl: REMOVED
      },
    };

    mediaStream = await navigator.mediaDevices
      .getUserMedia(constraints)
      .catch((err) => {
        throw err;
      });

    const devices = await navigator.mediaDevices.enumerateDevices();
    const mics = devices.filter((d) => d.kind === "audioinput");
    if (mics.length > 0) {
      micSelect.innerHTML = "";
      mics.forEach((mic, index) => {
        const option = document.createElement("option");
        option.value = mic.deviceId;
        option.textContent = mic.label || `Microphone ${index + 1}`;
        micSelect.appendChild(option);
      });
      selectedDeviceId = mediaStream.getAudioTracks()[0].getSettings().deviceId;
      micSelect.value = selectedDeviceId;
    }

    audioContext = new (window.AudioContext || window.webkitAudioContext)();

    source = audioContext.createMediaStreamSource(mediaStream);
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 2048;
    
    // REMOVED: gainNode - connect source directly to analyser
    source.connect(analyser);
    
    // Connect analyser for recording
    const dest = audioContext.createMediaStreamDestination();
    analyser.connect(dest);
    
    // Setup loopback if enabled (KEPT)
    if (loopbackToggle.checked) {
      analyser.connect(audioContext.destination);
    }

    recorder = new MediaRecorder(dest.stream);
    dataChunks = [];

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) {
        dataChunks.push(e.data);
      }
    };

    recorder.onstop = () => {
      const blob = new Blob(dataChunks, { type: "audio/webm" });
      const audioURL = URL.createObjectURL(blob);
      playback.src = audioURL;
      playback.hidden = false;
      downloadBtn.disabled = false;
    };

    recorder.start(100);

    recordingStartTime = Date.now();
    recordingTimer = setInterval(updateTimer, 1000);

    statusEl.textContent = "Connected";
    statusEl.className = "text-success";
    statusIndicator.className = "status-indicator status-success";
    stopBtn.disabled = false;
    startBtn.innerHTML = '<i class="bi bi-mic-fill me-2"></i>Start Recording';

    resizeCanvases();
    drawVisualizer();
  } catch (err) {
    console.error("Recording Error:", err);

    startBtn.disabled = false;
    startBtn.innerHTML = '<i class="bi bi-mic-fill me-2"></i>Start Recording';
    statusEl.textContent =
      "Error: " + (err.message || "Failed to access microphone");
    statusEl.className = "text-danger";
    statusIndicator.className = "status-indicator status-danger";

    if (mediaStream) {
      mediaStream.getTracks().forEach((track) => track.stop());
    }

    if (err.name === "NotAllowedError") {
      alert(
        "❌ Microphone access was denied. Please allow microphone access to use this feature."
      );
    } else if (err.name === "NotFoundError") {
      alert(
        "🔍 No microphone found. Please connect a microphone and try again."
      );
    } else if (err.name === "NotReadableError") {
      alert(
        "⚠️ Couldn't access the microphone. Another application might be using it."
      );
    } else if (err.name === "OverconstrainedError") {
      alert(
        "⚙️ Couldn't match the requested microphone constraints. Try different settings."
      );
    }
  }
};

// Stop recording
stopBtn.onclick = () => {
  if (recorder && recorder.state === "recording") {
    recorder.stop();
  }

  if (recordingTimer) {
    clearInterval(recordingTimer);
  }

  if (mediaStream) {
    mediaStream.getTracks().forEach((track) => track.stop());
  }

  if (audioContext) {
    audioContext
      .close()
      .catch((e) => console.log("AudioContext close error:", e));
  }

  mediaStream = null;
  audioContext = null;
  analyser = null;
  source = null;
  recorder = null;

  statusEl.textContent = "Stopped";
  statusEl.className = "text-danger";
  statusIndicator.className = "status-indicator status-danger";
  startBtn.disabled = false;
  stopBtn.disabled = true;
  timerEl.textContent = "00:00";
  volumeBar.style.width = "0%";
  volumeLevel.textContent = "0%";

  spCtx.clearRect(0, 0, spectrumCanvas.width, spectrumCanvas.height);
};

// Initialize application
window.addEventListener("load", async () => {
  try {
    // REMOVED: gainControl event listener
    
    // Loopback toggle listener - KEPT
    loopbackToggle.addEventListener("change", () => {
      if (audioContext && analyser) {
        toggleLoopback(loopbackToggle.checked);
      }
    });

    micSelect.onchange = () => {
      selectedDeviceId = micSelect.value;
    };

    window.addEventListener("resize", () => {
      resizeCanvases();
      if (analyser) drawVisualizer();
    });

    downloadBtn.onclick = () => {
      if (!playback.src) return;

      const a = document.createElement("a");
      a.href = playback.src;
      a.download = `recording-${new Date()
        .toISOString()
        .slice(0, 19)
        .replace(/[:T]/g, "-")}.webm`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    };

    resizeCanvases();
    await populateMicrophoneList();
  } catch (err) {
    console.error("Initialization Error:", err);
    statusEl.textContent = "Initialization error";
    statusEl.className = "text-danger";
    statusIndicator.className = "status-indicator status-danger";
  }
});
