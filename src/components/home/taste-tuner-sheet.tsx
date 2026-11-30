import { useCallback, useMemo, useRef, useState, useEffect } from 'react';
import { View, Pressable, TextInput, StyleSheet } from 'react-native';
import { Text, Chip, Divider } from 'react-native-paper';
import BottomSheet, {
	BottomSheetBackdrop,
	BottomSheetScrollView,
	type BottomSheetBackdropProps,
} from '@gorhom/bottom-sheet';
import type { BottomSheetMethods } from '@gorhom/bottom-sheet/lib/typescript/types';
import { Portal } from '@rn-primitives/portal';
import {
	EyeIcon,
	EyeOffIcon,
	PinIcon,
	PlusIcon,
	RotateCcwIcon,
	SparklesIcon,
	XIcon,
} from 'lucide-react-native';
import { Icon } from '@/src/components/ui/icon';
import { useAppTheme, M3Shapes } from '@/lib/theme';
import {
	useTasteProfileStore,
	type SuggestionSeedMode,
	type SuggestionDensity,
} from '@/src/application/state/taste-profile-store';
import { useHomeFeedSections } from '@/src/application/state/home-feed-store';
import { homeFeedService } from '@/src/application/services/home-feed-service';

interface TasteTunerSheetProps {
	readonly isOpen: boolean;
	readonly onClose: () => void;
}

const SEED_MODE_OPTIONS: ReadonlyArray<{
	readonly value: SuggestionSeedMode;
	readonly label: string;
	readonly desc: string;
}> = [
	{ value: 'balanced', label: 'Balanced', desc: 'Blend recents & favorites' },
	{ value: 'recent', label: 'Recents', desc: 'Follow what you just played' },
	{ value: 'favorites', label: 'Favorites', desc: 'Prioritize liked songs' },
	{ value: 'discovery', label: 'Discovery', desc: 'Explore deeper cuts' },
];

const DENSITY_OPTIONS: readonly SuggestionDensity[] = [12, 20, 30];

