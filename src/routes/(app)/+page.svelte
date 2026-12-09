<script lang="ts">
	import { goto } from '$app/navigation';
	import {
		ArrowLeft,
		BookmarkPlus,
		Check,
		CheckCheck,
		ChevronDown,
		ChevronRight,
		Circle,
		CircleDot,
		ExternalLink,
		FileText,
		FolderCog,
		Globe,
		Inbox,
		LogOut,
		MoreHorizontal,
		PanelLeft,
		PauseCircle,
		PlayCircle,
		Plus,
		RefreshCw,
		Rss,
		Search,
		Send,
		Settings,
		Share2,
		SlidersHorizontal,
		Sparkles,
		Star,
		Tag,
		Trash2,
		X,
		Zap
	} from '@lucide/svelte';
	import { getMessages } from '#lib/i18n';
	import { formatCategoryName } from '#lib/components/subscriptions/labels';
	import { Button } from '#lib/components/ui/button';
	import {
		Dialog,
		DialogContent,
		DialogFooter,
		DialogHeader,
		DialogTitle
	} from '#lib/components/ui/dialog';
	import {
		DropdownMenu,
		DropdownMenuContent,
		DropdownMenuItem,
		DropdownMenuSeparator,
		DropdownMenuTrigger
	} from '#lib/components/ui/dropdown-menu';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Separator } from '#lib/components/ui/separator';
	import type { EntryListItem, SidebarData } from '#lib/server/entries/service';
	import {
		pickLocalized,
		type ActiveEntryAction,
		type PluginEntryActionResult
	} from '#lib/shared/plugins';
	import { buildShareUrl } from '#lib/shared/shares';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = $derived(getMessages(data.locale));

	// Core reactive state
	let sidebar = $state<SidebarData>({
		totalUnread: 0,
		importantUnread: 0,
		favoritesCount: 0,
		categories: [],
		labels: [],
		savedQueries: [],
		shareTargets: [],
		entryActions: []
	});
	let entries = $state<EntryListItem[]>([]);
	let hasMore = $state(false);
	let loadingEntries = $state(false);
	let refreshing = $state(false);
	let refreshStatus = $state('');

	// Active filters & selection
	let scope = $state('a');
	let stateFilter = $state<'unread' | 'all' | 'favorites'>('unread');
	let searchInput = $state('');
	let appliedSearch = $state('');
	let sortBy = $state<'id' | 'date' | 'title' | 'link' | 'feed' | 'category' | 'length' | 'rand'>('id');
	let sortOrder = $state<'DESC' | 'ASC'>('DESC');
	let selectedId = $state<string | null>(null);
	let sidebarCollapsed = $state(false);
	let collapsedCategories = $state<Record<number, boolean>>({});
	let draggedCatId = $state<number | null>(null);
	let dropTargetCat = $state<{ id: number; placement: 'before' | 'after' } | null>(null);

	type SidebarFeed = PageProps['data']['sidebar']['categories'][number]['feeds'][number];
	let draggedFeed = $state<{ id: number; fromCategoryId: number | null } | null>(null);
	let feedDropCategoryId = $state<number | null>(null);
	let feedMenu = $state<{
		feed: SidebarFeed;
		x: number;
		y: number;
		triggerEl: HTMLElement | null;
		fromKeyboard: boolean;
	} | null>(null);
	let feedMenuEl = $state<HTMLDivElement | null>(null);
	let pendingDeleteFeed = $state<SidebarFeed | null>(null);

	// Mobile single-pane state ('sidebar' | 'list' | 'article')
	let mobilePane = $state<'sidebar' | 'list' | 'article'>('list');

	// Resizable pane widths
	let sidebarWidth = $state(248);
	let listWidth = $state(340);

	// Modals & transient controls
	let addFeedOpen = $state(false);
	let newFeedUrl = $state('');
	let newFeedCategoryId = $state<string>('');
	let addFeedError = $state('');
	let addingFeed = $state(false);

	let saveQueryOpen = $state(false);
	let newQueryName = $state('');
	let newQueryShareRss = $state(false);

	let newLabelOpen = $state(false);
	let newLabelName = $state('');

	let copiedToast = $state(false);
	let actionToast = $state('');
	let runningActionKey = $state<string | null>(null);
	let actionCard = $state<{ entryId: string; title: string; body: string; link?: string } | null>(null);
	let searchInputEl = $state<HTMLInputElement | null>(null);
	let listScrollEl = $state<HTMLDivElement | null>(null);
	let articleScrollEl = $state<HTMLElement | null>(null);

	$effect(() => {
		if (selectedId && articleScrollEl) {
			articleScrollEl.scrollTop = 0;
		}
	});

	// Sync initial server load
	$effect(() => {
		sidebar = data.sidebar;
		entries = data.initialEntries.items;
		hasMore = data.initialEntries.hasMore;
		sortBy = data.user.preferences.sort;
		sortOrder = data.user.preferences.sortOrder;
		sidebarWidth = data.user.preferences.paneWidths.sidebar;
		listWidth = data.user.preferences.paneWidths.list;
		if (!newFeedCategoryId && data.sidebar.categories[0]) {
			newFeedCategoryId = String(data.sidebar.categories[0].id);
		}
	});

	const selectedEntry = $derived(entries.find((e) => e.id === selectedId) ?? null);

	const contentWidthClass = $derived(
		data.user.preferences.contentWidth === 'thin'
			? 'max-w-xl'
			: data.user.preferences.contentWidth === 'large'
				? 'max-w-4xl'
				: data.user.preferences.contentWidth === 'full'
					? 'max-w-none'
					: 'max-w-2xl'
	);

	function formatRefreshProgress(completed: number | undefined, total: number | undefined, feedName: string): string {
		if (total && total > 1) {
			const count = `${completed ?? 0}/${total}`;
			return feedName ? `${count} · ${feedName}` : count;
		}
		return feedName;
	}

	// Live SSE updates
	$effect(() => {
		const es = new EventSource('/api/events');
		es.onmessage = (ev) => {
			try {
				const msg = JSON.parse(ev.data);
				if (msg.type === 'connected') {
					const status = msg.refresh;
					if (status?.running) {
						refreshing = true;
						refreshStatus = formatRefreshProgress(
							status.completed,
							status.total,
							status.currentFeedName ?? ''
						);
					} else if (refreshing) {
						refreshing = false;
						refreshStatus = '';
						void reloadSidebar();
					}
				} else if (msg.type === 'refresh_start') {
					refreshing = true;
					refreshStatus = formatRefreshProgress(0, msg.total, '');
				} else if (msg.type === 'refresh_progress') {
					refreshing = true;
					refreshStatus = formatRefreshProgress(msg.completed, msg.total, msg.feedName ?? '');
				} else if (msg.type === 'refresh_done') {
					refreshing = false;
					refreshStatus = '';
					void reloadSidebar();
					if (msg.totalNewEntries > 0) {
						void loadEntries(false);
					}
				} else if (msg.type === 'entries_changed') {
					void reloadSidebar();
					if (msg.newEntries > 0 && entries.length === 0) {
						void loadEntries(false);
					}
				}
			} catch {
				// ignore malformed event
			}
		};
		return () => es.close();
	});

	async function reloadSidebar() {
		const res = await fetch('/api/v1/sidebar');
		if (res.ok) {
			sidebar = await res.json();
		}
	}

	async function loadEntries(append = false) {
		loadingEntries = true;
		try {
			const params = new URLSearchParams({
				scope,
				state: stateFilter,
				search: appliedSearch,
				sort: sortBy,
				order: sortOrder,
				limit: String(data.user.preferences.postsPerPage || 50),
				offset: append ? String(entries.length) : '0'
			});
			const res = await fetch(`/api/v1/entries?${params.toString()}`);
			if (res.ok) {
				const payload = await res.json();
				entries = append ? [...entries, ...payload.items] : payload.items;
				hasMore = payload.hasMore;
				if (!append && listScrollEl) {
					listScrollEl.scrollTop = 0;
				}
			}
		} finally {
			loadingEntries = false;
		}
	}

	function handleCategoryDragStart(ev: DragEvent, catId: number) {
		draggedFeed = null;
		draggedCatId = catId;
		if (ev.dataTransfer) {
			ev.dataTransfer.effectAllowed = 'move';
			ev.dataTransfer.setData('text/plain', `cat:${catId}`);
		}
	}

	function handleFeedDragStart(ev: DragEvent, feed: SidebarFeed) {
		ev.stopPropagation();
		draggedCatId = null;
		draggedFeed = { id: feed.id, fromCategoryId: feed.categoryId };
		if (ev.dataTransfer) {
			ev.dataTransfer.effectAllowed = 'move';
			ev.dataTransfer.setData('text/plain', `feed:${feed.id}`);
		}
	}

	function handleCategoryDragOver(ev: DragEvent, targetCatId: number) {
		if (draggedFeed !== null) {
			if (draggedFeed.fromCategoryId === targetCatId) return;
			ev.preventDefault();
			if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
			feedDropCategoryId = targetCatId;
			return;
		}
		if (draggedCatId === null || draggedCatId === targetCatId) return;
		ev.preventDefault();
		if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
		const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect();
		const placement = ev.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
		if (dropTargetCat?.id !== targetCatId || dropTargetCat.placement !== placement) {
			dropTargetCat = { id: targetCatId, placement };
		}
	}

	function handleCategoryDragEnd() {
		draggedCatId = null;
		dropTargetCat = null;
		draggedFeed = null;
		feedDropCategoryId = null;
	}

	async function handleCategoryDrop(ev: DragEvent, targetCatId: number) {
		ev.preventDefault();

		if (draggedFeed !== null) {
			const moved = draggedFeed;
			draggedFeed = null;
			feedDropCategoryId = null;
			if (moved.fromCategoryId === targetCatId) return;

			// Optimistically move feed to target category
			let movedFeedObj: SidebarFeed | null = null;
			const stripped = sidebar.categories.map((c) => {
				const found = c.feeds.find((f) => f.id === moved.id);
				if (found) movedFeedObj = { ...found, categoryId: targetCatId };
				return found ? { ...c, feeds: c.feeds.filter((f) => f.id !== moved.id) } : c;
			});
			if (movedFeedObj) {
				const fObj = movedFeedObj;
				sidebar = {
					...sidebar,
					categories: stripped.map((c) =>
						c.id === targetCatId ? { ...c, feeds: [...c.feeds, fObj] } : c
					)
				};
			}

			await fetch(`/api/v1/feeds/${moved.id}`, {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ categoryId: targetCatId })
			});
			await reloadSidebar();
			return;
		}

		const sourceId = draggedCatId;
		const placement = dropTargetCat?.id === targetCatId ? dropTargetCat.placement : 'after';
		draggedCatId = null;
		dropTargetCat = null;

		if (sourceId === null || sourceId === targetCatId) return;

		const current = sidebar.categories;
		const draggedItem = current.find((c) => c.id === sourceId);
		if (!draggedItem) return;

		const remaining = current.filter((c) => c.id !== sourceId);
		const targetIdx = remaining.findIndex((c) => c.id === targetCatId);
		if (targetIdx === -1) return;

		const insertAt = placement === 'before' ? targetIdx : targetIdx + 1;
		const reordered = [
			...remaining.slice(0, insertAt),
			draggedItem,
			...remaining.slice(insertAt)
		].map((c, idx) => ({ ...c, position: idx + 1 }));

		sidebar = { ...sidebar, categories: reordered };

		await fetch('/api/v1/categories', {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ order: reordered.map((c) => c.id) })
		});
	}

	$effect(() => {
		if (feedMenu?.fromKeyboard && feedMenuEl) {
			const first = feedMenuEl.querySelector<HTMLElement>('[role="menuitem"]');
			first?.focus({ preventScroll: true });
		}
	});

	function closeFeedMenu(restoreFocus = false) {
		const trigger = feedMenu?.triggerEl ?? null;
		feedMenu = null;
		if (restoreFocus && trigger) {
			trigger.focus({ preventScroll: true });
		}
	}

	function openFeedMenuAt(
		feed: SidebarFeed,
		clientX: number,
		clientY: number,
		triggerEl: HTMLElement | null,
		fromKeyboard: boolean
	) {
		const menuW = 188;
		const menuH = 248;
		const x = Math.max(8, Math.min(clientX, window.innerWidth - menuW - 8));
		const y = Math.max(8, Math.min(clientY, window.innerHeight - menuH - 8));
		feedMenu = { feed, x, y, triggerEl, fromKeyboard };
	}

	function openFeedButtonMenu(ev: MouseEvent, feed: SidebarFeed) {
		ev.stopPropagation();
		const btn = ev.currentTarget as HTMLElement;
		if (feedMenu?.feed.id === feed.id) {
			closeFeedMenu(ev.detail === 0);
			return;
		}
		const rect = btn.getBoundingClientRect();
		openFeedMenuAt(feed, rect.left, rect.bottom + 4, btn, ev.detail === 0);
	}

	function handleFeedMenuKeydown(ev: KeyboardEvent) {
		if (!feedMenuEl) return;
		if (ev.key === 'Escape') {
			ev.preventDefault();
			ev.stopPropagation();
			closeFeedMenu(true);
			return;
		}
		if (ev.key === 'Tab') {
			closeFeedMenu(false);
			return;
		}
		if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(ev.key)) return;
		const items = [...feedMenuEl.querySelectorAll<HTMLElement>('[role="menuitem"]')];
		if (items.length === 0) return;
		const currentIdx = items.indexOf(document.activeElement as HTMLElement);
		let nextIdx = 0;
		if (ev.key === 'Home') nextIdx = 0;
		else if (ev.key === 'End') nextIdx = items.length - 1;
		else if (ev.key === 'ArrowDown') nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % items.length;
		else nextIdx = currentIdx <= 0 ? items.length - 1 : currentIdx - 1;
		ev.preventDefault();
		items[nextIdx].focus({ preventScroll: true });
	}

	async function refreshSingleFeed(feed: SidebarFeed) {
		feedMenu = null;
		refreshing = true;
		refreshStatus = feed.name;
		try {
			await fetch(`/api/v1/feeds/${feed.id}`, { method: 'POST' });
			await Promise.all([reloadSidebar(), loadEntries(false)]);
		} finally {
			refreshing = false;
			refreshStatus = '';
		}
	}

	async function markFeedAllRead(feed: SidebarFeed) {
		feedMenu = null;
		await fetch('/api/v1/entries', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ scope: `f:${feed.id}` })
		});
		await Promise.all([reloadSidebar(), loadEntries(false)]);
	}

	async function toggleMuteFeed(feed: SidebarFeed) {
		feedMenu = null;
		await fetch(`/api/v1/feeds/${feed.id}`, {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ muted: !feed.muted })
		});
		await reloadSidebar();
	}

	async function confirmDeleteFeed() {
		if (!pendingDeleteFeed) return;
		const deleting = pendingDeleteFeed;
		pendingDeleteFeed = null;
		await fetch(`/api/v1/feeds/${deleting.id}`, { method: 'DELETE' });
		if (scope === `f:${deleting.id}`) {
			scope = 'a';
			selectedId = null;
		}
		await Promise.all([reloadSidebar(), loadEntries(false)]);
	}

	function selectScope(nextScope: string) {
		scope = nextScope;
		if (nextScope === 's') {
			stateFilter = 'favorites';
		}
		selectedId = null;
		mobilePane = 'list';
		void loadEntries(false);
	}

	function changeStateFilter(next: 'unread' | 'all' | 'favorites') {
		stateFilter = next;
		if (next !== 'favorites' && scope === 's') {
			scope = 'a';
		}
		selectedId = null;
		void loadEntries(false);
	}

	function applySearch() {
		appliedSearch = searchInput.trim();
		selectedId = null;
		void loadEntries(false);
	}

	function clearSearch() {
		searchInput = '';
		appliedSearch = '';
		void loadEntries(false);
	}

	async function selectEntry(entry: EntryListItem) {
		selectedId = entry.id;
		mobilePane = 'article';
		if (data.user.preferences.markWhen.article && !entry.isRead) {
			await setReadState([entry.id], true);
		}
	}

	async function setReadState(ids: string[], isRead: boolean) {
		const idSet = new Set(ids);
		entries = entries.map((e) => (idSet.has(e.id) ? { ...e, isRead } : e));

		await fetch('/api/v1/entries', {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ ids, isRead })
		});
		await reloadSidebar();
	}

	async function setFavoriteState(ids: string[], isFavorite: boolean) {
		const idSet = new Set(ids);
		entries = entries.map((e) => (idSet.has(e.id) ? { ...e, isFavorite } : e));

		await fetch('/api/v1/entries', {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ ids, isFavorite })
		});
		await reloadSidebar();
	}

	async function markAllRead(olderDays?: number) {
		const beforeDate = olderDays
			? new Date(Date.now() - olderDays * 24 * 60 * 60 * 1000).toISOString()
			: undefined;

		await fetch('/api/v1/entries', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ scope, beforeDate })
		});
		await Promise.all([reloadSidebar(), loadEntries(false)]);
	}

	async function toggleLabelOnEntry(entry: EntryListItem, labelId: number) {
		const hasLabel = entry.labelIds.includes(labelId);
		const nextLabels = hasLabel
			? entry.labelIds.filter((id) => id !== labelId)
			: [...entry.labelIds, labelId];

		entries = entries.map((e) => (e.id === entry.id ? { ...e, labelIds: nextLabels } : e));

		await fetch(`/api/v1/entries/${entry.id}/labels`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ labelId, attach: !hasLabel })
		});
		await reloadSidebar();
	}

	async function triggerRefresh() {
		if (refreshing) return;
		refreshing = true;
		try {
			const payload: Record<string, number> = {};
			if (scope.startsWith('f:')) payload.feedId = Number(scope.slice(2));
			else if (scope.startsWith('c:')) payload.categoryId = Number(scope.slice(2));

			const res = await fetch('/api/v1/feeds/refresh', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(payload)
			});
			if (!res.ok) {
				refreshing = false;
				refreshStatus = '';
				return;
			}
			const result = await res.json().catch(() => null);
			if (!result?.running) {
				refreshing = false;
				refreshStatus = '';
				return;
			}
			refreshStatus = formatRefreshProgress(
				result.completed,
				result.total,
				result.currentFeedName ?? ''
			);
		} catch {
			refreshing = false;
			refreshStatus = '';
		}
	}

	async function handleAddFeed(e: SubmitEvent) {
		e.preventDefault();
		addFeedError = '';
		addingFeed = true;
		try {
			const res = await fetch('/api/v1/feeds', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					url: newFeedUrl.trim(),
					categoryId: newFeedCategoryId ? Number(newFeedCategoryId) : undefined
				})
			});
			const payload = await res.json();
			if (!res.ok) {
				addFeedError = payload.error ?? 'Failed to add feed';
				return;
			}
			newFeedUrl = '';
			addFeedOpen = false;
			await Promise.all([reloadSidebar(), loadEntries(false)]);
		} finally {
			addingFeed = false;
		}
	}

	async function handleSaveQuery(e: SubmitEvent) {
		e.preventDefault();
		if (!newQueryName.trim()) return;
		const res = await fetch('/api/v1/queries', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				name: newQueryName.trim(),
				scope: scope.startsWith('q:') ? 'a' : scope,
				searchQuery: appliedSearch || searchInput.trim(),
				stateFilter,
				sortBy,
				sortOrder,
				shareRss: newQueryShareRss,
				shareOpml: newQueryShareRss
			})
		});
		if (res.ok) {
			newQueryName = '';
			newQueryShareRss = false;
			saveQueryOpen = false;
			await reloadSidebar();
		}
	}

	async function handleCreateLabel(e: SubmitEvent) {
		e.preventDefault();
		if (!newLabelName.trim()) return;
		const res = await fetch('/api/v1/labels', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ name: newLabelName.trim() })
		});
		if (res.ok) {
			newLabelName = '';
			newLabelOpen = false;
			await reloadSidebar();
		}
	}

	async function runPluginEntryAction(action: ActiveEntryAction, entry: EntryListItem) {
		const key = `${action.pluginId}:${action.actionId}`;
		if (runningActionKey) return;
		runningActionKey = key;
		actionToast = '';
		try {
			const res = await fetch(
				`/api/v1/plugins/${encodeURIComponent(action.pluginId)}/actions/${encodeURIComponent(action.actionId)}`,
				{
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ entryId: entry.id })
				}
			);
			const payload = await res.json().catch(() => null);
			if (!res.ok) {
				actionToast = payload?.error ?? 'Action failed';
				setTimeout(() => (actionToast = ''), 3000);
				return;
			}
			const result = (payload?.result ?? {}) as PluginEntryActionResult;
			if (result.replaceContentHtml !== undefined) {
				entries = entries.map((e) =>
					e.id === entry.id ? { ...e, contentHtml: result.replaceContentHtml! } : e
				);
			}
			if (result.card) {
				actionCard = { entryId: entry.id, ...result.card };
			}
			if (result.openUrl) {
				window.open(result.openUrl, '_blank', 'noopener,noreferrer');
			}
			if (result.toast) {
				actionToast = result.toast;
				setTimeout(() => (actionToast = ''), 2500);
			}
		} finally {
			runningActionKey = null;
		}
	}

	async function shareArticle(target: { type: string; customUrl: string | null }, entry: EntryListItem) {
		const url = buildShareUrl(target.type, target.customUrl, {
			id: entry.id,
			link: entry.link,
			title: entry.title
		});
		if (target.type === 'clipboard') {
			await navigator.clipboard.writeText(url);
			copiedToast = true;
			setTimeout(() => (copiedToast = false), 1500);
			return;
		}
		window.open(url, '_blank', 'noopener,noreferrer');
	}

	function formatRelativeTime(iso: string): string {
		const diffSec = Math.floor((Date.now() - Date.parse(iso)) / 1000);
		if (diffSec < 60) return data.locale === 'zh-CN' ? '刚刚' : 'now';
		if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
		if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h`;
		if (diffSec < 86_400 * 30) return `${Math.floor(diffSec / 86_400)}d`;
		return new Date(iso).toLocaleDateString(data.locale);
	}

	// Drag-resize helper for three-pane splitters
	function startResize(which: 'sidebar' | 'list', startEvent: PointerEvent) {
		const startX = startEvent.clientX;
		const initial = which === 'sidebar' ? sidebarWidth : listWidth;

		const onMove = (ev: PointerEvent) => {
			const delta = ev.clientX - startX;
			if (which === 'sidebar') {
				sidebarWidth = Math.max(190, Math.min(380, initial + delta));
			} else {
				listWidth = Math.max(260, Math.min(520, initial + delta));
			}
		};

		const onUp = () => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
			void fetch('/api/v1/preferences', {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ paneWidths: { sidebar: sidebarWidth, list: listWidth } })
			});
		};

		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
	}

	// Infinite scroll + optional mark-on-scroll
	function handleListScroll() {
		if (!listScrollEl) return;
		const { scrollTop, clientHeight, scrollHeight } = listScrollEl;
		if (hasMore && !loadingEntries && scrollTop + clientHeight >= scrollHeight - 240) {
			void loadEntries(true);
		}
	}

	// Keyboard shortcuts (FreshRSS compatible, IME-safe per modern-web-guides)
	function handleKeydown(ev: KeyboardEvent) {
		if (ev.isComposing || ev.keyCode === 229) return;
		if (ev.key === 'Escape' && feedMenu) {
			ev.preventDefault();
			closeFeedMenu(true);
			return;
		}
		const target = ev.target as HTMLElement | null;
		const inInput =
			target &&
			(target.tagName === 'INPUT' ||
				target.tagName === 'TEXTAREA' ||
				target.tagName === 'SELECT' ||
				target.isContentEditable);

		if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
			ev.preventDefault();
			searchInputEl?.focus();
			return;
		}
		if (inInput) {
			if (ev.key === 'Escape') target.blur();
			return;
		}
		if (ev.metaKey || ev.ctrlKey || ev.altKey) return;

		const key = ev.key === ' ' ? 'space' : ev.key.toLowerCase();
		const sc = data.user.preferences.shortcuts;
		const idx = selectedId ? entries.findIndex((e) => e.id === selectedId) : -1;

		if (key === sc.next_entry || key === 'arrowdown') {
			ev.preventDefault();
			const next = entries[idx + 1] ?? entries[0];
			if (next) void selectEntry(next);
		} else if (key === sc.prev_entry || key === 'arrowup') {
			ev.preventDefault();
			const prev = idx > 0 ? entries[idx - 1] : entries[0];
			if (prev) void selectEntry(prev);
		} else if (key === sc.next_unread_entry) {
			ev.preventDefault();
			const nextUnread = entries.slice(idx + 1).find((e) => !e.isRead);
			if (nextUnread) void selectEntry(nextUnread);
		} else if (key === sc.first_entry) {
			ev.preventDefault();
			if (entries[0]) void selectEntry(entries[0]);
		} else if (key === sc.last_entry) {
			ev.preventDefault();
			if (entries.length > 0) void selectEntry(entries[entries.length - 1]);
		} else if (key === sc.mark_read && selectedEntry) {
			ev.preventDefault();
			void setReadState([selectedEntry.id], !selectedEntry.isRead);
		} else if (key === sc.mark_favorite && selectedEntry) {
			ev.preventDefault();
			void setFavoriteState([selectedEntry.id], !selectedEntry.isFavorite);
		} else if (key === sc.go_website && selectedEntry?.link) {
			ev.preventDefault();
			window.open(selectedEntry.link, '_blank', 'noopener,noreferrer');
			if (data.user.preferences.markWhen.site && !selectedEntry.isRead) {
				void setReadState([selectedEntry.id], true);
			}
		} else if (key === sc.actualize) {
			ev.preventDefault();
			void triggerRefresh();
		} else if (key === sc.focus_search) {
			ev.preventDefault();
			searchInputEl?.focus();
		} else if (key === sc.toggle_aside) {
			ev.preventDefault();
			sidebarCollapsed = !sidebarCollapsed;
		} else if (key === ',') {
			ev.preventDefault();
			void goto('/settings/general');
		} else if (key === sc.auto_share && selectedEntry && sidebar.shareTargets[0]) {
			ev.preventDefault();
			void shareArticle(sidebar.shareTargets[0], selectedEntry);
		}
	}

	function handleSearchKeydown(ev: KeyboardEvent) {
		if (ev.key === 'Enter') {
			ev.preventDefault();
			if (ev.isComposing || ev.keyCode === 229) return;
			applySearch();
		}
	}

	function handleSplitterKeydown(which: 'sidebar' | 'list', ev: KeyboardEvent) {
		const step = ev.shiftKey ? 32 : 12;
		if (ev.key === 'ArrowLeft') {
			ev.preventDefault();
			if (which === 'sidebar') sidebarWidth = Math.max(190, sidebarWidth - step);
			else listWidth = Math.max(260, listWidth - step);
		} else if (ev.key === 'ArrowRight') {
			ev.preventDefault();
			if (which === 'sidebar') sidebarWidth = Math.min(380, sidebarWidth + step);
			else listWidth = Math.min(520, listWidth + step);
		} else {
			return;
		}
		void fetch('/api/v1/preferences', {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ paneWidths: { sidebar: sidebarWidth, list: listWidth } })
		});
	}
</script>

<svelte:head>
	<title>{selectedEntry ? `${selectedEntry.title} | ${data.instanceTitle}` : data.instanceTitle}</title>
</svelte:head>

<svelte:window
	onkeydown={handleKeydown}
	onclick={() => {
		if (feedMenu) feedMenu = null;
	}}
/>

<div class="flex h-screen w-screen overflow-hidden bg-background text-foreground">
	<!-- Pane 1: Left Subscription Navigation -->
	{#if !sidebarCollapsed}
		<aside
			style="width: {sidebarWidth}px"
			class="shrink-0 flex-col border-r border-border bg-sidebar text-sidebar-foreground {mobilePane ===
			'sidebar'
				? 'flex w-full md:flex'
				: 'hidden md:flex'}"
		>
			<div class="flex h-11 items-center justify-between border-b border-sidebar-border px-2.5">
				<span class="truncate text-sm font-semibold tracking-tight">{data.instanceTitle}</span>
				<div class="flex items-center gap-0.5">
					<Button
						variant="ghost"
						size="icon-sm"
						onclick={triggerRefresh}
						disabled={refreshing}
						title={t.common.refresh}
						aria-label={t.common.refresh}
					>
						<RefreshCw class="size-4 {refreshing ? 'motion-safe:animate-spin' : ''}" aria-hidden="true" />
					</Button>
					<Button
						variant="ghost"
						size="icon-sm"
						onclick={() => (addFeedOpen = true)}
						title={t.subscriptions.addFeed}
						aria-label={t.subscriptions.addFeed}
					>
						<Plus class="size-4" aria-hidden="true" />
					</Button>
					<Button
						variant="ghost"
						size="icon-sm"
						href="/subscriptions"
						title={t.common.subscriptions}
						aria-label={t.common.subscriptions}
					>
						<FolderCog class="size-4" aria-hidden="true" />
					</Button>
				</div>
			</div>

			<div
				aria-live="polite"
				class="truncate border-b border-sidebar-border px-3 py-1 text-xs text-muted-foreground {refreshing &&
				refreshStatus
					? ''
					: 'sr-only'}"
			>
				{refreshing ? refreshStatus : ''}
			</div>

			<nav aria-label={t.reader.feeds} class="flex-1 overflow-y-auto px-2 py-2 text-[13px] select-none">
				<!-- Fixed Views -->
				<div class="space-y-0.5">
					<button
						type="button"
						aria-current={scope === 'a' ? 'page' : undefined}
						onclick={() => selectScope('a')}
						class="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left transition-colors {scope ===
						'a'
							? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
							: 'hover:bg-sidebar-accent/60'}"
					>
						<span class="flex items-center gap-2 truncate">
							<Inbox class="size-4 shrink-0 text-muted-foreground" />
							<span class="truncate">{t.reader.allArticles}</span>
						</span>
						{#if sidebar.totalUnread > 0}
							<span class="text-xs tabular-nums text-muted-foreground">{sidebar.totalUnread}</span>
						{/if}
					</button>

					<button
						type="button"
						onclick={() => selectScope('i')}
						class="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left transition-colors {scope ===
						'i'
							? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
							: 'hover:bg-sidebar-accent/60'}"
					>
						<span class="flex items-center gap-2 truncate">
							<Rss class="size-4 shrink-0 text-muted-foreground" />
							<span class="truncate">{t.reader.important}</span>
						</span>
						{#if sidebar.importantUnread > 0}
							<span class="text-xs tabular-nums text-muted-foreground">
								{sidebar.importantUnread}
							</span>
						{/if}
					</button>

					<button
						type="button"
						onclick={() => selectScope('s')}
						class="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left transition-colors {scope ===
						's'
							? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
							: 'hover:bg-sidebar-accent/60'}"
					>
						<span class="flex items-center gap-2 truncate">
							<Star class="size-4 shrink-0 text-muted-foreground" />
							<span class="truncate">{t.reader.favorites}</span>
						</span>
						{#if sidebar.favoritesCount > 0}
							<span class="text-xs tabular-nums text-muted-foreground">
								{sidebar.favoritesCount}
							</span>
						{/if}
					</button>
				</div>

				<!-- Saved Queries -->
				{#if sidebar.savedQueries.length > 0}
					<Separator class="my-2.5" />
					<div class="mb-1 px-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
						{t.reader.savedQueries}
					</div>
					<div class="space-y-0.5">
						{#each sidebar.savedQueries as q (q.id)}
							<button
								type="button"
								onclick={() => selectScope(`q:${q.id}`)}
								class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left transition-colors {scope ===
								`q:${q.id}`
									? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
									: 'hover:bg-sidebar-accent/60'}"
							>
								<Search class="size-3.5 shrink-0 text-muted-foreground" />
								<span class="truncate">{q.name}</span>
							</button>
						{/each}
					</div>
				{/if}

				<!-- Labels -->
				<Separator class="my-2.5" />
				<div class="mb-1 flex items-center justify-between px-2">
					<span class="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
						{t.reader.labels}
					</span>
					<button
						type="button"
						onclick={() => (newLabelOpen = true)}
						class="text-muted-foreground hover:text-foreground"
						title={t.reader.newLabel}
					>
						<Plus class="size-3.5" />
					</button>
				</div>
				{#if sidebar.labels.length > 0}
					<div class="space-y-0.5">
						{#each sidebar.labels as l (l.id)}
							<button
								type="button"
								onclick={() => selectScope(`t:${l.id}`)}
								class="flex w-full items-center justify-between rounded-md px-2 py-1 text-left transition-colors {scope ===
								`t:${l.id}`
									? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
									: 'hover:bg-sidebar-accent/60'}"
							>
								<span class="flex items-center gap-2 truncate">
									<Tag class="size-3.5 shrink-0 text-muted-foreground" />
									<span class="truncate">{l.name}</span>
								</span>
								{#if l.unreadCount > 0}
									<span class="text-xs tabular-nums text-muted-foreground">{l.unreadCount}</span>
								{/if}
							</button>
						{/each}
					</div>
				{/if}

				<!-- Categories & Feeds Tree -->
				<Separator class="my-2.5" />
				<div class="mb-1 px-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
					{t.reader.feeds}
				</div>

				<div role="list" class="space-y-1">
					{#each sidebar.categories as cat (cat.id)}
						{@const visibleFeeds =
							stateFilter === 'unread'
								? cat.feeds.filter((f) => f.unreadCount > 0 || scope === `f:${f.id}`)
								: stateFilter === 'favorites'
									? cat.feeds.filter((f) => f.favoriteCount > 0 || scope === `f:${f.id}`)
									: cat.feeds}
						{@const catBadgeCount =
							stateFilter === 'favorites' ? cat.favoriteCount : cat.unreadCount}
						{@const showCategory =
							stateFilter === 'all' ||
							visibleFeeds.length > 0 ||
							catBadgeCount > 0 ||
							scope === `c:${cat.id}`}
						{#if showCategory}
							<div
								role="listitem"
								ondragover={(e) => handleCategoryDragOver(e, cat.id)}
								ondrop={(e) => handleCategoryDrop(e, cat.id)}
								class="rounded-md transition-opacity {draggedCatId === cat.id ? 'opacity-45' : ''} {feedDropCategoryId ===
								cat.id
									? 'bg-sidebar-accent/80 ring-1 ring-primary'
									: ''} {dropTargetCat?.id === cat.id
									? dropTargetCat.placement === 'before'
										? 'shadow-[inset_0_2px_0_0_var(--color-primary)]'
										: 'shadow-[inset_0_-2px_0_0_var(--color-primary)]'
									: ''}"
							>
								<div
									draggable="true"
									role="presentation"
									ondragstart={(e) => handleCategoryDragStart(e, cat.id)}
									ondragend={handleCategoryDragEnd}
									class="flex cursor-grab items-center justify-between rounded-md px-1 py-1 transition-colors active:cursor-grabbing {scope ===
									`c:${cat.id}`
										? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
										: 'hover:bg-sidebar-accent/60'}"
								>
									<button
										type="button"
										aria-expanded={!collapsedCategories[cat.id]}
										aria-label={formatCategoryName(cat.name, t)}
										onclick={() =>
											(collapsedCategories[cat.id] = !collapsedCategories[cat.id])}
										class="p-0.5 text-muted-foreground hover:text-foreground"
									>
										{#if collapsedCategories[cat.id]}
											<ChevronRight class="size-3.5" />
										{:else}
											<ChevronDown class="size-3.5" />
										{/if}
									</button>
									<button
										type="button"
										onclick={() => selectScope(`c:${cat.id}`)}
										class="flex min-w-0 flex-1 items-center justify-between px-1 text-left"
									>
										<span class="truncate font-medium">{formatCategoryName(cat.name, t)}</span>
										{#if catBadgeCount > 0}
											<span class="ml-2 text-xs tabular-nums text-muted-foreground">
												{catBadgeCount}
											</span>
										{/if}
									</button>
								</div>

								{#if !collapsedCategories[cat.id] && visibleFeeds.length > 0}
									<div class="mt-0.5 space-y-0.5 pl-4">
										{#each visibleFeeds as feed (feed.id)}
											{@const feedBadgeCount =
												stateFilter === 'favorites' ? feed.favoriteCount : feed.unreadCount}
											{@const menuOpenForFeed = feedMenu?.feed.id === feed.id}
											<div
												draggable="true"
												role="presentation"
												ondragstart={(e) => handleFeedDragStart(e, feed)}
												ondragend={handleCategoryDragEnd}
												class="group flex items-center justify-between rounded-md transition-colors duration-150 {draggedFeed?.id ===
												feed.id
													? 'opacity-45'
													: ''} {scope === `f:${feed.id}`
													? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
													: menuOpenForFeed
														? 'bg-sidebar-accent/70'
														: 'hover:bg-sidebar-accent/70'}"
											>
												<button
													type="button"
													onclick={() => selectScope(`f:${feed.id}`)}
													title={feed.inError ? (feed.lastError ?? feed.url) : feed.name}
													class="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1 pr-1 pl-2 text-left"
												>
													{#if data.user.preferences.showFavicons && feed.faviconHash}
														<img
															src="/api/favicons/{feed.faviconHash}"
															alt=""
															class="size-3.5 shrink-0 rounded-xs object-contain"
														/>
													{:else}
														<Rss class="size-3.5 shrink-0 text-muted-foreground" />
													{/if}
													<span class="truncate {feed.muted ? 'opacity-50' : ''}">
														{feed.name}
													</span>
													{#if feed.inError}
														<span class="size-1.5 shrink-0 rounded-full bg-destructive"></span>
													{/if}
												</button>
												<div class="relative flex shrink-0 items-center pr-1">
													{#if feedBadgeCount > 0}
														<span
															class="px-1 text-xs tabular-nums text-muted-foreground transition-opacity duration-150 {menuOpenForFeed
																? 'opacity-0'
																: 'group-hover:opacity-0 group-focus-within:opacity-0 [@media(hover:none)]:hidden'}"
														>
															{feedBadgeCount}
														</span>
													{/if}
													<button
														type="button"
														aria-haspopup="menu"
														aria-expanded={menuOpenForFeed}
														onclick={(e) => openFeedButtonMenu(e, feed)}
														aria-label="{t.subscriptions.manageFeed}: {feed.name}"
														class="inline-flex size-5 cursor-pointer items-center justify-center rounded-xs text-muted-foreground transition-opacity duration-150 hover:bg-background/70 hover:text-foreground {feedBadgeCount > 0
															? 'absolute right-1 [@media(hover:none)]:static'
															: ''} {menuOpenForFeed
															? 'opacity-100'
															: 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100'}"
													>
														<MoreHorizontal class="size-3.5" aria-hidden="true" />
													</button>
												</div>
											</div>
										{/each}
									</div>
								{/if}
							</div>
						{/if}
					{/each}
				</div>
			</nav>

			<div class="flex h-10 items-center justify-between border-t border-sidebar-border px-3 text-xs">
				<span class="truncate font-medium text-muted-foreground">{data.user.username}</span>
				<div class="flex items-center gap-0.5">
					<Button
						variant="ghost"
						size="icon-sm"
						href="/settings"
						title={t.common.settings}
						aria-label={t.common.settings}
					>
						<Settings class="size-3.5" aria-hidden="true" />
					</Button>
					<form method="POST" action="/logout">
						<Button variant="ghost" size="icon-sm" type="submit" title={t.common.signOut}>
							<LogOut class="size-3.5" />
						</Button>
					</form>
				</div>
			</div>
		</aside>

		<!-- Splitter 1 -->
		<button
			type="button"
			role="slider"
			aria-orientation="vertical"
			aria-label={t.reader.feeds}
			aria-valuemin={190}
			aria-valuemax={380}
			aria-valuenow={sidebarWidth}
			onpointerdown={(e) => startResize('sidebar', e)}
			onkeydown={(e) => handleSplitterKeydown('sidebar', e)}
			class="hidden w-1 shrink-0 cursor-col-resize border-0 bg-transparent p-0 transition-colors hover:bg-ring/30 focus-visible:bg-ring/50 md:block"
		></button>
	{/if}

	<!-- Pane 2: Middle Article Stream -->
	<section
		style="width: {listWidth}px"
		class="shrink-0 flex-col border-r border-border bg-background {mobilePane === 'list'
			? 'flex w-full md:flex'
			: 'hidden md:flex'}"
	>
		<!-- Compact Filter / Sort / Mark Read Toolbar -->
		<header class="flex h-11 items-center justify-between gap-1 border-b border-border px-2">
			<div class="flex items-center gap-0.5">
				<Button
					variant="ghost"
					size="icon-sm"
					class="md:hidden"
					onclick={() => (mobilePane = 'sidebar')}
				>
					<PanelLeft class="size-4" />
				</Button>
				{#if sidebarCollapsed}
					<Button
						variant="ghost"
						size="icon-sm"
						class="hidden md:inline-flex"
						onclick={() => (sidebarCollapsed = false)}
					>
						<PanelLeft class="size-4" />
					</Button>
				{/if}

				<Button
					variant={stateFilter === 'unread' ? 'secondary' : 'ghost'}
					size="sm"
					onclick={() => changeStateFilter('unread')}
				>
					{t.reader.unread}
				</Button>
				<Button
					variant={stateFilter === 'all' ? 'secondary' : 'ghost'}
					size="sm"
					onclick={() => changeStateFilter('all')}
				>
					{t.reader.all}
				</Button>
				<Button
					variant={stateFilter === 'favorites' ? 'secondary' : 'ghost'}
					size="sm"
					onclick={() => changeStateFilter('favorites')}
				>
					{t.reader.favorites}
				</Button>
			</div>

			<div class="flex items-center gap-0.5">
				<DropdownMenu>
					<DropdownMenuTrigger>
						{#snippet child({ props })}
							<Button {...props} variant="ghost" size="icon-sm" title={t.reader.markAllRead}>
								<CheckCheck class="size-4" />
							</Button>
						{/snippet}
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						<DropdownMenuItem onclick={() => markAllRead()}>
							{t.reader.markAllRead}
						</DropdownMenuItem>
						<DropdownMenuItem onclick={() => markAllRead(1)}>
							{t.reader.olderThanDay}
						</DropdownMenuItem>
						<DropdownMenuItem onclick={() => markAllRead(7)}>
							{t.reader.olderThanWeek}
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			</div>
		</header>

		<!-- BooleanSearch Bar (IME-safe) -->
		<form
			onsubmit={(e) => {
				e.preventDefault();
				applySearch();
			}}
			class="flex items-center gap-1 border-b border-border px-2 py-1.5"
		>
			<div class="relative flex-1">
				<label for="entry-search" class="sr-only">{t.common.search}</label>
				<Search
					aria-hidden="true"
					class="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
				/>
				<input
					id="entry-search"
					type="search"
					bind:this={searchInputEl}
					bind:value={searchInput}
					onkeydown={handleSearchKeydown}
					placeholder={t.reader.searchPlaceholder}
					class="h-7 w-full rounded-md bg-muted/60 pr-7 pl-7 text-xs placeholder:text-muted-foreground focus:bg-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-ring"
				/>
				{#if searchInput || appliedSearch}
					<button
						type="button"
						aria-label={t.common.clear}
						onclick={clearSearch}
						class="absolute top-1/2 right-1.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
					>
						<X class="size-3.5" aria-hidden="true" />
					</button>
				{/if}
			</div>
			<button type="submit" class="sr-only">{t.common.search}</button>
			{#if appliedSearch || searchInput.trim()}
				<Button
					variant="ghost"
					size="icon-sm"
					type="button"
					onclick={() => (saveQueryOpen = true)}
					title={t.reader.saveQuery}
					aria-label={t.reader.saveQuery}
				>
					<BookmarkPlus class="size-3.5" aria-hidden="true" />
				</Button>
			{/if}
		</form>

		<!-- Scrollable Article Stream -->
		<div
			bind:this={listScrollEl}
			onscroll={handleListScroll}
			class="flex-1 divide-y divide-border overflow-y-auto"
		>
			{#if entries.length === 0 && !loadingEntries}
				<div class="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
					{t.reader.emptyList}
				</div>
			{:else}
				{#each entries as item, idx (item.id)}
					<button
						type="button"
						aria-current={selectedId === item.id ? 'true' : undefined}
						onclick={() => selectEntry(item)}
						class="flex w-full gap-2.5 px-3 py-2.5 text-left transition-colors {idx >= 12
							? 'article-list-item-deferred'
							: ''} {selectedId === item.id
							? 'bg-accent text-accent-foreground'
							: 'hover:bg-muted/50'}"
					>
						<div class="mt-1.5 shrink-0">
							{#if !item.isRead}
								<span class="block size-2 rounded-full bg-blue-500"></span>
							{:else}
								<span class="block size-2 rounded-full bg-transparent"></span>
							{/if}
						</div>

						<div class="min-w-0 flex-1">
							<div class="mb-0.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
								<span class="flex min-w-0 items-center gap-1.5">
									{#if data.user.preferences.showFavicons && item.feedFaviconHash}
										<img
											src="/api/favicons/{item.feedFaviconHash}"
											alt=""
											class="size-3 shrink-0 rounded-xs object-contain"
										/>
									{/if}
									<span class="truncate">{item.feedName}</span>
								</span>
								<span class="flex shrink-0 items-center gap-1 tabular-nums">
									{#if item.isFavorite}
										<Star class="size-3 fill-amber-400 text-amber-400" />
									{/if}
									{formatRelativeTime(item.publishedAt)}
								</span>
							</div>

							<div
								class="line-clamp-2 text-[13px] leading-snug {item.isRead
									? 'font-normal text-muted-foreground'
									: 'font-semibold text-foreground'}"
							>
								{item.title}
							</div>

							{#if data.user.preferences.showSummary && item.summary}
								<p class="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
									{item.summary}
								</p>
							{/if}
						</div>

						{#if data.user.preferences.showThumbnails && item.thumbnailUrl}
							<img
								src={item.thumbnailUrl}
								alt=""
								loading="lazy"
								class="mt-1 size-14 shrink-0 rounded-md object-cover bg-muted"
							/>
						{/if}
					</button>
				{/each}

				{#if hasMore}
					<div class="p-3 text-center">
						<Button
							variant="ghost"
							size="sm"
							disabled={loadingEntries}
							onclick={() => loadEntries(true)}
						>
							{loadingEntries ? t.common.loading : t.reader.loadMore}
						</Button>
					</div>
				{/if}
			{/if}
		</div>
	</section>

	<!-- Splitter 2 -->
	<button
		type="button"
		role="slider"
		aria-orientation="vertical"
		aria-label={t.reader.allArticles}
		aria-valuemin={260}
		aria-valuemax={520}
		aria-valuenow={listWidth}
		onpointerdown={(e) => startResize('list', e)}
		onkeydown={(e) => handleSplitterKeydown('list', e)}
		class="hidden w-1 shrink-0 cursor-col-resize border-0 bg-transparent p-0 transition-colors hover:bg-ring/30 focus-visible:bg-ring/50 md:block"
	></button>

	<!-- Pane 3: Right Reading Pane -->
	<main
		class="min-w-0 flex-1 flex-col bg-background {mobilePane === 'article'
			? 'flex w-full md:flex'
			: 'hidden md:flex'}"
	>
		{#if selectedEntry}
			<header class="flex h-11 shrink-0 items-center justify-between border-b border-border px-4">
				<div class="flex items-center gap-1">
					<Button
						variant="ghost"
						size="icon-sm"
						class="md:hidden"
						onclick={() => (mobilePane = 'list')}
					>
						<ArrowLeft class="size-4" />
					</Button>

					<Button
						variant="ghost"
						size="icon-sm"
						aria-pressed={selectedEntry.isRead}
						onclick={() => setReadState([selectedEntry.id], !selectedEntry.isRead)}
						title={selectedEntry.isRead ? t.reader.markUnread : t.reader.markRead}
						aria-label={selectedEntry.isRead ? t.reader.markUnread : t.reader.markRead}
					>
						{#if selectedEntry.isRead}
							<Circle class="size-4" aria-hidden="true" />
						{:else}
							<CircleDot class="size-4 text-blue-500" aria-hidden="true" />
						{/if}
					</Button>

					<Button
						variant="ghost"
						size="icon-sm"
						aria-pressed={selectedEntry.isFavorite}
						onclick={() => setFavoriteState([selectedEntry.id], !selectedEntry.isFavorite)}
						title={selectedEntry.isFavorite ? t.reader.unfavorite : t.reader.favorite}
						aria-label={selectedEntry.isFavorite ? t.reader.unfavorite : t.reader.favorite}
					>
						<Star
							aria-hidden="true"
							class="size-4 {selectedEntry.isFavorite
								? 'fill-amber-400 text-amber-400'
								: ''}"
						/>
					</Button>

					<!-- Labels Menu -->
					{#if sidebar.labels.length > 0}
						<DropdownMenu>
							<DropdownMenuTrigger>
								{#snippet child({ props })}
									<Button {...props} variant="ghost" size="icon-sm" title={t.reader.labels}>
										<Tag class="size-4" />
									</Button>
								{/snippet}
							</DropdownMenuTrigger>
							<DropdownMenuContent align="start">
								{#each sidebar.labels as l (l.id)}
									{@const active = selectedEntry.labelIds.includes(l.id)}
									<DropdownMenuItem onclick={() => toggleLabelOnEntry(selectedEntry, l.id)}>
										<Check class="mr-2 size-3.5 {active ? 'opacity-100' : 'opacity-0'}" />
										{l.name}
									</DropdownMenuItem>
								{/each}
							</DropdownMenuContent>
						</DropdownMenu>
					{/if}

					<!-- Share Menu -->
					{#if sidebar.shareTargets.length > 0}
						<DropdownMenu>
							<DropdownMenuTrigger>
								{#snippet child({ props })}
									<Button {...props} variant="ghost" size="icon-sm" title={t.reader.share}>
										<Share2 class="size-4" />
									</Button>
								{/snippet}
							</DropdownMenuTrigger>
							<DropdownMenuContent align="start">
								{#each sidebar.shareTargets as st (st.id)}
									<DropdownMenuItem onclick={() => shareArticle(st, selectedEntry)}>
										{st.name}
									</DropdownMenuItem>
								{/each}
							</DropdownMenuContent>
						</DropdownMenu>
					{/if}

					<!-- Plugin Entry Actions -->
					{#if sidebar.entryActions.length > 0}
						<Separator orientation="vertical" class="mx-1 h-4" />
						{#each sidebar.entryActions as act (`${act.pluginId}:${act.actionId}`)}
							{@const actKey = `${act.pluginId}:${act.actionId}`}
							{@const actLabel = pickLocalized(act.label, data.locale)}
							<Button
								variant="ghost"
								size="icon-sm"
								disabled={runningActionKey !== null}
								onclick={() => runPluginEntryAction(act, selectedEntry)}
								title={actLabel}
								aria-label={actLabel}
							>
								{#if runningActionKey === actKey}
									<RefreshCw class="size-4 motion-safe:animate-spin" aria-hidden="true" />
								{:else if act.icon === 'file-text'}
									<FileText class="size-4" aria-hidden="true" />
								{:else if act.icon === 'send'}
									<Send class="size-4" aria-hidden="true" />
								{:else if act.icon === 'sparkles'}
									<Sparkles class="size-4" aria-hidden="true" />
								{:else if act.icon === 'globe'}
									<Globe class="size-4" aria-hidden="true" />
								{:else}
									<Zap class="size-4" aria-hidden="true" />
								{/if}
							</Button>
						{/each}
					{/if}

					<span aria-live="polite" class="ml-1 text-xs text-muted-foreground">
						{actionToast || (copiedToast ? t.common.copied : '')}
					</span>
				</div>

				{#if selectedEntry.link}
					<Button
						variant="ghost"
						size="sm"
						href={selectedEntry.link}
						target="_blank"
						rel="noopener noreferrer"
						onclick={() => {
							if (data.user.preferences.markWhen.site && !selectedEntry.isRead) {
								void setReadState([selectedEntry.id], true);
							}
						}}
					>
						<ExternalLink class="mr-1.5 size-3.5" />
						{t.reader.openOriginal}
					</Button>
				{/if}
			</header>

			<article bind:this={articleScrollEl} class="flex-1 overflow-y-auto px-6 py-8">
				<div class="mx-auto {contentWidthClass}">
					<div class="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
						<span class="font-medium text-foreground">{selectedEntry.feedName}</span>
						{#if selectedEntry.authors.length > 0}
							<span>·</span>
							<span>{selectedEntry.authors.join(', ')}</span>
						{/if}
						<span>·</span>
						<time datetime={selectedEntry.publishedAt}>
							{new Date(selectedEntry.publishedAt).toLocaleString(data.locale)}
						</time>
					</div>

					<h1 class="mb-6 text-2xl font-bold leading-tight tracking-tight">
						{#if selectedEntry.link}
							<a
								href={selectedEntry.link}
								target="_blank"
								rel="noopener noreferrer"
								class="hover:underline"
							>
								{selectedEntry.title}
							</a>
						{:else}
							{selectedEntry.title}
						{/if}
					</h1>

					{#if actionCard && actionCard.entryId === selectedEntry.id}
						<div class="mb-6 rounded-md border border-border bg-muted/40 p-4 text-sm">
							<div class="mb-1 flex items-center justify-between gap-2">
								<span class="font-medium">{actionCard.title}</span>
								<button
									type="button"
									aria-label={t.common.close}
									onclick={() => (actionCard = null)}
									class="text-muted-foreground hover:text-foreground"
								>
									<X class="size-3.5" aria-hidden="true" />
								</button>
							</div>
							<p class="whitespace-pre-wrap text-muted-foreground">{actionCard.body}</p>
							{#if actionCard.link}
								<a
									href={actionCard.link}
									target="_blank"
									rel="noopener noreferrer"
									class="mt-2 inline-block text-xs underline"
								>
									{actionCard.link}
								</a>
							{/if}
						</div>
					{/if}

					<!-- Enclosures (Podcast Audio / Video) -->
					{#if selectedEntry.enclosures.length > 0}
						<div class="mb-6 space-y-2">
							{#each selectedEntry.enclosures as enc (enc.url)}
								{#if enc.type?.startsWith('audio/')}
									<audio controls preload="none" src={enc.url} class="w-full"></audio>
								{:else if enc.type?.startsWith('video/')}
									<video controls preload="none" src={enc.url} class="max-h-96 w-full rounded-md">
										<track kind="captions" />
									</video>
								{/if}
							{/each}
						</div>
					{/if}

					<!-- Article Body -->
					<div class="article-prose prose prose-neutral max-w-none dark:prose-invert prose-img:rounded-md">
						{@html selectedEntry.contentHtml}
					</div>

					<!-- Tags & User Labels Footer -->
					{#if selectedEntry.articleTags.length > 0 || selectedEntry.labelIds.length > 0}
						<div class="mt-8 flex flex-wrap items-center gap-1.5 border-t border-border pt-4">
							{#each selectedEntry.labelIds as lid (lid)}
								{@const lbl = sidebar.labels.find((l) => l.id === lid)}
								{#if lbl}
									<span class="rounded-md bg-secondary px-2 py-0.5 text-xs font-medium">
										{lbl.name}
									</span>
								{/if}
							{/each}
							{#each selectedEntry.articleTags as tag (tag)}
								<button
									type="button"
									onclick={() => {
										searchInput = `#${tag}`;
										applySearch();
									}}
									class="rounded-md border border-border px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground"
								>
									#{tag}
								</button>
							{/each}
						</div>
					{/if}
				</div>
			</article>
		{:else}
			<header class="flex h-11 items-center border-b border-border px-4"></header>
			<div class="flex flex-1 items-center justify-center p-8 text-sm text-muted-foreground">
				{t.reader.emptyArticle}
			</div>
		{/if}
	</main>
