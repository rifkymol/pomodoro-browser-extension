const appEl = document.getElementById("app");
const modeBadgeEl = document.getElementById("modeBadge");
const timerLabelEl = document.getElementById("timerLabel");
const timerDisplayEl = document.getElementById("timerDisplay");
const sessionCounterEl = document.getElementById("sessionCounter");
const startPauseBtnEl = document.getElementById("startPauseBtn");
const resetBtnEl = document.getElementById("resetBtn");

let cachedState = null;
let uiTicker = null;

function formatTime(ms) {
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function resolveRemainingMs(state) {
  if (!state.isRunning || !state.endTime) {
    return state.remainingMs;
  }
  return Math.max(0, state.endTime - Date.now());
}

function renderState(state) {
  cachedState = state;
  const remainingMs = resolveRemainingMs(state);
  const isWork = state.mode === "work";
  const isAwaitingDecision = state.awaitingRestConfirmation;
  const isRestMode = state.restModeActive;

  appEl.dataset.mode = state.mode;
  modeBadgeEl.textContent = isAwaitingDecision
    ? "Break Decision"
    : isWork
      ? "Work Session"
      : "Rest Session";
  timerLabelEl.textContent = isAwaitingDecision
    ? "Check confirmation window"
    : isWork
      ? "Focus Time"
      : "Recovery Time";
  timerDisplayEl.textContent = formatTime(remainingMs);
  sessionCounterEl.textContent = String(state.completedPomodoros);
  startPauseBtnEl.textContent = isAwaitingDecision ? "Rest" : state.isRunning ? "Pause" : "Start";
  startPauseBtnEl.disabled = false;
  resetBtnEl.textContent = isAwaitingDecision ? "Skip" : isRestMode ? "Skip Rest" : "Reset";
}

function startUiTicker() {
  if (uiTicker) {
    clearInterval(uiTicker);
  }

  // Update visible countdown smoothly while popup stays open.
  uiTicker = setInterval(() => {
    if (!cachedState) {
      return;
    }
    renderState(cachedState);
  }, 250);
}

async function sendMessage(type) {
  const response = await chrome.runtime.sendMessage({ type });
  if (!response?.ok) {
    throw new Error(response?.error ?? "Unable to communicate with background service worker");
  }
  return response;
}

async function refreshState() {
  const response = await sendMessage("GET_STATE");
  renderState(response.state);
}

startPauseBtnEl.addEventListener("click", async () => {
  if (!cachedState) {
    return;
  }

  const type = cachedState.awaitingRestConfirmation
    ? "CONFIRM_REST"
    : cachedState.isRunning
      ? "PAUSE_TIMER"
      : "START_TIMER";
  await sendMessage(type);
  await refreshState();
});

resetBtnEl.addEventListener("click", async () => {
  const type = cachedState?.restModeActive || cachedState?.awaitingRestConfirmation
    ? "SKIP_REST"
    : "RESET_TIMER";
  await sendMessage(type);
  await refreshState();
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "STATE_UPDATED" && message.payload) {
    renderState(message.payload);
  }
});

refreshState()
  .then(startUiTicker)
  .catch((error) => {
    timerLabelEl.textContent = "Extension Error";
    timerDisplayEl.textContent = "--:--";
    modeBadgeEl.textContent = "Error";
    startPauseBtnEl.disabled = true;
    resetBtnEl.disabled = true;
    console.error(error);
  });