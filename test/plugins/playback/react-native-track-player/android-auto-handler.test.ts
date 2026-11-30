import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockSaveAndroidAutoSnapshot = vi.fn();
const mockSetAndroidAutoFavoriteState = vi.fn();
const mockSetAndroidAutoShuffleState = vi.fn();
const mockNotifyAndroidAutoBrowseTreeChanged = vi.fn();

vi.mock('react-native', () => ({
	NativeModules: {
		TrackPlayerModule: {
			saveAndroidAutoSnapshot: (...args: unknown[]) => mockSaveAndroidAutoSnapshot(...args),
			setAndroidAutoFavoriteState: (...args: unknown[]) =>
				mockSetAndroidAutoFavoriteState(...args),
			setAndroidAutoShuffleState: (...args: unknown[]) =>
				mockSetAndroidAutoShuffleState(...args),
			notifyAndroidAutoBrowseTreeChanged: (...args: unknown[]) =>
				mockNotifyAndroidAutoBrowseTreeChanged(...args),
		},
	},
	Platform: { OS: 'android', select: vi.fn((o: Record<string, unknown>) => o.android) },
	AppState: { currentState: 'background', addEventListener: vi.fn(() => ({ remove: vi.fn() })) },
}));

vi.mock('react-native-track-player', () => ({
	default: {
		setupPlayer: vi.fn().mockResolvedValue(undefined),
		updateOptions: vi.fn().mockResolvedValue(undefined),
		addEventListener: vi.fn(),
	},
	AppKilledPlaybackBehavior: { ContinuePlayback: 'continue-playback' },
	Capability: {
		Play: 0,
		PlayFromId: 1,
		PlayFromSearch: 2,
		Pause: 3,
		Stop: 4,
		SkipToNext: 5,
		SkipToPrevious: 6,
		SeekTo: 7,
	},
	Event: {},
	State: {
		None: 'none',
		Ready: 'ready',
		Playing: 'playing',
		Paused: 'paused',
		Stopped: 'stopped',
		Buffering: 'buffering',
		Loading: 'loading',
		Ended: 'ended',
		Error: 'error',
	},
}));

vi.mock('@/src/plugins/playback/react-native-track-player/setup', () => ({
	ensureTrackPlayerReady: vi.fn().mockResolvedValue(true),
}));

const mockSearch = vi
	.fn()
	.mockResolvedValue({ success: true, data: { tracks: [], albums: [], artists: [] } });
vi.mock('@/src/application/services/search-service', () => ({
	searchService: {
		search: (...args: unknown[]) => mockSearch(...args),
	},
}));

const mockSetQueue = vi.fn().mockResolvedValue({ success: true, data: undefined });
const mockPause = vi.fn().mockResolvedValue({ success: true, data: undefined });
const mockResume = vi.fn().mockResolvedValue({ success: true, data: undefined });
vi.mock('@/src/application/services/playback-service', () => ({
	playbackService: {
		setQueue: (...args: unknown[]) => mockSetQueue(...args),
		pause: (...args: unknown[]) => mockPause(...args),
		resume: (...args: unknown[]) => mockResume(...args),
	},
}));

import {
	ANDROID_AUTO_ACTION_SHUFFLE_FAVORITES,
	ANDROID_AUTO_ACTION_TOGGLE_FAVORITE,
	ANDROID_AUTO_ACTION_TOGGLE_SHUFFLE,
	ANDROID_AUTO_RECENT_ID,
	ANDROID_AUTO_RESUME_LAST_ID,
	ANDROID_AUTO_ROOT_ID,
	attemptAndroidAutoErrorRecovery,
	buildAndroidAutoBrowseItems,
	buildAndroidAutoSnapshot,
	clearAndroidAutoCaches,
	handleAndroidAutoCustomAction,
	handleAndroidAutoPlayById,
	searchAndroidAutoTracks,
	syncAndroidAutoSnapshotNow,
} from '@/src/plugins/playback/react-native-track-player/android-auto-handler';
import { useHomeFeedStore } from '@/src/application/state/home-feed-store';
import { useHistoryStore } from '@/src/application/state/history-store';
import { useLibraryStore } from '@/src/application/state/library-store';
import { usePlayerStore } from '@/src/application/state/player-store';
import { useDownloadStore } from '@/src/application/state/download-store';
import { useTasteProfileStore } from '@/src/application/state/taste-profile-store';
import { useLibraryFilterStore } from '@/src/application/state/library-filter-store';
import { TrackId } from '@/src/domain/value-objects/track-id';
import { Duration } from '@/src/domain/value-objects/duration';
import type { Track } from '@/src/domain/entities/track';

