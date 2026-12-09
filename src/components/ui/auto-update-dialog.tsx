/**
 * AutoUpdateDialog Component
 *
 * Automatic startup update popup displaying release changelog notes,
 * download progress bar, and options for Update Now, Later, and Skip Version.
 */

import { StyleSheet, View, ScrollView, ActivityIndicator, Platform } from 'react-native';
import { Image } from 'expo-image';
import { Dialog, Portal, Text, Button, Divider, ProgressBar } from 'react-native-paper';
import { useState, useEffect, useCallback } from 'react';
import Constants from 'expo-constants';
import { useAppTheme, M3Shapes } from '@/lib/theme';
import { Icon } from '@/src/components/ui/icon';
import { DownloadIcon, CheckCircle2Icon, AlertCircleIcon, SparklesIcon } from 'lucide-react-native';
import { useAppState } from '@/src/hooks/use-app-state';
import { useSettingsStore } from '@/src/application/state/settings-store';
import {
	checkForUpdates,
	downloadUpdateApk,
	triggerUpdateInstall,
	type UpdateInfo,
} from '@/src/application/services/update-service';

export function AutoUpdateDialog() {
	const { colors } = useAppTheme();
	const currentVersion = Constants.expoConfig?.version ?? '1.1.0';

	const [visible, setVisible] = useState(false);
	const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
	const [updateState, setUpdateState] = useState<'idle' | 'downloading' | 'ready' | 'error'>(
		'idle'
	);
	const [downloadProgress, setDownloadProgress] = useState(0);
	const [localApkUri, setLocalApkUri] = useState('');
	const [errorMessage, setErrorMessage] = useState('');

	const performUpdateCheck = useCallback(async () => {
		try {
			const info = await checkForUpdates();
			const skipped = useSettingsStore.getState().skippedUpdateVersion;

			if (info.hasUpdate && info.latestVersion !== skipped) {
				setUpdateInfo(info);
				setVisible(true);
			}
		} catch {
			// Silent background error
		}
	}, []);

	useEffect(() => {
		let isMounted = true;

		// Perform background update check 1.5 seconds after app startup (Android only)
		if (Platform.OS !== 'android') {
			return () => {
				isMounted = false;
			};
		}

		const timer = setTimeout(() => {
			if (isMounted) {
				performUpdateCheck();
			}
		}, 1500);

		return () => {
			isMounted = false;
			clearTimeout(timer);
		};
	}, [performUpdateCheck]);

	// Auto-check for updates whenever user brings app to foreground
	useAppState({
		onForeground: () => {
			performUpdateCheck();
		},
		deferForegroundCallbacks: true,
	});

	const handleUpdateNow = useCallback(async () => {
		if (!updateInfo?.downloadUrl) return;
		setUpdateState('downloading');
		setDownloadProgress(0);
		setErrorMessage('');

		let localUri = '';
		try {
			localUri = await downloadUpdateApk(updateInfo.downloadUrl, (progress) => {
				setDownloadProgress(progress);
			});
			setLocalApkUri(localUri);
			setUpdateState('ready');
		} catch (err) {
			setErrorMessage(err instanceof Error ? err.message : 'Download failed.');
			setUpdateState('error');
			return;
		}

		try {
			await triggerUpdateInstall(localUri, updateInfo.downloadUrl);
		} catch (err) {
			setErrorMessage(err instanceof Error ? err.message : 'Installation failed.');
			setUpdateState('error');
		}
	}, [updateInfo]);

	const handleInstallAgain = useCallback(async () => {
		if (!localApkUri && !updateInfo?.downloadUrl) return;
		try {
			await triggerUpdateInstall(localApkUri, updateInfo?.downloadUrl);
		} catch (err) {
			setErrorMessage(err instanceof Error ? err.message : 'Installation failed.');
			setUpdateState('error');
		}
	}, [localApkUri, updateInfo]);

	const handleSkipVersion = useCallback(() => {
		if (updateInfo?.latestVersion) {
			useSettingsStore.getState().setSkippedUpdateVersion(updateInfo.latestVersion);
		}
		setVisible(false);
	}, [updateInfo]);

	const handleDismiss = useCallback(() => {
		setVisible(false);
	}, []);

	if (!visible || !updateInfo) {
		return null;
	}

	return (
		<Portal>
			<Dialog
				visible={visible}
				onDismiss={updateState === 'downloading' ? undefined : handleDismiss}
				style={[styles.dialog, { backgroundColor: colors.surfaceContainerHigh }]}
			>
				<Dialog.Title style={{ color: colors.onSurface, paddingBottom: 0 }}>
					<View style={styles.titleRow}>
						<Icon as={SparklesIcon} size={22} color={colors.primary} />
						<Text
							variant={'titleLarge'}
							style={{ color: colors.onSurface, fontWeight: '700' }}
						>
							Update Available
						</Text>
					</View>
				</Dialog.Title>

				<Dialog.Content style={styles.dialogContent}>
					{/* Brand & Version Header */}
					<View style={styles.headerSection}>
						<View style={styles.logoContainer}>
							<Image
								source={require('@/assets/images/kur-logo.png')}
								style={styles.logo}
								contentFit={'contain'}
							/>
						</View>
						<View style={styles.headerText}>
							<Text
								variant={'titleMedium'}
								style={{ color: colors.onSurface, fontWeight: '700' }}
							>
								Kur Music v{updateInfo.latestVersion}
							</Text>
							<Text variant={'bodyMedium'} style={{ color: colors.onSurfaceVariant }}>
								Current Version: v{currentVersion}
							</Text>
						</View>
					</View>

					<Divider style={[styles.divider, { backgroundColor: colors.outlineVariant }]} />

					{/* Release Notes / Changelog */}
					<Text
						variant={'labelLarge'}
						style={[styles.changelogTitle, { color: colors.primary }]}
					>
						What&apos;s New in v{updateInfo.latestVersion}:
					</Text>

					<View
						style={[
							styles.changelogBox,
							{
								backgroundColor: colors.surfaceContainer,
								borderColor: colors.outlineVariant,
							},
						]}
					>
						<ScrollView
							style={styles.changelogScroll}
							showsVerticalScrollIndicator={true}
						>
							{renderChangelogContent(
								updateInfo.changelog || 'Performance improvements and bug fixes.',
								colors
							)}
						</ScrollView>
					</View>

					{/* Download Progress Status */}
					{updateState === 'downloading' && (
						<View style={styles.progressContainer}>
							<Text
								variant={'bodyMedium'}
								style={{ color: colors.onSurface, marginBottom: 6 }}
							>
								Downloading update: {Math.round(downloadProgress * 100)}%
							</Text>
							<ProgressBar
								progress={downloadProgress}
								color={colors.primary}
								style={styles.progressBar}
							/>
						</View>
					)}

					{updateState === 'ready' && (
						<View style={styles.statusBox}>
							<Icon as={CheckCircle2Icon} size={20} color={colors.primary} />
							<Text
								variant={'bodyMedium'}
								style={{ color: colors.onSurface, fontWeight: '600' }}
							>
								Update Downloaded! Launching Installer...
							</Text>
						</View>
					)}

					{updateState === 'error' && (
						<View style={styles.errorBox}>
							<Icon as={AlertCircleIcon} size={20} color={colors.error} />
							<Text variant={'bodySmall'} style={{ color: colors.error, flex: 1 }}>
								{errorMessage ||
									'Download failed. Please check internet connection and try again.'}
							</Text>
						</View>
					)}
				</Dialog.Content>

				<Dialog.Actions style={styles.actions}>
					{updateState === 'downloading' ? (
						<View style={styles.downloadingRow}>
							<ActivityIndicator size={'small'} color={colors.primary} />
							<Text variant={'bodyMedium'} style={{ color: colors.onSurfaceVariant }}>
								Installing update...
							</Text>
						</View>
					) : updateState === 'ready' ? (
						<Button
							mode={'contained'}
							onPress={handleInstallAgain}
							textColor={colors.onPrimary}
						>
							Install Update
						</Button>
					) : (
						<View style={styles.actionButtonsContainer}>
							<Button
								mode={'text'}
								onPress={handleSkipVersion}
								textColor={colors.outline}
								compact={true}
							>
								Skip Version
							</Button>

							<View style={styles.rightButtons}>
								<Button
									mode={'text'}
									onPress={handleDismiss}
									textColor={colors.onSurfaceVariant}
									compact={true}
								>
									Later
								</Button>

								<Button
									mode={'contained'}
									icon={() => (
										<Icon
											as={DownloadIcon}
											size={16}
											color={colors.onPrimary}
										/>
									)}
									onPress={handleUpdateNow}
									textColor={colors.onPrimary}
								>
									Update Now
								</Button>
							</View>
						</View>
					)}
				</Dialog.Actions>
			</Dialog>
		</Portal>
	);
}

