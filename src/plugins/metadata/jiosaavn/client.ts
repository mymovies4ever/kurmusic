import { Platform } from 'react-native';
import { getLogger } from '@shared/services/logger';
import { getHomeContentLanguageCookie } from '@/src/application/state/settings-store';
import type {
	JioSaavnAlbum,
	JioSaavnAlbumSearchResponse,
	JioSaavnApiResponse,
	JioSaavnArtist,
	JioSaavnArtistPageDetails,
	JioSaavnArtistSearchResponse,
	JioSaavnAuthTokenResponse,
	JioSaavnAutocompleteResponse,
	JioSaavnBrowseModulesResponse,
	JioSaavnFeaturedPlaylistsResponse,
	JioSaavnGlobalSearchResponse,
	JioSaavnLaunchData,
	JioSaavnPagedResults,
	JioSaavnPlaylist,
	JioSaavnPlaylistSearchResponse,
	JioSaavnRadioSongsResponse,
	JioSaavnRadioStationResponse,
	JioSaavnSong,
	JioSaavnSongDetailsResponse,
	JioSaavnSongSearchResponse,
} from './types';

const logger = getLogger('JioSaavnClient');

export interface JioSaavnClientConfig {
	baseUrl: string;
}

const WEB_API_BASE_URL = 'https://www.jiosaavn.com';
const WEB_API_PATH = '/api.php?_format=json&_marker=0&api_version=4&ctx=web6dot0';

interface CacheEntry<T> {
	data: T;
	expiresAt: number;
}

export class JioSaavnClient {
	private readonly baseUrl: string;
	private readonly _cache = new Map<string, CacheEntry<unknown>>();
	private readonly _inFlightRequests = new Map<string, Promise<unknown>>();

	constructor(config: JioSaavnClientConfig) {
		this.baseUrl = config.baseUrl.replace(/\/+$/, '');
	}

	searchAll(query: string, signal?: AbortSignal) {
		if (this._usesDirectWebApi()) {
			return this._webGet<JioSaavnGlobalSearchResponse>(
				'search.getResults',
				{ q: query, p: 1, n: 20 },
				{ signal }
			);
		}
		return this._get<JioSaavnGlobalSearchResponse>('/api/search', { query }, signal);
	}

	searchSongs(query: string, page = 0, limit = 20, signal?: AbortSignal) {
		if (this._usesDirectWebApi()) {
			return this._webGet<JioSaavnSongSearchResponse>(
				'search.getResults',
				{ q: query, p: page + 1, n: limit },
				{ signal }
			);
		}
		return this._get<JioSaavnSongSearchResponse>(
			'/api/search/songs',
			{ query, page, limit },
			signal
		);
	}

	searchAlbums(query: string, page = 0, limit = 20, signal?: AbortSignal) {
		if (this._usesDirectWebApi()) {
			return this.searchAlbumsWeb(query, page + 1, limit, undefined, signal);
		}
		return this._get<JioSaavnAlbumSearchResponse>(
			'/api/search/albums',
			{ query, page, limit },
			signal
		);
	}

	searchArtists(query: string, page = 0, limit = 20, signal?: AbortSignal) {
		if (this._usesDirectWebApi()) {
			return this._webGet<JioSaavnArtistSearchResponse>(
				'search.getArtistResults',
				{ q: query, p: page + 1, n: limit },
				{ signal }
			);
		}
		return this._get<JioSaavnArtistSearchResponse>(
			'/api/search/artists',
			{ query, page, limit },
			signal
		);
	}

	searchPlaylists(query: string, page = 0, limit = 20, signal?: AbortSignal) {
		if (this._usesDirectWebApi()) {
			return this.searchPlaylistsWeb(query, page + 1, limit, undefined, signal);
		}
		return this._get<JioSaavnPlaylistSearchResponse>(
			'/api/search/playlists',
			{ query, page, limit },
			signal
		);
	}

	searchAlbumsWeb(query: string, page = 1, limit = 20, language?: string, signal?: AbortSignal) {
		return this._webGet<JioSaavnAlbumSearchResponse>(
			'search.getAlbumResults',
			{ q: query, p: page, n: limit },
			{ language, signal }
		);
	}

	searchPlaylistsWeb(
		query: string,
		page = 1,
		limit = 20,
		language?: string,
		signal?: AbortSignal
	) {
		return this._webGet<JioSaavnPlaylistSearchResponse>(
			'search.getPlaylistResults',
			{ q: query, p: page, n: limit },
			{ language, signal }
		);
	}

