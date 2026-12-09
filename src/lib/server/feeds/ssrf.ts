import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

function ipv4ToBigInt(ip: string): bigint {
	const parts = ip.split('.').map(Number);
	return (
		(BigInt(parts[0]) << 24n) |
		(BigInt(parts[1]) << 16n) |
		(BigInt(parts[2]) << 8n) |
		BigInt(parts[3])
	);
}

function expandIpv6(ip: string): bigint {
	const zoneStripped = ip.split('%')[0].toLowerCase();
	const v4Mapped = zoneStripped.match(/^(.*):(\d+\.\d+\.\d+\.\d+)$/);
	let normalized = zoneStripped;
	if (v4Mapped) {
		const v4 = ipv4ToBigInt(v4Mapped[2]);
		const hi = ((v4 >> 16n) & 0xffffn).toString(16);
		const lo = (v4 & 0xffffn).toString(16);
		normalized = `${v4Mapped[1]}:${hi}:${lo}`;
	}

	const halves = normalized.split('::');
	const left = halves[0] ? halves[0].split(':') : [];
	const right = halves[1] ? halves[1].split(':') : [];
	const missing = 8 - (left.length + right.length);
	const full = [...left, ...Array<string>(Math.max(0, missing)).fill('0'), ...right];

	let result = 0n;
	for (const group of full) {
		result = (result << 16n) | BigInt(parseInt(group || '0', 16));
	}
	return result;
}

function matchCidr(ip: string, cidr: string): boolean {
	const [network, prefixStr] = cidr.split('/');
	const ipFamily = isIP(ip);
	const netFamily = isIP(network);
	if (ipFamily === 0 || ipFamily !== netFamily) return false;

	const maxBits = ipFamily === 4 ? 32 : 128;
	const prefix = prefixStr !== undefined ? Number(prefixStr) : maxBits;
	if (!Number.isInteger(prefix) || prefix < 0 || prefix > maxBits) return false;
	if (prefix === 0) return true;

	const ipVal = ipFamily === 4 ? ipv4ToBigInt(ip) : expandIpv6(ip);
	const netVal = ipFamily === 4 ? ipv4ToBigInt(network) : expandIpv6(network);
	const shift = BigInt(maxBits - prefix);
	return (ipVal >> shift) === (netVal >> shift);
}

const BLOCKED_V4_CIDRS = [
	'0.0.0.0/8',
	'10.0.0.0/8',
	'100.64.0.0/10',
	'127.0.0.0/8',
	'169.254.0.0/16',
	'172.16.0.0/12',
	'192.0.0.0/24',
	'192.0.2.0/24',
	'192.88.99.0/24',
	'192.168.0.0/16',
	'198.18.0.0/15',
	'198.51.100.0/24',
	'203.0.113.0/24',
	'224.0.0.0/4',
	'240.0.0.0/4'
];

const BLOCKED_V6_CIDRS = [
	'::/128',
	'::1/128',
	'64:ff9b::/96',
	'64:ff9b:1::/48',
	'100::/64',
	'2001:db8::/32',
	'2002::/16',
	'3fff::/20',
	'5f00::/16',
	'fc00::/7',
	'fe80::/10',
	'fec0::/10',
	'ff00::/8'
];

export function isNonPublicIp(ip: string): boolean {
	const family = isIP(ip);
	if (family === 4) {
		return BLOCKED_V4_CIDRS.some((cidr) => matchCidr(ip, cidr));
	}
	if (family === 6) {
		const lower = ip.toLowerCase();
		if (lower.startsWith('::ffff:')) {
			const mappedV4 = lower.slice(7);
			if (isIP(mappedV4) === 4) {
				return BLOCKED_V4_CIDRS.some((cidr) => matchCidr(mappedV4, cidr));
			}
		}
		return BLOCKED_V6_CIDRS.some((cidr) => matchCidr(ip, cidr));
	}
	return true;
}

function isAllowedByList(hostname: string, port: string, ips: string[], allowlist: string[]): boolean {
	const hostLower = hostname.toLowerCase();
	const hostPort = port ? `${hostLower}:${port}` : hostLower;

	for (const rawEntry of allowlist) {
		const entry = rawEntry.trim().toLowerCase();
		if (!entry) continue;
		if (entry === '*') return true;
		if (entry === hostLower || entry === hostPort) return true;
		if (entry.includes('/') && ips.every((ip) => matchCidr(ip, entry))) {
			return true;
		}
		if (isIP(entry) !== 0 && ips.every((ip) => ip.toLowerCase() === entry)) {
			return true;
		}
	}
	return false;
}

export async function assertSafeUrl(rawUrl: string, allowlist: string[] = []): Promise<URL> {
	let parsed: URL;
	try {
		parsed = new URL(rawUrl);
	} catch {
		throw new Error(`Invalid URL: ${rawUrl}`);
	}

	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
		throw new Error(`Unsupported URL protocol: ${parsed.protocol}`);
	}

	const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
	const port = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');

	if (allowlist.includes('*')) {
		return parsed;
	}

	let resolvedIps: string[];
	if (isIP(hostname) !== 0) {
		resolvedIps = [hostname];
	} else {
		const records = await lookup(hostname, { all: true, verbatim: true });
		if (records.length === 0) {
			throw new Error(`Unable to resolve host: ${hostname}`);
		}
		resolvedIps = records.map((r) => r.address);
	}

	if (isAllowedByList(hostname, port, resolvedIps, allowlist)) {
		return parsed;
	}

	for (const ip of resolvedIps) {
		if (isNonPublicIp(ip)) {
			throw new Error(`Blocked request to internal/private address (${hostname} -> ${ip})`);
		}
	}

	return parsed;
}
