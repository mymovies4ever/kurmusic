import type {
	FeedFilterChip,
	FeedItem,
	FeedSection,
	HomeFeedData,
} from '@domain/entities/feed-section';
import type { Track } from '@domain/entities/track';
import type {
	HomeFeedOperations,
	PlaylistTracksPage,
} from '@plugins/core/interfaces/home-feed-provider';
import { err, ok, type Result } from '@shared/types/result';
import {
	getHomeContentLanguageHeader,
	useSettingsStore,
	type HomeFeedPrioritySection,
} from '@/src/application/state/settings-store';
import { useHistoryStore } from '@/src/application/state/history-store';
import { useLibraryStore } from '@/src/application/state/library-store';
import { useTasteProfileStore } from '@/src/application/state/taste-profile-store';
import type {
	JioSaavnLaunchData,
	JioSaavnLaunchModule,
	JioSaavnAlbum,
	JioSaavnPlaylist,
	JioSaavnRadioStation,
	JioSaavnSong,
} from './types';
import type { JioSaavnClient } from './client';
import { mapAlbum, mapArtistStation, mapPlaylistFeed, mapSong, stripSourcePrefix } from './mappers';

export type {
	HomeFeedOperations,
	PlaylistTracksPage,
} from '@plugins/core/interfaces/home-feed-provider';

interface SectionDefinition {
	key: string;
	titleMatcher: (title: string) => boolean;
	mapItems: (items: unknown[]) => FeedItem[];
	subtitle?: string;
}

const PLAYLIST_FETCH_LIMIT = 200;
const BLACKHOLE_COLLECTION_ORDER = [
	'new_trending',
	'charts',
	'new_albums',
	'tag_mixes',
	'top_playlists',
	'radio',
	'city_mod',
	'artist_recos',
] as const;

const BLACKHOLE_SECTION_PRIORITY = [
	'jiosaavn-new-trending',
	'jiosaavn-charts',
	'jiosaavn-new-albums',
	'jiosaavn-tag-mixes',
	'jiosaavn-top-playlists',
	'jiosaavn-radio',
	'jiosaavn-city-mod',
	'jiosaavn-artist-recos',
] as const;

const matchesTitle =
	(...patterns: string[]) =>
	(title: string) =>
		patterns.some((pattern) => title.toLowerCase().includes(pattern));

function mapMixedFeedItems(items: unknown[]): FeedItem[] {
	const mapped: FeedItem[] = [];

	for (const item of items) {
		if (!item || typeof item !== 'object') {
			continue;
		}

		const candidate = item as JioSaavnSong | JioSaavnAlbum | JioSaavnPlaylist;

		if (candidate.type === 'song') {
			const track = mapSong(candidate as JioSaavnSong);
			if (track) {
				mapped.push({ type: 'track', data: track });
				continue;
			}
		} else if (candidate.type === 'album') {
			const album = mapAlbum(candidate as JioSaavnAlbum);
			if (album) {
				mapped.push({ type: 'album', data: album });
				continue;
			}
		} else if (candidate.type === 'playlist') {
			const playlist = mapPlaylistFeed(candidate as JioSaavnPlaylist);
			if (playlist) {
				mapped.push({ type: 'playlist', data: playlist });
				continue;
			}
		}

		// Fallback for missing or non-standard type property
		const album = mapAlbum(candidate as JioSaavnAlbum);
		if (album) {
			mapped.push({ type: 'album', data: album });
			continue;
		}

		const track = mapSong(candidate as JioSaavnSong);
		if (track) {
			mapped.push({ type: 'track', data: track });
			continue;
		}

		const playlist = mapPlaylistFeed(candidate as JioSaavnPlaylist);
		if (playlist) {
			mapped.push({ type: 'playlist', data: playlist });
			continue;
		}
	}

	return mapped;
}

function mapAnyFeedItems(items: unknown[]): FeedItem[] {
	const mapped: FeedItem[] = [];

	for (const item of items) {
		if (!item || typeof item !== 'object') {
			continue;
		}

		const candidate = item as
			| JioSaavnSong
			| JioSaavnAlbum
			| JioSaavnPlaylist
			| JioSaavnRadioStation;

		if (candidate.type === 'radio_station') {
			const artist = mapArtistStation(candidate as JioSaavnRadioStation);
			if (artist) {
				mapped.push({ type: 'artist', data: artist });
			}
			continue;
		}

		const mixed = mapMixedFeedItems([candidate]);
		if (mixed.length > 0) {
			mapped.push(...mixed);
			continue;
		}

		const playlist = mapPlaylistFeed(candidate as JioSaavnPlaylist);
		if (playlist) {
			mapped.push({ type: 'playlist', data: playlist });
		}
	}

	return mapped;
}

