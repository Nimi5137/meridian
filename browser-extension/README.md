# Meridian Application Assistant (Chrome extension)

This is the first browser-assisted application-filling implementation. It is intentionally limited to **field inspection and profile-backed autofill**.

## Install on Chrome

1. Open \`chrome://extensions\`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select this \`browser-extension\` folder.
4. Open the matching application's page in Meridian Staging.
5. In Application Studio, generate a one-time browser pairing code.
6. Click the extension icon, paste the code, and choose **Analyse and fill supported fields** on the employer's HTTPS application page.

The extension currently connects to Meridian Staging at \`https://meridian-web-staging.up.railway.app\`. A separate production build and host permission are required before production use.

## Privacy and safety boundaries

- The extension runs only after the user clicks it and uses Chrome's \`activeTab\` permission. It does not continuously read tabs.
- It sends field labels, field names, types, autocomplete hints, and select-option labels to Meridian. It does not send the page HTML, current field values, cookies, passwords, screenshots, or files.
- Meridian returns values only from candidate-confirmed profile facts and verified account email.
- Salary, work authorisation, visa/sponsorship, date of birth, gender, ethnicity, disability, veteran status, criminal history, passport, national identifiers, and similar sensitive questions are never autofilled.
- Passwords, checkboxes, radio buttons, file uploads, CAPTCHA and submission controls are excluded.
- Existing non-empty answers are not overwritten.
- The extension never clicks Submit, Apply, Next, or other page buttons. The candidate must review the form and submit it themselves.
- Pairing codes are random, stored only as SHA-256 hashes, bound to one application URL, expire after 15 minutes, and allow at most 20 mapping requests.

## Current limitations

This initial release supports common text, email, textarea, and exact-match select fields. It does not yet support authenticated employer portals, file uploads, CAPTCHA, conditional/multi-step automation, automatic email contact discovery, or submission verification. These require additional provider-specific work and explicit user approval.
