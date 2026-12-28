(() => {
  if (window.__meridianApplicationAssistantRunning) return;
  window.__meridianApplicationAssistantRunning = true;

  const eligibleTypes = new Set(['text', 'email', 'tel', 'url', 'search']);
  const fieldSelector = 'input,textarea,select';

  function text(value) {
    return String(value || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  }

  function fieldLabel(element) {
    const labels = element.labels ? Array.from(element.labels).map((label) => text(label.textContent)) : [];
    const labelledBy = text(element.getAttribute('aria-labelledby'))
      .split(' ')
      .map((id) => document.getElementById(id))
      .filter(Boolean)
      .map((node) => text(node.textContent));
    const fieldset = element.closest('fieldset');
    const legend = fieldset?.querySelector('legend');
    return [
      ...labels,
      ...labelledBy,
      text(element.getAttribute('aria-label')),
      text(element.getAttribute('placeholder')),
      text(legend?.textContent),
      text(element.getAttribute('name')),
      text(element.getAttribute('autocomplete')),
    ].filter(Boolean).join(' · ').slice(0, 300);
  }

  function supported(element) {
    if (element.disabled || element.readOnly || element.type === 'password') return false;
    if (element instanceof HTMLTextAreaElement) return true;
    if (element instanceof HTMLSelectElement) return !element.multiple;
    if (!(element instanceof HTMLInputElement)) return false;
    return eligibleTypes.has((element.type || 'text').toLowerCase());
  }

  const fields = [];
  const fieldElements = new Map();
  let index = 0;
  for (const element of Array.from(document.querySelectorAll(fieldSelector))) {
    if (!supported(element) || text(element.value)) continue;
    const label = fieldLabel(element);
    const name = text(element.getAttribute('name'));
    const autocomplete = text(element.getAttribute('autocomplete'));
    if (!label && !name && !autocomplete) continue;

    const id = 'meridian-field-' + index++;
    element.dataset.meridianApplicationField = id;
    fieldElements.set(id, element);
    const options = element instanceof HTMLSelectElement
      ? Array.from(element.options).filter((option) => !option.disabled && text(option.value)).slice(0, 60).map((option) => ({
          value: text(option.value),
          label: text(option.label || option.textContent),
        }))
      : [];
    fields.push({
      id,
      name,
      label,
      type: element instanceof HTMLTextAreaElement ? 'textarea'
        : element instanceof HTMLSelectElement ? 'select-one'
          : (element.type || 'text').toLowerCase(),
      autocomplete,
      required: Boolean(element.required),
      options,
    });
    if (fields.length >= 100) break;
  }

  function showNotice(message, isError) {
    let notice = document.getElementById('meridian-application-assistant-notice');
    if (!notice) {
      notice = document.createElement('div');
      notice.id = 'meridian-application-assistant-notice';
      notice.style.cssText = 'position:fixed;z-index:2147483647;top:14px;right:14px;max-width:340px;padding:12px 14px;border:1px solid #d5e4d9;border-radius:9px;background:#f7fbf8;color:#29443a;font:12px/1.5 Arial,sans-serif;box-shadow:0 6px 28px rgba(0,0,0,.18)';
      document.documentElement.appendChild(notice);
    }
    notice.textContent = message;
    notice.style.borderColor = isError ? '#d9aaa5' : '#d5e4d9';
  }

  if (!fields.length) {
    showNotice('No empty, supported form fields were found. Existing answers were left unchanged.', false);
    window.__meridianApplicationAssistantRunning = false;
    return;
  }

  showNotice('Checking ' + fields.length + ' form field(s) against your confirmed Meridian profile…', false);
  chrome.runtime.sendMessage({
    type: 'MERIDIAN_MAP_FIELDS',
    pageOrigin: location.origin,
    fields,
  }, (response) => {
    if (chrome.runtime.lastError || !response || !response.ok) {
      showNotice(response?.error || chrome.runtime.lastError?.message || 'Meridian could not connect. Generate a fresh pairing code if needed.', true);
      window.__meridianApplicationAssistantRunning = false;
      return;
    }

    const suggestions = Array.isArray(response.data?.suggestions) ? response.data.suggestions : [];
    let filled = 0;
    for (const suggestion of suggestions) {
      const element = fieldElements.get(suggestion.fieldId);
      if (!element || text(element.value) || typeof suggestion.value !== 'string') continue;
      let nextValue = suggestion.value;
      if (element instanceof HTMLSelectElement) {
        const wanted = nextValue.toLocaleLowerCase().trim();
        const option = Array.from(element.options).find((candidate) =>
          candidate.value.toLocaleLowerCase().trim() === wanted ||
          candidate.label.toLocaleLowerCase().trim() === wanted
        );
        if (!option) continue;
        nextValue = option.value;
      }
      const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
        : element instanceof HTMLSelectElement ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
      if (setter) setter.call(element, nextValue);
      else element.value = nextValue;
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
      filled += 1;
    }

    showNotice(
      'Meridian filled ' + filled + ' supported field(s). ' +
      (response.data?.skippedCount || 0) + ' field(s) need your input or were not supported. Review every answer; nothing was submitted.',
      false,
    );
    window.__meridianApplicationAssistantRunning = false;
  });
})();