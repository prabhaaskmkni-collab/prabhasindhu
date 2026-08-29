// Scrapey background service worker
// Kept intentionally minimal: MV3 popups do the real work, this just
// handles first-install setup and relays picker messages if the popup
// happens to be closed when a pick comes in (rare, but keeps things robust).

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    chrome.storage.local.set({
      scrapey_last_mode: "tables",
      scrapey_last_selector: ""
    });
  }
});

// If the popup is closed while a picker session is active, store the pick
// so it can be restored next time the popup opens instead of silently lost.
chrome.runtime.onMessage.addListener((message) => {
  if (message && message.type === "ELEMENT_PICKED") {
    chrome.storage.local.set({ scrapey_pending_pick: message });
  }
});
