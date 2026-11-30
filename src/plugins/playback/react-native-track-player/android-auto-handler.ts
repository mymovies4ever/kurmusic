import { NativeModules } from 'react-native';
import { getLogger } from '@shared/services/logger';
import { getArtistNames, type Track } from '@/src/domain/entities/track';
import { getTrackIdString } from '@/src/domain/value-objects/track-id';
import { useHomeFeedStore } from '@/src/application/state/home-feed-store';
import { usePlayerStore } from '@/src/application/state/player-store';
import { useLibraryStore } from '@/src/application/state/library-store';
import { useHistoryStore } from '@/src/application/state/history-store';
import { useDownloadStore } from '@/src/application/state/download-store';
import { useLibraryFilterStore } from '@/src/application/state/library-filter-store';
import {
	useTasteProfileStore,
	favoritePickToFeedItem,
} from '@/src/application/state/taste-profile-store';
import {
	createTrackFromDownloadInfo,
	createTrackFromDownloadedMetadata,
} from '@/src/domain/utils/create-track-from-download';
import { searchService } from '@/src/application/services/search-service';
import { playbackService } from '@/src/application/services/playback-service';
import { ensureTrackPlayerReady } from './setup';

const logger = getLogger('AndroidAutoHandler');

export const ANDROID_AUTO_ROOT_ID = 'root';
export const ANDROID_AUTO_RECENT_ID = '__recent__';
export const ANDROID_AUTO_TRACK_ID_PREFIX = 'android_auto_track:';
export const ANDROID_AUTO_BROWSE_TRACK_ID_PREFIX = 'android_auto_browse_track:';
export const ANDROID_AUTO_NATIVE_TRACK_ID_PREFIX = 'android_auto_native_track:';
export const ANDROID_AUTO_RESUME_LAST_ID = 'android_auto_resume_last';
export const ANDROID_AUTO_MINI_PLAYER_ID = 'android_auto_mini_player';
export const ANDROID_AUTO_ACTION_TOGGLE_FAVORITE = 'com.kurmusic.app.action.TOGGLE_FAVORITE';
export const ANDROID_AUTO_ACTION_TOGGLE_SHUFFLE = 'com.kurmusic.app.action.TOGGLE_SHUFFLE';

export const AA_DOWNLOAD_PREFIX = 'aa:dl:';
export const AA_FAVORITE_PREFIX = 'aa:fav:';
export const AA_PLAYLIST_PREFIX = 'aa:pl:';
export const AA_RECENT_PREFIX = 'aa:rec:';
export const AA_FEED_PREFIX = 'aa:feed:';
export const AA_FAV_PICK_PREFIX = 'aa:fp:';
export const AA_QUEUE_PREFIX = 'aa:q:';
export const AA_SEARCH_PREFIX = 'aa:search:';

export const ANDROID_AUTO_ACTION_SHUFFLE_DOWNLOADS = 'aa:action:shuffle_downloads';
export const ANDROID_AUTO_ACTION_SHUFFLE_FAVORITES = 'aa:action:shuffle_favorites';
export const ANDROID_AUTO_ACTION_SHUFFLE_RECENT = 'aa:action:shuffle_recent';
export const ANDROID_AUTO_ACTION_SHUFFLE_FAV_PICKS = 'aa:action:shuffle_fav_picks';

const MAX_ITEMS_PER_HOME_GROUP = 9;
const MAX_HOME_GROUPS = 5;

export interface AndroidAutoBrowseItem {
	readonly id: string;
	readonly title: string;
	readonly subtitle: string;
	readonly playable: boolean;
	readonly browsable: boolean;
	readonly iconUri?: string;
	readonly gridBrowsable?: boolean;
	readonly gridPlayable?: boolean;
	readonly groupTitle?: string;
	readonly singleItem?: boolean;
}

export interface AndroidAutoPlayContext {
	readonly tracks: Track[];
	readonly index: number;
}

const browseTrackCache = new Map<string, Track>();
const browsePlayContextCache = new Map<string, AndroidAutoPlayContext>();
const recoveredTrackAttempts = new Set<string>();
let snapshotSyncTimer: ReturnType<typeof setTimeout> | null = null;

export function clearAndroidAutoCaches(): void {
	browseTrackCache.clear();
	browsePlayContextCache.clear();
	recoveredTrackAttempts.clear();
	if (snapshotSyncTimer) {
		clearTimeout(snapshotSyncTimer);
		snapshotSyncTimer = null;
	}
}

export function getTrackArtwork(track: Track): string {
	return track.artwork?.[0]?.url || '';
}

export function getDownloadedTracksList(): Track[] {
	const downloadStore = useDownloadStore.getState();
	const completed = Array.from(downloadStore.downloads.values()).filter(
		(info) => info.status === 'completed'
	);
	if (completed.length > 0) {
		return completed.map(createTrackFromDownloadInfo);
	}
	return downloadStore.getAllDownloadedTracks().map(createTrackFromDownloadedMetadata);
}

export function getFeedTracksList(): Track[] {
	const { sections } = useHomeFeedStore.getState();
	const tracks: Track[] = [];
	for (const section of sections) {
		for (const item of section.items) {
			if (item.type === 'track') {
				tracks.push(item.data);
			}
		}
	}
	if (tracks.length > 0) {
		return tracks.slice(0, 50);
	}

	const favorites = useLibraryStore.getState().getFavoriteTracks();
	if (favorites.length > 0) return favorites.slice(0, 50);

	const downloads = getDownloadedTracksList();
	if (downloads.length > 0) return downloads.slice(0, 50);

	return useHistoryStore.getState().getRecentTracks(50);
}

