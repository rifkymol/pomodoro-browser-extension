const WORK_DURATION_MS = 25 * 60 * 1000;
const REST_DURATION_MS = 5 * 60 * 1000;
const TIMER_END_ALARM = "pomodoro-timer-end";
const REST_PAGE_PATH = "rest.html";
const CONFIRMATION_PAGE_PATH = "confirmation.html";

const defaultState = {
  mode: "work",
  isRunning: false,
  remainingMs: WORK_DURATION_MS,
  endTime: null,
  completedPomodoros: 0,
  awaitingRestConfirmation: false,
  restModeActive: false,
  restEndTime: null,
  restTabId: null,
  lastBlockedAttempt: null,
  confirmationWindowId: null
};

function getRestPageUrl() {
  return chrome.runtime.getURL(REST_PAGE_PATH);
}

function getConfirmationPageUrl() {
  return chrome.runtime.getURL(CONFIRMATION_PAGE_PATH);
}

function getDurationForMode(mode) {
  return mode === "work" ? WORK_DURATION_MS : REST_DURATION_MS;
}

function isExtensionUrl(url) {
  return typeof url === "string" && url.startsWith(chrome.runtime.getURL(""));
}

async function getState() {
  const stored = await chrome.storage.local.get(Object.keys(defaultState));
  return { ...defaultState, ...stored };
}

async function setState(patch) {
  await chrome.storage.local.set(patch);
  const nextState = await getState();
  await broadcastState(nextState);
  return nextState;
}

async function ensureStateInitialized() {
  const stored = await chrome.storage.local.get(Object.keys(defaultState));
  if (Object.keys(stored).length === 0) {
    await chrome.storage.local.set(defaultState);
    return;
  }

  const patch = {};
  let shouldPatch = false;
  for (const [key, value] of Object.entries(defaultState)) {
    if (!(key in stored)) {
      patch[key] = value;
      shouldPatch = true;
    }
  }

  if (shouldPatch) {
    await chrome.storage.local.set(patch);
  }
}

async function createOrUpdateEndAlarm(endTime) {
  await chrome.alarms.clear(TIMER_END_ALARM);
  await chrome.alarms.create(TIMER_END_ALARM, { when: endTime });
}

async function clearTimerAlarm() {
  await chrome.alarms.clear(TIMER_END_ALARM);
}

async function notify({ title, message }) {
  await chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title,
    message,
    priority: 2
  });

  await playNotificationSound();
}

async function closeConfirmationWindow() {
  const state = await getState();
  if (typeof state.confirmationWindowId !== "number") {
    return;
  }

  try {
    await chrome.windows.remove(state.confirmationWindowId);
  } catch {
    // The window might already be gone.
  }

  await setState({ confirmationWindowId: null });
}

// Bug #1 fix: if the confirmation window is already open, focus it instead of
// opening a duplicate. Only create a new window when none exists.
async function openConfirmationWindow() {
  const state = await getState();

  if (typeof state.confirmationWindowId === "number") {
    try {
      await chrome.windows.update(state.confirmationWindowId, { focused: true });
      return;
    } catch {
      // Stale ID — window was closed externally; clear and create a fresh one.
      await setState({ confirmationWindowId: null });
    }
  }

  const createdWindow = await chrome.windows.create({
    url: getConfirmationPageUrl(),
    type: "popup",
    width: 420,
    height: 560,
    focused: true
  });

  await setState({ confirmationWindowId: createdWindow.id ?? null });
}

async function startWorkSession() {
  const remainingMs = WORK_DURATION_MS;
  const endTime = Date.now() + remainingMs;

  await createOrUpdateEndAlarm(endTime);

  return setState({
    mode: "work",
    isRunning: true,
    remainingMs,
    endTime,
    awaitingRestConfirmation: false,
    restModeActive: false,
    restEndTime: null,
    restTabId: null,
    lastBlockedAttempt: null,
    confirmationWindowId: null
  });
}

