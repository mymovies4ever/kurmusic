import { useCallback } from 'react';
import { Pressable, View, StyleSheet, type GestureResponderEvent } from 'react-native';
import { Image } from 'expo-image';
import { DiscIcon, HeartIcon } from 'lucide-react-native';
import { Text } from 'react-native-paper';
import { Icon } from '@/src/components/ui/icon';
import { getBestArtwork } from '@/src/domain/value-objects/artwork';
import { useAppTheme } from '@/lib/theme';
import type { Album } from '@/src/domain/entities/album';

interface AlbumCardProps {
	readonly album: Album;
	readonly onPress: () => void;
	readonly showFavoriteButton?: boolean;
	readonly isFavorite?: boolean;
	readonly onToggleFavorite?: () => void;
}

export function AlbumCard({
	album,
	onPress,
	showFavoriteButton = false,
	isFavorite = false,
	onToggleFavorite,
}: AlbumCardProps) {
	const { colors } = useAppTheme();
	const artwork = getBestArtwork(album.artwork, 300);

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
			style={({ pressed }) => [styles.albumCard, pressed && styles.pressed]}
		>
			<View style={styles.artworkWrapper}>
				{artwork?.url ? (
					<Image
						source={{ uri: artwork.url }}
						style={styles.albumArtwork}
						contentFit={'contain'}
						transition={200}
					/>
				) : (
					<View
						style={[
							styles.albumArtwork,
							{ backgroundColor: colors.surfaceContainerHighest },
						]}
					>
						<Icon as={DiscIcon} size={32} color={colors.onSurfaceVariant} />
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
								? `Remove ${album.name} from Favorite Picks`
								: `Save ${album.name} to Favorite Picks`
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
				style={[styles.albumTitle, { color: colors.onSurface }]}
			>
				{album.name}
			</Text>
			{album.releaseDate && (
				<Text variant={'bodySmall'} style={{ color: colors.onSurfaceVariant }}>
					{new Date(album.releaseDate).getFullYear()}
				</Text>
			)}
		</Pressable>
	);
}

const styles = StyleSheet.create({
	albumCard: {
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
	albumArtwork: {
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
	albumTitle: {
		fontWeight: '600',
		fontSize: 13,
	},
});
