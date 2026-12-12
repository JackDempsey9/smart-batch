// ============================================
// Smart Batch - Background Service Worker
// Handles message routing between popup and content script
// ============================================

// Forward progress updates from content script to popup
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'SUBMIT_PROGRESS') {
    chrome.runtime.sendMessage(msg).catch(() => {});
  }
});

// Find the eProfiling tab to talk to. With several open, prefer the one the user
// is actually on, and avoid discarded/unloaded tabs (which can't be messaged).
const EXEMPLAR_URL = 'https://profiling.exemplarservices.com.au/*';
async function findExemplarTab() {
  // 1. active eProfiling tab in the focused window (what the user is looking at)
  let tabs = await chrome.tabs.query({ url: EXEMPLAR_URL, active: true, lastFocusedWindow: true });
  if (tabs.length) return tabs[0];

  // 2. any active eProfiling tab (other windows)
  tabs = await chrome.tabs.query({ url: EXEMPLAR_URL, active: true });
  if (tabs.length) return tabs[0];

  // 3. any eProfiling tab, preferring a loaded (non-discarded) one over tabs[0]
  tabs = await chrome.tabs.query({ url: EXEMPLAR_URL });
  if (!tabs.length) return null;
  return tabs.find(t => !t.discarded && t.status === 'complete') || tabs[0];
}

// Send message to content script on the eProfiling tab
async function sendToContentScript(message) {
  const tab = await findExemplarTab();
  if (!tab) {
    return { ok: false, error: 'No eProfiling tab found. Please open profiling.exemplarservices.com.au and log in.' };
  }

  try {
    const response = await chrome.tabs.sendMessage(tab.id, message);
    return response;
  } catch (err) {
    return { ok: false, error: `Could not communicate with the eProfiling page. Please refresh the page and try again. (${err.message})` };
  }
}

// Handle messages from popup
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Only handle messages from the popup (no tab = popup)
  if (sender.tab) return;

  if (msg.target === 'background') {
    // Route to content script
    sendToContentScript(msg.payload).then(sendResponse);
    return true; // Keep channel open for async response
  }

  if (msg.type === 'FIND_EXEMPLAR_TAB') {
    findExemplarTab().then(tab => {
      sendResponse({ found: !!tab, tabId: tab?.id, url: tab?.url });
    });
    return true;
  }

  if (msg.type === 'OPEN_EXEMPLAR') {
    chrome.tabs.create({ url: 'https://profiling.exemplarservices.com.au/dashboard' });
    sendResponse({ ok: true });
    return true;
  }
});