export function getFavoritePickTracksList(): Track[] {
	const picks = useTasteProfileStore.getState().favoritePicks;
	const tracks: Track[] = [];
	for (const pick of picks) {
		const item = favoritePickToFeedItem(pick);
		if (item?.type === 'track') {
			tracks.push(item.data);
		}
	}
	return tracks;
}

function shuffleTracksCopy(tracks: Track[]): Track[] {
	const copy = [...tracks];
	for (let i = copy.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[copy[i], copy[j]] = [copy[j], copy[i]];
	}
	return copy;
}

function buildShuffleActionItem(
	actionId: string,
	count: number,
	firstTrack?: Track
): AndroidAutoBrowseItem {
	return {
		id: actionId,
		title: 'Shuffle All',
		subtitle: `Shuffle ${count} tracks`,
		playable: true,
		browsable: false,
		iconUri: firstTrack ? getTrackArtwork(firstTrack) : undefined,
	};
}

export function cacheAndroidAutoTrackContext(
	contextId: string,
	tracks: Track[],
	index: number,
	prefix = ANDROID_AUTO_BROWSE_TRACK_ID_PREFIX
): string {
	const track = tracks[index];
	const trackId = getTrackIdString(track.id);
	const mediaId = `${prefix}${encodeURIComponent(contextId)}:${index}:${encodeURIComponent(trackId)}`;
	browseTrackCache.set(trackId, track);
	browsePlayContextCache.set(mediaId, { tracks, index });
	return mediaId;
}

export function createTrackBrowseItems(
	contextId: string,
	tracks: Track[],
	idPrefix = ANDROID_AUTO_BROWSE_TRACK_ID_PREFIX,
	groupTitle?: string
): AndroidAutoBrowseItem[] {
	return tracks.map((track, index) => ({
		id: cacheAndroidAutoTrackContext(contextId, tracks, index, idPrefix),
		title: track.title,
		subtitle: getArtistNames(track),
		playable: true,
		browsable: false,
		iconUri: getTrackArtwork(track),
		...(groupTitle ? { groupTitle } : {}),
	}));
}

export function getTrackIdFromAndroidAutoMediaId(mediaId: string): string {
	if (!mediaId.startsWith(ANDROID_AUTO_BROWSE_TRACK_ID_PREFIX)) {
		return mediaId;
	}

	const payload = mediaId.slice(ANDROID_AUTO_BROWSE_TRACK_ID_PREFIX.length);
	const [, , encodedTrackId] = payload.split(':');
	if (!encodedTrackId) {
		return mediaId;
	}

	try {
		return decodeURIComponent(encodedTrackId);
	} catch {
		return mediaId;
	}
}

function buildRootItems(): AndroidAutoBrowseItem[] {
	const isOfflineMode = useLibraryFilterStore.getState().activeFilters.downloadedOnly;
	const downloads = getDownloadedTracksList();
	const recents = useHistoryStore.getState().getRecentTracks(1);
	const favorites = useLibraryStore.getState().getFavoriteTracks();
	const queue = usePlayerStore.getState().queue;

	if (isOfflineMode) {
		return [
			{
				id: 'library_downloads',
				title: 'Downloads',
				subtitle: `${downloads.length} offline track${downloads.length === 1 ? '' : 's'}`,
				playable: false,
				browsable: true,
				gridPlayable: true,
				iconUri: downloads[0] ? getTrackArtwork(downloads[0]) : undefined,
			},
			{
				id: 'library_tracks',
				title: 'Liked Songs',
				subtitle: `${favorites.length} favorite track${favorites.length === 1 ? '' : 's'}`,
				playable: false,
				browsable: true,
				gridPlayable: true,
				iconUri: favorites[0] ? getTrackArtwork(favorites[0]) : undefined,
			},
			{
				id: 'queue',
				title: 'Playing Next',
				subtitle: `${queue.length} queued`,
				playable: false,
				browsable: true,
				iconUri: queue[0] ? getTrackArtwork(queue[0]) : undefined,
			},
		];
	}

	// Clean 4-tab Spotify-style root (+ Playing Next when active)
	const items: AndroidAutoBrowseItem[] = [
		{
			id: 'home',
			title: 'Home',
			subtitle: 'For you, trending & radio',
			playable: false,
			browsable: true,
			gridBrowsable: true,
			gridPlayable: true,
		},
		{
			id: 'library_recent',
			title: 'Recents',
			subtitle: recents[0] ? `Last: ${recents[0].title}` : 'Recently played',
			playable: false,
			browsable: true,
			gridPlayable: true,
			iconUri: recents[0] ? getTrackArtwork(recents[0]) : undefined,
		},
		{
			id: 'library',
			title: 'Library',
			subtitle: 'Liked, playlists & downloads',
			playable: false,
			browsable: true,
			gridBrowsable: true,
			iconUri: favorites[0] ? getTrackArtwork(favorites[0]) : undefined,
		},
		{
			id: 'library_downloads',
			title: 'Downloads',
			subtitle: `${downloads.length} offline track${downloads.length === 1 ? '' : 's'}`,
			playable: false,
			browsable: true,
			gridPlayable: true,
			iconUri: downloads[0] ? getTrackArtwork(downloads[0]) : undefined,
		},
	];

	if (queue.length > 0) {
		items.push({
			id: 'queue',
			title: 'Playing Next',
			subtitle: `${queue.length} track${queue.length === 1 ? '' : 's'} in queue`,
			playable: false,
			browsable: true,
			iconUri: queue[0] ? getTrackArtwork(queue[0]) : undefined,
		});
	}

	return items;
}

