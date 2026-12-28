const tokenInput = document.getElementById('pairing-token');
const fillButton = document.getElementById('fill-button');
const status = document.getElementById('status');

chrome.storage.session.get('pairingToken').then(({ pairingToken }) => {
  if (pairingToken) tokenInput.value = pairingToken;
});

fillButton.addEventListener('click', async () => {
  const pairingToken = tokenInput.value.trim();
  if (!/^[A-Za-z0-9_-]{43}$/.test(pairingToken)) {
    status.textContent = 'Paste a valid pairing code generated for this application.';
    return;
  }
  fillButton.disabled = true;
  status.textContent = 'Checking the active page…';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id || !tab.url || !tab.url.startsWith('https://')) {
      throw new Error('Open the employer application form over HTTPS first.');
    }
    await chrome.storage.session.set({ pairingToken });
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['form-assistant.js'],
    });
    status.textContent = 'Scanning supported fields. Review the employer form before continuing.';
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'The active page could not be inspected.';
  } finally {
    fillButton.disabled = false;
  }
});