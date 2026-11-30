import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getArtistNames, type Track } from '@domain/entities/track';
import type { FeedItem } from '@domain/entities/feed-section';
import { AlbumId } from '@domain/value-objects/album-id';
import { Duration } from '@domain/value-objects/duration';
import { TrackId, getTrackIdString } from '@domain/value-objects/track-id';
import { useHistoryStore } from './history-store';
import { useLibraryStore } from './library-store';

export type SuggestionSeedMode = 'balanced' | 'recent' | 'favorites' | 'discovery';
export type SuggestionDensity = 12 | 20 | 30 | 45;
export type FavoritePickType = 'playlist' | 'album' | 'artist' | 'track';

export interface FavoritePick {
	readonly key: string;
	readonly type: FavoritePickType;
	readonly id: string;
	readonly title: string;
	readonly subtitle?: string;
	readonly artworkUrl?: string;
	readonly savedAt: number;
}

export type NewFavoritePick = Omit<FavoritePick, 'key' | 'savedAt'>;

export function getFavoritePickKey(type: FavoritePickType, id: string): string {
	return `${type}:${id}`;
}

export function feedItemToFavoritePick(item: FeedItem): NewFavoritePick | null {
	switch (item.type) {
		case 'artist':
			return {
				type: 'artist',
				id: item.data.id,
				title: item.data.name,
				artworkUrl: item.data.artwork?.[0]?.url,
			};
		case 'playlist':
			return {
				type: 'playlist',
				id: item.data.id,
				title: item.data.name,
				subtitle: item.data.subtitle,
				artworkUrl: item.data.artwork?.[0]?.url,
			};
		case 'album':
			return {
				type: 'album',
				id: item.data.id.value,
				title: item.data.name,
				subtitle: item.data.artists.map((a) => a.name).join(', '),
				artworkUrl: item.data.artwork?.[0]?.url,
			};
		case 'track':
			return {
				type: 'track',
				id: item.data.id.value,
				title: item.data.title,
				subtitle: getArtistNames(item.data),
				artworkUrl: item.data.artwork?.[0]?.url,
			};
	}
}

export function favoritePickToFeedItem(pick: FavoritePick): FeedItem | null {
	const artwork = pick.artworkUrl ? [{ url: pick.artworkUrl, width: 300, height: 300 }] : [];
	switch (pick.type) {
		case 'artist':
			return {
				type: 'artist',
				data: {
					id: pick.id,
					name: pick.title,
					artwork,
				},
			};
		case 'playlist':
			return {
				type: 'playlist',
				data: {
					id: pick.id,
					name: pick.title,
					subtitle: pick.subtitle,
					artwork,
				},
			};
		case 'album': {
			const albumId = AlbumId.tryFromString(pick.id);
			if (!albumId) return null;
			return {
				type: 'album',
				data: {
					id: albumId,
					name: pick.title,
					artists: pick.subtitle
						? pick.subtitle.split(',').map((name, idx) => ({
								id: `pick-artist-${idx}`,
								name: name.trim(),
							}))
						: [],
					artwork,
					trackCount: 0,
					albumType: 'album',
				},
			};
		}
		case 'track': {
			const historyTrack = useHistoryStore
				.getState()
				.getRecentTracks(50)
				.find((t) => t.id.value === pick.id);
			if (historyTrack) {
				return { type: 'track', data: historyTrack };
			}
			const libraryTrack = useLibraryStore
				.getState()
				.tracks.find((t) => t.id.value === pick.id);
			if (libraryTrack) {
				return { type: 'track', data: libraryTrack };
			}
			const trackId = TrackId.tryFromString(pick.id);
			if (!trackId) return null;
			return {
				type: 'track',
				data: {
					id: trackId,
					title: pick.title,
					artists: pick.subtitle
						? pick.subtitle.split(',').map((name, idx) => ({
								id: `pick-artist-${idx}`,
								name: name.trim(),
							}))
						: [{ id: 'unknown', name: 'Unknown Artist' }],
					duration: Duration.ZERO,
					artwork,
					source: {
						type: 'streaming',
						sourcePlugin: trackId.sourceType,
						sourceId: trackId.sourceId,
						quality: 'high',
					},
					metadata: {},
				},
			};
		}
	}
}

