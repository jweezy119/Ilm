import { BlockList, isIP } from 'node:net';

type IpFamily = 'ipv4' | 'ipv6';

interface AllowEntry {
  address: string;
  prefix: number;
  family: IpFamily;
}

/**
 * Optional source-IP allowlist for the admin console.
 *
 * Unset means "no restriction", preserving the current behavior. Set it only
 * when the web app is behind a proxy that overwrites X-Forwarded-For with the
 * real client address; otherwise the first entry is attacker-controlled.
 * Malformed configuration fails closed rather than opening the console.
 */
function parseAllowEntries(raw: string | undefined): AllowEntry[] {
  const entries = (raw ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (entries.length === 0) return [];

  return entries.map((entry) => {
    const [address, prefixText] = entry.split('/');
    const family = isIP(address);
    if (family === 0) throw new Error(`Invalid admin allowlist IP: ${entry}`);

    const prefix =
      prefixText === undefined
        ? family === 4
          ? 32
          : 128
        : Number(prefixText);
    const maxPrefix = family === 4 ? 32 : 128;
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > maxPrefix) {
      throw new Error(`Invalid admin allowlist CIDR: ${entry}`);
    }

    return {
      address,
      prefix,
      family: family === 4 ? 'ipv4' : 'ipv6',
    };
  });
}

export function clientIp(headers: Headers): string {
  return (
    headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    headers.get('x-real-ip')?.trim() ||
    'unknown'
  );
}

export function isAdminIpAllowed(ip: string): boolean {
  let entries: AllowEntry[];
  try {
    entries = parseAllowEntries(process.env.ADMIN_ALLOWED_IPS);
  } catch {
    return false;
  }

  if (entries.length === 0) return true;

  const family = ip === 'unknown' ? 0 : isIP(ip);
  if (family === 0) return false;

  const list = new BlockList();
  for (const entry of entries) {
    list.addSubnet(entry.address, entry.prefix, entry.family);
  }

  return list.check(ip, family === 4 ? 'ipv4' : 'ipv6');
}