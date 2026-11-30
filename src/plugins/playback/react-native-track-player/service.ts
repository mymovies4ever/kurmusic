import TrackPlayer, { Event } from 'react-native-track-player';
import { NativeModules } from 'react-native';
import { getLogger } from '@shared/services/logger';
import { useHomeFeedStore } from '@/src/application/state/home-feed-store';
import { usePlayerStore } from '@/src/application/state/player-store';
import { useLibraryStore } from '@/src/application/state/library-store';
import { useHistoryStore } from '@/src/application/state/history-store';
import { useDownloadStore } from '@/src/application/state/download-store';
import { useTasteProfileStore } from '@/src/application/state/taste-profile-store';
import { playbackService } from '@/src/application/services/playback-service';
import { getTrackIdString } from '@/src/domain/value-objects/track-id';
import { ensureTrackPlayerReady } from './setup';
import {
	AA_SEARCH_PREFIX,
	attemptAndroidAutoErrorRecovery,
	buildAndroidAutoBrowseItems,
	createTrackBrowseItems,
	handleAndroidAutoCustomAction,
	handleAndroidAutoPlayById,
	scheduleAndroidAutoSnapshotSync,
	searchAndroidAutoTracks,
	syncAndroidAutoPlaybackFlags,
	syncAndroidAutoSnapshotNow,
} from './android-auto-handler';

const logger = getLogger('RNTPPlaybackService');
const MIN_SEEK_POSITION = 0;
const ANDROID_AUTO_REMOTE_SKIP_SETTLE_MS = 120;

async function ensureStoresHydrated(): Promise<void> {
	const stores = [
		useLibraryStore,
		useHistoryStore,
		useDownloadStore,
		useHomeFeedStore,
		useTasteProfileStore,
	];
	await Promise.all(
		stores.map((store) => {
			if (store.persist?.hasHydrated && !store.persist.hasHydrated()) {
				return new Promise<void>((resolve) => {
					const check = () => {
						if (store.persist.hasHydrated()) {
							resolve();
						} else {
							setTimeout(check, 50);
						}
					};
					check();
				});
			}
			return Promise.resolve();
		})
	);
}

