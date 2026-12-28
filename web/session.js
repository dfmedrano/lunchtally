// Who is using this phone: a provider connected to a company's sheet, or someone trying the demo.

const KEY = 'lunchtally-session';
const GOOGLE_SCRIPT = /^https:\/\/script\.google\.com\/(a\/)?macros\/([\w.-]+\/)?s\/[\w-]+\/exec$/;

/** Only Google Apps Script addresses are accepted, so a fake card can't send data elsewhere. */
function isTrusted(service) {
  if (GOOGLE_SCRIPT.test(service)) return true;
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  return local && service.startsWith(`${location.origin}/`);
}

/** Reads the link in a provider's card. Returns null when it isn't one. */
export function parseProviderLink(text) {
  const hash = text.includes('#') ? text.slice(text.indexOf('#') + 1) : '';
  if (hash === 'demo') return { demo: true };
  const values = new URLSearchParams(hash);
  const service = values.get('s');
  const provider = values.get('p');
  return service && provider && isTrusted(service) ? { service, provider } : null;
}

export function loadSession() {
  try {
    return JSON.parse(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export function saveSession(session) {
  if (session && !session.demo) localStorage.setItem(KEY, JSON.stringify(session));
  else localStorage.removeItem(KEY);
}