function buildRecentRootItems(): AndroidAutoBrowseItem[] {
	const currentTrack = usePlayerStore.getState().currentTrack;
	const recentTrack = currentTrack ?? useHistoryStore.getState().getRecentTracks(1)[0];
	const fallbackDownload = getDownloadedTracksList()[0];
	const target = recentTrack ?? fallbackDownload;
	if (!target) {
		return [];
	}

	return [
		{
			id: ANDROID_AUTO_RESUME_LAST_ID,
			title: target.title,
			subtitle: getArtistNames(target),
			playable: true,
			browsable: false,
			iconUri: getTrackArtwork(target),
		},
	];
}

function buildGroupedHomeItems(): AndroidAutoBrowseItem[] {
	const { sections } = useHomeFeedStore.getState();
	const items: AndroidAutoBrowseItem[] = [];
	const allFeedTracks: Track[] = [];
	let groupCount = 0;

	for (const section of sections) {
		if (groupCount >= MAX_HOME_GROUPS) break;
		const sectionTracks = section.items
			.filter((item): item is { type: 'track'; data: Track } => item.type === 'track')
			.map((item) => item.data)
			.slice(0, MAX_ITEMS_PER_HOME_GROUP);

		if (sectionTracks.length > 0) {
			groupCount += 1;
			for (const track of sectionTracks) {
				const globalIndex = allFeedTracks.length;
				allFeedTracks.push(track);
				const trackId = getTrackIdString(track.id);
				const mediaId = `${AA_FEED_PREFIX}${globalIndex}:${encodeURIComponent(trackId)}`;
				browseTrackCache.set(trackId, track);
				browsePlayContextCache.set(mediaId, { tracks: allFeedTracks, index: globalIndex });
				items.push({
					id: mediaId,
					title: track.title,
					subtitle: getArtistNames(track),
					playable: true,
					browsable: false,
					iconUri: getTrackArtwork(track),
					groupTitle: section.title,
					gridPlayable: true,
				});
			}
			continue;
		}

		// Browsable album cards inside Home shelves (e.g., New Releases)
		const albumItems = section.items
			.filter((item) => item.type === 'album')
			.slice(0, MAX_ITEMS_PER_HOME_GROUP);
		if (albumItems.length > 0) {
			groupCount += 1;
			for (const item of albumItems) {
				if (item.type !== 'album') continue;
				const album = item.data;
				items.push({
					id: `album_tracks:${album.id.value}`,
					title: album.name,
					subtitle: album.artists.map((a) => a.name).join(', ') || 'Album',
					playable: false,
					browsable: true,
					iconUri: album.artwork?.[0]?.url || '',
					groupTitle: section.title,
					gridBrowsable: true,
				});
			}
		}
	}

	if (items.length > 0) {
		return items;
	}

	// Offline / cold-start fallback when remote home feed is not loaded yet
	const fallbackTracks = getFeedTracksList();
	if (fallbackTracks.length > 0) {
		return fallbackTracks.slice(0, MAX_ITEMS_PER_HOME_GROUP * 2).map((track, index) => {
			const trackId = getTrackIdString(track.id);
			const mediaId = `${AA_FEED_PREFIX}${index}:${encodeURIComponent(trackId)}`;
			browseTrackCache.set(trackId, track);
			browsePlayContextCache.set(mediaId, { tracks: fallbackTracks, index });
			return {
				id: mediaId,
				title: track.title,
				subtitle: getArtistNames(track),
				playable: true,
				browsable: false,
				iconUri: getTrackArtwork(track),
				groupTitle: 'Quick Picks',
				gridPlayable: true,
			};
		});
	}

	return [
		{
			id: 'empty_feed',
			title: 'No suggestions yet',
			subtitle: 'Open Kur Music or play a track to build your feed',
			playable: false,
			browsable: false,
		},
	];
}

