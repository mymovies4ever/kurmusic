import { useCallback, useMemo, useRef } from 'react';
import {
	StyleSheet,
	View,
	Pressable,
	RefreshControl,
	type LayoutChangeEvent,
	type NativeSyntheticEvent,
	type NativeScrollEvent,
} from 'react-native';
import { Text } from 'react-native-paper';
import { AlertCircleIcon, MusicIcon, SlidersHorizontalIcon } from 'lucide-react-native';
import { PageLayout } from '@/src/components/ui/page-layout';
import { PlayerAwareScrollView } from '@/src/components/ui/player-aware-scroll-view';
import { EmptyState } from '@/src/components/ui/empty-state';
import { Icon } from '@/src/components/ui/icon';
import {
	FeedCarousel,
	FeedFilterChips,
	FeedSectionSkeleton,
	FeedVerticalSection,
	HomeFeedSkeleton,
	QuickAccessGrid,
	TasteTunerSheet,
} from '@/src/components/home';
import { useHomeFeed } from '@/src/hooks/use-home-feed';
import { useHomeFeedStore } from '@/src/application/state/home-feed-store';
import {
	favoritePickToFeedItem,
	useFavoritePicks,
	useHiddenSectionIds,
	useIsTunerOpen,
	useTasteProfileStore,
} from '@/src/application/state/taste-profile-store';
import { useAppTheme } from '@/lib/theme';
import type { FeedItem, FeedSection } from '@/src/domain/entities/feed-section';

const useHasCompletedInitialLoad = () => useHomeFeedStore((state) => state.lastFetchedAt !== null);

const PREFETCH_VIEWPORTS = 3;
const MIN_VISIBLE_SECTIONS = 4;