	getSongSuggestions(songId: string, limit = 20, language?: string, signal?: AbortSignal) {
		if (this._usesDirectWebApi()) {
			return this._webGet<JioSaavnSong[]>(
				'reco.getreco',
				{ pid: songId },
				{ language, signal }
			);
		}
		return this._get<JioSaavnSong[]>(`/api/songs/${songId}/suggestions`, { limit }, signal);
	}

	async generateAuthToken(
		encryptedMediaUrl: string,
		bitrate: '48kbps' | '96kbps' | '160kbps' | '320kbps' = '320kbps',
		signal?: AbortSignal
	): Promise<JioSaavnAuthTokenResponse> {
		if (!encryptedMediaUrl) {
			throw new Error('encrypted_media_url is required');
		}

		return this._webGet<JioSaavnAuthTokenResponse>(
			'song.generateAuthToken',
			{ url: encryptedMediaUrl, bitrate },
			{ signal }
		);
	}

	async getSong(songId: string, signal?: AbortSignal): Promise<JioSaavnSong> {
		if (this._usesDirectWebApi()) {
			const data = await this._webGet<JioSaavnSongDetailsResponse>(
				'song.getDetails',
				{ pids: songId },
				{ signal }
			);
			const first = data.songs?.[0];
			if (!first) {
				throw new Error(`Song "${songId}" was not found`);
			}
			return first;
		}

		const data = await this._get<JioSaavnSong[] | JioSaavnSong>(
			`/api/songs/${songId}`,
			{},
			signal
		);
		if (Array.isArray(data)) {
			const first = data[0];
			if (!first) {
				throw new Error(`Song "${songId}" was not found`);
			}
			return first;
		}
		return data;
	}

	async getLyrics(lyricsId: string, signal?: AbortSignal): Promise<{ lyrics: string }> {
		if (this._usesDirectWebApi()) {
			return this._webGet<{ lyrics: string }>(
				'lyrics.getLyrics',
				{ lyrics_id: lyricsId },
				{ signal }
			);
		}
		return this._get<{ lyrics: string }>(`/api/lyrics/${lyricsId}`, {}, signal);
	}

	getAlbum(albumId: string, signal?: AbortSignal): Promise<JioSaavnAlbum> {
		if (this._usesDirectWebApi()) {
			return this._webGet<JioSaavnAlbum>(
				'content.getAlbumDetails',
				{ cc: 'in', albumid: albumId },
				{ signal }
			).then((album) => ({
				...album,
				songCount: album.songCount ?? album.list_count,
				songs: album.songs ?? album.list,
			}));
		}
		return this._get<JioSaavnAlbum>('/api/albums', { id: albumId }, signal);
	}

	getArtist(artistId: string, signal?: AbortSignal): Promise<JioSaavnArtist> {
		if (this._usesDirectWebApi()) {
			return this.getArtistPageDetails(artistId, undefined, signal);
		}
		return this._get<JioSaavnArtist>('/api/artists', { id: artistId }, signal);
	}

	getArtistPageDetails(
		artistId: string,
		language?: string,
		signal?: AbortSignal
	): Promise<JioSaavnArtistPageDetails> {
		return this._webGet<JioSaavnArtistPageDetails>(
			'artist.getArtistPageDetails',
			{ artistId, artist_id: artistId },
			{ language, signal }
		);
	}

	getArtistAlbums(
		artistId: string,
		page = 1,
		signal?: AbortSignal
	): Promise<JioSaavnPagedResults<JioSaavnAlbum>> {
		if (this._usesDirectWebApi()) {
			return this.getArtistPageDetails(artistId, undefined, signal).then((artist) => {
				const results = [...(artist.topAlbums ?? []), ...(artist.singles ?? [])];
				return { total: results.length, results };
			});
		}
		return this._get<JioSaavnPagedResults<JioSaavnAlbum>>(
			`/api/artists/${artistId}/albums`,
			{ page },
			signal
		);
	}

	getPlaylist(playlistId: string, limit = 200, signal?: AbortSignal): Promise<JioSaavnPlaylist> {
		if (this._usesDirectWebApi()) {
			return this._webGet<JioSaavnPlaylist>(
				'playlist.getDetails',
				{ cc: 'in', listid: playlistId },
				{ signal }
			).then((playlist) => ({
				...playlist,
				songCount: playlist.songCount ?? playlist.list_count,
				count: playlist.count ?? playlist.list_count,
				songs: playlist.songs ?? playlist.list?.slice(0, limit),
			}));
		}
		return this._get<JioSaavnPlaylist>('/api/playlists', { id: playlistId, limit }, signal);
	}