export function TasteTunerSheet({ isOpen, onClose }: TasteTunerSheetProps) {
	const { colors } = useAppTheme();
	const sheetRef = useRef<BottomSheetMethods>(null);
	const snapPoints = useMemo(() => ['75%'], []);
	const [artistInput, setArtistInput] = useState('');
	const [dirty, setDirty] = useState(false);

	const {
		seedMode,
		suggestionDensity,
		favoriteArtistSeeds,
		excludedTrackIds,
		excludedArtistNames,
		hiddenSectionIds,
		pinnedSectionIds,
		setSeedMode,
		setSuggestionDensity,
		addArtistSeed,
		removeArtistSeed,
		unexcludeArtist,
		toggleHiddenSection,
		togglePinnedSection,
		resetTasteProfile,
	} = useTasteProfileStore();

	const sections = useHomeFeedSections();

	useEffect(() => {
		if (isOpen) {
			setDirty(false);
			sheetRef.current?.snapToIndex(0);
		}
	}, [isOpen]);

	const handleClose = useCallback(() => {
		if (dirty) {
			void homeFeedService.fetchHomeFeed({ force: true });
		}
		onClose();
	}, [dirty, onClose]);

	const handleSheetChanges = useCallback(
		(index: number) => {
			if (index === -1) {
				handleClose();
			}
		},
		[handleClose]
	);

	const renderBackdrop = useCallback(
		(props: BottomSheetBackdropProps) => (
			<BottomSheetBackdrop
				{...props}
				disappearsOnIndex={-1}
				appearsOnIndex={0}
				opacity={0.5}
				pressBehavior={'close'}
			/>
		),
		[]
	);

	const handleAddArtist = useCallback(() => {
		const trimmed = artistInput.trim();
		if (!trimmed) return;
		addArtistSeed(trimmed);
		setArtistInput('');
		setDirty(true);
	}, [artistInput, addArtistSeed]);

	if (!isOpen) {
		return null;
	}

	return (
		<Portal name={'taste-tuner-sheet'}>
			<BottomSheet
				ref={sheetRef}
				index={0}
				snapPoints={snapPoints}
				enablePanDownToClose
				backdropComponent={renderBackdrop}
				onChange={handleSheetChanges}
				backgroundStyle={[
					styles.background,
					{ backgroundColor: colors.surfaceContainerHigh },
				]}
				handleIndicatorStyle={[
					styles.handleIndicator,
					{ backgroundColor: colors.outlineVariant },
				]}
			>
				<BottomSheetScrollView
					contentContainerStyle={styles.content}
					showsVerticalScrollIndicator={false}
				>
					<View style={styles.headerRow}>
						<View style={styles.headerLeft}>
							<Icon as={SparklesIcon} size={20} color={colors.primary} />
							<Text
								variant={'titleMedium'}
								style={{ color: colors.onSurface, fontWeight: '700' }}
							>
								Tune Your Feed & Suggestions
							</Text>
						</View>
						<Pressable
							onPress={() => {
								resetTasteProfile();
								setDirty(true);
							}}
							style={styles.resetPill}
							accessibilityLabel={'Reset taste profile'}
						>
							<Icon as={RotateCcwIcon} size={15} color={colors.onSurfaceVariant} />
							<Text variant={'labelSmall'} style={{ color: colors.onSurfaceVariant }}>
								Reset
							</Text>
						</Pressable>
					</View>

					<Text
						variant={'labelLarge'}
						style={[styles.sectionTitle, { color: colors.onSurface }]}
					>
						Recommendation Style
					</Text>
					<View style={styles.chipWrap}>
						{SEED_MODE_OPTIONS.map((opt) => {
							const active = seedMode === opt.value;
							return (
								<Chip
									key={opt.value}
									selected={active}
									onPress={() => {
										setSeedMode(opt.value);
										setDirty(true);
									}}
									style={{
										backgroundColor: active
											? colors.primaryContainer
											: colors.surfaceContainer,
									}}
									textStyle={{
										color: active
											? colors.onPrimaryContainer
											: colors.onSurface,
									}}
								>
									{opt.label}
								</Chip>
							);
						})}
					</View>

					<Text
						variant={'labelLarge'}
						style={[styles.sectionTitle, { color: colors.onSurface }]}
					>
						Tracks Per Recommended Shelf
					</Text>
					<View style={styles.chipWrap}>
						{DENSITY_OPTIONS.map((count) => {
							const active = suggestionDensity === count;
							return (
								<Chip
									key={count}
									selected={active}
									onPress={() => {
										setSuggestionDensity(count);
										setDirty(true);
									}}
									style={{
										backgroundColor: active
											? colors.primaryContainer
											: colors.surfaceContainer,
									}}
									textStyle={{
										color: active
											? colors.onPrimaryContainer
											: colors.onSurface,
									}}
								>
									{`${count} tracks`}
								</Chip>
							);
						})}
					</View>

					<Divider style={[styles.divider, { backgroundColor: colors.outlineVariant }]} />

					<Text
						variant={'labelLarge'}
						style={[styles.sectionTitle, { color: colors.onSurface }]}
					>
						Seed With Favorite Artists
					</Text>
					<View style={styles.inputRow}>
						<TextInput
							value={artistInput}
							onChangeText={setArtistInput}
							onSubmitEditing={handleAddArtist}
							placeholder={'Add artist name (e.g., Arijit Singh)'}
							placeholderTextColor={colors.onSurfaceVariant}
							style={[
								styles.input,
								{
									backgroundColor: colors.surfaceContainer,
									color: colors.onSurface,
									borderColor: colors.outlineVariant,
								},
							]}
						/>
						<Pressable
							onPress={handleAddArtist}
							style={[styles.addBtn, { backgroundColor: colors.primary }]}
							accessibilityLabel={'Add artist seed'}
						>
							<Icon as={PlusIcon} size={18} color={colors.onPrimary} />
						</Pressable>
					</View>
					{favoriteArtistSeeds.length > 0 && (
						<View style={styles.chipWrap}>
							{favoriteArtistSeeds.map((artist) => (
								<Chip
									key={artist}
									onClose={() => {
										removeArtistSeed(artist);
										setDirty(true);
									}}
									style={{ backgroundColor: colors.surfaceContainer }}
									textStyle={{ color: colors.onSurface }}
								>
									{artist}
								</Chip>
							))}
						</View>
					)}

					<Divider style={[styles.divider, { backgroundColor: colors.outlineVariant }]} />

					<Text
						variant={'labelLarge'}
						style={[styles.sectionTitle, { color: colors.onSurface }]}
					>
						Pin or Hide Home Shelves
					</Text>
					<View style={styles.shelfList}>
						{sections.map((section) => {
							const isPinned = pinnedSectionIds.includes(section.id);
							const isHidden = hiddenSectionIds.includes(section.id);
							return (
								<View
									key={section.id}
									style={[
										styles.shelfRow,
										{ backgroundColor: colors.surfaceContainer },
									]}
								>
									<Text
										numberOfLines={1}
										style={[styles.shelfTitle, { color: colors.onSurface }]}
									>
										{section.title}
									</Text>
									<View style={styles.shelfActions}>
										<Pressable
											onPress={() => {
												togglePinnedSection(section.id);
												setDirty(true);
											}}
											style={styles.iconAction}
											accessibilityLabel={`Pin ${section.title}`}
										>
											<Icon
												as={PinIcon}
												size={17}
												color={
													isPinned
														? colors.primary
														: colors.onSurfaceVariant
												}
											/>
										</Pressable>
										<Pressable
											onPress={() => {
												toggleHiddenSection(section.id);
												setDirty(true);
											}}
											style={styles.iconAction}
											accessibilityLabel={`Hide ${section.title}`}
										>
											<Icon
												as={isHidden ? EyeOffIcon : EyeIcon}
												size={17}
												color={
													isHidden
														? colors.error
														: colors.onSurfaceVariant
												}
											/>
										</Pressable>
									</View>
								</View>
							);
						})}
					</View>

					{(excludedTrackIds.length > 0 || excludedArtistNames.length > 0) && (
						<>
							<Divider
								style={[styles.divider, { backgroundColor: colors.outlineVariant }]}
							/>
							<Text
								variant={'labelLarge'}
								style={[styles.sectionTitle, { color: colors.onSurface }]}
							>
								Excluded From Taste Profile ({excludedTrackIds.length} tracks)
							</Text>
							<View style={styles.chipWrap}>
								{excludedArtistNames.map((artist) => (
									<Chip
										key={artist}
										onClose={() => {
											unexcludeArtist(artist);
											setDirty(true);
										}}
										icon={() => (
											<Icon as={XIcon} size={14} color={colors.error} />
										)}
										style={{ backgroundColor: colors.surfaceContainer }}
										textStyle={{ color: colors.onSurface }}
									>
										{artist}
									</Chip>
								))}
							</View>
						</>
					)}

					<View style={styles.bottomSpacer} />
				</BottomSheetScrollView>
			</BottomSheet>
		</Portal>
	);
}

