import { describe, it, expect } from 'vitest';
import { describeUserAgent, UNKNOWN_DEVICE_LABEL } from './user-agent';

const CHROME_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36';
const SAFARI_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1';
const CHROME_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.6099.119 Mobile/15E148 Safari/604.1';
const SAFARI_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15';
const EDGE_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.2210.91';
const FIREFOX_LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0';
const SAMSUNG_ANDROID =
  'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36';
const CHROME_ANDROID =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.144 Mobile Safari/537.36';
const COCCOC_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) coc_coc_browser/117.0.204 Chrome/111.0.0.0 Safari/537.36';
const SAFARI_IPAD =
  'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1';

describe('describeUserAgent', () => {
  it('names browser and system, short for the list and with versions for the detail', () => {
    expect(describeUserAgent(CHROME_WINDOWS)).toEqual({
      short: 'Chrome trên Windows',
      full: 'Chrome 148 trên Windows 10'
    });
    expect(describeUserAgent(SAFARI_IPHONE)).toEqual({
      short: 'Safari trên iPhone',
      full: 'Safari 17 trên iPhone (iOS 17.2)'
    });
    expect(describeUserAgent(SAFARI_IPAD)).toEqual({
      short: 'Safari trên iPad',
      full: 'Safari 16 trên iPad (iPadOS 16.6)'
    });
    expect(describeUserAgent(CHROME_ANDROID)).toEqual({
      short: 'Chrome trên Android',
      full: 'Chrome 120 trên Android 13'
    });
  });

  it('tells apart the browsers that also send "Chrome/" or "Safari/"', () => {
    expect(describeUserAgent(EDGE_WINDOWS)?.full).toBe('Edge 120 trên Windows 10');
    expect(describeUserAgent(SAMSUNG_ANDROID)?.short).toBe('Samsung Internet trên Android');
    expect(describeUserAgent(COCCOC_WINDOWS)?.full).toBe('Cốc Cốc 117 trên Windows 10');
    expect(describeUserAgent(CHROME_IPHONE)?.short).toBe('Chrome trên iPhone');
  });

  it('shows no version for a Mac (every Mac browser sends the same frozen one)', () => {
    expect(describeUserAgent(SAFARI_MAC)).toEqual({ short: 'Safari trên macOS', full: 'Safari 17 trên macOS' });
    expect(describeUserAgent(FIREFOX_LINUX)).toEqual({ short: 'Firefox trên Linux', full: 'Firefox 121 trên Linux' });
  });

  it('gives null for no User-Agent and a plain label for an unknown one', () => {
    expect(describeUserAgent(null)).toBeNull();
    expect(describeUserAgent('   ')).toBeNull();
    expect(describeUserAgent('curl/8.4.0')).toEqual({ short: UNKNOWN_DEVICE_LABEL, full: UNKNOWN_DEVICE_LABEL });
  });

  it('names only the system or only the browser when the other is unknown', () => {
    expect(describeUserAgent('Mozilla/5.0 (Windows NT 6.1) SomeApp/1.0')).toEqual({
      short: 'Windows',
      full: 'Windows 7'
    });
    expect(describeUserAgent('Firefox/115.0')).toEqual({ short: 'Firefox', full: 'Firefox 115' });
  });
});