export function buildAndroidAutoBrowseItemsSync(parentId: string): AndroidAutoBrowseItem[] | null {
	if (parentId === ANDROID_AUTO_ROOT_ID) {
		return buildRootItems();
	}

	if (parentId === ANDROID_AUTO_RECENT_ID) {
		return buildRecentRootItems();
	}

	if (parentId === 'home' || parentId === 'feed') {
		return buildGroupedHomeItems();
	}

	if (parentId === 'library') {
		const favoritePicksCount = useTasteProfileStore.getState().favoritePicks.length;
		const items: AndroidAutoBrowseItem[] = [
			{
				id: 'library_downloads',
				title: 'Downloaded Music',
				subtitle: 'Offline tracks on this device',
				playable: false,
				browsable: true,
				gridPlayable: true,
			},
			{
				id: 'library_tracks',
				title: 'Liked Songs',
				subtitle: 'Your favorite music',
				playable: false,
				browsable: true,
				gridPlayable: true,
			},
			{
				id: 'library_playlists',
				title: 'Playlists',
				subtitle: 'Your custom playlists',
				playable: false,
				browsable: true,
			},
		];
		if (favoritePicksCount > 0) {
			items.push({
				id: 'library_favorite_picks',
				title: 'Favorite Picks',
				subtitle: `${favoritePicksCount} saved pick${favoritePicksCount === 1 ? '' : 's'}`,
				playable: false,
				browsable: true,
				gridPlayable: true,
			});
		}
		items.push({
			id: 'library_recent',
			title: 'Recently Played',
			subtitle: 'Recently played tracks',
			playable: false,
			browsable: true,
			gridPlayable: true,
		});
		return items;
	}

	if (parentId === 'library_recent') {
		const recentTracks = useHistoryStore.getState().getRecentTracks(50);
		if (recentTracks.length === 0) {
			return [
				{
					id: 'empty_recent',
					title: 'No recently played songs',
					subtitle: 'Play songs in Kur Music to show them here',
					playable: false,
					browsable: false,
				},
			];
		}
		const mapped: AndroidAutoBrowseItem[] = recentTracks.map((track, index) => {
			const trackId = getTrackIdString(track.id);
			const mediaId = `${AA_RECENT_PREFIX}${index}:${encodeURIComponent(trackId)}`;
			browseTrackCache.set(trackId, track);
			browsePlayContextCache.set(mediaId, { tracks: recentTracks, index });
			return {
				id: mediaId,
				title: track.title,
				subtitle: getArtistNames(track),
				playable: true,
				browsable: false,
				iconUri: getTrackArtwork(track),
			};
		});
		if (recentTracks.length > 1) {
			mapped.unshift(
				buildShuffleActionItem(
					ANDROID_AUTO_ACTION_SHUFFLE_RECENT,
					recentTracks.length,
					recentTracks[0]
				)
			);
		}
		return mapped;
	}

	if (parentId === 'library_downloads') {
		const downloadedTracks = getDownloadedTracksList();
		if (downloadedTracks.length === 0) {
			return [
				{
					id: 'empty_downloads',
					title: 'No downloaded songs',
					subtitle: 'Download songs in Kur Music to play offline',
					playable: false,
					browsable: false,
				},
			];
		}
		const mapped: AndroidAutoBrowseItem[] = downloadedTracks.map((track, index) => {
			const trackId = getTrackIdString(track.id);
			const mediaId = `${AA_DOWNLOAD_PREFIX}${encodeURIComponent(trackId)}`;
			browseTrackCache.set(trackId, track);
			browsePlayContextCache.set(mediaId, { tracks: downloadedTracks, index });
			return {
				id: mediaId,
				title: track.title,
				subtitle: getArtistNames(track),
				playable: true,
				browsable: false,
				iconUri: getTrackArtwork(track),
			};
		});
		if (downloadedTracks.length > 1) {
			mapped.unshift(
				buildShuffleActionItem(
					ANDROID_AUTO_ACTION_SHUFFLE_DOWNLOADS,
					downloadedTracks.length,
					downloadedTracks[0]
				)
			);
		}
		return mapped;
	}

	if (parentId === 'library_tracks') {
		const favorites = useLibraryStore.getState().getFavoriteTracks();
		if (favorites.length === 0) {
			return [
				{
					id: 'empty_favorites',
					title: 'No favorite songs',
					subtitle: 'Like songs in Kur Music to show them here',
					playable: false,
					browsable: false,
				},
			];
		}
		const mapped: AndroidAutoBrowseItem[] = favorites.map((track, index) => {
			const trackId = getTrackIdString(track.id);
			const mediaId = `${AA_FAVORITE_PREFIX}${index}:${encodeURIComponent(trackId)}`;
			browseTrackCache.set(trackId, track);
			browsePlayContextCache.set(mediaId, { tracks: favorites, index });
			return {
				id: mediaId,
				title: track.title,
				subtitle: getArtistNames(track),
				playable: true,
				browsable: false,
				iconUri: getTrackArtwork(track),
			};
		});
		if (favorites.length > 1) {
			mapped.unshift(
				buildShuffleActionItem(
					ANDROID_AUTO_ACTION_SHUFFLE_FAVORITES,
					favorites.length,
					favorites[0]
				)
			);
		}
		return mapped;
	}

	if (parentId === 'library_favorite_picks') {
		const favoritePicks = useTasteProfileStore.getState().favoritePicks;
		const pickTracks = getFavoritePickTracksList();
		const items: AndroidAutoBrowseItem[] = [];
		if (pickTracks.length > 1) {
			items.push(
				buildShuffleActionItem(
					ANDROID_AUTO_ACTION_SHUFFLE_FAV_PICKS,
					pickTracks.length,
					pickTracks[0]
				)
			);
		}
		let trackIndex = 0;
		for (const pick of favoritePicks) {
			const feedItem = favoritePickToFeedItem(pick);
			if (!feedItem) continue;
			if (feedItem.type === 'track') {
				const track = feedItem.data;
				const currentTrackIndex = trackIndex++;
				const trackId = getTrackIdString(track.id);
				const mediaId = `${AA_FAV_PICK_PREFIX}${currentTrackIndex}:${encodeURIComponent(trackId)}`;
				browseTrackCache.set(trackId, track);
				browsePlayContextCache.set(mediaId, {
					tracks: pickTracks.length > 0 ? pickTracks : [track],
					index: Math.min(currentTrackIndex, Math.max(0, pickTracks.length - 1)),
				});
				items.push({
					id: mediaId,
					title: track.title,
					subtitle: getArtistNames(track),
					playable: true,
					browsable: false,
					iconUri: getTrackArtwork(track),
				});
			} else if (feedItem.type === 'album') {
				items.push({
					id: `album_tracks:${feedItem.data.id.value}`,
					title: feedItem.data.name,
					subtitle: pick.subtitle || 'Saved album',
					playable: false,
					browsable: true,
					iconUri: pick.artworkUrl || '',
				});
			}
		}
		if (items.length === 0) {
			return [
				{
					id: 'empty_favorite_picks',
					title: 'No favorite picks yet',
					subtitle: 'Long-press tracks or albums in Kur Music to pin favorites',
					playable: false,
					browsable: false,
				},
			];
		}
		return items;
	}

	if (parentId === 'library_playlists') {
		const playlists = useLibraryStore.getState().playlists;
		if (playlists.length === 0) {
			return [
				{
					id: 'empty_playlists',
					title: 'No playlists found',
					subtitle: 'Create playlists in Kur Music',
					playable: false,
					browsable: false,
				},
			];
		}
		return playlists.map((playlist) => ({
			id: `playlist_tracks:${playlist.id}`,
			title: playlist.name,
			subtitle: `${playlist.tracks.length} song${playlist.tracks.length === 1 ? '' : 's'}`,
			playable: false,
			browsable: true,
			iconUri: playlist.tracks[0]?.track?.artwork?.[0]?.url || '',
		}));
	}

	if (parentId.startsWith('playlist_tracks:')) {
		const playlistId = parentId.slice('playlist_tracks:'.length);
		const playlist = useLibraryStore.getState().playlists.find((p) => p.id === playlistId);
		if (playlist && playlist.tracks.length > 0) {
			const playlistTracks = playlist.tracks.map((pt) => pt.track);
			return playlistTracks.map((track, index) => {
				const trackId = getTrackIdString(track.id);
				const mediaId = `${AA_PLAYLIST_PREFIX}${encodeURIComponent(playlistId)}:${index}:${encodeURIComponent(trackId)}`;
				browseTrackCache.set(trackId, track);
				browsePlayContextCache.set(mediaId, { tracks: playlistTracks, index });
				return {
					id: mediaId,
					title: track.title,
					subtitle: getArtistNames(track),
					playable: true,
					browsable: false,
					iconUri: getTrackArtwork(track),
				};
			});
		}
		return [
			{
				id: 'empty_playlist_tracks',
				title: 'Playlist is empty',
				subtitle: 'Add songs to this playlist',
				playable: false,
				browsable: false,
			},
		];
	}

	if (parentId === 'queue') {
		const appQueue = usePlayerStore.getState().queue;
		const currentIndex = usePlayerStore.getState().queueIndex;
		if (appQueue.length === 0) {
			return [
				{
					id: 'empty_queue',
					title: 'Queue is empty',
					subtitle: 'Play a song to build your queue',
					playable: false,
					browsable: false,
				},
			];
		}
		return appQueue.map((track, i) => {
			const trackId = getTrackIdString(track.id);
			const mediaId = `${AA_QUEUE_PREFIX}${i}`;
			browseTrackCache.set(trackId, track);
			browsePlayContextCache.set(mediaId, { tracks: appQueue, index: i });
			const isCurrent = i === currentIndex;
			return {
				id: mediaId,
				title: track.title,
				subtitle: `${isCurrent ? 'Now playing • ' : ''}${getArtistNames(track)}`,
				playable: true,
				browsable: false,
				iconUri: getTrackArtwork(track),
			};
		});
	}

	return null;
}

