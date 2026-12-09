export type UserRealtimeEvent =
	| { type: 'refresh_start'; feedId?: number; total: number }
	| {
			type: 'refresh_progress';
			feedId: number;
			feedName: string;
			newEntries: number;
			completed?: number;
			total?: number;
			error?: string;
	  }
	| { type: 'refresh_done'; totalNewEntries: number }
	| { type: 'entries_changed'; newEntries?: number };

type Listener = (event: UserRealtimeEvent) => void;

const listenersByUser = new Map<number, Set<Listener>>();

export function subscribeUserEvents(userId: number, listener: Listener): () => void {
	let set = listenersByUser.get(userId);
	if (!set) {
		set = new Set();
		listenersByUser.set(userId, set);
	}
	set.add(listener);

	return () => {
		const current = listenersByUser.get(userId);
		if (!current) return;
		current.delete(listener);
		if (current.size === 0) {
			listenersByUser.delete(userId);
		}
	};
}

export function publishUserEvent(userId: number, event: UserRealtimeEvent): void {
	const set = listenersByUser.get(userId);
	if (!set) return;
	for (const listener of set) {
		try {
			listener(event);
		} catch {
			// Ignore disconnected listener errors
		}
	}
}
