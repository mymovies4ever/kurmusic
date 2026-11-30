import { memo, useCallback, useEffect, useMemo } from 'react';
import { View, ScrollView, StyleSheet, ActivityIndicator } from 'react-native';
import { Text } from 'react-native-paper';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
	useAnimatedStyle,
	useSharedValue,
	withRepeat,
	withSequence,
	withTiming,
} from 'react-native-reanimated';
import { TrackCard } from '@/src/components/media-list/track-card';
import { AlbumCard } from '@/src/components/media-list/album-card';
import { ArtistCard } from './artist-card';
import { PlaylistCard } from './playlist-card';
import { useAppTheme } from '@/lib/theme';
import { useUIStyle } from '@/src/application/state/settings-store';
import { useCarouselLoadMore } from '@/src/hooks/use-carousel-load-more';
import {
	feedItemToFavoritePick,
	getFavoritePickKey,
	useFavoritePicks,
	useTasteProfileStore,
} from '@/src/application/state/taste-profile-store';
import type { FeedSection } from '@/src/domain/entities/feed-section';
import type { Track } from '@/src/domain/entities/track';

interface FeedCarouselProps {
	readonly section: FeedSection;
}

export const FeedCarousel = memo(function FeedCarousel({ section }: FeedCarouselProps) {
	const { colors } = useAppTheme();
	const uiStyle = useUIStyle();
	const isNeo = uiStyle === 'neo';
	const glowPulse = useSharedValue(0.55);
	const glowSweep = useSharedValue(0);
	const favoritePicks = useFavoritePicks();
	const toggleFavoritePick = useTasteProfileStore((s) => s.toggleFavoritePick);

	const favoriteKeys = useMemo(() => new Set(favoritePicks.map((p) => p.key)), [favoritePicks]);

	useEffect(() => {
		if (!isNeo) {
			return;
		}
		glowPulse.value = withRepeat(
			withSequence(withTiming(1, { duration: 1200 }), withTiming(0.72, { duration: 1200 })),
			-1,
			true
		);
		glowSweep.value = withRepeat(withTiming(1, { duration: 2200 }), -1, true);
	}, [isNeo, glowPulse, glowSweep]);

	const glowStyle = useAnimatedStyle(() => ({
		opacity: 0.22 + glowPulse.value * 0.18,
		transform: [{ scale: 1 + (glowPulse.value - 0.72) * 0.045 }],
	}));

	const sweepStyle = useAnimatedStyle(() => ({
		transform: [{ translateX: (glowSweep.value * 2 - 1) * 180 }],
		opacity: 0.22 + (glowPulse.value - 0.72) * 0.18,
	}));

	const trackItems = useMemo(
		() =>
			section.items.filter((item) => item.type === 'track').map((item) => item.data as Track),
		[section.items]
	);

	// ── Horizontal load-more (track sections only) ───────────────────────────
	const { isLoadingMore, handleHorizontalScroll } = useCarouselLoadMore(section, trackItems);

	const containerStyle = useMemo(() => {
		switch (uiStyle) {
			case 'neo':
				return {
					backgroundColor: colors.surfaceContainerLowest ?? colors.surfaceContainerLow,
					borderColor: `${colors.primary}80`,
					borderWidth: 1.1,
				};
			case 'clean':
			default:
				return {
					backgroundColor: 'transparent',
				};
		}
	}, [uiStyle, colors]);

	const trackIndexByItem = useMemo(() => {
		const map = new Map<Track, number>();
		trackItems.forEach((track, idx) => {
			map.set(track, idx);
		});
		return map;
	}, [trackItems]);

	return (
		<View style={[styles.shell, isNeo && styles.neoShell]}>
			{isNeo && (
				<Animated.View
					pointerEvents={'none'}
					style={[
						styles.glow,
						{
							borderColor: colors.primary,
							backgroundColor: colors.primary,
							shadowColor: colors.primary,
						},
						glowStyle,
					]}
				/>
			)}
			{isNeo && (
				<Animated.View pointerEvents={'none'} style={[styles.sweepMask, sweepStyle]}>
					<LinearGradient
						colors={[
							'transparent',
							`${colors.primary}00`,
							`${colors.primary}66`,
							`${colors.primary}00`,
							'transparent',
						]}
						start={{ x: 0, y: 0.5 }}
						end={{ x: 1, y: 0.5 }}
						style={styles.sweepGradient}
					/>
				</Animated.View>
			)}
			<View style={[styles.container, containerStyle, isNeo && styles.neoContainer]}>
				<View style={styles.header}>
					<Text
						variant={'titleMedium'}
						style={[styles.title, { color: colors.onSurface }]}
					>
						{section.title}
					</Text>
					{section.subtitle && (
						<Text variant={'bodySmall'} style={{ color: colors.onSurfaceVariant }}>
							{section.subtitle}
						</Text>
					)}
				</View>

				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					contentContainerStyle={styles.scrollContent}
					onScroll={handleHorizontalScroll}
					scrollEventThrottle={handleHorizontalScroll ? 200 : undefined}
				>
					{section.items.map((item, index) => (
						<FeedCarouselItem
							key={`${section.id}-${index}`}
							item={item}
							compact={section.compact}
							trackQueue={trackItems}
							trackQueueIndex={
								item.type === 'track'
									? trackIndexByItem.get(item.data as Track)
									: undefined
							}
							favoriteKeys={favoriteKeys}
							onToggleFavorite={toggleFavoritePick}
						/>
					))}

					{/* Subtle spinner that appears at the right edge while fetching more */}
					{isLoadingMore && (
						<View style={styles.loadMoreSpinner}>
							<ActivityIndicator size={'small'} color={colors.primary} />
						</View>
					)}
				</ScrollView>
			</View>
		</View>
	);
});