async function startTimer() {
  const state = await getState();
  if (state.isRunning || state.awaitingRestConfirmation) {
    return state;
  }

  const endTime = Date.now() + state.remainingMs;

  await createOrUpdateEndAlarm(endTime);

  const patch = { isRunning: true, endTime };
  if (state.restModeActive) {
    patch.restEndTime = endTime;
  }

  return setState(patch);
}

async function pauseTimer() {
  const state = await getState();
  if (!state.isRunning || state.awaitingRestConfirmation) {
    return state;
  }

  const remainingMs = Math.max(0, state.endTime - Date.now());
  await clearTimerAlarm();

  return setState({
    isRunning: false,
    endTime: null,
    remainingMs
  });
}

async function resetTimer() {
  const state = await getState();
  if (state.restModeActive) {
    return state;
  }

  await clearTimerAlarm();

  return setState({
    mode: state.mode,
    isRunning: false,
    endTime: null,
    remainingMs: getDurationForMode(state.mode),
    awaitingRestConfirmation: false,
    lastBlockedAttempt: null
  });
}

async function handleWorkSessionCompleted() {
  const state = await getState();

  // Bug #1 fix: guard against duplicate triggers from alarm + syncStateAfterWake race.
  if (state.awaitingRestConfirmation || state.restModeActive) {
    return;
  }

  await clearTimerAlarm();

  await setState({
    mode: "work",
    isRunning: false,
    remainingMs: 0,
    endTime: null,
    completedPomodoros: state.completedPomodoros + 1,
    awaitingRestConfirmation: true,
    restModeActive: false,
    restEndTime: null,
    restTabId: null,
    lastBlockedAttempt: null
  });

  await notify({
    title: "Sesi kerja selesai",
    message: "Waktunya pilih: istirahat dulu atau lanjut kerja."
  });

  await openConfirmationWindow();
}

// Change #3: open exactly one new rest tab, leave all existing tabs untouched.
// This avoids URL-restore complexity and prevents data loss in open tabs.
async function activateRestMode() {
  const remainingMs = REST_DURATION_MS;
  const endTime = Date.now() + remainingMs;

  await createOrUpdateEndAlarm(endTime);

  // Persist rest state first so rest.html can read remaining time immediately on load.
  await setState({
    mode: "rest",
    isRunning: true,
    remainingMs,
    endTime,
    awaitingRestConfirmation: false,
    restModeActive: true,
    restEndTime: endTime,
    restTabId: null,
    lastBlockedAttempt: null,
    confirmationWindowId: null
  });

  const restTab = await chrome.tabs.create({
    url: getRestPageUrl(),
    active: true
  });

  await setState({ restTabId: restTab.id ?? null });
  await closeConfirmationWindow();
}

async function closeRestTab() {
  const state = await getState();
  if (typeof state.restTabId !== "number") {
    return;
  }

  try {
    await chrome.tabs.remove(state.restTabId);
  } catch {
    // Tab may already be closed.
  }

  await setState({ restTabId: null });
}

async function finishRestMode({ skipped = false } = {}) {
  await clearTimerAlarm();
  await closeRestTab();
  await startWorkSession();

  await notify({
    title: skipped ? "Istirahat dilewati" : "Istirahat selesai!",
    message: skipped
      ? "Kita lanjut ke sesi fokus berikutnya."
      : "Saatnya fokus lagi!"
  });
}

// Only enforces rest navigation within the rest tab itself — never touches other tabs.
async function enforceRestOnTab(tabId, url) {
  await setState({
    lastBlockedAttempt: {
      attemptedUrl: url ?? "Halaman baru",
      timestamp: Date.now()
    }
  });

  try {
    await chrome.tabs.update(tabId, { url: getRestPageUrl() });
  } catch {
    // Ignore errors for browser-managed pages.
  }
}

async function syncStateAfterWake() {
  const state = await getState();
  if (!state.isRunning || !state.endTime) {
    return;
  }

  const now = Date.now();
  if (state.mode === "work" && now >= state.endTime) {
    await handleWorkSessionCompleted();
    return;
  }

  if (state.mode === "rest" && now >= state.endTime) {
    await finishRestMode();
    return;
  }

  // Re-schedule alarm in case it was cleared while SW was suspended.
  await createOrUpdateEndAlarm(state.endTime);
  // Note: we do NOT re-open the rest tab on wake — if the user closed it, we respect that.
}

