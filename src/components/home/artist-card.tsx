import { memo, useCallback } from 'react';
import { Pressable, View, StyleSheet, type GestureResponderEvent } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Text } from 'react-native-paper';
import { HeartIcon, UserIcon } from 'lucide-react-native';
import { Icon } from '@/src/components/ui/icon';
import { getBestArtwork } from '@/src/domain/value-objects/artwork';
import { useAppTheme } from '@/lib/theme';
import type { Artist } from '@/src/domain/entities/artist';

interface ArtistCardProps {
	readonly artist: Artist;
	readonly showFavoriteButton?: boolean;
	readonly isFavorite?: boolean;
	readonly onToggleFavorite?: () => void;
}

export const ArtistCard = memo(function ArtistCard({
	artist,
	showFavoriteButton = false,
	isFavorite = false,
	onToggleFavorite,
}: ArtistCardProps) {
	const { colors } = useAppTheme();
	const artwork = getBestArtwork(artist.artwork, 300);

	const handlePress = useCallback(() => {
		router.push({
			pathname: '/artist/[id]',
			params: { id: artist.id, name: artist.name },
		});
	}, [artist.id, artist.name]);

	const handleFavoritePress = useCallback(
		(event: GestureResponderEvent) => {
			event.stopPropagation?.();
			onToggleFavorite?.();
		},
		[onToggleFavorite]
	);

	return (
		<Pressable
			onPress={handlePress}
			onLongPress={onToggleFavorite}
			style={({ pressed }) => [styles.container, pressed && styles.pressed]}
		>
			<View style={styles.artworkWrapper}>
				{artwork?.url ? (
					<Image
						source={{ uri: artwork.url }}
						style={styles.artwork}
						contentFit={'cover'}
						transition={200}
					/>
				) : (
					<View
						style={[
							styles.artwork,
							{ backgroundColor: colors.surfaceContainerHighest },
						]}
					>
						<Icon as={UserIcon} size={40} color={colors.onSurfaceVariant} />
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
								? `Remove ${artist.name} from Favorite Picks`
								: `Save ${artist.name} to Favorite Picks`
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
				numberOfLines={1}
				style={[styles.name, { color: colors.onSurface }]}
			>
				{artist.name}
			</Text>
		</Pressable>
	);
});

const styles = StyleSheet.create({
	container: {
		width: 128,
		alignItems: 'center',
	},
	pressed: {
		opacity: 0.7,
	},
	artworkWrapper: {
		position: 'relative',
		width: 128,
		height: 128,
	},
	artwork: {
		width: 128,
		height: 128,
		borderRadius: 64,
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'hidden',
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
		marginTop: 8,
		fontWeight: '500',
		textAlign: 'center',
	},
});
