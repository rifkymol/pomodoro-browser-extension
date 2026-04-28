# Pomodoro Focus Timer Extension

Pomodoro browser extension (Manifest V3) for Chrome and Microsoft Edge.

## Features

- 25-minute Work session timer
- 5-minute Rest session timer
- Automatic Work -> Rest -> Work switching
- Sound notification when session switches
- Browser notification when session switches
- Start / Pause / Reset controls
- Completed Pomodoro session counter
- Persistent timer state using `chrome.storage.local`

## Project Structure

- `manifest.json` : Extension manifest (MV3)
- `background.js` : Service worker with core timer logic
- `popup.html` : Popup UI markup
- `popup.css` : Popup styling
- `popup.js` : Popup behavior and controls
- `offscreen.html` : Offscreen document for audio playback
- `offscreen.js` : Audio playback handler
- `icons/` : Extension icon assets
- `sounds/` : Notification sound asset

## Run / Load Extension

1. Open Chrome or Edge and go to `chrome://extensions` or `edge://extensions`.
2. Enable Developer mode.
3. Click Load unpacked.
4. Select this project folder.

## Notes

- Timer remains accurate while popup is closed because countdown is based on absolute `endTime` and alarm scheduling in service worker.
- State persists in `chrome.storage.local`, so opening/closing popup does not reset the timer.