function renderChangelogContent(
	changelog: string,
	colors: ReturnType<typeof useAppTheme>['colors']
) {
	if (!changelog || !changelog.trim()) {
		return (
			<Text variant={'bodyMedium'} style={{ color: colors.onSurface }}>
				Bug fixes and performance improvements.
			</Text>
		);
	}

	const lines = changelog
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter((l) => l.length > 0 && !l.startsWith('## Downloads') && !l.startsWith('|'));

	return (
		<View style={styles.changelogList}>
			{lines.map((line, idx) => {
				const isHeader = line.startsWith('#') || line.endsWith(':');
				const cleanLine = line
					.replace(/^#+\s*/, '')
					.replace(/^[-*•]\s*/, '')
					.trim();

				if (isHeader) {
					const isFeatures = /feat|new|add/i.test(cleanLine);
					const isPerf = /perf|smooth|speed|opt/i.test(cleanLine);
					const isFix = /fix|bug|repair/i.test(cleanLine);

					const badgeColor = isFeatures
						? colors.primary
						: isPerf
							? colors.secondary
							: isFix
								? colors.tertiary
								: colors.primary;

					const badgeBg = isFeatures
						? `${colors.primary}18`
						: isPerf
							? `${colors.secondary}18`
							: isFix
								? `${colors.tertiary}18`
								: `${colors.primary}18`;

					const icon = isFeatures ? '✨' : isPerf ? '⚡' : isFix ? '🛠️' : '📋';

					return (
						<View
							key={`header-${idx}`}
							style={[styles.changelogHeaderBadge, { backgroundColor: badgeBg }]}
						>
							<Text style={[styles.changelogHeaderText, { color: badgeColor }]}>
								{icon} {cleanLine.replace(/:$/, '')}
							</Text>
						</View>
					);
				}

				return (
					<View key={`item-${idx}`} style={styles.changelogItemRow}>
						<View style={[styles.bulletDot, { backgroundColor: colors.primary }]} />
						<Text
							variant={'bodyMedium'}
							style={[styles.changelogItemText, { color: colors.onSurface }]}
						>
							{cleanLine}
						</Text>
					</View>
				);
			})}
		</View>
	);
}

const styles = StyleSheet.create({
	dialog: {
		borderRadius: M3Shapes.extraLarge,
		maxHeight: '85%',
	},
	titleRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	dialogContent: {
		paddingTop: 12,
	},
	headerSection: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 14,
		marginBottom: 12,
	},
	logoContainer: {
		width: 48,
		height: 48,
		borderRadius: 14,
		overflow: 'hidden',
		alignItems: 'center',
		justifyContent: 'center',
	},
	logo: {
		width: 48,
		height: 48,
	},
	headerText: {
		flex: 1,
	},
	divider: {
		marginBottom: 12,
	},
	changelogTitle: {
		fontWeight: '700',
		marginBottom: 6,
	},
	changelogBox: {
		borderRadius: 14,
		borderWidth: StyleSheet.hairlineWidth,
		maxHeight: 180,
		padding: 10,
	},
	changelogScroll: {
		maxHeight: 160,
	},
	changelogList: {
		gap: 5,
	},
	changelogHeaderBadge: {
		alignSelf: 'flex-start',
		paddingHorizontal: 8,
		paddingVertical: 3,
		borderRadius: 8,
		marginTop: 6,
		marginBottom: 2,
	},
	changelogHeaderText: {
		fontSize: 12,
		fontWeight: '700',
		letterSpacing: 0.2,
	},
	changelogItemRow: {
		flexDirection: 'row',
		alignItems: 'flex-start',
		gap: 8,
		paddingLeft: 4,
	},
	bulletDot: {
		width: 5,
		height: 5,
		borderRadius: 2.5,
		marginTop: 7,
	},
	changelogItemText: {
		flex: 1,
		lineHeight: 18,
		fontSize: 13,
	},
	progressContainer: {
		marginTop: 14,
	},
	progressBar: {
		height: 6,
		borderRadius: 3,
	},
	statusBox: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		marginTop: 14,
		padding: 10,
		borderRadius: 10,
		backgroundColor: 'rgba(124, 58, 237, 0.1)',
	},
	errorBox: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		marginTop: 14,
		padding: 10,
		borderRadius: 10,
		backgroundColor: 'rgba(239, 68, 68, 0.1)',
	},
	actions: {
		paddingHorizontal: 16,
		paddingBottom: 16,
		paddingTop: 8,
	},
	actionButtonsContainer: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		width: '100%',
	},
	rightButtons: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	downloadingRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		paddingVertical: 4,
	},
});