interface FeedCarouselItemProps {
	readonly item: FeedSection['items'][number];
	readonly compact?: boolean;
	readonly trackQueue: Track[];
	readonly trackQueueIndex?: number;
	readonly favoriteKeys: Set<string>;
	readonly onToggleFavorite: (
		pick: NonNullable<ReturnType<typeof feedItemToFavoritePick>>
	) => boolean;
}

const FeedCarouselItem = memo(function FeedCarouselItem({
	item,
	compact = false,
	trackQueue,
	trackQueueIndex,
	favoriteKeys,
	onToggleFavorite,
}: FeedCarouselItemProps) {
	const handleAlbumPress = useCallback(() => {
		if (item.type === 'album') {
			router.push(`/album/${item.data.id.value}`);
		}
	}, [item]);

	const handlePlaylistPress = useCallback(() => {
		if (item.type === 'playlist') {
			router.push({
				pathname: '/remote-playlist/[id]',
				params: {
					id: item.data.id,
					name: item.data.name,
					artwork: item.data.artwork?.[0]?.url,
				},
			});
		}
	}, [item]);

	const pick = useMemo(() => feedItemToFavoritePick(item), [item]);
	const isFavorite = pick ? favoriteKeys.has(getFavoritePickKey(pick.type, pick.id)) : false;
	const handleToggleFav = useCallback(() => {
		if (pick) {
			onToggleFavorite(pick);
		}
	}, [pick, onToggleFavorite]);

	switch (item.type) {
		case 'track':
			return (
				<TrackCard
					track={item.data}
					queue={trackQueue}
					queueIndex={trackQueueIndex}
					compact={compact}
				/>
			);
		case 'album':
			return (
				<AlbumCard
					album={item.data}
					onPress={handleAlbumPress}
					showFavoriteButton
					isFavorite={isFavorite}
					onToggleFavorite={handleToggleFav}
				/>
			);
		case 'artist':
			return (
				<ArtistCard
					artist={item.data}
					showFavoriteButton
					isFavorite={isFavorite}
					onToggleFavorite={handleToggleFav}
				/>
			);
		case 'playlist':
			return (
				<PlaylistCard
					playlist={item.data}
					onPress={handlePlaylistPress}
					showFavoriteButton
					isFavorite={isFavorite}
					onToggleFavorite={handleToggleFav}
				/>
			);
	}
});

const styles = StyleSheet.create({
	shell: {
		marginHorizontal: 0,
	},
	neoShell: {
		marginHorizontal: 12,
	},
	glow: {
		position: 'absolute',
		top: 1,
		right: 1,
		bottom: 1,
		left: 1,
		borderRadius: 32,
		borderWidth: 2,
		opacity: 0.48,
		elevation: 12,
		shadowOpacity: 0.3,
		shadowRadius: 22,
		shadowOffset: {
			width: 0,
			height: 0,
		},
	},
	sweepMask: {
		position: 'absolute',
		top: '44%',
		right: -56,
		left: -56,
		height: 18,
		borderRadius: 999,
		overflow: 'hidden',
	},
	sweepGradient: {
		width: '220%',
		height: 18,
	},
	container: {
		gap: 12,
		paddingVertical: 10,
	},
	neoContainer: {
		borderRadius: 16,
		shadowOpacity: 0.22,
		shadowRadius: 24,
	},
	header: {
		paddingHorizontal: 16,
		gap: 2,
	},
	title: {
		fontWeight: '800',
		fontSize: 20,
		letterSpacing: -0.4,
	},
	scrollContent: {
		paddingHorizontal: 16,
		gap: 12,
	},
	loadMoreSpinner: {
		width: 60,
		alignItems: 'center',
		justifyContent: 'center',
	},
});
