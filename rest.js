const timerDisplay = document.getElementById("timerDisplay");
const warningText = document.getElementById("warningText");
const motivationText = document.getElementById("motivationText");
const breathingStage = document.getElementById("breathingStage");
const pauseRestBtn = document.getElementById("pauseRestBtn");
const skipRestBtn = document.getElementById("skipRestBtn");

const motivationMessages = [
  "Ambil jeda pendek sekarang supaya energi kerja tidak jatuh di sesi berikutnya.",
  "Satu menit untuk tubuh bergerak sering lebih efektif daripada memaksa fokus terus-menerus.",
  "Lepaskan rahang, turunkan bahu, dan beri mata Anda kesempatan berpindah fokus.",
  "Pomodoro yang baik bukan cuma soal kerja disiplin, tapi juga istirahat yang disengaja."
];

const breathingSteps = [
  { label: "Tarik nafas...", durationMs: 3000 },
  { label: "Tahan...", durationMs: 1500 },
  { label: "Buang...", durationMs: 3500 }
];

let currentState = null;
let timerTicker = null;
let messageTicker = null;
let breathingTimer = null;
let breathingStepIndex = 0;
let breathingPaused = false;

function formatTime(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function resolveRemainingMs(state) {
  if (!state?.isRunning || !state.endTime) {
    return state?.remainingMs ?? 0;
  }

  return Math.max(0, state.endTime - Date.now());
}

function renderWarning(state) {
  const attempt = state?.lastBlockedAttempt;
  const isFreshAttempt = attempt && Date.now() - attempt.timestamp < 12000;

  if (!isFreshAttempt) {
    warningText.hidden = true;
    warningText.textContent = "";
    return;
  }

  warningText.hidden = false;
  warningText.textContent = `Tetap di ruang istirahat dulu ya. Masih ada ${formatTime(resolveRemainingMs(state))} tersisa.`;
}

function renderState(state) {
  currentState = state;
  timerDisplay.textContent = formatTime(resolveRemainingMs(state));
  renderWarning(state);
  pauseRestBtn.textContent = state.isRunning ? "⏸ Pause" : "▶ Resume";

  const breathingCircle = document.querySelector(".breathing-circle");
  if (breathingCircle) {
    breathingCircle.style.animationPlayState = state.isRunning ? "running" : "paused";
  }

  if (!state.isRunning && !breathingPaused) {
    breathingPaused = true;
    if (breathingTimer) {
      clearTimeout(breathingTimer);
      breathingTimer = null;
    }
    breathingStage.textContent = "⏸ Paused";
  } else if (state.isRunning && breathingPaused) {
    breathingPaused = false;
    startBreathingLoop();
  }
}

async function sendMessage(type) {
  const response = await chrome.runtime.sendMessage({ type });
  if (!response?.ok) {
    throw new Error(response?.error ?? "Background service worker did not respond");
  }
  return response;
}

async function refreshState() {
  const response = await sendMessage("GET_STATE");
  renderState(response.state);
}

function startTimerTicker() {
  if (timerTicker) {
    clearInterval(timerTicker);
  }

  timerTicker = setInterval(() => {
    if (currentState) {
      renderState(currentState);
    }
  }, 250);
}

function startMessageTicker() {
  let messageIndex = 0;
  motivationText.textContent = motivationMessages[messageIndex];

  if (messageTicker) {
    clearInterval(messageTicker);
  }

  messageTicker = setInterval(() => {
    messageIndex = (messageIndex + 1) % motivationMessages.length;
    motivationText.textContent = motivationMessages[messageIndex];
  }, 30000);
}

function scheduleBreathingStep() {
  const step = breathingSteps[breathingStepIndex];
  breathingStage.textContent = step.label;
  breathingTimer = setTimeout(() => {
    breathingStepIndex = (breathingStepIndex + 1) % breathingSteps.length;
    scheduleBreathingStep();
  }, step.durationMs);
}

function startBreathingLoop() {
  if (breathingTimer) {
    clearTimeout(breathingTimer);
  }

  breathingStepIndex = 0;
  scheduleBreathingStep();
}

pauseRestBtn.addEventListener("click", async () => {
  pauseRestBtn.disabled = true;

  try {
    const type = currentState?.isRunning ? "PAUSE_TIMER" : "START_TIMER";
    await sendMessage(type);
  } catch (error) {
    warningText.hidden = false;
    warningText.textContent = error.message;
  } finally {
    pauseRestBtn.disabled = false;
  }
});

skipRestBtn.addEventListener("click", async () => {
  skipRestBtn.disabled = true;

  try {
    await sendMessage("SKIP_REST");
  } catch (error) {
    warningText.hidden = false;
    warningText.textContent = error.message;
    skipRestBtn.disabled = false;
  }
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "STATE_UPDATED" && message.payload) {
    renderState(message.payload);
  }
});

refreshState()
  .then(() => {
    startTimerTicker();
    startMessageTicker();
    if (!breathingPaused) {
      startBreathingLoop();
    }
  })
  .catch((error) => {
    warningText.hidden = false;
    warningText.textContent = error.message;
  });