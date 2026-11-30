import { describe, it, expect, beforeEach } from 'vitest';
import {
	inferFavoriteArtistSeeds,
	useTasteProfileStore,
} from '@application/state/taste-profile-store';
import { useHistoryStore } from '@application/state/history-store';
import type { Track } from '@domain/entities/track';
import { TrackId } from '@domain/value-objects/track-id';
import { Duration } from '@domain/value-objects/duration';

function makeTrack(id: string, title: string, artistName: string): Track {
	return {
		id: TrackId.create('jiosaavn', id),
		title,
		artists: [{ id: `artist-${artistName}`, name: artistName }],
		duration: Duration.fromSeconds(200),
		artwork: [],
		source: {
			type: 'streaming',
			sourcePlugin: 'jiosaavn',
			sourceId: id,
			streamUrl: 'https://example.com/audio.mp3',
			quality: 'high',
		},
		metadata: {},
	};
}

describe('useTasteProfileStore', () => {
	beforeEach(() => {
		useTasteProfileStore.getState().resetTasteProfile();
	});

	it('excludes tracks by track ID and artist name case-insensitively', () => {
		const t1 = makeTrack('song-1', 'Song One', 'Arijit Singh');
		const t2 = makeTrack('song-2', 'Song Two', 'Anirudh Ravichander');
		const t3 = makeTrack('song-3', 'Song Three', 'Shreya Ghoshal');

		const store = useTasteProfileStore.getState();
		store.excludeTrack(t1.id.value);
		store.excludeArtist('anirudh');

		expect(useTasteProfileStore.getState().isTrackExcluded(t1)).toBe(true);
		expect(useTasteProfileStore.getState().isTrackExcluded(t2)).toBe(true);
		expect(useTasteProfileStore.getState().isTrackExcluded(t3)).toBe(false);

		const filtered = useTasteProfileStore.getState().filterTracks([t1, t2, t3]);
		expect(filtered.map((t) => t.title)).toEqual(['Song Three']);
	});

	it('manages favorite artist seeds without case duplicates', () => {
		const store = useTasteProfileStore.getState();
		store.addArtistSeed('Arijit Singh');
		store.addArtistSeed('arijit singh');
		store.addArtistSeed('K.S. Chithra');

		expect(useTasteProfileStore.getState().favoriteArtistSeeds).toEqual([
			'Arijit Singh',
			'K.S. Chithra',
		]);

		store.removeArtistSeed('ARIJIT SINGH');
		expect(useTasteProfileStore.getState().favoriteArtistSeeds).toEqual(['K.S. Chithra']);
	});

	it('toggles pinned and hidden home sections cleanly', () => {
		const store = useTasteProfileStore.getState();
		store.togglePinnedSection('jiosaavn-charts');
		store.toggleHiddenSection('jiosaavn-radio');

		expect(useTasteProfileStore.getState().pinnedSectionIds).toEqual(['jiosaavn-charts']);
		expect(useTasteProfileStore.getState().hiddenSectionIds).toEqual(['jiosaavn-radio']);

		store.togglePinnedSection('jiosaavn-charts');
		expect(useTasteProfileStore.getState().pinnedSectionIds).toEqual([]);
	});

	it('defaults to 30 tracks per shelf, saves favorite picks, infers artist seeds, and reorders shelves', () => {
		useHistoryStore.getState().clearHistory();
		const store = useTasteProfileStore.getState();
		expect(store.suggestionDensity).toBe(30);

		const saved = store.toggleFavoritePick({
			type: 'artist',
			id: 'station-sithara',
			title: "Let's Play - Sithara",
		});
		expect(saved).toBe(true);
		expect(useTasteProfileStore.getState().favoritePicks).toHaveLength(1);
		expect(useTasteProfileStore.getState().isFavoritePick('artist', 'station-sithara')).toBe(
			true
		);

		useHistoryStore.getState().addToHistory(makeTrack('s-1', 'Song A', 'Sithara Krishnakumar'));
		useHistoryStore.getState().addToHistory(makeTrack('s-2', 'Song B', 'Anirudh Ravichander'));
		const inferred = inferFavoriteArtistSeeds(4);
		expect(inferred).toContain('Anirudh Ravichander');
		expect(inferred).toContain('Sithara Krishnakumar');

		store.moveSectionOrder('s3', 'top', ['s1', 's2', 's3']);
		expect(useTasteProfileStore.getState().sectionOrder).toEqual(['s3', 's1', 's2']);
	});
});
