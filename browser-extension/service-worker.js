const MERIDIAN_API_ORIGIN = 'https://meridian-web-staging.up.railway.app';

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'MERIDIAN_MAP_FIELDS') return undefined;

  (async () => {
    const { pairingToken } = await chrome.storage.session.get('pairingToken');
    if (!pairingToken) throw new Error('Pair this extension with the matching Meridian application first.');
    const response = await fetch(MERIDIAN_API_ORIGIN + '/api/application-agent/map-fields', {
      method: 'POST',
      cache: 'no-store',
      credentials: 'omit',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + pairingToken,
      },
      body: JSON.stringify({
        pageOrigin: message.pageOrigin,
        fields: message.fields,
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Meridian could not map the form fields.');
    return data;
  })().then(
    (data) => sendResponse({ ok: true, data }),
    (error) => sendResponse({ ok: false, error: error instanceof Error ? error.message : 'Meridian request failed.' }),
  );
  return true;
});