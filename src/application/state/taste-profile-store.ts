import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getArtistNames, type Track } from '@domain/entities/track';
import { getTrackIdString } from '@domain/value-objects/track-id';

export type SuggestionSeedMode = 'balanced' | 'recent' | 'favorites' | 'discovery';
export type SuggestionDensity = 12 | 20 | 30;

export interface TasteProfileState {
	readonly seedMode: SuggestionSeedMode;
	readonly suggestionDensity: SuggestionDensity;
	readonly favoriteArtistSeeds: string[];
	readonly excludedTrackIds: string[];
	readonly excludedArtistNames: string[];
	readonly hiddenSectionIds: string[];
	readonly pinnedSectionIds: string[];

	setSeedMode: (mode: SuggestionSeedMode) => void;
	setSuggestionDensity: (density: SuggestionDensity) => void;
	addArtistSeed: (artistName: string) => void;
	removeArtistSeed: (artistName: string) => void;
	excludeTrack: (trackId: string) => void;
	unexcludeTrack: (trackId: string) => void;
	excludeArtist: (artistName: string) => void;
	unexcludeArtist: (artistName: string) => void;
	toggleHiddenSection: (sectionId: string) => void;
	togglePinnedSection: (sectionId: string) => void;
	isTrackExcluded: (track: Track) => boolean;
	filterTracks: (tracks: readonly Track[]) => Track[];
	resetTasteProfile: () => void;
}

const INITIAL_TASTE_STATE = {
	seedMode: 'balanced' as SuggestionSeedMode,
	suggestionDensity: 20 as SuggestionDensity,
	favoriteArtistSeeds: [] as string[],
	excludedTrackIds: [] as string[],
	excludedArtistNames: [] as string[],
	hiddenSectionIds: [] as string[],
	pinnedSectionIds: [] as string[],
};

function normalizeArtistKey(name: string): string {
	return name.trim().toLowerCase();
}

export const useTasteProfileStore = create<TasteProfileState>()(
	persist(
		(set, get) => ({
			...INITIAL_TASTE_STATE,

			setSeedMode: (seedMode) => set({ seedMode }),
			setSuggestionDensity: (suggestionDensity) => set({ suggestionDensity }),

			addArtistSeed: (artistName) => {
				const trimmed = artistName.trim();
				if (!trimmed) return;
				const current = get().favoriteArtistSeeds;
				if (
					current.some(
						(existing) => normalizeArtistKey(existing) === normalizeArtistKey(trimmed)
					)
				) {
					return;
				}
				set({ favoriteArtistSeeds: [...current, trimmed] });
			},

			removeArtistSeed: (artistName) => {
				const target = normalizeArtistKey(artistName);
				set({
					favoriteArtistSeeds: get().favoriteArtistSeeds.filter(
						(item) => normalizeArtistKey(item) !== target
					),
				});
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

			resetTasteProfile: () => set(INITIAL_TASTE_STATE),
		}),
		{
			name: 'kurmusic-taste-profile',
			version: 1,
			storage: createJSONStorage(() => AsyncStorage),
			partialize: (state) => ({
				seedMode: state.seedMode,
				suggestionDensity: state.suggestionDensity,
				favoriteArtistSeeds: state.favoriteArtistSeeds,
				excludedTrackIds: state.excludedTrackIds,
				excludedArtistNames: state.excludedArtistNames,
				hiddenSectionIds: state.hiddenSectionIds,
				pinnedSectionIds: state.pinnedSectionIds,
			}),
		}
	)
);

export const useTasteSeedMode = () => useTasteProfileStore((s) => s.seedMode);
export const useTasteSuggestionDensity = () => useTasteProfileStore((s) => s.suggestionDensity);
export const useFavoriteArtistSeeds = () => useTasteProfileStore((s) => s.favoriteArtistSeeds);
export const useExcludedTrackIds = () => useTasteProfileStore((s) => s.excludedTrackIds);
export const useExcludedArtistNames = () => useTasteProfileStore((s) => s.excludedArtistNames);
export const useHiddenSectionIds = () => useTasteProfileStore((s) => s.hiddenSectionIds);
export const usePinnedSectionIds = () => useTasteProfileStore((s) => s.pinnedSectionIds);