export interface TasteProfileState {
	readonly seedMode: SuggestionSeedMode;
	readonly suggestionDensity: SuggestionDensity;
	readonly favoriteArtistSeeds: string[];
	readonly mutedAutoArtistSeeds: string[];
	readonly favoritePicks: FavoritePick[];
	readonly excludedTrackIds: string[];
	readonly excludedArtistNames: string[];
	readonly hiddenSectionIds: string[];
	readonly sectionOrder: string[];
	readonly pinnedSectionIds: string[];
	readonly isTunerOpen: boolean;

	setSeedMode: (mode: SuggestionSeedMode) => void;
	setSuggestionDensity: (density: SuggestionDensity) => void;
	addArtistSeed: (artistName: string) => void;
	removeArtistSeed: (artistName: string) => void;
	toggleMuteAutoArtist: (artistName: string) => void;
	toggleFavoritePick: (pick: NewFavoritePick) => boolean;
	removeFavoritePick: (key: string) => void;
	isFavoritePick: (type: FavoritePickType, id: string) => boolean;
	excludeTrack: (trackId: string) => void;
	unexcludeTrack: (trackId: string) => void;
	excludeArtist: (artistName: string) => void;
	unexcludeArtist: (artistName: string) => void;
	toggleHiddenSection: (sectionId: string) => void;
	togglePinnedSection: (sectionId: string) => void;
	setSectionOrder: (order: string[]) => void;
	moveSectionOrder: (
		sectionId: string,
		direction: 'up' | 'down' | 'top' | 'bottom',
		visibleOrderIds: readonly string[]
	) => void;
	openTuner: () => void;
	closeTuner: () => void;
	isTrackExcluded: (track: Track) => boolean;
	filterTracks: (tracks: readonly Track[]) => Track[];
	resetTasteProfile: () => void;
}

const INITIAL_PERSISTED_STATE = {
	seedMode: 'balanced' as SuggestionSeedMode,
	suggestionDensity: 30 as SuggestionDensity,
	favoriteArtistSeeds: [] as string[],
	mutedAutoArtistSeeds: [] as string[],
	favoritePicks: [] as FavoritePick[],
	excludedTrackIds: [] as string[],
	excludedArtistNames: [] as string[],
	hiddenSectionIds: [] as string[],
	sectionOrder: [] as string[],
	pinnedSectionIds: [] as string[],
};

function normalizeArtistKey(name: string): string {
	return name.trim().toLowerCase();
}

