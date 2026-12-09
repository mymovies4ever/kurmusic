import type { Track } from '@domain/entities/track';
import { getArtistNames } from '@domain/entities/track';
import { Duration } from '@domain/value-objects/duration';
import type { PlaybackStatus, RepeatMode } from '@domain/value-objects/playback-state';
import type {
	PlaybackProvider,
	PlaybackEventListener,
	PlaybackCapability,
	QueueItem,
	PlaybackEvent,
} from '@plugins/core/interfaces/playback-provider';
import type {
	PluginManifest,
	PluginStatus,
	PluginInitContext,
} from '@plugins/core/interfaces/base-plugin';
import { ok, err, type Result, type AsyncResult } from '@shared/types/result';
import { getLogger } from '@shared/services/logger';
import { EQUALIZER_BANDS, useEqualizerStore } from '@application/state/equalizer-store';
import { PLUGIN_MANIFEST } from '../react-native-track-player/config';

const logger = getLogger('WebAudioProvider');

const WEB_CAPABILITIES: PlaybackCapability[] = [
	'play',
	'pause',
	'seek',
	'volume-control',
	'queue-management',
	'equalizer',
	'speed-control',
];

function resolveWebAudioUrl(streamUrl: string): string {
	if (/^https?:\/\/([^/]+\.)?(saavncdn|jiosaavn)\.com\//i.test(streamUrl)) {
		return `/api/stream?url=${encodeURIComponent(streamUrl)}`;
	}
	return streamUrl;
}

export class WebAudioPlaybackProvider implements PlaybackProvider {
	readonly manifest: PluginManifest = PLUGIN_MANIFEST;
	readonly capabilities: Set<PlaybackCapability> = new Set(WEB_CAPABILITIES);
	readonly configSchema = [];

	status: PluginStatus = 'uninitialized';

	private readonly _listeners = new Set<PlaybackEventListener>();
	private _audio: HTMLAudioElement | null = null;
	private _audioCtx: AudioContext | null = null;
	private _sourceNode: MediaElementAudioSourceNode | null = null;
	private _eqFilters: BiquadFilterNode[] = [];
	private _eqUnsubscribe: (() => void) | null = null;
	private _preloadAudio: HTMLAudioElement | null = null;

	private _playbackStatus: PlaybackStatus = 'idle';
	private _currentTrack: Track | null = null;
	private _queue: Track[] = [];
	private _queueIndex = -1;
	private _volume = 1.0;
	private _playbackRate = 1.0;
	private _repeatMode: RepeatMode = 'off';
	private _isShuffled = false;
	private _position = Duration.ZERO;
	private _duration = Duration.ZERO;

	async onInit(_context: PluginInitContext): AsyncResult<void, Error> {
		this.status = 'ready';
		if (typeof window !== 'undefined') {
			this._ensureAudioElement();
			this._bindEqualizerStore();
			this._bindMediaSessionActions();
		}
		logger.info('WebAudioPlaybackProvider initialized');
		return ok(undefined);
	}

	async onActivate(): AsyncResult<void, Error> {
		this.status = 'active';
		return ok(undefined);
	}

	async onDeactivate(): AsyncResult<void, Error> {
		this.status = 'ready';
		return ok(undefined);
	}

	async onDestroy(): AsyncResult<void, Error> {
		this._eqUnsubscribe?.();
		this._eqUnsubscribe = null;
		if (this._audio) {
			this._audio.pause();
			this._audio.src = '';
			this._audio = null;
		}
		if (this._preloadAudio) {
			this._preloadAudio.src = '';
			this._preloadAudio = null;
		}
		if (this._audioCtx) {
			void this._audioCtx.close().catch(() => {});
			this._audioCtx = null;
		}
		this._listeners.clear();
		this.status = 'uninitialized';
		return ok(undefined);
	}

	hasCapability(capability: PlaybackCapability): boolean {
		return this.capabilities.has(capability);
	}

	canHandle(url: string): boolean {
		return url.length > 0;
	}

	private _emit(event: PlaybackEvent): void {
		for (const listener of this._listeners) {
			try {
				listener(event);
			} catch (error) {
				logger.warn('Playback listener error', error instanceof Error ? error : undefined);
			}
		}
	}

	private _setStatus(next: PlaybackStatus): void {
		if (this._playbackStatus === next) return;
		this._playbackStatus = next;
		this._emit({ type: 'status-change', status: next, timestamp: Date.now() });
		this._updateMediaSessionPlaybackState();
	}