</div>

<!-- Add Feed Dialog -->
<Dialog bind:open={addFeedOpen}>
	<DialogContent class="sm:max-w-md">
		<DialogHeader>
			<DialogTitle>{t.subscriptions.addFeed}</DialogTitle>
		</DialogHeader>
		<form onsubmit={handleAddFeed} class="space-y-4">
			<div class="space-y-1.5">
				<Label for="quickFeedUrl">{t.subscriptions.feedUrl}</Label>
				<Input
					id="quickFeedUrl"
					type="url"
					required
					placeholder="https://example.com/feed.xml"
					bind:value={newFeedUrl}
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="quickFeedCat">{t.subscriptions.category}</Label>
				<select
					id="quickFeedCat"
					bind:value={newFeedCategoryId}
					class="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
				>
					{#each sidebar.categories as cat (cat.id)}
						<option value={String(cat.id)}>{formatCategoryName(cat.name, t)}</option>
					{/each}
				</select>
			</div>
			{#if addFeedError}
				<p class="text-sm text-destructive">{addFeedError}</p>
			{/if}
			<DialogFooter>
				<Button type="button" variant="outline" onclick={() => (addFeedOpen = false)}>
					{t.common.cancel}
				</Button>
				<Button type="submit" disabled={addingFeed}>
					{addingFeed ? t.common.loading : t.common.add}
				</Button>
			</DialogFooter>
		</form>
	</DialogContent>
</Dialog>

<!-- Save Query Dialog -->
<Dialog bind:open={saveQueryOpen}>
	<DialogContent class="sm:max-w-sm">
		<DialogHeader>
			<DialogTitle>{t.reader.saveQuery}</DialogTitle>
		</DialogHeader>
		<form onsubmit={handleSaveQuery} class="space-y-4">
			<div class="space-y-1.5">
				<Label for="queryName">{t.subscriptions.feedName}</Label>
				<Input id="queryName" required bind:value={newQueryName} />
			</div>
			<label class="flex items-center gap-2 text-sm">
				<input type="checkbox" bind:checked={newQueryShareRss} />
				<span>RSS / Atom / OPML share token</span>
			</label>
			<DialogFooter>
				<Button type="button" variant="outline" onclick={() => (saveQueryOpen = false)}>
					{t.common.cancel}
				</Button>
				<Button type="submit">{t.common.save}</Button>
			</DialogFooter>
		</form>
	</DialogContent>
</Dialog>

<!-- New Label Dialog -->
<Dialog bind:open={newLabelOpen}>
	<DialogContent class="sm:max-w-xs">
		<DialogHeader>
			<DialogTitle>{t.reader.newLabel}</DialogTitle>
		</DialogHeader>
		<form onsubmit={handleCreateLabel} class="space-y-4">
			<Input required bind:value={newLabelName} placeholder={t.reader.newLabel} />
			<DialogFooter>
				<Button type="button" variant="outline" onclick={() => (newLabelOpen = false)}>
					{t.common.cancel}
				</Button>
				<Button type="submit">{t.common.create}</Button>
			</DialogFooter>
		</form>
	</DialogContent>
</Dialog>

<!-- Sidebar Feed Quick Action Menu -->
{#if feedMenu}
	{@const targetFeed = feedMenu.feed}
	<div
		bind:this={feedMenuEl}
		role="menu"
		aria-label={targetFeed.name}
		tabindex="-1"
		style="left: {feedMenu.x}px; top: {feedMenu.y}px"
		onclick={(e) => e.stopPropagation()}
		onkeydown={handleFeedMenuKeydown}
		class="fixed z-50 w-46 origin-top-left rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95 duration-100"
	>
		<button
			type="button"
			role="menuitem"
			onclick={() => refreshSingleFeed(targetFeed)}
			class="flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground focus-visible:outline-none"
		>
			<RefreshCw class="size-3.5 text-muted-foreground" aria-hidden="true" />
			<span>{t.common.refresh}</span>
		</button>
		<button
			type="button"
			role="menuitem"
			onclick={() => markFeedAllRead(targetFeed)}
			class="flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground focus-visible:outline-none"
		>
			<CheckCheck class="size-3.5 text-muted-foreground" aria-hidden="true" />
			<span>{t.reader.markAllRead}</span>
		</button>
		<a
			role="menuitem"
			href={targetFeed.website || targetFeed.url}
			target="_blank"
			rel="noopener noreferrer"
			onclick={() => closeFeedMenu(false)}
			class="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground focus-visible:outline-none"
		>
			<ExternalLink class="size-3.5 text-muted-foreground" aria-hidden="true" />
			<span>{t.reader.openWebsite}</span>
		</a>
		<a
			role="menuitem"
			href="/subscriptions/feeds/{targetFeed.id}"
			onclick={() => closeFeedMenu(false)}
			class="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground focus-visible:outline-none"
		>
			<SlidersHorizontal class="size-3.5 text-muted-foreground" aria-hidden="true" />
			<span>{t.subscriptions.manageFeed}</span>
		</a>
		<button
			type="button"
			role="menuitem"
			onclick={() => toggleMuteFeed(targetFeed)}
			class="flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground focus-visible:outline-none"
		>
			{#if targetFeed.muted}
				<PlayCircle class="size-3.5 text-muted-foreground" aria-hidden="true" />
				<span>{t.subscriptions.unmuteFeed}</span>
			{:else}
				<PauseCircle class="size-3.5 text-muted-foreground" aria-hidden="true" />
				<span>{t.subscriptions.muteFeed}</span>
			{/if}
		</button>
		<hr class="my-1 border-border" />
		<button
			type="button"
			role="menuitem"
			onclick={() => {
				pendingDeleteFeed = targetFeed;
				closeFeedMenu(false);
			}}
			class="flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs text-destructive hover:bg-destructive/10 focus-visible:bg-destructive/10 focus-visible:outline-none"
		>
			<Trash2 class="size-3.5" aria-hidden="true" />
			<span>{t.subscriptions.deleteFeed}</span>
		</button>
	</div>
{/if}

<!-- Delete Feed Confirmation Dialog -->
<Dialog
	open={pendingDeleteFeed !== null}
	onOpenChange={(open) => {
		if (!open) pendingDeleteFeed = null;
	}}
>
	<DialogContent class="sm:max-w-sm">
		<DialogHeader>
			<DialogTitle>{t.subscriptions.deleteFeed}: {pendingDeleteFeed?.name}</DialogTitle>
		</DialogHeader>
		<p class="text-sm text-muted-foreground">{t.subscriptions.confirmDeleteFeed}</p>
		<DialogFooter>
			<Button type="button" variant="outline" size="sm" onclick={() => (pendingDeleteFeed = null)}>
				{t.common.cancel}
			</Button>
			<Button type="button" variant="destructive" size="sm" onclick={confirmDeleteFeed}>
				{t.common.delete}
			</Button>
		</DialogFooter>
	</DialogContent>
</Dialog>
