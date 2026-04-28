const audio = new Audio(chrome.runtime.getURL("sounds/notify.wav"));
audio.preload = "auto";

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type !== "PLAY_SOUND") {
    return;
  }

  audio.currentTime = 0;
  audio.play().catch(() => undefined);
});