	private _ensureAudioElement(): HTMLAudioElement | null {
		if (typeof Audio === 'undefined') return null;
		if (this._audio) return this._audio;

		const audio = new Audio();
		audio.preload = 'auto';
		audio.crossOrigin = 'anonymous';
		audio.volume = this._volume;
		audio.playbackRate = this._playbackRate;

		audio.addEventListener('loadstart', () => {
			this._setStatus('loading');
		});
		audio.addEventListener('waiting', () => {
			this._setStatus('buffering');
		});
		audio.addEventListener('playing', () => {
			this._setStatus('playing');
		});
		audio.addEventListener('pause', () => {
			if (!audio.ended && this._playbackStatus !== 'idle') {
				this._setStatus('paused');
			}
		});
		audio.addEventListener('loadedmetadata', () => {
			if (Number.isFinite(audio.duration) && audio.duration > 0) {
				this._duration = Duration.fromSeconds(audio.duration);
				this._emit({
					type: 'duration-change',
					duration: this._duration,
					timestamp: Date.now(),
				});
			}
		});
		audio.addEventListener('timeupdate', () => {
			if (Number.isFinite(audio.currentTime)) {
				this._position = Duration.fromSeconds(audio.currentTime);
				this._emit({
					type: 'position-change',
					position: this._position,
					timestamp: Date.now(),
				});
			}
		});
		audio.addEventListener('ended', () => {
			if (this._repeatMode === 'one' && this._audio) {
				this._audio.currentTime = 0;
				void this._audio.play().catch(() => {});
				return;
			}
			this._emit({ type: 'ended', timestamp: Date.now() });
		});
		audio.addEventListener('error', () => {
			const mediaErr = audio.error;
			const msg = mediaErr?.message || `Media error code ${mediaErr?.code ?? 'unknown'}`;
			this._setStatus('error');
			this._emit({ type: 'error', error: new Error(msg), timestamp: Date.now() });
		});

		this._audio = audio;
		return audio;
	}