const styles = StyleSheet.create({
	background: {
		borderTopLeftRadius: M3Shapes.extraLarge,
		borderTopRightRadius: M3Shapes.extraLarge,
	},
	handleIndicator: {
		width: 36,
		height: 4,
	},
	content: {
		paddingHorizontal: 20,
		paddingTop: 8,
		paddingBottom: 24,
		gap: 10,
	},
	headerRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginBottom: 4,
	},
	headerLeft: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		flex: 1,
	},
	resetPill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
		paddingHorizontal: 8,
		paddingVertical: 4,
	},
	sectionTitle: {
		fontWeight: '600',
		marginTop: 4,
	},
	chipWrap: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
	},
	divider: {
		marginVertical: 8,
	},
	inputRow: {
		flexDirection: 'row',
		gap: 8,
		alignItems: 'center',
	},
	input: {
		flex: 1,
		height: 40,
		borderRadius: 10,
		borderWidth: 1,
		paddingHorizontal: 12,
		fontSize: 14,
	},
	addBtn: {
		width: 40,
		height: 40,
		borderRadius: 10,
		alignItems: 'center',
		justifyContent: 'center',
	},
	shelfList: {
		gap: 6,
	},
	shelfRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 12,
		paddingVertical: 10,
		borderRadius: 10,
	},
	shelfTitle: {
		flex: 1,
		fontSize: 14,
		fontWeight: '500',
	},
	shelfActions: {
		flexDirection: 'row',
		gap: 12,
		alignItems: 'center',
	},
	iconAction: {
		padding: 4,
	},
	bottomSpacer: {
		height: 28,
	},
});
