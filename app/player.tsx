import { Platform, View, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import { router, usePathname } from 'expo-router';
import { Text, IconButton } from 'react-native-paper';
import LottieView from 'lottie-react-native';
import type { AnimationObject } from 'lottie-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
	FadeInDown,
	FadeInUp,
	FadeOut,
	LinearTransition,
	ZoomIn,
	runOnJS,
} from 'react-native-reanimated';
import { Icon } from '@/src/components/ui/icon';
import {
	ChevronDownIcon,
	DownloadIcon,
	CheckIcon,
	LoaderCircleIcon,
	ListMusic,
	ListPlus,
	ThumbsUp,
} from 'lucide-react-native';
import { PlayerControls } from '@/src/components/player/player-controls';
import { ProgressBar } from '@/src/components/player/progress-bar';
import { SoundwaveVisualizer } from '@/src/components/player/soundwave-visualizer';
import { AuroraAmbientGlow } from '@/src/components/player/aurora-ambient-glow';
import { TrackOptionsMenu } from '@/src/components/track-options-menu';
import { PlayerThemeProvider, usePlayerTheme } from '@/src/components/player/player-theme-context';
import { getLargestArtwork } from '@/src/domain/value-objects/artwork';
import { getArtistNames } from '@/src/domain/entities/track';
import { getQualityLabel } from '@/src/domain/value-objects/audio-source';
import { useAppTheme } from '@/lib/theme';
import { usePlayerUIStore } from '@/src/application/state/player-ui-store';
import { useLibraryStore, useIsFavorite } from '@/src/application/state/library-store';
import { useCurrentTrack, usePlayerError } from '@/src/application/state/player-store';
import { useIsDownloaded, useIsDownloading } from '@/src/application/state/download-store';
import { useDownloadActions } from '@/src/hooks/use-download-actions';
import { usePlayer, usePlayerActions } from '@/src/hooks/use-player';
import { usePreferredStreamQuality } from '@/src/application/state/settings-store';
import { LinearGradient } from 'expo-linear-gradient';

const thumbUpRegular =
	require('@/assets/animation/system-regular-124-thumb-up-hover-thumb-up.json') as AnimationObject;
const thumbUpSolid =
	require('@/assets/animation/system-solid-124-thumb-up-hover-thumb-up.json') as AnimationObject;

function hexToRgbArray(hex: string): [number, number, number, number] {
	const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
	if (!result) return [0, 0, 0, 1];
	return [
		parseInt(result[1], 16) / 255,
		parseInt(result[2], 16) / 255,
		parseInt(result[3], 16) / 255,
		1,
	];
}

