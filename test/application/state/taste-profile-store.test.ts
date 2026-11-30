import { describe, it, expect, beforeEach } from 'vitest';
import { useTasteProfileStore } from '@application/state/taste-profile-store';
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
});