export async function buildAndroidAutoBrowseItems(
	parentId: string
): Promise<AndroidAutoBrowseItem[]> {
	if (parentId === 'home' || parentId === 'feed') {
		const isOfflineOnly = useLibraryFilterStore.getState().activeFilters.downloadedOnly;
		if (!isOfflineOnly && useHomeFeedStore.getState().sections.length === 0) {
			try {
				const { homeFeedService } =
					await import('@/src/application/services/home-feed-service');
				const fetchPromise = homeFeedService
					.fetchHomeFeed()
					.then(() => {
						if (useHomeFeedStore.getState().sections.length > 0) {
							syncAndroidAutoSnapshotNow();
							NativeModules.TrackPlayerModule?.notifyAndroidAutoBrowseTreeChanged?.(
								'home'
							);
						}
					})
					.catch((error) => {
						logger.warn(
							'Failed to fetch Home feed during Android Auto browse',
							error instanceof Error ? error : undefined
						);
					});
				await Promise.race([
					fetchPromise,
					new Promise<void>((resolve) => setTimeout(resolve, 2800)),
				]);
			} catch (error) {
				logger.warn(
					'Failed to prepare Home feed during Android Auto browse',
					error instanceof Error ? error : undefined
				);
			}
		}
		return buildGroupedHomeItems();
	}

	if (parentId.startsWith('album_tracks:')) {
		const albumId = parentId.slice('album_tracks:'.length);
		const { albumService } = await import('@/src/application/services/album-service');
		const albumResult = await albumService.getAlbumDetail(albumId);
		if (albumResult.success && albumResult.data && albumResult.data.tracks.length > 0) {
			return createTrackBrowseItems(`album_tracks:${albumId}`, albumResult.data.tracks);
		}
		return [
			{
				id: 'empty_album_tracks',
				title: 'Album is empty',
				subtitle: 'No tracks found',
				playable: false,
				browsable: false,
			},
		];
	}

	return buildAndroidAutoBrowseItemsSync(parentId) ?? [];
}

