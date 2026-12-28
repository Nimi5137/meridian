'use client';

import { useActionState, useState } from 'react';
import { createBrowserApplicationPairing, type BrowserPairingState } from './browser-agent-actions';

const initialState: BrowserPairingState = { kind: 'idle', message: '' };

export function BrowserApplicationAssistant({
  applicationId,
  targetUrl,
}: {
  applicationId: string;
  targetUrl: string | null;
}) {
  const [state, action, pending] = useActionState(createBrowserApplicationPairing, initialState);
  const [copied, setCopied] = useState(false);

  if (!targetUrl) {
    return (
      <section className="panel browser-application-assistant">
        <div className="overline">BROWSER APPLICATION ASSISTANT</div>
        <h3>Application form automation</h3>
        <p>This job does not have a verified direct application URL. Meridian can still prepare documents and answers, but browser filling is unavailable for this listing.</p>
      </section>
    );
  }

  async function copyPairingCode() {
    if (!state.token) return;
    try {
      await navigator.clipboard.writeText(state.token);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="panel browser-application-assistant">
      <div className="overline">BROWSER APPLICATION ASSISTANT</div>
      <h3>Fill the employer&apos;s application form</h3>
      <p>Open the direct application form, then use Meridian&apos;s Chrome extension to populate supported fields from your candidate-confirmed profile. The extension does not submit the form.</p>
      <p><a className="download-link" href={targetUrl} target="_blank" rel="noopener noreferrer">Open employer application form ↗</a></p>
      <form action={action}>
        <input type="hidden" name="application_id" value={applicationId} />
        <button className="button button-dark" disabled={pending}>
          {pending ? 'Creating secure pairing…' : state.token ? 'Generate a new pairing code' : 'Generate temporary pairing code'}
        </button>
      </form>
      {state.message && <p role="status" aria-live="polite" className={state.kind === 'error' ? 'alert error' : 'alert'}>{state.message}</p>}
      {state.token && (
        <div className="browser-pairing-code">
          <label htmlFor="browser-pairing-token">Temporary extension code</label>
          <div className="browser-pairing-row">
            <input id="browser-pairing-token" value={state.token} readOnly spellCheck={false} />
            <button type="button" className="button button-outline" onClick={copyPairingCode}>{copied ? 'Copied' : 'Copy code'}</button>
          </div>
          <p>Paste this code into the Meridian Application Assistant extension. It is valid until {state.expiresAt ? new Date(state.expiresAt).toLocaleTimeString() : '15 minutes from now'}.</p>
        </div>
      )}
      <p className="browser-assistant-safety">The assistant skips passwords, personal identifiers, salary and work-authorisation questions, CAPTCHA, and file uploads. It only fills fields for which Meridian has suitable confirmed profile evidence. Review all answers and submit on the employer&apos;s website yourself.</p>
    </section>
  );
}