function delay(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getNativeActiveQueueIndex(): Promise<number | null> {
	try {
		const nativeTrack = await TrackPlayer.getActiveTrack();
		const nativeTrackId = typeof nativeTrack?.id === 'string' ? nativeTrack.id : undefined;
		if (!nativeTrackId) return null;

		const queue = usePlayerStore.getState().queue;
		const index = queue.findIndex((track) => getTrackIdString(track.id) === nativeTrackId);
		return index >= 0 ? index : null;
	} catch (error) {
		logger.debug(
			'Unable to read native active track for Android Auto skip alignment',
			error instanceof Error ? error : undefined
		);
		return null;
	}
}

async function handleAndroidAutoRemoteSkip(direction: 'next' | 'previous'): Promise<void> {
	const beforeIndex = usePlayerStore.getState().queueIndex;

	await delay(ANDROID_AUTO_REMOTE_SKIP_SETTLE_MS);

	const latestState = usePlayerStore.getState();
	const nativeQueueIndex = await getNativeActiveQueueIndex();

	if (nativeQueueIndex !== null && nativeQueueIndex !== beforeIndex) {
		logger.debug(
			`Android Auto ${direction} already moved native session to queue index ${nativeQueueIndex}; aligning app queue`
		);
		if (latestState.queueIndex !== nativeQueueIndex) {
			playbackService.setQueue(latestState.queue, nativeQueueIndex);
		}
		return;
	}

	if (latestState.queueIndex !== beforeIndex) {
		logger.debug(`Android Auto ${direction} already handled by app queue alignment`);
		return;
	}

	if (direction === 'next') {
		await playbackService.skipToNext();
	} else {
		await playbackService.skipToPrevious();
	}
}

async function prepareRuntimeForAndroidAuto(): Promise<void> {
	const { ensureBootstrapped } = await import('@/src/application/bootstrap');
	await ensureBootstrapped();
	await ensureStoresHydrated();
}

async function prepareBrowseRuntimeForAndroidAuto(parentId: string): Promise<void> {
	await ensureStoresHydrated();
	const needsPlugins =
		parentId.startsWith('album_tracks:') ||
		((parentId === 'home' || parentId === 'feed') &&
			useHomeFeedStore.getState().sections.length === 0);
	if (needsPlugins) {
		await prepareRuntimeForAndroidAuto();
	} else {
		// Warm plugins in the background so fast browse tabs stay < 30ms
		void import('@/src/application/bootstrap').then(({ ensureBootstrapped }) =>
			ensureBootstrapped()
		);
	}
}

let isPlaybackServiceRegistered = false;

export async function PlaybackService(): Promise<void> {
	if (isPlaybackServiceRegistered) {
		NativeModules.TrackPlayerModule?.markAndroidAutoServiceReady?.();
		return;
	}
	isPlaybackServiceRegistered = true;
	logger.debug('PlaybackService initializing - registering remote control handlers');

	TrackPlayer.addEventListener(Event.RemotePlay, () => {
		logger.debug('RemotePlay received (service)');
		void (async () => {
			await prepareRuntimeForAndroidAuto();
			await ensureTrackPlayerReady();
			if (usePlayerStore.getState().queue.length === 0) {
				await handleAndroidAutoPlayById('android_auto_resume_last');
			} else {
				await TrackPlayer.play();
			}
		})();
	});

	TrackPlayer.addEventListener(Event.RemotePause, () => {
		logger.debug('RemotePause received (service)');
		TrackPlayer.pause();
	});

	TrackPlayer.addEventListener(Event.RemoteStop, () => {
		logger.debug('RemoteStop received (service)');
		TrackPlayer.stop();
	});

	TrackPlayer.addEventListener(Event.RemoteNext, () => {
		logger.debug('RemoteNext received (service) - aligning Android Auto skip next');
		void handleAndroidAutoRemoteSkip('next');
	});

	TrackPlayer.addEventListener(Event.RemotePrevious, () => {
		logger.debug('RemotePrevious received (service) - aligning Android Auto skip previous');
		void handleAndroidAutoRemoteSkip('previous');
	});

	TrackPlayer.addEventListener(Event.RemoteSeek, (event) => {
		logger.debug(`RemoteSeek received (service): position=${event.position}`);
		TrackPlayer.seekTo(event.position);
	});

	TrackPlayer.addEventListener(Event.RemoteJumpForward, async (event) => {
		logger.debug(`RemoteJumpForward received (service): interval=${event.interval}`);
		const position = await TrackPlayer.getPosition();
		await TrackPlayer.seekTo(position + event.interval);
	});

	TrackPlayer.addEventListener(Event.RemoteJumpBackward, async (event) => {
		logger.debug(`RemoteJumpBackward received (service): interval=${event.interval}`);
		const position = await TrackPlayer.getPosition();
		await TrackPlayer.seekTo(Math.max(MIN_SEEK_POSITION, position - event.interval));
	});

	// @ts-ignore - Custom event for Android Auto browsing
	TrackPlayer.addEventListener('remote-browse', async (event: { parentId: string }) => {
		logger.debug(`RemoteBrowse received: parentId=${event.parentId}`);
		try {
			await prepareBrowseRuntimeForAndroidAuto(event.parentId);
			const items = await buildAndroidAutoBrowseItems(event.parentId);
			NativeModules.TrackPlayerModule?.setBrowseResults?.(event.parentId, items);
			scheduleAndroidAutoSnapshotSync(200);
		} catch (error) {
			logger.error('RemoteBrowse error', error instanceof Error ? error : undefined);
			NativeModules.TrackPlayerModule?.setBrowseResults?.(event.parentId, []);
		}
	});

	// @ts-ignore - Custom event for Android Auto playback
	TrackPlayer.addEventListener('remote-play-id', async (event: { mediaId: string }) => {
		logger.debug(`RemotePlayId received: mediaId=${event.mediaId}`);
		try {
			await prepareRuntimeForAndroidAuto();
			const played = await handleAndroidAutoPlayById(event.mediaId);
			if (!played) {
				logger.warn(`Track could not be resolved for mediaId: ${event.mediaId}`);
				NativeModules.TrackPlayerModule?.setAndroidAutoPlaybackError?.(
					'Track unavailable. Try another selection.'
				);
			}
		} catch (error) {
			logger.error(
				'Error playing track in remote-play-id',
				error instanceof Error ? error : undefined
			);
			NativeModules.TrackPlayerModule?.setAndroidAutoPlaybackError?.(
				'Unable to start playback.'
			);
		}
	});

	// @ts-ignore - Custom event for Android Auto MediaBrowser search
	TrackPlayer.addEventListener('remote-search', async (event: { query: string }) => {
		const query = event.query ?? '';
		logger.debug(`RemoteSearch received: query=${query}`);
		try {
			await prepareRuntimeForAndroidAuto();
			const tracks = await searchAndroidAutoTracks(query);
			const items = createTrackBrowseItems(`search:${query}`, tracks, AA_SEARCH_PREFIX);
			NativeModules.TrackPlayerModule?.setSearchResults?.(query, items);
		} catch (error) {
			logger.error('RemoteSearch error', error instanceof Error ? error : undefined);
			NativeModules.TrackPlayerModule?.setSearchResults?.(query, []);
		}
	});

	// @ts-ignore - Custom event for Android Auto / Google Assistant voice play-from-search
	TrackPlayer.addEventListener('remote-search-play', async (event: { query: string }) => {
		const query = event.query ?? '';
		logger.debug(`RemoteSearchPlay received: query=${query}`);
		try {
			await prepareRuntimeForAndroidAuto();
			await ensureTrackPlayerReady();
			const tracks = await searchAndroidAutoTracks(query);
			if (tracks.length === 0) {
				NativeModules.TrackPlayerModule?.setAndroidAutoPlaybackError?.(
					query ? `No results found for "${query}"` : 'No playable tracks found'
				);
				return;
			}
			useHistoryStore.getState().addToHistory(tracks[0]);
			await playbackService.setQueue(tracks, 0);
		} catch (error) {
			logger.error('RemoteSearchPlay error', error instanceof Error ? error : undefined);
			NativeModules.TrackPlayerModule?.setAndroidAutoPlaybackError?.(
				'Voice search playback failed.'
			);
		}
	});

	// @ts-ignore - Custom event for Bluetooth/Headset connection
	TrackPlayer.addEventListener('remote-active', async (event: { device: string }) => {
		logger.debug(`RemoteActive received: device=${event.device}`);
	});

	// @ts-ignore - Custom event for Android Auto Now Playing actions (Favorite / Shuffle)
	TrackPlayer.addEventListener('remote-custom-action', async (event: { action?: string }) => {
		const action = event?.action;
		if (!action) return;
		logger.debug(`RemoteCustomAction received: action=${action}`);
		try {
			await prepareRuntimeForAndroidAuto();
			await handleAndroidAutoCustomAction(action);
		} catch (error) {
			logger.error('RemoteCustomAction error', error instanceof Error ? error : undefined);
		}
	});

	TrackPlayer.addEventListener(Event.PlaybackActiveTrackChanged, () => {
		syncAndroidAutoPlaybackFlags();
		scheduleAndroidAutoSnapshotSync(400);
	});

	TrackPlayer.addEventListener(Event.PlaybackError, () => {
		void attemptAndroidAutoErrorRecovery();
	});

	// Keep native Android Auto custom actions & instant cold snapshot fresh as app state changes
	usePlayerStore.subscribe(() => {
		syncAndroidAutoPlaybackFlags();
	});
	useLibraryStore.subscribe(() => {
		syncAndroidAutoPlaybackFlags();
		scheduleAndroidAutoSnapshotSync(400);
	});
	useHomeFeedStore.subscribe(() => {
		scheduleAndroidAutoSnapshotSync(400);
	});
	useHistoryStore.subscribe(() => {
		scheduleAndroidAutoSnapshotSync(400);
	});
	useDownloadStore.subscribe(() => {
		scheduleAndroidAutoSnapshotSync(400);
	});
	useTasteProfileStore.subscribe(() => {
		scheduleAndroidAutoSnapshotSync(400);
	});

	await ensureStoresHydrated();
	syncAndroidAutoPlaybackFlags();
	syncAndroidAutoSnapshotNow();

	// Signal native MusicService so any queued Android Auto cold-start events flush immediately
	NativeModules.TrackPlayerModule?.markAndroidAutoServiceReady?.();
	logger.debug('PlaybackService initialized - all remote control handlers registered');
}
