import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createHomeFeedOperations } from '@/src/plugins/metadata/jiosaavn/home-feed-operations';
import type { JioSaavnClient } from '@/src/plugins/metadata/jiosaavn/client';
import {
	DEFAULT_HOME_FEED_PRIORITY,
	useSettingsStore,
} from '@/src/application/state/settings-store';
import { useTasteProfileStore } from '@/src/application/state/taste-profile-store';
import { useHistoryStore } from '@/src/application/state/history-store';
import { TrackId } from '@/src/domain/value-objects/track-id';
import { Duration } from '@/src/domain/value-objects/duration';

function makeClientMock() {
	const songA = {
		id: 'song-a',
		title: 'Song A',
		type: 'song',
		more_info: {
			artistMap: { primary_artists: [{ id: 'a1', name: 'Arijit Singh' }] },
			duration: '200',
		},
		image: 'https://example.com/a.jpg',
	};
	const songB = {
		id: 'song-b',
		title: 'Excluded Song B',
		type: 'song',
		more_info: {
			artistMap: { primary_artists: [{ id: 'a2', name: 'Blocked Artist' }] },
			duration: '200',
		},
		image: 'https://example.com/b.jpg',
	};

	return {
		getLaunchData: vi.fn().mockResolvedValue({
			collections: ['new_trending', 'charts'],
			modules: {
				new_trending: { source: 'new_trending', title: 'Trending Now', position: 1 },
				charts: { source: 'charts', title: 'Top Charts', position: 2 },
			},
			new_trending: [songA, songB],
			charts: [
				{
					id: 'chart-1',
					title: 'Top 50',
					type: 'playlist',
					image: 'https://example.com/c.jpg',
				},
			],
		}),
		getSongSuggestions: vi.fn().mockResolvedValue([songA, songB]),
		createTagStation: vi.fn().mockResolvedValue('station-123'),
		getRadioSongs: vi.fn().mockResolvedValue([songA]),
		getBrowseModules: vi.fn().mockResolvedValue({
			charts: [
				{
					id: 'chart-2',
					title: 'Viral Hits',
					type: 'playlist',
					image: 'https://example.com/v.jpg',
				},
			],
		}),
		getFeaturedPlaylists: vi.fn().mockResolvedValue({
			data: [
				{
					id: 'pl-1',
					title: 'Featured Mix',
					type: 'playlist',
					image: 'https://example.com/p.jpg',
				},
			],
			last_page: false,
		}),
		searchPlaylistsWeb: vi.fn().mockResolvedValue({ results: [] }),
		createArtistStation: vi.fn().mockResolvedValue('artist-station-1'),
	} as unknown as JioSaavnClient;
}

describe('JioSaavn createHomeFeedOperations', () => {
	beforeEach(() => {
		useTasteProfileStore.getState().resetTasteProfile();
		useHistoryStore.getState().clearHistory();
		useSettingsStore.getState().resetHomeFeedPriority();
	});

	it('respects user homeFeedPriority and pinned sections, and filters excluded tracks', async () => {
		useSettingsStore
			.getState()
			.setHomeFeedPriority([
				'top-charts',
				'trending-now',
				...DEFAULT_HOME_FEED_PRIORITY.filter(
					(s) => s !== 'top-charts' && s !== 'trending-now'
				),
			]);
		useTasteProfileStore.getState().excludeArtist('Blocked Artist');
		useHistoryStore.getState().addToHistory({
			id: TrackId.create('jiosaavn', 'seed-1'),
			title: 'Seed Track',
			artists: [{ id: 'a1', name: 'Arijit Singh' }],
			duration: Duration.fromSeconds(180),
			artwork: [],
			source: {
				type: 'streaming',
				sourcePlugin: 'jiosaavn',
				sourceId: 'seed-1',
				streamUrl: '',
				quality: 'high',
			},
			metadata: {},
		});

		const client = makeClientMock();
		const ops = createHomeFeedOperations(client);
		const result = await ops.getHomeFeed('hindi');

		expect(result.success).toBe(true);
		if (!result.success) return;

		expect(result.data.filterChips.length).toBeGreaterThan(0);
		expect(result.data.hasContinuation).toBe(true);

		const ids = result.data.sections.map((s) => s.id);
		expect(ids.indexOf('jiosaavn-charts')).toBeLessThan(ids.indexOf('jiosaavn-new-trending'));

		// Excluded artist's track must not appear in Trending Now or Recommended For You
		for (const section of result.data.sections) {
			for (const item of section.items) {
				if (item.type === 'track') {
					expect(item.data.title).not.toBe('Excluded Song B');
				}
			}
		}
	});

	it('applies mood filter chips via tag station and loads continuation pages', async () => {
		const client = makeClientMock();
		const ops = createHomeFeedOperations(client);

		const filtered = await ops.applyFilter('Chill', 'hindi');
		expect(filtered.success).toBe(true);
		if (filtered.success) {
			expect(filtered.data.sections[0]?.title).toBe('Chill Radio');
		}

		const more = await ops.loadMore('hindi');
		expect(more.success).toBe(true);
		if (more.success) {
			expect(more.data.sections.length).toBeGreaterThan(0);
			expect(more.data.hasContinuation).toBe(true);
		}
	});
});
