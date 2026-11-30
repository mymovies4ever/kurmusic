import { memo, useCallback, useMemo } from 'react';
import { Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { Image } from 'expo-image';
import { Text } from 'react-native-paper';
import { router } from 'expo-router';
import { DiscIcon, HeartIcon, ListMusicIcon, UserIcon } from 'lucide-react-native';
import { Icon } from '@/src/components/ui/icon';
import { TrackListItem } from '@/src/components/media-list/track-list-item';
import { useAppTheme } from '@/lib/theme';
import { getBestArtwork } from '@/src/domain/value-objects/artwork';
import type { FeedItem, FeedSection } from '@/src/domain/entities/feed-section';
import type { Track } from '@/src/domain/entities/track';
import {
	feedItemToFavoritePick,
	getFavoritePickKey,
	useFavoritePicks,
	useTasteProfileStore,
} from '@/src/application/state/taste-profile-store';

interface FeedVerticalSectionProps {
	readonly section: FeedSection;
}

export const FeedVerticalSection = memo(function FeedVerticalSection({
	section,
}: FeedVerticalSectionProps) {
	const { colors } = useAppTheme();
	const favoritePicks = useFavoritePicks();
	const toggleFavoritePick = useTasteProfileStore((s) => s.toggleFavoritePick);

	const favoriteKeys = useMemo(() => new Set(favoritePicks.map((p) => p.key)), [favoritePicks]);

	const trackItems = useMemo(
		() =>
			section.items.filter((item) => item.type === 'track').map((item) => item.data as Track),
		[section.items]
	);

	const gridItems = useMemo(
		() => section.items.filter((item) => item.type !== 'track'),
		[section.items]
	);

	return (
		<View style={styles.container}>
			<View style={styles.header}>
				<Text variant={'titleMedium'} style={[styles.title, { color: colors.onSurface }]}>
					{section.title}
				</Text>
				{section.subtitle && (
					<Text variant={'bodySmall'} style={{ color: colors.onSurfaceVariant }}>
						{section.subtitle}
					</Text>
				)}
			</View>

			{trackItems.length > 0 && (
				<View style={styles.trackList}>
					{trackItems.map((track, index) => (
						<TrackListItem
							key={`${section.id}-track-${track.id.value}-${index}`}
							track={track}
							source={'search'}
							queue={trackItems}
							queueIndex={index}
						/>
					))}
				</View>
			)}

			{gridItems.length > 0 && (
				<View style={styles.grid}>
					{gridItems.map((item, index) => (
						<FeedGridCard
							key={`${section.id}-grid-${index}`}
							item={item}
							favoriteKeys={favoriteKeys}
							onToggleFavorite={toggleFavoritePick}
						/>
					))}
				</View>
			)}
		</View>
	);
});

interface FeedGridCardProps {
	readonly item: FeedItem;
	readonly favoriteKeys: Set<string>;
	readonly onToggleFavorite: (
		pick: NonNullable<ReturnType<typeof feedItemToFavoritePick>>
	) => boolean;
}

const FeedGridCard = memo(function FeedGridCard({
	item,
	favoriteKeys,
	onToggleFavorite,
}: FeedGridCardProps) {
	const { colors } = useAppTheme();

	const handlePress = useCallback(() => {
		if (item.type === 'artist') {
			router.push({
				pathname: '/artist/[id]',
				params: { id: item.data.id, name: item.data.name },
			});
		} else if (item.type === 'playlist') {
			router.push({
				pathname: '/remote-playlist/[id]',
				params: {
					id: item.data.id,
					name: item.data.name,
					artwork: item.data.artwork?.[0]?.url,
				},
			});
		} else if (item.type === 'album') {
			router.push(`/album/${item.data.id.value}`);
		}
	}, [item]);

	const pick = useMemo(() => feedItemToFavoritePick(item), [item]);
	const isFavorite = pick ? favoriteKeys.has(getFavoritePickKey(pick.type, pick.id)) : false;

	const handleToggleFav = useCallback(
		(event?: GestureResponderEvent) => {
			event?.stopPropagation?.();
			if (pick) {
				onToggleFavorite(pick);
			}
		},
		[pick, onToggleFavorite]
	);

	if (item.type === 'track') return null;

	const artworkUrl = getBestArtwork(item.data.artwork, 300)?.url;
	const label =
		item.type === 'artist'
			? item.data.name
			: item.type === 'playlist'
				? item.data.name
				: item.data.name;
	const isCircular = item.type === 'artist';
	const fallbackIcon =
		item.type === 'artist' ? UserIcon : item.type === 'album' ? DiscIcon : ListMusicIcon;

	return (
		<Pressable
			onPress={handlePress}
			onLongPress={() => handleToggleFav()}
			style={({ pressed }) => [styles.gridCard, pressed && styles.pressed]}
		>
			<View style={styles.artworkWrap}>
				{artworkUrl ? (
					<Image
						source={{ uri: artworkUrl }}
						style={[styles.artwork, isCircular && styles.circularArtwork]}
						contentFit={'cover'}
						transition={200}
					/>
				) : (
					<View
						style={[
							styles.artwork,
							isCircular && styles.circularArtwork,
							{ backgroundColor: colors.surfaceContainerHighest },
						]}
					>
						<Icon as={fallbackIcon} size={28} color={colors.onSurfaceVariant} />
					</View>
				)}
				{pick && (
					<Pressable
						onPress={handleToggleFav}
						hitSlop={6}
						style={[
							styles.favoriteBadge,
							{
								backgroundColor: isFavorite
									? colors.primary
									: `${colors.surfaceContainerHigh}E6`,
							},
						]}
						accessibilityLabel={
							isFavorite
								? `Remove ${label} from Favorite Picks`
								: `Save ${label} to Favorite Picks`
						}
					>
						<Icon
							as={HeartIcon}
							size={12}
							color={isFavorite ? colors.onPrimary : colors.onSurface}
							fill={isFavorite ? colors.onPrimary : 'transparent'}
						/>
					</Pressable>
				)}
			</View>
			<Text
				variant={'bodySmall'}
				numberOfLines={2}
				style={[styles.cardTitle, { color: colors.onSurface }, isCircular && styles.center]}
			>
				{label}
			</Text>
		</Pressable>
	);
});

const styles = StyleSheet.create({
	container: {
		gap: 8,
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
	trackList: {
		paddingHorizontal: 4,
	},
	grid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		paddingHorizontal: 16,
		gap: 10,
	},
	gridCard: {
		width: '31%',
		marginBottom: 8,
	},
	pressed: {
		opacity: 0.72,
	},
	artworkWrap: {
		position: 'relative',
		width: '100%',
		aspectRatio: 1,
		marginBottom: 6,
	},
	artwork: {
		width: '100%',
		height: '100%',
		borderRadius: 6,
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'hidden',
	},
	circularArtwork: {
		borderRadius: 999,
	},
	favoriteBadge: {
		position: 'absolute',
		top: 5,
		right: 5,
		width: 24,
		height: 24,
		borderRadius: 12,
		alignItems: 'center',
		justifyContent: 'center',
	},
	cardTitle: {
		fontWeight: '600',
		fontSize: 12,
		lineHeight: 16,
	},
	center: {
		textAlign: 'center',
	},
});