function makeTrack(id: string, title: string, artist = 'Arijit Singh'): Track {
	return {
		id: TrackId.create('jiosaavn', id),
		title,
		artists: [{ id: `a-${artist}`, name: artist }],
		duration: Duration.fromSeconds(180),
		artwork: [{ url: `https://example.com/${id}.jpg`, width: 500, height: 500 }],
		source: {
			type: 'streaming',
			sourcePlugin: 'jiosaavn',
			sourceId: id,
			streamUrl: 'https://example.com/stream.mp3',
			quality: 'high',
		},
		metadata: {},
	};
}

describe('AndroidAutoHandler', () => {
	beforeEach(() => {
		clearAndroidAutoCaches();
		vi.clearAllMocks();
		useHomeFeedStore.getState().reset();
		useLibraryFilterStore.setState((state) => ({
			...state,
			activeFilters: { ...state.activeFilters, downloadedOnly: false },
		}));
		usePlayerStore.setState({
			queue: [],
			originalQueue: [],
			queueIndex: -1,
			currentTrack: null,
			status: 'idle',
			isShuffled: false,
		});
		useHistoryStore.getState().clearHistory();
		useLibraryStore.setState({ tracks: [], playlists: [], favorites: new Set() });
		useDownloadStore.setState({ downloads: new Map() });
		useTasteProfileStore.setState({ favoritePicks: [] });
	});

	it('returns clean 4-tab Spotify-style root items when online', async () => {
		const rootItems = await buildAndroidAutoBrowseItems(ANDROID_AUTO_ROOT_ID);
		expect(rootItems.map((i) => i.id)).toEqual([
			'home',
			'library_recent',
			'library',
			'library_downloads',
		]);
	});

	it('returns offline-first root items when downloadedOnly is enabled', async () => {
		useLibraryFilterStore.setState((state) => ({
			...state,
			activeFilters: { ...state.activeFilters, downloadedOnly: true },
		}));
		const rootItems = await buildAndroidAutoBrowseItems(ANDROID_AUTO_ROOT_ID);
		expect(rootItems[0]?.id).toBe('library_downloads');
	});

	it('builds grouped Home shelves with CONTENT_STYLE_GROUP_TITLE_HINT metadata', async () => {
		const t1 = makeTrack('s1', 'Track One');
		const t2 = makeTrack('s2', 'Track Two');
		useHomeFeedStore.getState().setSections([
			{
				id: 'jiosaavn-recommended-for-you',
				title: 'Recommended For You',
				items: [{ type: 'track', data: t1 }],
				source: 'remote',
			},
			{
				id: 'jiosaavn-new-trending',
				title: 'Trending Now',
				items: [{ type: 'track', data: t2 }],
				source: 'remote',
			},
		]);

		const homeItems = await buildAndroidAutoBrowseItems('home');
		expect(homeItems).toHaveLength(2);
		expect(homeItems[0]?.groupTitle).toBe('Recommended For You');
		expect(homeItems[1]?.groupTitle).toBe('Trending Now');

		const played = await handleAndroidAutoPlayById(homeItems[1].id);
		expect(played).toBe(true);
		expect(mockSetQueue).toHaveBeenCalledTimes(1);
	});

	it('supports __recent__ resume root and android_auto_resume_last playback', async () => {
		const recent = makeTrack('r1', 'Last Played');
		useHistoryStore.getState().addToHistory(recent);

		const recentRoot = await buildAndroidAutoBrowseItems(ANDROID_AUTO_RECENT_ID);
		expect(recentRoot).toHaveLength(1);
		expect(recentRoot[0]?.id).toBe(ANDROID_AUTO_RESUME_LAST_ID);
		expect(recentRoot[0]?.title).toBe('Last Played');

		const resumed = await handleAndroidAutoPlayById(ANDROID_AUTO_RESUME_LAST_ID);
		expect(resumed).toBe(true);
		expect(mockSetQueue).toHaveBeenCalledWith([recent], 0);
	});

	it('combines local library and remote search results for voice search', async () => {
		const localTrack = makeTrack('loc-1', 'Kesariya Acoustic', 'Arijit Singh');
		const remoteTrack = makeTrack('rem-1', 'Kesariya', 'Arijit Singh');
		useLibraryStore.setState({ tracks: [localTrack] });
		mockSearch.mockResolvedValueOnce({
			success: true,
			data: { tracks: [remoteTrack], albums: [], artists: [] },
		});

		const results = await searchAndroidAutoTracks('Kesariya');
		expect(results.map((t) => t.title)).toEqual(['Kesariya Acoustic', 'Kesariya']);
	});

	it('includes Favorite Picks in Library and supports Shuffle All & aa:fp playback', async () => {
		const f1 = makeTrack('fav1', 'Believer');
		const f2 = makeTrack('fav2', 'Thunder');
		useLibraryStore.setState({
			tracks: [f1, f2],
			favorites: new Set([f1.id.value, f2.id.value]),
		});
		useTasteProfileStore.setState({
			favoritePicks: [
				{
					key: `track:${f1.id.value}`,
					type: 'track',
					id: f1.id.value,
					title: f1.title,
					subtitle: 'Arijit Singh',
					savedAt: Date.now(),
				},
			],
		});

		const libraryItems = await buildAndroidAutoBrowseItems('library');
		expect(libraryItems.some((item) => item.id === 'library_favorite_picks')).toBe(true);

		const pickItems = await buildAndroidAutoBrowseItems('library_favorite_picks');
		expect(pickItems).toHaveLength(1);
		expect(pickItems[0]?.title).toBe('Believer');

		const playedPick = await handleAndroidAutoPlayById(pickItems[0].id);
		expect(playedPick).toBe(true);

		const likedItems = await buildAndroidAutoBrowseItems('library_tracks');
		expect(likedItems[0]?.id).toBe(ANDROID_AUTO_ACTION_SHUFFLE_FAVORITES);

		const shuffled = await handleAndroidAutoPlayById(ANDROID_AUTO_ACTION_SHUFFLE_FAVORITES);
		expect(shuffled).toBe(true);
		expect(mockSetQueue).toHaveBeenCalledTimes(2);
	});

	it('builds native snapshot and syncs Favorite/Shuffle custom actions cleanly', async () => {
		const current = makeTrack('cur-1', 'Tera Yaar Hoon Main');
		usePlayerStore.setState({
			queue: [current, makeTrack('cur-2', 'Channa Mereya')],
			originalQueue: [current, makeTrack('cur-2', 'Channa Mereya')],
			queueIndex: 0,
			currentTrack: current,
			isShuffled: false,
		});
		useHistoryStore.getState().addToHistory(current);

		const snapshot = buildAndroidAutoSnapshot();
		expect(snapshot[ANDROID_AUTO_ROOT_ID]?.length).toBeGreaterThanOrEqual(4);
		expect(snapshot[ANDROID_AUTO_RECENT_ID]?.[0]?.title).toBe('Tera Yaar Hoon Main');

		syncAndroidAutoSnapshotNow();
		expect(mockSaveAndroidAutoSnapshot).toHaveBeenCalledTimes(1);

		const toggledFav = await handleAndroidAutoCustomAction(ANDROID_AUTO_ACTION_TOGGLE_FAVORITE);
		expect(toggledFav).toBe(true);
		expect(useLibraryStore.getState().isFavorite(current.id.value)).toBe(true);
		expect(mockSetAndroidAutoFavoriteState).toHaveBeenCalledWith(true);

		const toggledShuffle = await handleAndroidAutoCustomAction(
			ANDROID_AUTO_ACTION_TOGGLE_SHUFFLE
		);
		expect(toggledShuffle).toBe(true);
		expect(usePlayerStore.getState().isShuffled).toBe(true);
		expect(mockSetAndroidAutoShuffleState).toHaveBeenCalledWith(true);
	});

	it('recovers failed stream playback via offline downloaded track copy', async () => {
		const failedStreamTrack = makeTrack('dl-1', 'Offline Fallback Song');
		usePlayerStore.setState({ currentTrack: failedStreamTrack });
		useDownloadStore.setState({
			downloads: new Map([
				[
					failedStreamTrack.id.value,
					{
						trackId: failedStreamTrack.id.value,
						status: 'completed',
						progress: 100,
						fileSize: 2048,
						filePath: '/data/user/0/com.kurmusic.app/files/downloads/dl-1.mp3',
						artworkUrl: '/data/user/0/com.kurmusic.app/files/artwork/dl-1.jpg',
						title: failedStreamTrack.title,
						artistName: 'Arijit Singh',
						downloadedAt: Date.now(),
					},
				],
			]),
		});

		const recovered = await attemptAndroidAutoErrorRecovery();
		expect(recovered).toBe(true);
		expect(mockSetQueue).toHaveBeenCalledTimes(1);

		const secondTry = await attemptAndroidAutoErrorRecovery();
		expect(secondTry).toBe(false);
	});
});