	private _ensureWebAudioGraph(): void {
		if (typeof window === 'undefined' || !this._audio) return;
		const AudioContextCtor =
			window.AudioContext ||
			(window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
		if (!AudioContextCtor) return;

		if (!this._audioCtx) {
			try {
				const ctx = new AudioContextCtor();
				const source = ctx.createMediaElementSource(this._audio);
				const filters = EQUALIZER_BANDS.map((band, index) => {
					const filter = ctx.createBiquadFilter();
					filter.type =
						index === 0
							? 'lowshelf'
							: index === EQUALIZER_BANDS.length - 1
								? 'highshelf'
								: 'peaking';
					filter.frequency.value = band.frequency;
					filter.Q.value = 1.4;
					filter.gain.value = 0;
					return filter;
				});

				let prevNode: AudioNode = source;
				for (const filter of filters) {
					prevNode.connect(filter);
					prevNode = filter;
				}
				prevNode.connect(ctx.destination);

				this._audioCtx = ctx;
				this._sourceNode = source;
				this._eqFilters = filters;
				this._applyEqualizerGains();
			} catch (error) {
				logger.warn(
					'Web Audio EQ graph unavailable; falling back to direct HTMLAudio output',
					error instanceof Error ? error : undefined
				);
			}
		}

		if (this._audioCtx?.state === 'suspended') {
			void this._audioCtx.resume().catch(() => {});
		}
	}

	private _applyEqualizerGains(): void {
		if (this._eqFilters.length === 0) return;
		const { isEnabled, customGains } = useEqualizerStore.getState();
		this._eqFilters.forEach((filter, idx) => {
			filter.gain.value = isEnabled ? (customGains[idx] ?? 0) : 0;
		});
	}

	private _bindEqualizerStore(): void {
		if (this._eqUnsubscribe) return;
		this._eqUnsubscribe = useEqualizerStore.subscribe(() => {
			this._applyEqualizerGains();
		});
	}

	private _bindMediaSessionActions(): void {
		if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
		const ms = navigator.mediaSession;
		const tryHandle = (action: MediaSessionAction, handler: MediaSessionActionHandler) => {
			try {
				ms.setActionHandler(action, handler);
			} catch {
				// Ignore unsupported MediaSession actions
			}
		};

		tryHandle('play', () => {
			void this.resume();
		});
		tryHandle('pause', () => {
			void this.pause();
		});
		tryHandle('stop', () => {
			void this.stop();
		});
		tryHandle('nexttrack', () => {
			this._emit({ type: 'remote-skip-next', timestamp: Date.now() });
		});
		tryHandle('previoustrack', () => {
			this._emit({ type: 'remote-skip-previous', timestamp: Date.now() });
		});
		tryHandle('seekto', (details) => {
			if (typeof details.seekTime === 'number') {
				void this.seek(Duration.fromSeconds(details.seekTime));
			}
		});
	}

	private _updateMediaSessionMetadata(track: Track): void {
		if (
			typeof navigator === 'undefined' ||
			!('mediaSession' in navigator) ||
			typeof MediaMetadata === 'undefined'
		) {
			return;
		}
		navigator.mediaSession.metadata = new MediaMetadata({
			title: track.title,
			artist: getArtistNames(track),
			album: track.album?.name ?? 'Kur Music',
			artwork: (track.artwork ?? []).map((art) => ({
				src: art.url,
				sizes: art.width && art.height ? `${art.width}x${art.height}` : '500x500',
			})),
		});
	}

	private _updateMediaSessionPlaybackState(): void {
		if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
		navigator.mediaSession.playbackState =
			this._playbackStatus === 'playing'
				? 'playing'
				: this._playbackStatus === 'paused'
					? 'paused'
					: 'none';
	}

	async play(
		track: Track,
		streamUrl: string,
		startPosition?: Duration
	): AsyncResult<void, Error> {
		const audio = this._ensureAudioElement();
		if (!audio) {
			return err(new Error('HTMLAudioElement is unavailable in this environment'));
		}

		try {
			this._currentTrack = track;
			this._duration = track.duration;
			this._position = startPosition ?? Duration.ZERO;
			this._setStatus('loading');
			this._emit({ type: 'track-change', track, timestamp: Date.now() });
			this._updateMediaSessionMetadata(track);

			const targetUrl = resolveWebAudioUrl(streamUrl);
			audio.src = targetUrl;
			if (startPosition && startPosition.totalSeconds > 0) {
				audio.currentTime = startPosition.totalSeconds;
			}
			this._ensureWebAudioGraph();
			await audio.play();
			this._setStatus('playing');
			return ok(undefined);
		} catch (error) {
			const wrapped = error instanceof Error ? error : new Error(String(error));
			this._setStatus('error');
			this._emit({ type: 'error', error: wrapped, timestamp: Date.now() });
			return err(wrapped);
		}
	}

	async pause(): AsyncResult<void, Error> {
		this._audio?.pause();
		this._setStatus('paused');
		return ok(undefined);
	}

	async resume(): AsyncResult<void, Error> {
		const audio = this._ensureAudioElement();
		if (!audio || !audio.src) {
			return err(new Error('No active track loaded'));
		}
		try {
			this._ensureWebAudioGraph();
			await audio.play();
			this._setStatus('playing');
			return ok(undefined);
		} catch (error) {
			return err(error instanceof Error ? error : new Error(String(error)));
		}
	}

	async stop(): AsyncResult<void, Error> {
		if (this._audio) {
			this._audio.pause();
			this._audio.currentTime = 0;
		}
		this._position = Duration.ZERO;
		this._setStatus('idle');
		return ok(undefined);
	}

	async seek(position: Duration): AsyncResult<void, Error> {
		if (!this._audio) return ok(undefined);
		const clamped = Math.max(0, position.totalSeconds);
		this._audio.currentTime = clamped;
		this._position = Duration.fromSeconds(clamped);
		this._emit({ type: 'position-change', position: this._position, timestamp: Date.now() });
		return ok(undefined);
	}

	async setVolume(volume: number): AsyncResult<void, Error> {
		const clamped = Math.max(0, Math.min(1, volume));
		this._volume = clamped;
		if (this._audio) {
			this._audio.volume = clamped;
		}
		this._emit({ type: 'volume-change', volume: clamped, timestamp: Date.now() });
		return ok(undefined);
	}

	getVolume(): number {
		return this._volume;
	}

	async setPlaybackRate(rate: number): AsyncResult<void, Error> {
		this._playbackRate = rate;
		if (this._audio) {
			this._audio.playbackRate = rate;
		}
		this._emit({ type: 'rate-change', rate, timestamp: Date.now() });
		return ok(undefined);
	}

	getPlaybackRate(): number {
		return this._playbackRate;
	}

	getStatus(): PlaybackStatus {
		return this._playbackStatus;
	}

	getPosition(): Duration {
		return this._position;
	}

	getDuration(): Duration {
		return this._duration;
	}

	getCurrentTrack(): Track | null {
		return this._currentTrack;
	}

	getQueue(): QueueItem[] {
		return this._queue.map((track, idx) => ({
			track,
			isActive: idx === this._queueIndex,
			position: idx,
		}));
	}

	async setQueue(tracks: Track[], startIndex = 0): AsyncResult<void, Error> {
		this._queue = [...tracks];
		this._queueIndex = Math.max(0, Math.min(startIndex, tracks.length - 1));
		this._emit({
			type: 'queue-change',
			tracks: this._queue,
			currentIndex: this._queueIndex,
			timestamp: Date.now(),
		});
		return ok(undefined);
	}

	addToQueue(tracks: Track[], atIndex?: number): Result<void, Error> {
		const next = [...this._queue];
		if (atIndex !== undefined && atIndex >= 0 && atIndex <= next.length) {
			next.splice(atIndex, 0, ...tracks);
		} else {
			next.push(...tracks);
		}
		this._queue = next;
		this._emit({
			type: 'queue-change',
			tracks: this._queue,
			currentIndex: this._queueIndex,
			timestamp: Date.now(),
		});
		return ok(undefined);
	}

	removeFromQueue(index: number): Result<void, Error> {
		if (index < 0 || index >= this._queue.length) {
			return err(new Error('Invalid queue index'));
		}
		this._queue = this._queue.filter((_, idx) => idx !== index);
		if (this._queueIndex >= this._queue.length) {
			this._queueIndex = this._queue.length - 1;
		}
		return ok(undefined);
	}

	moveInQueue(fromIndex: number, toIndex: number): Result<void, Error> {
		if (
			fromIndex < 0 ||
			fromIndex >= this._queue.length ||
			toIndex < 0 ||
			toIndex >= this._queue.length
		) {
			return err(new Error('Invalid move index'));
		}
		const next = [...this._queue];
		const [item] = next.splice(fromIndex, 1);
		next.splice(toIndex, 0, item);
		this._queue = next;
		return ok(undefined);
	}

	clearQueue(): Result<void, Error> {
		this._queue = [];
		this._queueIndex = -1;
		return ok(undefined);
	}

	async skipToNext(): AsyncResult<void, Error> {
		if (this._queueIndex + 1 < this._queue.length) {
			this._queueIndex += 1;
		}
		return ok(undefined);
	}

	async skipToPrevious(): AsyncResult<void, Error> {
		if (this._queueIndex > 0) {
			this._queueIndex -= 1;
		}
		return ok(undefined);
	}

	async skipToIndex(index: number): AsyncResult<void, Error> {
		if (index < 0 || index >= this._queue.length) {
			return err(new Error('Invalid queue index'));
		}
		this._queueIndex = index;
		return ok(undefined);
	}

	setRepeatMode(mode: RepeatMode): Result<void, Error> {
		this._repeatMode = mode;
		this._emit({ type: 'repeat-mode-change', mode, timestamp: Date.now() });
		return ok(undefined);
	}

	getRepeatMode(): RepeatMode {
		return this._repeatMode;
	}

	setShuffle(enabled: boolean): Result<void, Error> {
		this._isShuffled = enabled;
		this._emit({ type: 'shuffle-change', enabled, timestamp: Date.now() });
		return ok(undefined);
	}

	isShuffle(): boolean {
		return this._isShuffled;
	}

	async preloadTrack(_track: Track, streamUrl: string): AsyncResult<void, Error> {
		if (typeof Audio === 'undefined') return ok(undefined);
		if (!this._preloadAudio) {
			this._preloadAudio = new Audio();
			this._preloadAudio.preload = 'auto';
			this._preloadAudio.crossOrigin = 'anonymous';
		}
		this._preloadAudio.src = resolveWebAudioUrl(streamUrl);
		return ok(undefined);
	}

	addEventListener(listener: PlaybackEventListener): () => void {
		this._listeners.add(listener);
		return () => this.removeEventListener(listener);
	}

	removeEventListener(listener: PlaybackEventListener): void {
		this._listeners.delete(listener);
	}
}