async function broadcastState(stateFromCaller) {
  const state = stateFromCaller ?? (await getState());
  const remainingMs = state.isRunning && state.endTime
    ? Math.max(0, state.endTime - Date.now())
    : state.remainingMs;

  await chrome.runtime.sendMessage({
    type: "STATE_UPDATED",
    payload: {
      ...state,
      remainingMs
    }
  }).catch(() => undefined);
}

let creatingOffscreen;

async function setupOffscreenDocument() {
  const hasDocument = await chrome.offscreen.hasDocument();
  if (hasDocument) {
    return;
  }

  if (!creatingOffscreen) {
    creatingOffscreen = chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["AUDIO_PLAYBACK"],
      justification: "Play a short notification sound when session state changes"
    }).finally(() => {
      creatingOffscreen = null;
    });
  }

  await creatingOffscreen;
}

async function playNotificationSound() {
  await setupOffscreenDocument();
  await chrome.runtime.sendMessage({ type: "PLAY_SOUND" }).catch(() => undefined);
}

chrome.runtime.onInstalled.addListener(async () => {
  await ensureStateInitialized();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureStateInitialized();
  await syncStateAfterWake();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== TIMER_END_ALARM) {
    return;
  }

  const state = await getState();
  if (state.mode === "work") {
    await handleWorkSessionCompleted();
    return;
  }

  if (state.mode === "rest") {
    await finishRestMode();
  }
});

// Change #3 / Bug #2: navigation blocking applies ONLY to the rest tab itself.
// Other tabs are never redirected, so users can freely use or close them during rest.
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  const state = await getState();
  if (!state.restModeActive || tabId !== state.restTabId) {
    return;
  }

  const nextUrl = changeInfo.url ?? tab.url;
  if (!nextUrl || nextUrl === getRestPageUrl()) {
    return;
  }

  await enforceRestOnTab(tabId, nextUrl);
});

// Bug #2 fix: when the rest tab is closed manually, clear restTabId so the timer
// keeps running in the background without forcing a new tab open.
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const state = await getState();
  if (state.restTabId === tabId) {
    await setState({ restTabId: null });
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const requestType = message?.type;
  const handledTypes = [
    "GET_STATE",
    "START_TIMER",
    "PAUSE_TIMER",
    "RESET_TIMER",
    "CONFIRM_REST",
    "SKIP_REST"
  ];

  if (!handledTypes.includes(requestType)) {
    return false;
  }

  (async () => {
    switch (requestType) {
      case "GET_STATE": {
        const state = await getState();
        const remainingMs = state.isRunning && state.endTime
          ? Math.max(0, state.endTime - Date.now())
          : state.remainingMs;

        sendResponse({
          ok: true,
          state: {
            ...state,
            remainingMs
          }
        });
        break;
      }
      case "START_TIMER": {
        const state = await startTimer();
        sendResponse({ ok: true, state });
        break;
      }
      case "PAUSE_TIMER": {
        const state = await pauseTimer();
        sendResponse({ ok: true, state });
        break;
      }
      case "RESET_TIMER": {
        const state = await resetTimer();
        sendResponse({ ok: true, state });
        break;
      }
      case "CONFIRM_REST": {
        await activateRestMode();
        sendResponse({ ok: true, state: await getState() });
        break;
      }
      case "SKIP_REST": {
        const state = await getState();
        if (state.restModeActive) {
          await finishRestMode({ skipped: true });
        } else {
          await closeConfirmationWindow();
          await startWorkSession();
        }

        sendResponse({ ok: true, state: await getState() });
        break;
      }
    }
  })().catch((error) => {
    sendResponse({ ok: false, error: error?.message ?? "Unexpected error" });
  });

  return true;
});

ensureStateInitialized()
  .then(syncStateAfterWake)
  .catch(() => undefined);