	getLaunchData(language?: string, signal?: AbortSignal): Promise<JioSaavnLaunchData> {
		return this._webGet<JioSaavnLaunchData>('webapi.getLaunchData', {}, { language, signal });
	}

	autocompleteGet(
		query: string,
		language?: string,
		signal?: AbortSignal
	): Promise<JioSaavnAutocompleteResponse> {
		return this._webGet<JioSaavnAutocompleteResponse>(
			'autocomplete.get',
			{ query, cc: 'in' },
			{ language, signal, ttlMs: 2 * 60 * 1000 }
		);
	}

	getBrowseModules(
		language?: string,
		signal?: AbortSignal
	): Promise<JioSaavnBrowseModulesResponse> {
		return this._webGet<JioSaavnBrowseModulesResponse>(
			'content.getBrowseModules',
			{},
			{ language, signal }
		);
	}

	getFeaturedPlaylists(
		page = 1,
		limit = 20,
		language?: string,
		signal?: AbortSignal
	): Promise<JioSaavnFeaturedPlaylistsResponse> {
		return this._webGet<JioSaavnFeaturedPlaylistsResponse>(
			'content.getFeaturedPlaylists',
			{ p: page, n: limit },
			{ language, signal }
		);
	}

	async createTagStation(
		tagName: string,
		language?: string,
		signal?: AbortSignal
	): Promise<string> {
		const primaryLang = language?.split(',')[0]?.trim().toLowerCase() || 'hindi';
		const payload = await this._webGet<JioSaavnRadioStationResponse>(
			'webradio.createTagStation',
			{
				name: tagName,
				language: primaryLang,
			},
			{ language, signal }
		);

		if (!payload.stationid) {
			throw new Error(payload.error || 'JioSaavn tag station was not found');
		}

		return payload.stationid;
	}

	async createArtistStation(
		artistName: string,
		language?: string,
		signal?: AbortSignal
	): Promise<string> {
		const payload = await this._webGet<JioSaavnRadioStationResponse>(
			'webradio.createArtistStation',
			{
				name: artistName,
				query: artistName,
				language,
			},
			{ language, signal }
		);

		if (!payload.stationid) {
			throw new Error(payload.error || 'JioSaavn artist station was not found');
		}

		return payload.stationid;
	}

	async createFeaturedStation(
		stationName: string,
		language?: string,
		signal?: AbortSignal
	): Promise<string> {
		const payload = await this._webGet<JioSaavnRadioStationResponse>(
			'webradio.createFeaturedStation',
			{
				name: stationName,
				language: language?.toLowerCase(),
				station_type: 'featured',
			},
			{ language, signal }
		);

		if (!payload.stationid) {
			throw new Error(payload.error || 'JioSaavn featured station was not found');
		}

		return payload.stationid;
	}

	async getRadioSongs(
		stationId: string,
		count = 20,
		next = 1,
		language?: string,
		signal?: AbortSignal
	): Promise<JioSaavnSong[]> {
		const payload = await this._webGet<JioSaavnRadioSongsResponse>(
			'webradio.getSong',
			{ stationid: stationId, k: count, next },
			{ language, signal }
		);

		if (payload.error) {
			throw new Error(payload.error);
		}

		const songs: JioSaavnSong[] = [];
		for (let index = 0; index < count; index += 1) {
			const entry = payload[String(index)];
			if (typeof entry === 'object' && entry && 'song' in entry && entry.song) {
				songs.push(entry.song);
			}
		}
		return songs;
	}

	private _getCached<T>(key: string): T | null {
		const entry = this._cache.get(key);
		if (!entry) return null;
		if (Date.now() > entry.expiresAt) {
			this._cache.delete(key);
			return null;
		}
		return entry.data as T;
	}

	private _setCached<T>(key: string, data: T, ttlMs = 5 * 60 * 1000): void {
		if (this._cache.size > 150) {
			const oldestKey = this._cache.keys().next().value;
			if (oldestKey) this._cache.delete(oldestKey);
		}
		this._cache.set(key, { data, expiresAt: Date.now() + ttlMs });
	}