export default function HomeScreen() {
	const { colors } = useAppTheme();
	const isTunerOpen = useIsTunerOpen();
	const openTuner = useTasteProfileStore((s) => s.openTuner);
	const closeTuner = useTasteProfileStore((s) => s.closeTuner);
	const favoritePicks = useFavoritePicks();
	const hiddenSectionIds = useHiddenSectionIds();
	const hasCompletedInitialLoad = useHasCompletedInitialLoad();
	const {
		localSections,
		remoteSections,
		filterChips,
		activeFilterIndex,
		isLoading,
		isRefreshing,
		error,
		handleApplyFilter,
		handleClearFilter,
		handleLoadMore,
		handleRefresh,
	} = useHomeFeed();

	const viewportHeight = useRef(0);
	const scrollOffset = useRef(0);

	const checkPrefetch = useCallback(
		(contentHeight: number) => {
			if (viewportHeight.current <= 0) return;
			const distanceFromEnd = contentHeight - viewportHeight.current - scrollOffset.current;
			if (distanceFromEnd < viewportHeight.current * PREFETCH_VIEWPORTS) {
				handleLoadMore();
			}
		},
		[handleLoadMore]
	);

	const favoritePicksSection = useMemo<FeedSection | null>(() => {
		if (favoritePicks.length === 0) return null;
		const items = favoritePicks
			.map(favoritePickToFeedItem)
			.filter((item): item is FeedItem => item !== null);
		if (items.length === 0) return null;
		return {
			id: 'user-favorite-picks',
			title: 'Your Favorite Picks',
			subtitle: 'Saved stations, playlists & curated favorites',
			items,
			source: 'local',
		};
	}, [favoritePicks]);

	const visibleLocalSections = useMemo(
		() => localSections.filter((s) => s.items.length > 0),
		[localSections]
	);
	const visibleRemoteSections = useMemo(
		() => remoteSections.filter((s) => s.items.length > 0 && !hiddenSectionIds.includes(s.id)),
		[remoteSections, hiddenSectionIds]
	);

	const isFilterActive = activeFilterIndex !== null;

	const { skeletonCount, hasData, showSkeleton, showError, showEmpty } = useMemo(() => {
		const totalVisible =
			visibleLocalSections.length +
			visibleRemoteSections.length +
			(favoritePicksSection ? 1 : 0);
		const _skeletonCount =
			!hasCompletedInitialLoad && isLoading
				? Math.max(0, MIN_VISIBLE_SECTIONS - totalVisible)
				: 0;
		const _hasData =
			localSections.length > 0 || remoteSections.length > 0 || favoritePicksSection !== null;
		return {
			skeletonCount: _skeletonCount,
			hasData: _hasData,
			showSkeleton: isLoading && !_hasData,
			showError: !isLoading && !_hasData && error !== null,
			showEmpty: !isLoading && !_hasData && error === null,
		};
	}, [
		hasCompletedInitialLoad,
		isLoading,
		localSections.length,
		remoteSections.length,
		visibleLocalSections.length,
		visibleRemoteSections.length,
		favoritePicksSection,
		error,
	]);

	const handleLayout = useCallback((e: LayoutChangeEvent) => {
		viewportHeight.current = e.nativeEvent.layout.height;
	}, []);

	const handleScroll = useCallback(
		({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
			scrollOffset.current = nativeEvent.contentOffset.y;
			checkPrefetch(nativeEvent.contentSize.height);
		},
		[checkPrefetch]
	);

	const handleContentSizeChange = useCallback(
		(_w: number, h: number) => {
			checkPrefetch(h);
		},
		[checkPrefetch]
	);

	const renderSection = useCallback(
		(section: FeedSection) =>
			isFilterActive ? (
				<FeedVerticalSection key={section.id} section={section} />
			) : (
				<FeedCarousel key={section.id} section={section} />
			),
		[isFilterActive]
	);

	return (
		<PageLayout edges={[]}>
			<PlayerAwareScrollView
				showsVerticalScrollIndicator={false}
				onLayout={handleLayout}
				onScroll={handleScroll}
				onContentSizeChange={handleContentSizeChange}
				scrollEventThrottle={200}
				refreshControl={
					<RefreshControl
						refreshing={isRefreshing}
						onRefresh={handleRefresh}
						tintColor={colors.primary}
						colors={[colors.primary]}
					/>
				}
			>
				{showSkeleton && <HomeFeedSkeleton />}

				{showError && (
					<EmptyState
						icon={AlertCircleIcon}
						title={'Something went wrong'}
						description={error ?? 'Failed to load home feed'}
					/>
				)}

				{showEmpty && (
					<EmptyState
						icon={MusicIcon}
						title={isFilterActive ? 'No mixes loaded' : 'Pick your languages'}
						description={
							isFilterActive
								? 'Pull down to refresh or tap below to return to your Home feed.'
								: 'Select one or more languages in Settings to unlock curated JioSaavn shelves.'
						}
					/>
				)}

				{hasData && (
					<View style={styles.content}>
						<View style={styles.filterBarRow}>
							<Pressable
								onPress={openTuner}
								style={[
									styles.tuneButton,
									{
										backgroundColor: colors.surfaceContainerHigh,
										borderColor: colors.outlineVariant,
									},
								]}
								accessibilityLabel={'Tune feed and suggestions'}
								accessibilityRole={'button'}
							>
								<Icon as={SlidersHorizontalIcon} size={15} color={colors.primary} />
								<Text
									variant={'labelMedium'}
									style={{ color: colors.onSurface, fontWeight: '600' }}
								>
									Tune
								</Text>
							</Pressable>
							<View style={styles.chipsFlex}>
								<FeedFilterChips
									chips={filterChips}
									activeIndex={activeFilterIndex}
									onSelect={handleApplyFilter}
									onDeselect={handleClearFilter}
								/>
							</View>
						</View>
						{!isFilterActive && <QuickAccessGrid />}
						{!isFilterActive && favoritePicksSection && (
							<FeedCarousel section={favoritePicksSection} />
						)}
						{!isFilterActive &&
							visibleLocalSections.map((section) => (
								<FeedCarousel key={section.id} section={section} />
							))}
						{isLoading ? (
							Array.from({ length: MIN_VISIBLE_SECTIONS }, (_, i) => (
								<FeedSectionSkeleton key={`filter-skeleton-${i}`} />
							))
						) : visibleRemoteSections.length > 0 ? (
							visibleRemoteSections.map(renderSection)
						) : isFilterActive ? (
							<View style={styles.emptyFilterBox}>
								<Text
									variant={'bodyMedium'}
									style={{ color: colors.onSurfaceVariant, textAlign: 'center' }}
								>
									No matching mixes right now.
								</Text>
								<Pressable
									onPress={handleClearFilter}
									style={[
										styles.resetFilterBtn,
										{ backgroundColor: colors.primary },
									]}
								>
									<Text
										variant={'labelMedium'}
										style={{ color: colors.onPrimary, fontWeight: '600' }}
									>
										Back to Home
									</Text>
								</Pressable>
							</View>
						) : null}
						{skeletonCount > 0 &&
							Array.from({ length: skeletonCount }, (_, i) => (
								<FeedSectionSkeleton key={`skeleton-${i}`} />
							))}
					</View>
				)}
			</PlayerAwareScrollView>
			<TasteTunerSheet isOpen={isTunerOpen} onClose={closeTuner} />
		</PageLayout>
	);
}

const styles = StyleSheet.create({
	content: {
		gap: 18,
		paddingTop: 4,
		paddingBottom: 20,
	},
	filterBarRow: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingLeft: 16,
	},
	tuneButton: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingHorizontal: 12,
		paddingVertical: 7,
		borderRadius: 20,
		borderWidth: 1,
	},
	chipsFlex: {
		flex: 1,
	},
	emptyFilterBox: {
		paddingHorizontal: 24,
		paddingVertical: 32,
		alignItems: 'center',
		gap: 12,
	},
	resetFilterBtn: {
		paddingHorizontal: 18,
		paddingVertical: 9,
		borderRadius: 20,
	},
});
