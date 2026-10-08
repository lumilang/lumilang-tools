// @req HW-40. Nothing an importer keeps may carry a credential, a URL or an address: results go to telemetry.

/** Words that make a key's value never kept, whatever it looks like; matched per word of the key. */
const SECRET_WORDS = /^(pass|password|passwd|passphrase|pwd|secret|secrets|token|key|apikey|ssid|psk|cred|credentials|auth|cert|certificate|api|ota|wifi|mqtt|broker|user|username|login|email|url|uri|host|hostname|domain|ip|gateway|dns|dns1|dns2|subnet|webhook|encryption|bssid|eap|identity)$/i;

/** True when a key (snake_case, camelCase, dotted or a macro name) names a credential or an address. */
export function secretKey(key) {
  return String(key).replace(/([a-z])([A-Z])/g, "$1_$2").split(/[^A-Za-z0-9]+/).some((w) => SECRET_WORDS.test(w));
}

const PATTERNS = [
  [/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi, "[url]"],
  [/[^\s@"'<>]+@[^\s@"'<>]+\.[a-z]{2,}/gi, "[email]"],
  [/\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi, "[mac]"],
  [/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g, "[ip]"],
  [/!secret\s+\S+/g, "!secret [redacted]"],
  [/([A-Za-z0-9_]*(?:pass|secret|token|key|ssid|psk|auth)[A-Za-z0-9_]*\s*[:=]\s*)("[^"]*"|'[^']*'|\S+)/gi, "$1[redacted]"],
  [/\b[A-Za-z0-9+/]{32,}={0,2}(?![A-Za-z0-9+/=])/g, "[blob]"],
];

/**
 * A value with every credential-shaped span replaced. Strings only; anything else is stringified first.
 * @param {unknown} v @param {string} [key]  the key it was found under: a secret-looking key drops the value whole
 * @returns {string}
 */
export function redact(v, key) {
  if (key && secretKey(key)) return "[redacted]";
  let s = typeof v === "string" ? v : JSON.stringify(v) ?? String(v);
  for (const [re, to] of PATTERNS) s = s.replace(/** @type {RegExp} */ (re), /** @type {string} */ (to));
  return s.length > 120 ? s.slice(0, 117) + "..." : s;
}

/** Deep copy of plain data with every string redacted and every secret-keyed value dropped to "[redacted]". */
export function redactDeep(v, key) {
  if (key && secretKey(key)) return "[redacted]";
  if (Array.isArray(v)) return v.map((x) => redactDeep(x));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redactDeep(x, k)]));
  return typeof v === "string" ? redact(v) : v;
}
