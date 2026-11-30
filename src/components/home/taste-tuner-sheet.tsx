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
	ChevronDownIcon,
	ChevronsUpIcon,
	ChevronUpIcon,
	EyeIcon,
	EyeOffIcon,
	PlusIcon,
	RotateCcwIcon,
	SparklesIcon,
	XIcon,
} from 'lucide-react-native';
import { Icon } from '@/src/components/ui/icon';
import { useAppTheme, M3Shapes } from '@/lib/theme';
import {
	inferFavoriteArtistSeeds,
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

const SEED_MODE_OPTIONS: readonly {
	readonly value: SuggestionSeedMode;
	readonly label: string;
	readonly desc: string;
}[] = [
	{ value: 'balanced', label: 'Balanced', desc: 'Blend recents & favorites' },
	{ value: 'recent', label: 'Recents', desc: 'Follow what you just played' },
	{ value: 'favorites', label: 'Favorites', desc: 'Prioritize liked songs' },
	{ value: 'discovery', label: 'Discovery', desc: 'Explore deeper cuts' },
];

const DENSITY_OPTIONS: readonly SuggestionDensity[] = [12, 20, 30, 45];

export function TasteTunerSheet({ isOpen, onClose }: TasteTunerSheetProps) {
	const { colors } = useAppTheme();
	const sheetRef = useRef<BottomSheetMethods>(null);
	const snapPoints = useMemo(() => ['78%'], []);
	const [artistInput, setArtistInput] = useState('');
	const [dirty, setDirty] = useState(false);

	const {
		seedMode,
		suggestionDensity,
		favoriteArtistSeeds,
		mutedAutoArtistSeeds,
		excludedTrackIds,
		excludedArtistNames,
		hiddenSectionIds,
		sectionOrder,
		setSeedMode,
		setSuggestionDensity,
		addArtistSeed,
		removeArtistSeed,
		toggleMuteAutoArtist,
		unexcludeArtist,
		toggleHiddenSection,
		moveSectionOrder,
		resetTasteProfile,
	} = useTasteProfileStore();

	const sections = useHomeFeedSections();

	const autoSuggestedArtists = useMemo(() => {
		if (!isOpen) return [];
		return inferFavoriteArtistSeeds(6);
		// Recompute cleanly whenever manual/muted/excluded lists change while open
	}, [isOpen, favoriteArtistSeeds, mutedAutoArtistSeeds, excludedArtistNames]);

	const orderedSections = useMemo(() => {
		if (sectionOrder.length === 0) return sections;
		const orderIndex = new Map(sectionOrder.map((id, idx) => [id, idx] as const));
		return [...sections].sort((a, b) => {
			const idxA = orderIndex.get(a.id);
			const idxB = orderIndex.get(b.id);
			if (idxA !== undefined && idxB !== undefined) return idxA - idxB;
			if (idxA !== undefined) return -1;
			if (idxB !== undefined) return 1;
			return 0;
		});
	}, [sections, sectionOrder]);

	const orderedSectionIds = useMemo(
		() => orderedSections.map((section) => section.id),
		[orderedSections]
	);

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
						Tracks Per Shelf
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
						Seed With Favorite Artists (Manual & Auto)
					</Text>
					<View style={styles.inputRow}>
						<TextInput
							value={artistInput}
							onChangeText={setArtistInput}
							onSubmitEditing={handleAddArtist}
							placeholder={'Add artist name (e.g., Anirudh, Sithara)'}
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
									style={{ backgroundColor: colors.primaryContainer }}
									textStyle={{ color: colors.onPrimaryContainer }}
								>
									{artist}
								</Chip>
							))}
						</View>
					)}

					{autoSuggestedArtists.length > 0 && (
						<View style={styles.autoArtistBlock}>
							<Text variant={'bodySmall'} style={{ color: colors.onSurfaceVariant }}>
								Auto-discovered from your plays (tap to pin, X to mute):
							</Text>
							<View style={styles.chipWrap}>
								{autoSuggestedArtists.map((artist) => (
									<Chip
										key={`auto-${artist}`}
										onPress={() => {
											addArtistSeed(artist);
											setDirty(true);
										}}
										onClose={() => {
											toggleMuteAutoArtist(artist);
											setDirty(true);
										}}
										style={{ backgroundColor: colors.surfaceContainer }}
										textStyle={{ color: colors.onSurface }}
									>
										{`Auto: ${artist}`}
									</Chip>
								))}
							</View>
						</View>
					)}

					<Divider style={[styles.divider, { backgroundColor: colors.outlineVariant }]} />

					<Text
						variant={'labelLarge'}
						style={[styles.sectionTitle, { color: colors.onSurface }]}
					>
						Shelf Order & Visibility
					</Text>
					<View style={styles.shelfList}>
						{orderedSections.map((section, idx) => {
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
										style={[
											styles.shelfTitle,
											{
												color: isHidden
													? colors.onSurfaceVariant
													: colors.onSurface,
											},
										]}
									>
										{section.title}
									</Text>
									<View style={styles.shelfActions}>
										<Pressable
											onPress={() => {
												moveSectionOrder(
													section.id,
													'top',
													orderedSectionIds
												);
												setDirty(true);
											}}
											disabled={idx === 0}
											style={[
												styles.iconAction,
												idx === 0 && styles.disabledIcon,
											]}
											accessibilityLabel={`Move ${section.title} to top`}
										>
											<Icon
												as={ChevronsUpIcon}
												size={17}
												color={colors.onSurfaceVariant}
											/>
										</Pressable>
										<Pressable
											onPress={() => {
												moveSectionOrder(
													section.id,
													'up',
													orderedSectionIds
												);
												setDirty(true);
											}}
											disabled={idx === 0}
											style={[
												styles.iconAction,
												idx === 0 && styles.disabledIcon,
											]}
											accessibilityLabel={`Move ${section.title} up`}
										>
											<Icon
												as={ChevronUpIcon}
												size={17}
												color={colors.onSurfaceVariant}
											/>
										</Pressable>
										<Pressable
											onPress={() => {
												moveSectionOrder(
													section.id,
													'down',
													orderedSectionIds
												);
												setDirty(true);
											}}
											disabled={idx === orderedSections.length - 1}
											style={[
												styles.iconAction,
												idx === orderedSections.length - 1 &&
													styles.disabledIcon,
											]}
											accessibilityLabel={`Move ${section.title} down`}
										>
											<Icon
												as={ChevronDownIcon}
												size={17}
												color={colors.onSurfaceVariant}
											/>
										</Pressable>
										<Pressable
											onPress={() => {
												toggleHiddenSection(section.id);
												setDirty(true);
											}}
											style={styles.iconAction}
											accessibilityLabel={`Toggle ${section.title} visibility`}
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
	autoArtistBlock: {
		gap: 6,
		marginTop: 2,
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
		gap: 8,
		alignItems: 'center',
	},
	iconAction: {
		padding: 4,
	},
	disabledIcon: {
		opacity: 0.3,
	},
	bottomSpacer: {
		height: 28,
	},
});