export async function searchAndroidAutoTracks(query: string): Promise<Track[]> {
	const trimmed = query.trim();
	const normalized = trimmed.toLowerCase();

	if (!trimmed) {
		return getFeedTracksList().slice(0, 20);
	}

	// Local matches first (instant & offline-friendly)
	const localTracks = [...getDownloadedTracksList(), ...useLibraryStore.getState().tracks];
	const seenIds = new Set<string>();
	const localMatches: Track[] = [];
	for (const track of localTracks) {
		const id = getTrackIdString(track.id);
		if (seenIds.has(id)) continue;
		const hay =
			`${track.title} ${getArtistNames(track)} ${track.album?.name ?? ''}`.toLowerCase();
		if (hay.includes(normalized)) {
			seenIds.add(id);
			localMatches.push(track);
		}
	}

	const isOfflineMode = useLibraryFilterStore.getState().activeFilters.downloadedOnly;
	if (isOfflineMode) {
		return localMatches.slice(0, 25);
	}

	try {
		const remoteResult = await searchService.search(trimmed, { limit: 20 });
		if (remoteResult.success) {
			const combined = [...localMatches];
			for (const track of remoteResult.data.tracks) {
				const id = getTrackIdString(track.id);
				if (!seenIds.has(id)) {
					seenIds.add(id);
					combined.push(track);
				}
			}
			return combined.slice(0, 25);
		}
	} catch (error) {
		logger.warn(
			'Remote Android Auto search failed; falling back to local matches',
			error instanceof Error ? error : undefined
		);
	}

	return localMatches.slice(0, 25);
}

export async function resolveAndroidAutoTrackContext(
	mediaId: string
): Promise<AndroidAutoPlayContext | null> {
	if (mediaId === ANDROID_AUTO_RESUME_LAST_ID) {
		const queue = usePlayerStore.getState().queue;
		const queueIndex = usePlayerStore.getState().queueIndex;
		if (queue.length > 0) {
			return { tracks: queue, index: Math.max(0, Math.min(queueIndex, queue.length - 1)) };
		}
		const recents = useHistoryStore.getState().getRecentTracks(25);
		if (recents.length > 0) return { tracks: recents, index: 0 };
		const downloads = getDownloadedTracksList();
		if (downloads.length > 0) return { tracks: downloads, index: 0 };
		const favorites = useLibraryStore.getState().getFavoriteTracks();
		if (favorites.length > 0) return { tracks: favorites, index: 0 };
		return null;
	}

	const cached = browsePlayContextCache.get(mediaId);
	if (
		cached &&
		cached.tracks.length > 0 &&
		cached.index >= 0 &&
		cached.index < cached.tracks.length
	) {
		return cached;
	}

	if (mediaId.startsWith(AA_DOWNLOAD_PREFIX)) {
		const rawTrackId = decodeURIComponent(mediaId.slice(AA_DOWNLOAD_PREFIX.length));
		const downloadedTracks = getDownloadedTracksList();
		const index = downloadedTracks.findIndex(
			(t) => getTrackIdString(t.id) === rawTrackId || t.id.value === rawTrackId
		);
		if (downloadedTracks.length > 0) {
			return { tracks: downloadedTracks, index: index >= 0 ? index : 0 };
		}
	}

	if (mediaId.startsWith(AA_FAVORITE_PREFIX)) {
		const parts = mediaId.slice(AA_FAVORITE_PREFIX.length).split(':');
		const targetIndex = Number.parseInt(parts[0], 10);
		const rawTrackId = parts[1] ? decodeURIComponent(parts[1]) : '';
		const favorites = useLibraryStore.getState().getFavoriteTracks();
		if (favorites.length > 0) {
			let index =
				Number.isInteger(targetIndex) && targetIndex >= 0 && targetIndex < favorites.length
					? targetIndex
					: -1;
			if (index === -1 && rawTrackId) {
				index = favorites.findIndex(
					(t) => getTrackIdString(t.id) === rawTrackId || t.id.value === rawTrackId
				);
			}
			return { tracks: favorites, index: Math.max(0, index) };
		}
	}

	if (mediaId.startsWith(AA_RECENT_PREFIX)) {
		const parts = mediaId.slice(AA_RECENT_PREFIX.length).split(':');
		const targetIndex = Number.parseInt(parts[0], 10);
		const rawTrackId = parts[1] ? decodeURIComponent(parts[1]) : '';
		const recents = useHistoryStore.getState().getRecentTracks(50);
		if (recents.length > 0) {
			let index =
				Number.isInteger(targetIndex) && targetIndex >= 0 && targetIndex < recents.length
					? targetIndex
					: -1;
			if (index === -1 && rawTrackId) {
				index = recents.findIndex(
					(t) => getTrackIdString(t.id) === rawTrackId || t.id.value === rawTrackId
				);
			}
			return { tracks: recents, index: Math.max(0, index) };
		}
	}

	if (mediaId.startsWith(AA_PLAYLIST_PREFIX)) {
		const parts = mediaId.slice(AA_PLAYLIST_PREFIX.length).split(':');
		const playlistId = decodeURIComponent(parts[0] || '');
		const targetIndex = Number.parseInt(parts[1], 10);
		const rawTrackId = parts[2] ? decodeURIComponent(parts[2]) : '';
		const playlist = useLibraryStore.getState().playlists.find((p) => p.id === playlistId);
		if (playlist && playlist.tracks.length > 0) {
			const tracks = playlist.tracks.map((pt) => pt.track);
			let index =
				Number.isInteger(targetIndex) && targetIndex >= 0 && targetIndex < tracks.length
					? targetIndex
					: -1;
			if (index === -1 && rawTrackId) {
				index = tracks.findIndex(
					(t) => getTrackIdString(t.id) === rawTrackId || t.id.value === rawTrackId
				);
			}
			return { tracks, index: Math.max(0, index) };
		}
	}

	if (mediaId === ANDROID_AUTO_ACTION_SHUFFLE_DOWNLOADS) {
		const downloadedTracks = getDownloadedTracksList();
		if (downloadedTracks.length > 0) {
			return { tracks: shuffleTracksCopy(downloadedTracks), index: 0 };
		}
		return null;
	}

	if (mediaId === ANDROID_AUTO_ACTION_SHUFFLE_FAVORITES) {
		const favorites = useLibraryStore.getState().getFavoriteTracks();
		if (favorites.length > 0) {
			return { tracks: shuffleTracksCopy(favorites), index: 0 };
		}
		return null;
	}

	if (mediaId === ANDROID_AUTO_ACTION_SHUFFLE_RECENT) {
		const recents = useHistoryStore.getState().getRecentTracks(50);
		if (recents.length > 0) {
			return { tracks: shuffleTracksCopy(recents), index: 0 };
		}
		return null;
	}

	if (mediaId === ANDROID_AUTO_ACTION_SHUFFLE_FAV_PICKS) {
		const pickTracks = getFavoritePickTracksList();
		if (pickTracks.length > 0) {
			return { tracks: shuffleTracksCopy(pickTracks), index: 0 };
		}
		return null;
	}

	if (mediaId.startsWith(AA_FAV_PICK_PREFIX)) {
		const parts = mediaId.slice(AA_FAV_PICK_PREFIX.length).split(':');
		const targetIndex = Number.parseInt(parts[0], 10);
		const rawTrackId = parts[1] ? decodeURIComponent(parts[1]) : '';
		const pickTracks = getFavoritePickTracksList();
		if (pickTracks.length > 0) {
			let index = rawTrackId
				? pickTracks.findIndex(
						(t) => getTrackIdString(t.id) === rawTrackId || t.id.value === rawTrackId
					)
				: -1;
			if (
				index === -1 &&
				Number.isInteger(targetIndex) &&
				targetIndex >= 0 &&
				targetIndex < pickTracks.length
			) {
				index = targetIndex;
			}
			return { tracks: pickTracks, index: Math.max(0, index) };
		}
	}

	if (mediaId.startsWith(AA_FEED_PREFIX)) {
		const parts = mediaId.slice(AA_FEED_PREFIX.length).split(':');
		const targetIndex = Number.parseInt(parts[0], 10);
		const rawTrackId = parts[1] ? decodeURIComponent(parts[1]) : '';
		const feedTracks = getFeedTracksList();
		if (feedTracks.length > 0) {
			let index = rawTrackId
				? feedTracks.findIndex(
						(t) => getTrackIdString(t.id) === rawTrackId || t.id.value === rawTrackId
					)
				: -1;
			if (
				index === -1 &&
				Number.isInteger(targetIndex) &&
				targetIndex >= 0 &&
				targetIndex < feedTracks.length
			) {
				index = targetIndex;
			}
			return { tracks: feedTracks, index: Math.max(0, index) };
		}
	}

	if (mediaId.startsWith(AA_QUEUE_PREFIX) || mediaId.startsWith(ANDROID_AUTO_TRACK_ID_PREFIX)) {
		const prefix = mediaId.startsWith(AA_QUEUE_PREFIX)
			? AA_QUEUE_PREFIX
			: ANDROID_AUTO_TRACK_ID_PREFIX;
		const index = Number.parseInt(mediaId.slice(prefix.length), 10);
		const queue = usePlayerStore.getState().queue;
		if (queue.length > 0) {
			return {
				tracks: queue,
				index: Number.isInteger(index) && index >= 0 && index < queue.length ? index : 0,
			};
		}
	}

	if (mediaId.startsWith(ANDROID_AUTO_BROWSE_TRACK_ID_PREFIX)) {
		const trackId = getTrackIdFromAndroidAutoMediaId(mediaId);
		const cachedTrack = browseTrackCache.get(trackId);
		if (cachedTrack) return { tracks: [cachedTrack], index: 0 };

		const appQueue = usePlayerStore.getState().queue;
		const qIndex = appQueue.findIndex((t) => getTrackIdString(t.id) === trackId);
		if (qIndex >= 0) return { tracks: appQueue, index: qIndex };

		const libraryTrack = useLibraryStore
			.getState()
			.tracks.find((t) => getTrackIdString(t.id) === trackId);
		if (libraryTrack) return { tracks: [libraryTrack], index: 0 };
	}

	return null;
}