function mapPlaylistItems(items: unknown[]): FeedItem[] {
	return items
		.map((item) => mapPlaylistFeed(item as JioSaavnPlaylist))
		.filter(
			(playlist): playlist is NonNullable<ReturnType<typeof mapPlaylistFeed>> => !!playlist
		)
		.map((playlist) => ({ type: 'playlist' as const, data: playlist }));
}

function mapArtistStationItems(items: unknown[]): FeedItem[] {
	return items
		.map((item) => mapArtistStation(item as JioSaavnRadioStation))
		.filter((artist): artist is NonNullable<ReturnType<typeof mapArtistStation>> => !!artist)
		.map((artist) => ({ type: 'artist' as const, data: artist }));
}

const SECTION_DEFINITIONS: SectionDefinition[] = [
	{
		key: 'new_trending',
		titleMatcher: matchesTitle('trending now', 'trending'),
		mapItems: mapMixedFeedItems,
		subtitle: 'What is moving fastest right now',
	},
	{
		key: 'charts',
		titleMatcher: matchesTitle('top charts', 'superhits', 'chartbusters'),
		mapItems: mapPlaylistItems,
		subtitle: 'The biggest chart playlists on JioSaavn',
	},
	{
		key: 'new_albums',
		titleMatcher: matchesTitle(
			'new releases',
			'new release',
			'new albums',
			'latest albums',
			'albums',
			'top albums'
		),
		mapItems: mapMixedFeedItems,
		subtitle: 'Fresh songs and albums just added',
	},
	{
		key: 'tag_mixes',
		titleMatcher: matchesTitle('mixes', 'tag mixes', 'mix'),
		mapItems: mapAnyFeedItems,
		subtitle: 'Auto-curated mixes from JioSaavn',
	},
	{
		key: 'top_playlists',
		titleMatcher: matchesTitle('editorial picks', 'editor picks'),
		mapItems: mapPlaylistItems,
		subtitle: 'Curated playlists from JioSaavn editors',
	},
	{
		key: 'artist_recos',
		titleMatcher: matchesTitle('recommended artist stations', 'artist stations'),
		mapItems: mapArtistStationItems,
		subtitle: 'Open an artist to start their station',
	},
	{
		key: 'promo:fresh-hits',
		titleMatcher: matchesTitle('fresh hits'),
		mapItems: mapMixedFeedItems,
		subtitle: 'More new favorites to explore',
	},
	{
		key: 'promo:genres',
		titleMatcher: matchesTitle('top genres', 'genres & moods'),
		mapItems: mapPlaylistItems,
		subtitle: 'Jump into genres, moods, and starter collections',
	},
	{
		key: 'radio',
		titleMatcher: matchesTitle('radio stations', 'radio'),
		mapItems: mapArtistStationItems,
		subtitle: 'Lean back with artist and station-based recommendations',
	},
	{
		key: 'promo:podcasts',
		titleMatcher: matchesTitle('trending podcasts', 'podcasts'),
		mapItems: mapAnyFeedItems,
		subtitle: 'Popular spoken-audio recommendations from JioSaavn',
	},
	{
		key: 'city_mod',
		titleMatcher: matchesTitle(`what's hot`, 'trending this week', 'hot in'),
		mapItems: mapAnyFeedItems,
		subtitle: 'Regional momentum and what is trending around you',
	},
	{
		key: 'promo:classics',
		titleMatcher: matchesTitle('best of 90s', '90s', 'retro'),
		mapItems: mapAnyFeedItems,
		subtitle: 'Throwback recommendations and catalog favorites',
	},
	{
		key: 'promo:new-release-focus',
		titleMatcher: matchesTitle('new releases pop', 'new releases', 'pop -'),
		mapItems: mapAnyFeedItems,
		subtitle: 'More focused release shelves directly from JioSaavn promos',
	},
];

