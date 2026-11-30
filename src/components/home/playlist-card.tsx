import { memo, useCallback } from 'react';
import { Pressable, View, StyleSheet, type GestureResponderEvent } from 'react-native';
import { Image } from 'expo-image';
import { HeartIcon, ListMusicIcon } from 'lucide-react-native';
import { Text } from 'react-native-paper';
import { Icon } from '@/src/components/ui/icon';
import { getBestArtwork } from '@/src/domain/value-objects/artwork';
import { useAppTheme } from '@/lib/theme';
import type { FeedPlaylist } from '@/src/domain/entities/feed-section';

interface PlaylistCardProps {
	readonly playlist: FeedPlaylist;
	readonly onPress: () => void;
	readonly showFavoriteButton?: boolean;
	readonly isFavorite?: boolean;
	readonly onToggleFavorite?: () => void;
}

export const PlaylistCard = memo(function PlaylistCard({
	playlist,
	onPress,
	showFavoriteButton = false,
	isFavorite = false,
	onToggleFavorite,
}: PlaylistCardProps) {
	const { colors } = useAppTheme();
	const artwork = getBestArtwork(playlist.artwork, 300);

	const handleFavoritePress = useCallback(
		(event: GestureResponderEvent) => {
			event.stopPropagation?.();
			onToggleFavorite?.();
		},
		[onToggleFavorite]
	);

	return (
		<Pressable
			onPress={onPress}
			onLongPress={onToggleFavorite}
			style={({ pressed }) => [styles.container, pressed && styles.pressed]}
		>
			<View style={styles.artworkWrapper}>
				{artwork?.url ? (
					<Image
						source={{ uri: artwork.url }}
						style={styles.artwork}
						contentFit={'contain'}
						transition={200}
					/>
				) : (
					<View
						style={[
							styles.artwork,
							{ backgroundColor: colors.surfaceContainerHighest },
						]}
					>
						<Icon as={ListMusicIcon} size={32} color={colors.onSurfaceVariant} />
					</View>
				)}
				{showFavoriteButton && onToggleFavorite && (
					<Pressable
						onPress={handleFavoritePress}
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
								? `Remove ${playlist.name} from Favorite Picks`
								: `Save ${playlist.name} to Favorite Picks`
						}
					>
						<Icon
							as={HeartIcon}
							size={13}
							color={isFavorite ? colors.onPrimary : colors.onSurface}
							fill={isFavorite ? colors.onPrimary : 'transparent'}
						/>
					</Pressable>
				)}
			</View>
			<Text
				variant={'bodyMedium'}
				numberOfLines={2}
				style={[styles.name, { color: colors.onSurface }]}
			>
				{playlist.name}
			</Text>
		</Pressable>
	);
});

const styles = StyleSheet.create({
	container: {
		width: 140,
	},
	pressed: {
		opacity: 0.7,
	},
	artworkWrapper: {
		position: 'relative',
		width: 140,
		height: 140,
		marginBottom: 8,
	},
	artwork: {
		width: 140,
		height: 140,
		borderRadius: 4,
		alignItems: 'center',
		justifyContent: 'center',
	},
	favoriteBadge: {
		position: 'absolute',
		top: 6,
		right: 6,
		width: 26,
		height: 26,
		borderRadius: 13,
		alignItems: 'center',
		justifyContent: 'center',
	},
	name: {
		fontWeight: '600',
		fontSize: 13,
	},
});
