let lastEntryId = 0n;

/**
 * Generates a strictly monotonic 64-bit microsecond ID compatible with
 * FreshRSS / Google Reader API item IDs (`timestampUsec`).
 */
export function nextEntryId(): bigint {
	const nowUsec = BigInt(Date.now()) * 1000n;
	if (nowUsec <= lastEntryId) {
		lastEntryId += 1n;
	} else {
		lastEntryId = nowUsec;
	}
	return lastEntryId;
}