function replaceColorsInSource(source: AnimationObject, color: string): AnimationObject {
	const rgbArray = hexToRgbArray(color);
	const json = JSON.stringify(source);
	const replaced = json.replace(
		/"c"\s*:\s*\{\s*"a"\s*:\s*0\s*,\s*"k"\s*:\s*\[\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*\]/g,
		`"c":{"a":0,"k":[${rgbArray.join(',')}]`
	);
	return JSON.parse(replaced) as AnimationObject;
}

export default function PlayerScreen() {
	return (
		<PlayerThemeProvider>
			<PlayerScreenContent />
		</PlayerThemeProvider>
	);
}

function PlayerScreenContent() {
	const pathname = usePathname();
	const currentTrack = useCurrentTrack();
	const error = usePlayerError();
	const { colors: appColors, isDark } = useAppTheme();
	const { colors } = usePlayerTheme();
	const openQueueSheet = usePlayerUIStore((s) => s.openQueueSheet);
	const [artworkLoaded, setArtworkLoaded] = useState(false);
	const { isPlaying } = usePlayer();
	const { skipToNext, skipToPrevious } = usePlayerActions();

	const trackId = currentTrack?.id.value ?? '';
	const isFavorite = useIsFavorite(trackId);
	const isDownloaded = useIsDownloaded(trackId);
	const isDownloading = useIsDownloading(trackId);
	const lottieRef = useRef<LottieView>(null);
	const { startDownload } = useDownloadActions();
	const preferredStreamQuality = usePreferredStreamQuality();

	const coloredSource = useMemo(
		() =>
			replaceColorsInSource(
				isFavorite ? thumbUpSolid : thumbUpRegular,
				isFavorite ? colors.primary : colors.onSurfaceVariant
			),
		[isFavorite, colors.primary, colors.onSurfaceVariant]
	);

	const artworkShadowStyle = useMemo(() => {
		return {
			shadowColor: colors.primary,
			shadowOffset: { width: 0, height: 20 },
			shadowOpacity: 0.35,
			shadowRadius: 36,
			elevation: 28,
		};
	}, [colors.primary]);

	const handleToggleFavorite = useCallback(() => {
		const store = useLibraryStore.getState();
		if (currentTrack && !isFavorite) {
			store.addTrack(currentTrack);
		}
		store.toggleFavorite(trackId);
		requestAnimationFrame(() => {
			lottieRef.current?.reset();
			lottieRef.current?.play();
		});
	}, [currentTrack, trackId, isFavorite]);

	const handleDownload = useCallback(() => {
		if (!currentTrack || isDownloaded || isDownloading) {
			return;
		}
		void startDownload(currentTrack);
	}, [currentTrack, isDownloaded, isDownloading, startDownload]);

	const handleAddToPlaylist = useCallback(() => {
		if (!currentTrack) return;
		router.push({
			pathname: '/add-to-playlist',
			params: {
				trackId: currentTrack.id.value,
				trackData: JSON.stringify(currentTrack),
			},
		});
	}, [currentTrack]);

	const artwork = currentTrack ? getLargestArtwork(currentTrack.artwork) : undefined;
	const artworkUrl = artwork?.url;

	useEffect(() => {
		if (!currentTrack && pathname === '/player') {
			router.back();
		}
	}, [currentTrack, pathname]);

	useEffect(() => {
		setArtworkLoaded(false);
	}, [artworkUrl]);

	const handleArtworkLoad = useCallback(() => {
		setArtworkLoaded(true);
	}, []);

	const swipeGesture = useMemo(
		() =>
			Gesture.Pan()
				.activeOffsetX([-20, 20])
				.failOffsetY([-15, 15])
				.onEnd((event) => {
					const shouldSkipNext = event.translationX <= -80 || event.velocityX <= -900;
					const shouldSkipPrevious = event.translationX >= 80 || event.velocityX >= 900;

					if (shouldSkipNext) {
						runOnJS(skipToNext)();
					} else if (shouldSkipPrevious) {
						runOnJS(skipToPrevious)();
					}
				}),
		[skipToNext, skipToPrevious]
	);

	if (!currentTrack) {
		return null;
	}

	const artistNames = getArtistNames(currentTrack);
	const albumName = currentTrack.album?.name;

	const statusBarStyle = isDark ? 'light' : 'dark';

	return (
		<GestureDetector gesture={swipeGesture}>
			<View style={[styles.container, { backgroundColor: appColors.background }]}>
				<StatusBar style={statusBarStyle} />
				{renderBackground(appColors.background, colors.primary, isDark)}

				<SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
					<View style={styles.content}>
						<Animated.View entering={FadeInDown.duration(320)} style={styles.header}>
							<IconButton
								icon={() => (
									<Icon as={ChevronDownIcon} size={26} color={colors.onSurface} />
								)}
								onPress={() => router.back()}
							/>
							<View style={styles.spotifyHeaderCenter}>
								<Text
									style={[
										styles.spotifyPlayingFrom,
										{ color: colors.onSurfaceVariant },
									]}
								>
									{albumName ? 'PLAYING FROM ALBUM' : 'PLAYING FROM QUEUE'}
								</Text>
								<Text
									numberOfLines={1}
									style={[
										styles.spotifyContextTitle,
										{ color: colors.onSurface },
									]}
								>
									{albumName || 'KurMusic Feed'}
								</Text>
							</View>
							<View style={styles.headerActions}>
								<TrackOptionsMenu
									track={currentTrack}
									source={'player'}
									orientation={'horizontal'}
									iconColor={colors.onSurface}
								/>
							</View>
						</Animated.View>

						<Animated.View
							entering={ZoomIn.springify().damping(16).delay(60)}
							style={styles.artworkContainer}
						>
							<AuroraAmbientGlow
								dominantColor={colors.primary}
								secondaryColor={colors.secondary}
								isPlaying={isPlaying}
								size={260}
							/>
							<View
								style={[styles.artworkWrapper, artworkLoaded && artworkShadowStyle]}
							>
								{artworkUrl ? (
									<Image
										source={{ uri: artworkUrl }}
										style={styles.artwork}
										contentFit={'contain'}
										transition={300}
										cachePolicy={'memory-disk'}
										recyclingKey={currentTrack.id.value}
										onLoad={handleArtworkLoad}
									/>
								) : (
									<View
										style={[
											styles.artwork,
											styles.artworkPlaceholder,
											{ backgroundColor: appColors.surfaceContainerHighest },
										]}
									/>
								)}
							</View>
						</Animated.View>

						{/* Audio Soundwave Spectrum Visualizer */}
						<View style={{ marginVertical: 8 }}>
							<SoundwaveVisualizer isPlaying={isPlaying} color={colors.primary} />
						</View>

						<Animated.View
							entering={FadeInUp.duration(320).delay(120)}
							layout={LinearTransition.springify().damping(18)}
							style={styles.trackInfo}
						>
							<View style={styles.trackInfoText}>
								<Animated.View
									key={`track-meta-${currentTrack.id.value}`}
									entering={FadeInUp.duration(260)}
									exiting={FadeOut.duration(160)}
								>
									<Text
										numberOfLines={2}
										adjustsFontSizeToFit={true}
										minimumFontScale={0.75}
										style={{
											color: colors.onSurface,
											fontSize: 22,
											fontWeight: '800',
											letterSpacing: -0.3,
											lineHeight: 28,
											marginBottom: 4,
										}}
									>
										{currentTrack.title}
									</Text>
									<Text
										numberOfLines={1}
										style={{
											color: colors.onSurfaceVariant,
											fontSize: 16,
											fontWeight: '600',
											opacity: 0.8,
										}}
									>
										{albumName
											? `${artistNames} \u2022 ${albumName}`
											: artistNames}
									</Text>
									<View style={styles.badgeRow}>
										<View
											style={[
												styles.qualityBadge,
												{ borderColor: `${colors.onSurfaceVariant}4D` },
											]}
										>
											<Text
												variant={'labelSmall'}
												numberOfLines={1}
												style={[
													styles.qualityBadgeText,
													{ color: colors.onSurfaceVariant },
												]}
											>
												{getQualityLabel(
													preferredStreamQuality
												).toUpperCase()}
											</Text>
										</View>
									</View>
								</Animated.View>
							</View>
							<Animated.View
								entering={FadeInUp.duration(240).delay(160)}
								style={styles.trackActions}
							>
								<IconButton
									icon={() =>
										Platform.OS === 'web' ? (
											<Icon
												as={ThumbsUp}
												size={21}
												color={
													isFavorite
														? colors.primary
														: colors.onSurfaceVariant
												}
											/>
										) : (
											<LottieView
												ref={lottieRef}
												source={coloredSource}
												style={styles.favoriteIcon}
												autoPlay={false}
												loop={false}
											/>
										)
									}
									onPress={handleToggleFavorite}
									accessibilityLabel={
										isFavorite ? 'Remove from favorites' : 'Add to favorites'
									}
								/>
								<IconButton
									icon={() => (
										<Icon
											as={ListPlus}
											size={21}
											color={colors.onSurfaceVariant}
										/>
									)}
									onPress={handleAddToPlaylist}
									accessibilityLabel={'Add to playlist'}
								/>
								<IconButton
									icon={() => (
										<Icon
											as={
												isDownloaded
													? CheckIcon
													: isDownloading
														? LoaderCircleIcon
														: DownloadIcon
											}
											size={20}
											color={
												isDownloaded
													? colors.primary
													: isDownloading
														? colors.primary
														: colors.onSurfaceVariant
											}
										/>
									)}
									onPress={handleDownload}
									disabled={isDownloaded || isDownloading}
									accessibilityLabel={
										isDownloaded
											? 'Downloaded'
											: isDownloading
												? 'Downloading'
												: 'Download track'
									}
								/>
							</Animated.View>
						</Animated.View>

						{error && (
							<View
								style={[
									styles.errorContainer,
									{ backgroundColor: `${colors.error}1A` },
								]}
							>
								<Text variant={'bodySmall'} style={{ color: colors.error }}>
									{error}
								</Text>
							</View>
						)}

						<Animated.View
							entering={FadeInUp.duration(320).delay(220)}
							style={styles.controlsCard}
						>
							<ProgressBar seekable={true} />
							<View style={{ height: 16 }} />
							<PlayerControls size={'lg'} />
							<View style={styles.spotifyBottomRow}>
								<View style={styles.deviceIndicator}>
									<Text style={[styles.deviceText, { color: colors.primary }]}>
										{getQualityLabel(preferredStreamQuality).toUpperCase()} •
										LOSSLESS
									</Text>
								</View>
								<IconButton
									icon={() => (
										<Icon as={ListMusic} size={22} color={colors.onSurface} />
									)}
									onPress={openQueueSheet}
									accessibilityLabel={'Open queue'}
									style={styles.queueButton}
								/>
							</View>
						</Animated.View>
					</View>
				</SafeAreaView>
			</View>
		</GestureDetector>
	);
}

function renderBackground(backgroundColor: string, primaryColor: string, isDark: boolean) {
	const topColor = isDark ? `${primaryColor}14` : `${primaryColor}0A`;
	const bottomColor = backgroundColor;

	return (
		<View style={StyleSheet.absoluteFill}>
			<LinearGradient
				colors={[topColor, bottomColor]}
				locations={[0, 0.65]}
				style={StyleSheet.absoluteFill}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	safeArea: {
		flex: 1,
	},
	content: {
		flex: 1,
		paddingTop: 8,
		paddingHorizontal: 16,
		paddingBottom: 24,
	},
	header: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
		marginBottom: 16,
	},
	artworkContainer: {
		flex: 1,
		width: '100%',
		maxHeight: '34%',
		justifyContent: 'center',
		alignItems: 'center',
		marginVertical: 6,
	},
	artworkWrapper: {
		width: '76%',
		maxWidth: 260,
		aspectRatio: 1,
		borderRadius: 8,
		overflow: 'hidden',
		borderWidth: 1,
		borderColor: 'rgba(255, 255, 255, 0.08)',
	},
	artworkShadow: {
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 16 },
		shadowOpacity: 0.35,
		shadowRadius: 32,
		elevation: 24,
	},
	artwork: {
		width: '100%',
		height: '100%',
		aspectRatio: 1,
		borderRadius: 8,
	},
	artworkPlaceholder: {
		justifyContent: 'center',
		alignItems: 'center',
	},
	trackInfo: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		marginTop: 16,
		marginBottom: 12,
	},
	trackInfoText: {
		flex: 1,
		gap: 4,
	},
	trackActions: {
		flexDirection: 'row',
		alignItems: 'center',
	},
	errorContainer: {
		paddingVertical: 8,
		paddingHorizontal: 16,
		borderRadius: 12,
		marginBottom: 16,
	},
	progressContainer: {
		marginBottom: 24,
	},
	headerActions: {
		flexDirection: 'row',
		alignItems: 'center',
	},
	favoriteIcon: {
		width: 32,
		height: 32,
	},
	qualityBadge: {
		borderWidth: 1,
		borderRadius: 6,
		paddingHorizontal: 8,
		paddingVertical: 2,
	},
	qualityBadgeText: {
		fontSize: 10,
		fontWeight: '700',
		letterSpacing: 1.2,
	},
	badgeRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		marginTop: 8,
	},
	sourceBadge: {
		borderWidth: 1,
		borderRadius: 6,
		paddingHorizontal: 8,
		paddingVertical: 2,
	},
	sourceBadgeText: {
		fontSize: 10,
		fontWeight: '700',
		letterSpacing: 1.2,
	},
	controlsCard: {
		paddingHorizontal: 4,
		paddingVertical: 12,
		marginTop: 8,
	},
	spotifyHeaderCenter: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	spotifyPlayingFrom: {
		fontSize: 10,
		fontWeight: '700',
		letterSpacing: 1.2,
	},
	spotifyContextTitle: {
		fontSize: 12,
		fontWeight: '700',
		marginTop: 1,
	},
	spotifyBottomRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginTop: 12,
		paddingHorizontal: 8,
	},
	deviceIndicator: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	deviceText: {
		fontSize: 11,
		fontWeight: '700',
		letterSpacing: 0.8,
	},
	queueButton: {
		margin: 0,
	},
});