function createSection(
	key: string,
	title: string,
	items: FeedItem[],
	subtitle?: string
): FeedSection | null {
	if (items.length === 0) {
		return null;
	}

	return {
		id: `jiosaavn-${key.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
		title,
		subtitle,
		items,
		source: 'remote',
	};
}

function getFallbackTitleForModule(key: string): string {
	switch (key) {
		case 'new_trending':
			return 'Trending Now';
		case 'charts':
			return 'Top Charts';
		case 'new_albums':
			return 'New Releases';
		case 'top_playlists':
			return 'Editorial Picks';
		case 'city_mod':
			return 'Hot Around You';
		case 'tag_mixes':
			return 'Mixes For You';
		case 'fresh-hits':
		case 'promo:fresh-hits':
			return 'Fresh Hits';
		default: {
			const cleaned = key.replace(/^(promo:|jiosaavn-|_)/, '').replace(/[-_]/g, ' ');
			return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
		}
	}
}

function getModuleOrder(modules?: Record<string, JioSaavnLaunchModule>): string[] {
	if (!modules) {
		return [];
	}

	const preferredOrder = new Map<string, number>(
		BLACKHOLE_COLLECTION_ORDER.map((key, index) => [key, index] as const)
	);

	return Object.entries(modules)
		.sort(([leftKey, left], [rightKey, right]) => {
			const leftPreferred = preferredOrder.get(leftKey);
			const rightPreferred = preferredOrder.get(rightKey);

			if (leftPreferred !== undefined && rightPreferred !== undefined) {
				return (
					leftPreferred - rightPreferred ||
					(left.position ?? 999) - (right.position ?? 999)
				);
			}

			if (leftPreferred !== undefined) {
				return -1;
			}

			if (rightPreferred !== undefined) {
				return 1;
			}

			const leftPromo = leftKey.startsWith('promo');
			const rightPromo = rightKey.startsWith('promo');
			if (leftPromo !== rightPromo) {
				return leftPromo ? 1 : -1;
			}

			return (
				(left.position ?? 999) - (right.position ?? 999) || leftKey.localeCompare(rightKey)
			);
		})
		.map(([key]) => key);
}

function itemDedupKey(item: FeedItem): string {
	switch (item.type) {
		case 'track':
			return `track:${item.data.id.value}`;
		case 'album':
			return `album:${item.data.id.value}`;
		case 'artist':
			return `artist:${item.data.id}`;
		case 'playlist':
			return `playlist:${item.data.id}`;
	}
}

function dedupeSections(sections: FeedSection[]): FeedSection[] {
	const seenSectionTitles = new Set<string>();
	const deduped: FeedSection[] = [];

	for (const section of sections) {
		const titleKey = section.title.trim().toLowerCase();
		if (seenSectionTitles.has(titleKey)) {
			continue;
		}

		const seenInThisSection = new Set<string>();
		const items = section.items.filter((item) => {
			const key = itemDedupKey(item);
			if (seenInThisSection.has(key)) {
				return false;
			}
			seenInThisSection.add(key);
			return true;
		});

		if (items.length === 0) {
			continue;
		}

		seenSectionTitles.add(titleKey);
		deduped.push({
			...section,
			items,
		});
	}

	return deduped;
}

const DEFAULT_FILTER_CHIPS: FeedFilterChip[] = [
	{ text: 'For You', isSelected: false },
	{ text: 'Daylist', isSelected: false },
	{ text: 'Radio', isSelected: false },
	{ text: 'Romance', isSelected: false },
	{ text: 'Chill', isSelected: false },
	{ text: 'Workout', isSelected: false },
	{ text: 'Party', isSelected: false },
];

function getTimeOfDayProfile(): { title: string; subtitle: string; tag: string } {
	const hour = new Date().getHours();
	if (hour >= 5 && hour < 12) {
		return {
			title: 'Morning Daylist',
			subtitle: 'Fresh start tuned to your morning energy',
			tag: 'Feel Good',
		};
	}
	if (hour >= 12 && hour < 17) {
		return {
			title: 'Afternoon Flow',
			subtitle: 'Steady rhythm for your afternoon',
			tag: 'Chill',
		};
	}
	if (hour >= 17 && hour < 22) {
		return {
			title: 'Evening Unwind',
			subtitle: 'Warm evening picks from your taste profile',
			tag: 'Romance',
		};
	}
	return {
		title: 'Late Night Vibes',
		subtitle: 'Mellow late-night soundtrack',
		tag: 'Lo-Fi',
	};
}

function filterSectionByTasteProfile(section: FeedSection): FeedSection | null {
	const taste = useTasteProfileStore.getState();
	if (taste.hiddenSectionIds.includes(section.id)) {
		return null;
	}

	const filteredItems = section.items.filter((item) => {
		if (item.type !== 'track') return true;
		return !taste.isTrackExcluded(item.data);
	});

	if (filteredItems.length === 0) {
		return null;
	}

	return {
		...section,
		items: filteredItems,
	};
}

function prioritizeSections(sections: FeedSection[]): FeedSection[] {
	const configuredPriority = useSettingsStore.getState().homeFeedPriority;
	const { pinnedSectionIds } = useTasteProfileStore.getState();
	const blackholePriority = new Map<string, number>(
		BLACKHOLE_SECTION_PRIORITY.map((key, index) => [key, index] as const)
	);
	const sectionToPriorityKey = (section: FeedSection): HomeFeedPrioritySection | null => {
		const lowerId = section.id.toLowerCase();
		const lowerTitle = section.title.toLowerCase();

		if (
			lowerId.includes('new-albums') ||
			lowerId.includes('new-releases') ||
			lowerTitle.includes('album') ||
			lowerTitle.includes('new release')
		) {
			return 'new-releases';
		}

		switch (section.id) {
			case 'jiosaavn-new-trending':
				return 'trending-now';
			case 'jiosaavn-localized-charts':
			case 'jiosaavn-charts':
				return 'top-charts';
			case 'jiosaavn-city-mod':
				return 'hot-in-thiruvananthapuram';
			case 'jiosaavn-localized-editorial-picks':
			case 'jiosaavn-top-playlists':
				return 'editorial-picks';
			case 'jiosaavn-radio':
				return 'radio-stations';
			case 'jiosaavn-artist-recos':
				return 'recommended-artist-stations';
			default:
				return lowerTitle === 'fresh hits' ? 'fresh-hits' : null;
		}
	};

	const priorityMap = new Map<string, number>(
		configuredPriority.map((key, index) => [key, index])
	);
	const pinnedMap = new Map<string, number>(
		pinnedSectionIds.map((id, index) => [id, index] as const)
	);

	const getBlackholeIndex = (id: string): number | undefined => {
		const exact = blackholePriority.get(id);
		if (exact !== undefined) return exact;
		const lower = id.toLowerCase();
		if (lower.includes('new-albums') || lower.includes('new-releases')) {
			return blackholePriority.get('jiosaavn-new-albums');
		}
		if (lower.includes('trending')) {
			return blackholePriority.get('jiosaavn-new-trending');
		}
		if (lower.includes('charts')) {
			return blackholePriority.get('jiosaavn-charts');
		}
		return undefined;
	};

	const visibleSections = sections
		.map(filterSectionByTasteProfile)
		.filter((section): section is FeedSection => section !== null);

	return [...visibleSections].sort((left, right) => {
		// 1. Pinned sections always come first (in pinned order)
		const leftPin = pinnedMap.get(left.id);
		const rightPin = pinnedMap.get(right.id);
		if (leftPin !== undefined && rightPin !== undefined) return leftPin - rightPin;
		if (leftPin !== undefined) return -1;
		if (rightPin !== undefined) return 1;

		// 2. Personalized "Recommended For You" & "Daylist" stay near top
		const isLeftPersonal =
			left.id === 'jiosaavn-recommended-for-you' || left.id === 'jiosaavn-daylist';
		const isRightPersonal =
			right.id === 'jiosaavn-recommended-for-you' || right.id === 'jiosaavn-daylist';
		if (isLeftPersonal !== isRightPersonal) {
			return isLeftPersonal ? -1 : 1;
		}

		// 3. Respect user's configured homeFeedPriority BEFORE fallback blackhole order
		const leftPriority = priorityMap.get(sectionToPriorityKey(left) ?? '');
		const rightPriority = priorityMap.get(sectionToPriorityKey(right) ?? '');
		if (leftPriority !== undefined && rightPriority !== undefined) {
			return leftPriority - rightPriority;
		}
		if (leftPriority !== undefined) return -1;
		if (rightPriority !== undefined) return 1;

		// 4. Fallback default ordering
		const leftBlackhole = getBlackholeIndex(left.id);
		const rightBlackhole = getBlackholeIndex(right.id);
		if (leftBlackhole !== undefined && rightBlackhole !== undefined) {
			return leftBlackhole - rightBlackhole;
		}
		if (leftBlackhole !== undefined) return -1;
		if (rightBlackhole !== undefined) return 1;

		return 0;
	});
}

async function buildPersonalizedRecommendationSection(
	client: JioSaavnClient,
	language?: string
): Promise<FeedSection | null> {
	const taste = useTasteProfileStore.getState();
	const recentTracks = useHistoryStore.getState().getRecentTracks(10);
	const favoriteTracks = useLibraryStore.getState().getFavoriteTracks();

	let candidateSeeds: Track[] = [];
	if (taste.seedMode === 'recent') {
		candidateSeeds = recentTracks.slice(0, 3);
	} else if (taste.seedMode === 'favorites') {
		candidateSeeds = favoriteTracks.slice(0, 3);
	} else if (taste.seedMode === 'discovery') {
		candidateSeeds = [...recentTracks.slice(2, 5), ...favoriteTracks.slice(0, 2)].slice(0, 3);
	} else {
		candidateSeeds = [
			...recentTracks.slice(0, 2),
			...favoriteTracks
				.filter((f) => !recentTracks.some((r) => r.id.value === f.id.value))
				.slice(0, 1),
		];
	}

	const validSeeds = candidateSeeds.filter((track) => !taste.isTrackExcluded(track));
	const artistSeeds = taste.favoriteArtistSeeds.slice(0, 2);

	const recoCalls: Promise<JioSaavnSong[]>[] = validSeeds.map((seed) => {
		const rawId = seed.id.value.replace(/^[^:]+:/, '');
		return rawId
			? client.getSongSuggestions(rawId, Math.ceil(taste.suggestionDensity / 2), language)
			: Promise.resolve([]);
	});

	for (const artistName of artistSeeds) {
		recoCalls.push(
			client
				.createArtistStation(artistName, language)
				.then((stationId) => client.getRadioSongs(stationId, 8, 1, language))
				.catch(() => [])
		);
	}

	if (recoCalls.length === 0) {
		return null;
	}

	const settled = await Promise.allSettled(recoCalls);
	const seenIds = new Set<string>(validSeeds.map((s) => s.id.value));
	const blendedTracks: Track[] = [];

	for (const res of settled) {
		if (res.status !== 'fulfilled' || !Array.isArray(res.value)) continue;
		for (const song of res.value) {
			const track = mapSong(song);
			if (!track || seenIds.has(track.id.value) || taste.isTrackExcluded(track)) {
				continue;
			}
			seenIds.add(track.id.value);
			blendedTracks.push(track);
			if (blendedTracks.length >= taste.suggestionDensity) break;
		}
		if (blendedTracks.length >= taste.suggestionDensity) break;
	}

	if (blendedTracks.length === 0) {
		return null;
	}

	const seedLabel = validSeeds[0]?.title ?? artistSeeds[0];
	const subtitle =
		validSeeds.length > 1 || artistSeeds.length > 0
			? `Blended from ${seedLabel} & your ${taste.seedMode} taste`
			: `Inspired by ${seedLabel}`;

	return createSection(
		'recommended-for-you',
		'Recommended For You',
		blendedTracks.map((track) => ({ type: 'track' as const, data: track })),
		subtitle
	);
}

async function buildDaylistSection(
	client: JioSaavnClient,
	language?: string
): Promise<FeedSection | null> {
	const profile = getTimeOfDayProfile();
	const taste = useTasteProfileStore.getState();
	try {
		const stationId = await client.createTagStation(profile.tag, language);
		const songs = await client.getRadioSongs(stationId, 14, 1, language);
		const items: FeedItem[] = songs
			.map(mapSong)
			.filter((track): track is Track => !!track && !taste.isTrackExcluded(track))
			.map((track) => ({ type: 'track' as const, data: track }));

		if (items.length === 0) return null;
		return createSection('daylist', profile.title, items, profile.subtitle);
	} catch {
		return null;
	}
}

async function buildHomeFeed(client: JioSaavnClient, language?: string): Promise<HomeFeedData> {
	const launchData = (await client.getLaunchData(
		language ?? getHomeContentLanguageHeader()
	)) as JioSaavnLaunchData & {
		collections?: string[];
		collections_temp?: string[];
	};
	const sections: FeedSection[] = [];

	const collectionOrder =
		Array.isArray(launchData.collections) && launchData.collections.length > 0
			? launchData.collections
			: getModuleOrder(launchData.modules);
	const promoCollectionOrder = Array.isArray(launchData.collections_temp)
		? launchData.collections_temp.filter(
				(collection, index, array) =>
					typeof collection === 'string' &&
					array.indexOf(collection) === index &&
					!collectionOrder.includes(collection)
			)
		: [];

	const processedModuleKeys = new Set<string>();

	const allModuleKeys = [
		...collectionOrder,
		...promoCollectionOrder,
		...(launchData.modules
			? Object.keys(launchData.modules).filter(
					(k) => !collectionOrder.includes(k) && !promoCollectionOrder.includes(k)
				)
			: []),
		...BLACKHOLE_COLLECTION_ORDER.filter(
			(k) =>
				!collectionOrder.includes(k) &&
				!promoCollectionOrder.includes(k) &&
				Array.isArray(launchData[k]) &&
				(launchData[k] as unknown[]).length > 0
		),
	];

	for (const moduleKey of allModuleKeys) {
		if (processedModuleKeys.has(moduleKey)) {
			continue;
		}

		const module = launchData.modules?.[moduleKey];
		const title = module?.title?.trim() || getFallbackTitleForModule(moduleKey);
		const items = launchData[moduleKey];

		if (!title || !Array.isArray(items) || items.length === 0) {
			continue;
		}

		const definition = SECTION_DEFINITIONS.find(
			(candidate) =>
				candidate.titleMatcher(title) ||
				candidate.key === moduleKey ||
				moduleKey.startsWith(candidate.key) ||
				moduleKey.startsWith('promo:')
		);

		const mappedItems = definition ? definition.mapItems(items) : mapAnyFeedItems(items);
		if (mappedItems.length === 0) {
			continue;
		}

		const section = createSection(
			moduleKey,
			title,
			mappedItems,
			definition?.subtitle ?? module?.subtitle
		);
		if (section) {
			sections.push(section);
		}
		processedModuleKeys.add(moduleKey);
	}

	// ── Dynamic user recommendations & Daylist shelves ──────────────────────
	const [recoResult, daylistResult] = await Promise.allSettled([
		buildPersonalizedRecommendationSection(client, language),
		buildDaylistSection(client, language),
	]);

	if (daylistResult.status === 'fulfilled' && daylistResult.value) {
		sections.unshift(daylistResult.value);
	}
	if (recoResult.status === 'fulfilled' && recoResult.value) {
		sections.unshift(recoResult.value);
	}

	if (
		!processedModuleKeys.has('radio') &&
		Array.isArray(launchData.radio) &&
		launchData.radio.length > 0
	) {
		const radioItems = mapArtistStationItems(launchData.radio);
		const radioSection = createSection(
			'radio',
			'Featured Radio Stations',
			radioItems,
			'Language-tuned live station recommendations'
		);
		if (radioSection) {
			sections.push(radioSection);
		}
	}

	if (
		!processedModuleKeys.has('artist_recos') &&
		Array.isArray(launchData.artist_recos) &&
		launchData.artist_recos.length > 0
	) {
		const artistRecoItems = mapArtistStationItems(launchData.artist_recos);
		const artistRecoSection = createSection(
			'artist_recos',
			'Recommended Artist Radio Stations',
			artistRecoItems,
			'Continuous radio stations based on top artists'
		);
		if (artistRecoSection) {
			sections.push(artistRecoSection);
		}
	}

	const deduped = dedupeSections(sections);

	// ── Pre-enrich track sections with recommendations ────────────────────────
	// For each section that contains tracks, fetch song suggestions in parallel
	// so carousels start with more content without needing scroll-triggered load-more.
	// We use Promise.allSettled so a failed enrichment never blocks the rest of the feed.
	const MAX_TRACK_SECTION_ENRICHMENTS = 5;
	const trackSections = deduped
		.filter((s) => s.items.some((item) => item.type === 'track') && s.source === 'remote')
		.slice(0, MAX_TRACK_SECTION_ENRICHMENTS);

	if (trackSections.length > 0) {
		const enrichmentResults = await Promise.allSettled(
			trackSections.map(async (section) => {
				const lastTrack = [...section.items]
					.reverse()
					.find((item) => item.type === 'track');
				if (!lastTrack || lastTrack.type !== 'track')
					return { sectionId: section.id, newItems: [] };

				// Strip source prefix (e.g. "jiosaavn:") to get the raw JioSaavn song ID
				const rawSongId = lastTrack.data.id.value.replace(/^[^:]+:/, '');
				if (!rawSongId) return { sectionId: section.id, newItems: [] };

				const suggestions = await client.getSongSuggestions(rawSongId, 20, language);
				const raw = Array.isArray(suggestions) ? suggestions : [];

				// Build the set of IDs already in this section for deduplication
				const existingIds = new Set(
					section.items
						.filter((item) => item.type === 'track')
						.map((item) => (item.type === 'track' ? item.data.id.value : ''))
				);

				const newItems: FeedItem[] = raw
					.map((song) => {
						const track = mapSong(song);
						if (!track || existingIds.has(track.id.value)) return null;
						existingIds.add(track.id.value);
						return { type: 'track' as const, data: track } as FeedItem;
					})
					.filter((item): item is FeedItem => item !== null);

				return { sectionId: section.id, newItems };
			})
		);

		// Apply enrichments — mutate a working copy of deduped sections
		const enrichmentMap = new Map<string, FeedItem[]>();
		for (const result of enrichmentResults) {
			if (result.status === 'fulfilled' && result.value.newItems.length > 0) {
				enrichmentMap.set(result.value.sectionId, result.value.newItems);
			}
		}

		if (enrichmentMap.size > 0) {
			const enriched = deduped.map((section) => {
				const extras = enrichmentMap.get(section.id);
				if (!extras) return section;
				return { ...section, items: [...section.items, ...extras] };
			});
			return {
				sections: prioritizeSections(enriched),
				filterChips: DEFAULT_FILTER_CHIPS,
				hasContinuation: true,
			};
		}
	}

	return {
		sections: prioritizeSections(deduped),
		filterChips: DEFAULT_FILTER_CHIPS,
		hasContinuation: true,
	};
}

async function buildFilteredHomeFeed(
	client: JioSaavnClient,
	chipText: string,
	language?: string
): Promise<HomeFeedData> {
	const normalized = chipText.trim().toLowerCase();
	const taste = useTasteProfileStore.getState();

	if (normalized === 'for you') {
		const [recoSection, daylistSection, launchData] = await Promise.all([
			buildPersonalizedRecommendationSection(client, language),
			buildDaylistSection(client, language),
			client.getLaunchData(language ?? getHomeContentLanguageHeader()),
		]);
		const sections: FeedSection[] = [];
		if (recoSection) sections.push(recoSection);
		if (daylistSection) sections.push(daylistSection);
		if (Array.isArray(launchData.artist_recos) && launchData.artist_recos.length > 0) {
			const artistSection = createSection(
				'artist_recos',
				'Artist Stations For You',
				mapArtistStationItems(launchData.artist_recos),
				'Tailored artist radios'
			);
			if (artistSection) sections.push(artistSection);
		}
		return {
			sections: prioritizeSections(dedupeSections(sections)),
			filterChips: DEFAULT_FILTER_CHIPS,
			hasContinuation: false,
		};
	}

	if (normalized === 'daylist') {
		const [daylistSection, recoSection] = await Promise.all([
			buildDaylistSection(client, language),
			buildPersonalizedRecommendationSection(client, language),
		]);
		const sections: FeedSection[] = [];
		if (daylistSection) sections.push(daylistSection);
		if (recoSection) sections.push(recoSection);
		return {
			sections: prioritizeSections(dedupeSections(sections)),
			filterChips: DEFAULT_FILTER_CHIPS,
			hasContinuation: false,
		};
	}

	if (normalized === 'radio') {
		const [browse, launch] = await Promise.allSettled([
			client.getBrowseModules(language),
			client.getLaunchData(language ?? getHomeContentLanguageHeader()),
		]);
		const sections: FeedSection[] = [];
		const radioList =
			(browse.status === 'fulfilled' ? browse.value.radio : undefined) ??
			(launch.status === 'fulfilled' ? launch.value.radio : undefined) ??
			[];
		if (radioList.length > 0) {
			const sec = createSection(
				'radio',
				'Featured Radio Stations',
				mapArtistStationItems(radioList),
				'Non-stop curated stations'
			);
			if (sec) sections.push(sec);
		}
		if (launch.status === 'fulfilled' && Array.isArray(launch.value.artist_recos)) {
			const artistSec = createSection(
				'artist_recos',
				'Recommended Artist Stations',
				mapArtistStationItems(launch.value.artist_recos),
				'Continuous artist mixes'
			);
			if (artistSec) sections.push(artistSec);
		}
		return {
			sections: prioritizeSections(dedupeSections(sections)),
			filterChips: DEFAULT_FILTER_CHIPS,
			hasContinuation: false,
		};
	}

	const sections: FeedSection[] = [];
	const [stationRes, playlistRes] = await Promise.allSettled([
		client
			.createTagStation(chipText, language)
			.then((id) => client.getRadioSongs(id, 20, 1, language)),
		client.searchPlaylistsWeb(`${chipText} hits`, 1, 15, language),
	]);

	if (stationRes.status === 'fulfilled' && stationRes.value.length > 0) {
		const tracks = stationRes.value
			.map(mapSong)
			.filter((track): track is Track => !!track && !taste.isTrackExcluded(track));
		const tagSection = createSection(
			`tag-${normalized}`,
			`${chipText} Radio`,
			tracks.map((track) => ({ type: 'track' as const, data: track })),
			`Continuous ${chipText.toLowerCase()} mix`
		);
		if (tagSection) sections.push(tagSection);
	}

	if (playlistRes.status === 'fulfilled' && playlistRes.value.results.length > 0) {
		const plSection = createSection(
			`playlists-${normalized}`,
			`${chipText} Playlists`,
			mapPlaylistItems(playlistRes.value.results),
			`Curated ${chipText.toLowerCase()} collections`
		);
		if (plSection) sections.push(plSection);
	}

	if (sections.length === 0) {
		return buildHomeFeed(client, language);
	}

	return {
		sections: prioritizeSections(dedupeSections(sections)),
		filterChips: DEFAULT_FILTER_CHIPS,
		hasContinuation: false,
	};
}

export function createHomeFeedOperations(client: JioSaavnClient): HomeFeedOperations {
	let featuredPlaylistPage = 1;

	return {
		async getHomeFeed(language?: string): Promise<Result<HomeFeedData, Error>> {
			try {
				featuredPlaylistPage = 1;
				const data = await buildHomeFeed(client, language);
				return ok(data);
			} catch (error) {
				return err(error instanceof Error ? error : new Error(String(error)));
			}
		},

		async applyFilter(
			chipText: string,
			language?: string
		): Promise<Result<HomeFeedData, Error>> {
			try {
				const data = await buildFilteredHomeFeed(client, chipText, language);
				return ok(data);
			} catch (error) {
				return err(error instanceof Error ? error : new Error(String(error)));
			}
		},

		async loadMore(language?: string): Promise<Result<HomeFeedData, Error>> {
			try {
				featuredPlaylistPage += 1;
				const [featuredRes, browseRes] = await Promise.allSettled([
					client.getFeaturedPlaylists(featuredPlaylistPage, 16, language),
					featuredPlaylistPage === 2
						? client.getBrowseModules(language)
						: Promise.resolve(null),
				]);

				const sections: FeedSection[] = [];
				if (
					featuredRes.status === 'fulfilled' &&
					Array.isArray(featuredRes.value.data) &&
					featuredRes.value.data.length > 0
				) {
					const plSection = createSection(
						`more-featured-${featuredPlaylistPage}`,
						`Discover Playlists (${featuredPlaylistPage})`,
						mapPlaylistItems(featuredRes.value.data),
						'More curated playlists for you'
					);
					if (plSection) sections.push(plSection);
				}

				if (browseRes.status === 'fulfilled' && browseRes.value) {
					if (
						Array.isArray(browseRes.value.charts) &&
						browseRes.value.charts.length > 0
					) {
						const chartSec = createSection(
							'browse-charts',
							'Regional & Viral Charts',
							mapPlaylistItems(browseRes.value.charts),
							'Live chart movers'
						);
						if (chartSec) sections.push(chartSec);
					}
				}

				const hasContinuation =
					featuredRes.status === 'fulfilled'
						? featuredRes.value.last_page !== true &&
							(featuredRes.value.data?.length ?? 0) > 0
						: false;

				return ok({
					sections: prioritizeSections(sections),
					filterChips: DEFAULT_FILTER_CHIPS,
					hasContinuation,
				});
			} catch (error) {
				return err(error instanceof Error ? error : new Error(String(error)));
			}
		},

		async getPlaylistTracks(playlistId: string): Promise<Result<PlaylistTracksPage, Error>> {
			try {
				const playlist = await client.getPlaylist(
					stripSourcePrefix(playlistId),
					PLAYLIST_FETCH_LIMIT
				);
				const tracks = (playlist.songs ?? [])
					.map(mapSong)
					.filter((track): track is Track => !!track);
				return ok({
					tracks,
					hasMore: false,
				});
			} catch (error) {
				return err(
					error instanceof Error
						? error
						: new Error(`Failed to fetch playlist tracks: ${String(error)}`)
				);
			}
		},

		async loadMorePlaylistTracks(): Promise<Result<PlaylistTracksPage, Error>> {
			return ok({ tracks: [], hasMore: false });
		},
	};
}