	private async _get<T>(
		path: string,
		params: Record<string, string | number | undefined>,
		signal?: AbortSignal
	): Promise<T> {
		const url = new URL(`${this.baseUrl}${path}`);
		for (const [key, value] of Object.entries(params)) {
			if (value !== undefined && value !== null && value !== '') {
				url.searchParams.set(key, String(value));
			}
		}

		const cacheKey = `api:${url.toString()}`;
		const cached = this._getCached<T>(cacheKey);
		if (cached) {
			return cached;
		}

		const existing = this._inFlightRequests.get(cacheKey);
		if (existing) {
			return existing as Promise<T>;
		}

		const requestPromise = (async () => {
			try {
				const response = await fetch(url.toString(), {
					method: 'GET',
					headers: { Accept: 'application/json' },
					signal,
				});

				if (!response.ok) {
					throw new Error(`JioSaavn API request failed: ${response.status}`);
				}

				const payload = (await response.json()) as JioSaavnApiResponse<T>;
				if (!payload.success) {
					logger.warn(`JioSaavn request returned unsuccessful payload for ${path}`);
					throw new Error('JioSaavn API returned an unsuccessful response');
				}

				this._setCached(cacheKey, payload.data, 5 * 60 * 1000);
				return payload.data;
			} finally {
				this._inFlightRequests.delete(cacheKey);
			}
		})();

		this._inFlightRequests.set(cacheKey, requestPromise);
		return requestPromise;
	}

	private async _webGet<T>(
		call: string,
		params: Record<string, string | number | undefined>,
		options: { language?: string; signal?: AbortSignal; ttlMs?: number } = {}
	): Promise<T> {
		const isBrowserWeb = Platform.OS === 'web' && typeof window !== 'undefined';
		const url = isBrowserWeb
			? new URL('/api/saavn', window.location.origin)
			: new URL(`${WEB_API_BASE_URL}${WEB_API_PATH}`);
		url.searchParams.set('__call', call);

		if (options.language) {
			url.searchParams.set('languages', options.language);
		}

		for (const [key, value] of Object.entries(params)) {
			if (value !== undefined && value !== null && value !== '') {
				url.searchParams.set(key, String(value));
			}
		}

		const languageCookie = this._buildLanguageCookie(options.language);
		if (isBrowserWeb) {
			const rawLang = languageCookie.replace(/^L=/, '');
			if (rawLang) {
				url.searchParams.set('lang', decodeURIComponent(rawLang));
			}
		}

		const cacheKey = `web:${url.toString()}:${options.language ?? ''}`;
		const cached = this._getCached<T>(cacheKey);
		if (cached) {
			return cached;
		}

		const existing = this._inFlightRequests.get(cacheKey);
		if (existing) {
			return existing as Promise<T>;
		}

		const requestPromise = (async () => {
			try {
				const requestTarget = isBrowserWeb
					? `${url.pathname}${url.search}`
					: url.toString();
				const headers: Record<string, string> = {
					Accept: 'application/json, text/plain, */*',
				};
				if (!isBrowserWeb) {
					headers['User-Agent'] =
						'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36';
					headers.cookie = languageCookie;
				}
				const response = await fetch(requestTarget, {
					method: 'GET',
					headers,
					signal: options.signal,
				});

				if (!response.ok) {
					throw new Error(`JioSaavn web API request failed: ${response.status}`);
				}

				const data = (await response.json()) as T;
				const defaultTtl = call.includes('LaunchData') ? 5 * 60 * 1000 : 10 * 60 * 1000;
				this._setCached(cacheKey, data, options.ttlMs ?? defaultTtl);
				return data;
			} finally {
				this._inFlightRequests.delete(cacheKey);
			}
		})();

		this._inFlightRequests.set(cacheKey, requestPromise);
		return requestPromise;
	}

	private _buildLanguageCookie(language?: string): string {
		const normalized = (language ?? '')
			.split(',')
			.map((value) => value.trim().toLowerCase())
			.filter(Boolean);

		if (normalized.length === 0) {
			return getHomeContentLanguageCookie();
		}

		return `L=${encodeURIComponent(normalized.join(','))}`;
	}

	private _usesDirectWebApi(): boolean {
		return this.baseUrl.toLowerCase().includes('jiosaavn.com');
	}
}

export function createJioSaavnClient(config: JioSaavnClientConfig): JioSaavnClient {
	return new JioSaavnClient(config);
}
