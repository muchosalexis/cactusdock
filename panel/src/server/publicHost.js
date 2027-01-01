import { config } from './config.js';

const PROVIDERS = ['https://api.ipify.org', 'https://ifconfig.me/ip', 'https://icanhazip.com'];
const REFRESH_MS = 6 * 60 * 60 * 1000;

let cached = { value: '', at: 0 };

async function detectPublicIp() {
  for (const url of PROVIDERS) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(4000), headers: { 'User-Agent': 'muchosblock-panel/1.0' } });
      if (!res.ok) continue;
      const ip = (await res.text()).trim();
      if (/^(\d{1,3}\.){3}\d{1,3}$/.test(ip) || /^[0-9a-f:]+$/i.test(ip)) return ip;
    } catch {
      /* try next provider */
    }
  }
  return '';
}

/**
 * Address shown to players. PUBLIC_HOST wins when set; otherwise the host's
 * public IP is detected once and refreshed periodically.
 */
export async function getPublicHost() {
  if (config.publicHost) return config.publicHost;
  if (cached.value && Date.now() - cached.at < REFRESH_MS) return cached.value;
  const ip = await detectPublicIp();
  if (ip) {
    cached = { value: ip, at: Date.now() };
    return ip;
  }
  return cached.value;
}