function findOfflineFallbackTrack(track: Track | undefined): Track | null {
	if (!track) return null;
	const targetId = getTrackIdString(track.id);
	const downloads = getDownloadedTracksList();
	return (
		downloads.find(
			(d) => getTrackIdString(d.id) === targetId || d.id.value === track.id.value
		) ?? null
	);
}

export async function handleAndroidAutoPlayById(mediaId: string): Promise<boolean> {
	await ensureTrackPlayerReady();

	if (mediaId === ANDROID_AUTO_MINI_PLAYER_ID) {
		const state = usePlayerStore.getState();
		if (state.status === 'playing') {
			await playbackService.pause();
		} else {
			await playbackService.resume();
		}
		return true;
	}

	if (mediaId.startsWith(ANDROID_AUTO_NATIVE_TRACK_ID_PREFIX)) {
		return true;
	}

	const resolved = await resolveAndroidAutoTrackContext(mediaId);
	if (resolved && resolved.tracks.length > 0) {
		const trackToPlay = resolved.tracks[resolved.index];
		if (trackToPlay) {
			useHistoryStore.getState().addToHistory(trackToPlay);
		}
		try {
			await playbackService.setQueue(resolved.tracks, resolved.index);
		} catch (error) {
			const offlineTrack = findOfflineFallbackTrack(trackToPlay);
			if (offlineTrack) {
				logger.warn(
					`Playback failed for ${trackToPlay?.title}; falling back to offline download`,
					error instanceof Error ? error : undefined
				);
				await playbackService.setQueue([offlineTrack], 0);
			} else {
				throw error;
			}
		}
		if (usePlayerStore.getState().status === 'error') {
			const offlineTrack = findOfflineFallbackTrack(trackToPlay);
			if (offlineTrack) {
				logger.warn(
					`Playback error status for ${trackToPlay?.title}; falling back to offline download`
				);
				await playbackService.setQueue([offlineTrack], 0);
			}
		}
		syncAndroidAutoPlaybackFlags();
		return true;
	}

	const appQueue = usePlayerStore.getState().queue;
	const trackId = getTrackIdFromAndroidAutoMediaId(mediaId);
	const queueIndex = appQueue.findIndex((t) => getTrackIdString(t.id) === trackId);
	if (queueIndex >= 0) {
		await playbackService.setQueue(appQueue, queueIndex);
		syncAndroidAutoPlaybackFlags();
		return true;
	}

	return false;
}