function cleanArtistSeedName(name: string): string {
	return name
		.replace(/^let['’]?s\s+play\s*[-–:]?\s*/i, '')
		.replace(/\s+/g, ' ')
		.trim();
}

/**
 * Infers favorite artist seeds from play history + favorite songs,
 * excluding blocked or muted artists and manual duplicates.
 */
export function inferFavoriteArtistSeeds(limit = 4): string[] {
	const taste = useTasteProfileStore.getState();
	const blocked = new Set([
		...taste.excludedArtistNames.map(normalizeArtistKey),
		...taste.mutedAutoArtistSeeds.map(normalizeArtistKey),
		...taste.favoriteArtistSeeds.map(normalizeArtistKey),
	]);

	const scores = new Map<string, { displayName: string; score: number }>();
	const addScore = (rawName: string, delta: number) => {
		const cleaned = cleanArtistSeedName(rawName);
		const key = normalizeArtistKey(cleaned);
		if (!cleaned || key === 'unknown artist' || key === 'various artists' || blocked.has(key)) {
			return;
		}
		const existing = scores.get(key);
		if (existing) {
			existing.score += delta;
		} else {
			scores.set(key, { displayName: cleaned, score: delta });
		}
	};

	const topArtists = useHistoryStore.getState().getTopArtists(12);
	for (const entry of topArtists) {
		addScore(entry.name, entry.count * 2);
	}

	const recentTracks = useHistoryStore.getState().getRecentTracks(20);
	recentTracks.forEach((track, idx) => {
		const recencyWeight = Math.max(1, 5 - Math.floor(idx / 4));
		for (const artist of track.artists) {
			addScore(artist.name, recencyWeight);
		}
	});

	const favoriteTracks = useLibraryStore.getState().getFavoriteTracks();
	for (const track of favoriteTracks.slice(0, 30)) {
		for (const artist of track.artists) {
			addScore(artist.name, 4);
		}
	}

	return [...scores.values()]
		.sort((a, b) => b.score - a.score)
		.slice(0, limit)
		.map((entry) => entry.displayName);
}

export const useTasteProfileStore = create<TasteProfileState>()(
	persist(
		(set, get) => ({
			...INITIAL_PERSISTED_STATE,
			isTunerOpen: false,

			setSeedMode: (seedMode) => set({ seedMode }),
			setSuggestionDensity: (suggestionDensity) => set({ suggestionDensity }),

			addArtistSeed: (artistName) => {
				const trimmed = cleanArtistSeedName(artistName);
				if (!trimmed) return;
				const key = normalizeArtistKey(trimmed);
				const current = get().favoriteArtistSeeds;
				if (current.some((existing) => normalizeArtistKey(existing) === key)) {
					return;
				}
				set({
					favoriteArtistSeeds: [...current, trimmed],
					mutedAutoArtistSeeds: get().mutedAutoArtistSeeds.filter(
						(m) => normalizeArtistKey(m) !== key
					),
				});
			},

			removeArtistSeed: (artistName) => {
				const target = normalizeArtistKey(artistName);
				set({
					favoriteArtistSeeds: get().favoriteArtistSeeds.filter(
						(item) => normalizeArtistKey(item) !== target
					),
				});
			},

			toggleMuteAutoArtist: (artistName) => {
				const cleaned = cleanArtistSeedName(artistName);
				const target = normalizeArtistKey(cleaned);
				if (!target) return;
				const current = get().mutedAutoArtistSeeds;
				const exists = current.some((item) => normalizeArtistKey(item) === target);
				set({
					mutedAutoArtistSeeds: exists
						? current.filter((item) => normalizeArtistKey(item) !== target)
						: [...current, cleaned],
				});
			},

			toggleFavoritePick: (pick) => {
				const key = getFavoritePickKey(pick.type, pick.id);
				const current = get().favoritePicks;
				const exists = current.some((p) => p.key === key);
				if (exists) {
					set({ favoritePicks: current.filter((p) => p.key !== key) });
					return false;
				}
				const entry: FavoritePick = {
					...pick,
					key,
					savedAt: Date.now(),
				};
				set({ favoritePicks: [entry, ...current] });
				return true;
			},

			removeFavoritePick: (key) => {
				set({
					favoritePicks: get().favoritePicks.filter((p) => p.key !== key),
				});
			},

			isFavoritePick: (type, id) => {
				const key = getFavoritePickKey(type, id);
				return get().favoritePicks.some((p) => p.key === key);
			},

			excludeTrack: (trackId) => {
				const trimmed = trackId.trim();
				if (!trimmed) return;
				const current = get().excludedTrackIds;
				if (current.includes(trimmed)) return;
				set({ excludedTrackIds: [...current, trimmed] });
			},

			unexcludeTrack: (trackId) => {
				set({
					excludedTrackIds: get().excludedTrackIds.filter((id) => id !== trackId),
				});
			},

			excludeArtist: (artistName) => {
				const trimmed = artistName.trim();
				if (!trimmed) return;
				const key = normalizeArtistKey(trimmed);
				const current = get().excludedArtistNames;
				if (current.some((item) => normalizeArtistKey(item) === key)) return;
				set({ excludedArtistNames: [...current, trimmed] });
			},

			unexcludeArtist: (artistName) => {
				const key = normalizeArtistKey(artistName);
				set({
					excludedArtistNames: get().excludedArtistNames.filter(
						(item) => normalizeArtistKey(item) !== key
					),
				});
			},

			toggleHiddenSection: (sectionId) => {
				const current = get().hiddenSectionIds;
				const exists = current.includes(sectionId);
				set({
					hiddenSectionIds: exists
						? current.filter((id) => id !== sectionId)
						: [...current, sectionId],
				});
			},

			togglePinnedSection: (sectionId) => {
				const current = get().pinnedSectionIds;
				const exists = current.includes(sectionId);
				set({
					pinnedSectionIds: exists
						? current.filter((id) => id !== sectionId)
						: [...current, sectionId],
				});
			},

			setSectionOrder: (sectionOrder) => set({ sectionOrder }),

			moveSectionOrder: (sectionId, direction, visibleOrderIds) => {
				const seed = [...visibleOrderIds];
				for (const id of get().sectionOrder) {
					if (!seed.includes(id)) seed.push(id);
				}
				const idx = seed.indexOf(sectionId);
				if (idx === -1) return;

				const next = [...seed];
				if (direction === 'up' && idx > 0) {
					[next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
				} else if (direction === 'down' && idx < next.length - 1) {
					[next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
				} else if (direction === 'top' && idx > 0) {
					next.splice(idx, 1);
					next.unshift(sectionId);
				} else if (direction === 'bottom' && idx < next.length - 1) {
					next.splice(idx, 1);
					next.push(sectionId);
				}
				set({ sectionOrder: next });
			},

			openTuner: () => set({ isTunerOpen: true }),
			closeTuner: () => set({ isTunerOpen: false }),

			isTrackExcluded: (track) => {
				const { excludedTrackIds, excludedArtistNames } = get();
				const rawId = getTrackIdString(track.id);
				if (excludedTrackIds.includes(track.id.value) || excludedTrackIds.includes(rawId)) {
					return true;
				}
				if (excludedArtistNames.length === 0) {
					return false;
				}
				const artistLabel = getArtistNames(track).toLowerCase();
				return excludedArtistNames.some((excluded) =>
					artistLabel.includes(normalizeArtistKey(excluded))
				);
			},

			filterTracks: (tracks) => {
				const isExcluded = get().isTrackExcluded;
				return tracks.filter((track) => !isExcluded(track));
			},

			resetTasteProfile: () =>
				set({
					...INITIAL_PERSISTED_STATE,
				}),
		}),
		{
			name: 'kurmusic-taste-profile',
			version: 2,
			storage: createJSONStorage(() => AsyncStorage),
			partialize: (state) => ({
				seedMode: state.seedMode,
				suggestionDensity: state.suggestionDensity,
				favoriteArtistSeeds: state.favoriteArtistSeeds,
				mutedAutoArtistSeeds: state.mutedAutoArtistSeeds,
				favoritePicks: state.favoritePicks,
				excludedTrackIds: state.excludedTrackIds,
				excludedArtistNames: state.excludedArtistNames,
				hiddenSectionIds: state.hiddenSectionIds,
				sectionOrder: state.sectionOrder,
				pinnedSectionIds: state.pinnedSectionIds,
			}),
		}
	)
);

export const useTasteSeedMode = () => useTasteProfileStore((s) => s.seedMode);
export const useTasteSuggestionDensity = () => useTasteProfileStore((s) => s.suggestionDensity);
export const useFavoriteArtistSeeds = () => useTasteProfileStore((s) => s.favoriteArtistSeeds);
export const useFavoritePicks = () => useTasteProfileStore((s) => s.favoritePicks);
export const useExcludedTrackIds = () => useTasteProfileStore((s) => s.excludedTrackIds);
export const useExcludedArtistNames = () => useTasteProfileStore((s) => s.excludedArtistNames);
export const useHiddenSectionIds = () => useTasteProfileStore((s) => s.hiddenSectionIds);
export const useSectionOrder = () => useTasteProfileStore((s) => s.sectionOrder);
export const usePinnedSectionIds = () => useTasteProfileStore((s) => s.pinnedSectionIds);
export const useIsTunerOpen = () => useTasteProfileStore((s) => s.isTunerOpen);
