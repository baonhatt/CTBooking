/**
 * Turns a browser's User-Agent string into words staff can read: "Chrome trên Windows" for a list cell and
 * "Chrome 148 trên Windows 10" for the detail. Only the common browsers and systems are named; anything else reads
 * "Thiết bị khác", and an empty string gives null (the line kept no User-Agent).
 */
export interface ReadableUserAgent {
  /** Browser and system names only, e.g. "Safari trên iPhone" */
  short: string;
  /** With the main browser version and the system version when known, e.g. "Safari 17 trên iPhone (iOS 17.2)" */
  full: string;
}

interface NamedPart {
  name: string;
  version: string;
}

/** Wording when the string names neither a known browser nor a known system */
export const UNKNOWN_DEVICE_LABEL = 'Thiết bị khác';

// Order matters: Edge, Opera, Cốc Cốc and Samsung Internet also carry "Chrome/" (and Chrome carries "Safari/"),
// so the more specific names are tried first.
const BROWSER_PATTERNS: Array<{ name: string; pattern: RegExp }> = [
  { name: 'Zalo', pattern: /Zalo(?:App|Theme)?\/(\d+)?/i },
  { name: 'Facebook', pattern: /FB(?:AV|_IAB)\/(\d+)?/ },
  { name: 'Edge', pattern: /Edg(?:e|A|iOS)?\/(\d+)/ },
  { name: 'Opera', pattern: /(?:OPR|Opera|OPiOS)\/(\d+)/ },
  { name: 'Cốc Cốc', pattern: /coc_coc_browser\/(\d+)/i },
  { name: 'Samsung Internet', pattern: /SamsungBrowser\/(\d+)/ },
  { name: 'Firefox', pattern: /(?:Firefox|FxiOS)\/(\d+)/ },
  { name: 'Chrome', pattern: /(?:Chrome|CriOS)\/(\d+)/ },
  { name: 'Safari', pattern: /Version\/(\d+)[\d.]*(?: Mobile\/\w+)? Safari\// }
];

// Windows NT version → the name people know (Windows 11 still sends "NT 10.0")
const WINDOWS_VERSIONS: Record<string, string> = {
  '10.0': '10',
  '6.3': '8.1',
  '6.2': '8',
  '6.1': '7'
};

function readBrowser(userAgent: string): NamedPart | null {
  for (const browser of BROWSER_PATTERNS) {
    const match = userAgent.match(browser.pattern);
    if (match) return { name: browser.name, version: match[1] || '' };
  }
  return null;
}

/** iOS writes its version with underscores ("17_2_1"); shown as "17.2" */
function appleVersion(userAgent: string): string {
  const match = userAgent.match(/OS (\d+)_(\d+)/);
  return match ? `${match[1]}.${match[2]}` : '';
}

function readSystem(userAgent: string): NamedPart | null {
  if (/iPhone/.test(userAgent))
    return { name: 'iPhone', version: appleVersion(userAgent) && `iOS ${appleVersion(userAgent)}` };
  if (/iPad/.test(userAgent))
    return { name: 'iPad', version: appleVersion(userAgent) && `iPadOS ${appleVersion(userAgent)}` };
  const android = userAgent.match(/Android (\d+(?:\.\d+)?)?/);
  if (android) return { name: 'Android', version: android[1] || '' };
  const windows = userAgent.match(/Windows NT (\d+\.\d+)/);
  if (windows) return { name: 'Windows', version: WINDOWS_VERSIONS[windows[1]] || '' };
  if (/Windows/.test(userAgent)) return { name: 'Windows', version: '' };
  if (/CrOS/.test(userAgent)) return { name: 'ChromeOS', version: '' };
  // Every Mac browser sends the frozen "10_15_7", so no version is shown for a Mac
  if (/Macintosh|Mac OS X/.test(userAgent)) return { name: 'macOS', version: '' };
  if (/Linux/.test(userAgent)) return { name: 'Linux', version: '' };
  return null;
}

/** "Windows" + "10" → "Windows 10"; "iPhone" + "iOS 17.2" → "iPhone (iOS 17.2)" */
function systemWithVersion(system: NamedPart): string {
  if (!system.version) return system.name;
  return system.name === 'iPhone' || system.name === 'iPad'
    ? `${system.name} (${system.version})`
    : `${system.name} ${system.version}`;
}

export function describeUserAgent(userAgent: string | null | undefined): ReadableUserAgent | null {
  const text = (userAgent || '').trim();
  if (!text) return null;
  const browser = readBrowser(text);
  const system = readSystem(text);
  if (!browser && !system) return { short: UNKNOWN_DEVICE_LABEL, full: UNKNOWN_DEVICE_LABEL };
  if (!browser) return { short: system!.name, full: systemWithVersion(system!) };
  const browserWithVersion = browser.version ? `${browser.name} ${browser.version}` : browser.name;
  if (!system) return { short: browser.name, full: browserWithVersion };
  return {
    short: `${browser.name} trên ${system.name}`,
    full: `${browserWithVersion} trên ${systemWithVersion(system)}`
  };
}
