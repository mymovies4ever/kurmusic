/**
 * TrackOptionsContent
 *
 * Inner content of the TrackOptionsSheet: header with track info,
 * grouped action items, and action execution.
 */

import React, { useMemo, useCallback } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { BottomSheetView } from '@gorhom/bottom-sheet';
import { Text, Divider } from 'react-native-paper';
import * as LucideIcons from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useAppTheme } from '@/lib/theme';
import { ACTION_GROUP_ORDER } from '@/src/domain/actions/track-action';
import type { TrackAction } from '@/src/domain/actions/track-action';
import { getBestArtwork } from '@/src/domain/value-objects/artwork';
import { getArtistNames } from '@/src/domain/entities/track';
import { useTrackOptionsActions } from '@/src/application/state/track-options-store';
import {
	useFavoritePicks,
	useTasteProfileStore,
} from '@/src/application/state/taste-profile-store';
import { useTrackActionExecutor } from '@/src/hooks/use-track-action-executor';
import { useToast } from '@/src/hooks/use-toast';
import type { TrackOptionsContentProps } from './types';
import { ActionSheetItem } from './action-sheet-item';
import { styles } from './styles';

function getIconComponent(iconName: string): LucideIcon {
	const icons = LucideIcons as unknown as Record<string, LucideIcon>;
	return icons[iconName] || LucideIcons.Circle;
}

export function TrackOptionsContent({
	track,
	source,
	playlistId,
	trackPosition,
	onClose,
}: TrackOptionsContentProps) {
	const { colors } = useAppTheme();
	const { info } = useToast();
	const favoritePicks = useFavoritePicks();
	const toggleFavoritePick = useTasteProfileStore((s) => s.toggleFavoritePick);
	const excludeTrack = useTasteProfileStore((s) => s.excludeTrack);
	const isTrackExcluded = useTasteProfileStore((s) => s.isTrackExcluded);
	const unexcludeTrack = useTasteProfileStore((s) => s.unexcludeTrack);

	const actions = useTrackOptionsActions();
	const { executeAction } = useTrackActionExecutor({
		track,
		source,
		playlistId,
		trackPosition,
	});

	const groups = useMemo(() => {
		const groupMap = new Map<string, TrackAction[]>();

		for (const action of actions) {
			const group = groupMap.get(action.group) || [];
			group.push(action);
			groupMap.set(action.group, group);
		}

		return ACTION_GROUP_ORDER.flatMap((groupName) => {
			const groupActions = groupMap.get(groupName);
			if (!groupActions) return [];
			return [
				{
					items: groupActions.map((action) => ({
						id: action.id,
						label: action.label,
						icon: getIconComponent(action.icon),
						variant: action.variant,
						disabled: !action.enabled,
						checked: action.checked,
						iconFill: action.iconFill,
					})),
				},
			];
		});
	}, [actions]);

	const handleItemPress = useCallback(
		(itemId: string) => {
			executeAction(itemId);
			onClose();
		},
		[executeAction, onClose]
	);

	const excluded = isTrackExcluded(track);
	const handleToggleExclude = useCallback(() => {
		if (excluded) {
			unexcludeTrack(track.id.value);
			info('Included in suggestions', track.title);
		} else {
			excludeTrack(track.id.value);
			info('Excluded from suggestions', track.title);
		}
		onClose();
	}, [excluded, excludeTrack, unexcludeTrack, track.id.value, track.title, info, onClose]);

	const artwork = getBestArtwork(track.artwork, 56);
	const artistNames = getArtistNames(track);
	const isFavoritePick = favoritePicks.some((p) => p.key === `track:${track.id.value}`);

	const handleToggleFavoritePick = useCallback(() => {
		const saved = toggleFavoritePick({
			type: 'track',
			id: track.id.value,
			title: track.title,
			subtitle: artistNames,
			artworkUrl: getBestArtwork(track.artwork, 300)?.url,
		});
		info(saved ? 'Saved to Favorite Picks' : 'Removed from Favorite Picks', track.title);
		onClose();
	}, [toggleFavoritePick, track, artistNames, info, onClose]);

	return (
		<BottomSheetView style={styles.contentContainer}>
			<View style={styles.header}>
				<Image
					source={{ uri: artwork?.url }}
					style={styles.headerArtwork}
					contentFit={'contain'}
				/>
				<View style={styles.headerText}>
					<Text
						variant={'bodyLarge'}
						numberOfLines={1}
						style={{ color: colors.onSurface, fontWeight: '600' }}
					>
						{track.title}
					</Text>
					<Text
						variant={'bodySmall'}
						numberOfLines={1}
						style={{ color: colors.onSurfaceVariant }}
					>
						{artistNames}
					</Text>
				</View>
			</View>

			<Divider style={[styles.separator, { backgroundColor: colors.outlineVariant }]} />

			{groups.map((group, groupIndex) => (
				<View key={groupIndex}>
					{groupIndex > 0 && (
						<Divider
							style={[styles.separator, { backgroundColor: colors.outlineVariant }]}
						/>
					)}
					{group.items.map((item) => (
						<ActionSheetItem
							key={item.id}
							item={item}
							onPress={() => handleItemPress(item.id)}
							colors={colors}
						/>
					))}
				</View>
			))}

			<Divider style={[styles.separator, { backgroundColor: colors.outlineVariant }]} />
			<ActionSheetItem
				item={{
					id: 'toggle-favorite-pick',
					label: isFavoritePick ? 'Remove from Favorite Picks' : 'Save to Favorite Picks',
					icon: LucideIcons.Bookmark,
					variant: 'default',
				}}
				onPress={handleToggleFavoritePick}
				colors={colors}
			/>
			<ActionSheetItem
				item={{
					id: 'toggle-taste-exclude',
					label: excluded ? 'Include in suggestions' : 'Not interested (hide from feed)',
					icon: excluded ? LucideIcons.Eye : LucideIcons.EyeOff,
					variant: excluded ? 'default' : 'destructive',
				}}
				onPress={handleToggleExclude}
				colors={colors}
			/>

			<View style={styles.bottomPadding} />
		</BottomSheetView>
	);
}