const SNAPSHOT_PARENT_IDS = [
	ANDROID_AUTO_RECENT_ID,
	ANDROID_AUTO_ROOT_ID,
	'home',
	'library',
	'library_recent',
	'library_tracks',
	'library_downloads',
	'library_favorite_picks',
	'library_playlists',
] as const;

export function buildAndroidAutoSnapshot(): Record<string, AndroidAutoBrowseItem[]> {
	const snapshot: Record<string, AndroidAutoBrowseItem[]> = {};
	for (const parentId of SNAPSHOT_PARENT_IDS) {
		const items = buildAndroidAutoBrowseItemsSync(parentId);
		if (items && items.length > 0) {
			snapshot[parentId] = items.slice(0, 40);
		}
	}
	const playlists = useLibraryStore.getState().playlists.slice(0, 5);
	for (const playlist of playlists) {
		const pid = `playlist_tracks:${playlist.id}`;
		const items = buildAndroidAutoBrowseItemsSync(pid);
		if (items && items.length > 0) {
			snapshot[pid] = items.slice(0, 30);
		}
	}
	return snapshot;
}

export function syncAndroidAutoSnapshotNow(): void {
	try {
		const saver = NativeModules.TrackPlayerModule?.saveAndroidAutoSnapshot;
		if (!saver) return;
		const snapshot = buildAndroidAutoSnapshot();
		saver(JSON.stringify(snapshot));
	} catch (error) {
		logger.debug(
			'Failed to save Android Auto snapshot',
			error instanceof Error ? error : undefined
		);
	}
}

export function scheduleAndroidAutoSnapshotSync(delayMs = 350): void {
	if (snapshotSyncTimer) {
		clearTimeout(snapshotSyncTimer);
	}
	snapshotSyncTimer = setTimeout(() => {
		snapshotSyncTimer = null;
		syncAndroidAutoSnapshotNow();
	}, delayMs);
}

export function syncAndroidAutoPlaybackFlags(): void {
	try {
		const trackPlayerModule = NativeModules.TrackPlayerModule;
		if (!trackPlayerModule) return;

		const { currentTrack, isShuffled } = usePlayerStore.getState();
		const targetTrack = currentTrack ?? useHistoryStore.getState().getRecentTracks(1)[0];
		const isFavorite = targetTrack
			? useLibraryStore.getState().isFavorite(targetTrack.id.value)
			: false;

		trackPlayerModule.setAndroidAutoFavoriteState?.(isFavorite);
		trackPlayerModule.setAndroidAutoShuffleState?.(isShuffled);
	} catch (error) {
		logger.debug(
			'Failed to sync Android Auto custom action flags',
			error instanceof Error ? error : undefined
		);
	}
}

export async function handleAndroidAutoCustomAction(action: string): Promise<boolean> {
	if (action === ANDROID_AUTO_ACTION_TOGGLE_FAVORITE) {
		const { currentTrack } = usePlayerStore.getState();
		const targetTrack = currentTrack ?? useHistoryStore.getState().getRecentTracks(1)[0];
		if (!targetTrack) {
			return false;
		}
		const libraryStore = useLibraryStore.getState();
		const wasFavorite = libraryStore.isFavorite(targetTrack.id.value);
		if (!wasFavorite) {
			libraryStore.addTrack(targetTrack);
		}
		libraryStore.toggleFavorite(targetTrack.id.value);
		syncAndroidAutoPlaybackFlags();
		scheduleAndroidAutoSnapshotSync(100);
		NativeModules.TrackPlayerModule?.notifyAndroidAutoBrowseTreeChanged?.('library_tracks');
		return true;
	}

	if (action === ANDROID_AUTO_ACTION_TOGGLE_SHUFFLE) {
		usePlayerStore.getState().toggleShuffle();
		syncAndroidAutoPlaybackFlags();
		return true;
	}

	return false;
}

export async function attemptAndroidAutoErrorRecovery(): Promise<boolean> {
	const currentTrack = usePlayerStore.getState().currentTrack;
	if (!currentTrack) return false;

	const trackKey = getTrackIdString(currentTrack.id);
	if (recoveredTrackAttempts.has(trackKey)) {
		return false;
	}
	recoveredTrackAttempts.add(trackKey);

	const offlineTrack = findOfflineFallbackTrack(currentTrack);
	if (offlineTrack) {
		logger.info(`Recovering failed stream via offline copy: ${currentTrack.title}`);
		await playbackService.setQueue([offlineTrack], 0);
		return true;
	}

	return false;
}
