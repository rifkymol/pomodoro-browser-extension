const confirmRestBtn = document.getElementById("confirmRestBtn");
const skipRestBtn = document.getElementById("skipRestBtn");
const statusText = document.getElementById("statusText");

async function sendMessage(type) {
  const response = await chrome.runtime.sendMessage({ type });
  if (!response?.ok) {
    throw new Error(response?.error ?? "Background service worker did not respond");
  }
  return response;
}

function setBusyState(message) {
  statusText.textContent = message;
  confirmRestBtn.disabled = true;
  skipRestBtn.disabled = true;
}

confirmRestBtn.addEventListener("click", async () => {
  try {
    setBusyState("Mengaktifkan ruang istirahat...");
    await sendMessage("CONFIRM_REST");
    window.close();
  } catch (error) {
    statusText.textContent = error.message;
    confirmRestBtn.disabled = false;
    skipRestBtn.disabled = false;
  }
});

skipRestBtn.addEventListener("click", async () => {
  try {
    setBusyState("Memulai sesi fokus berikutnya...");
    await sendMessage("SKIP_REST");
    window.close();
  } catch (error) {
    statusText.textContent = error.message;
    confirmRestBtn.disabled = false;
    skipRestBtn.disabled = false;
  }
});