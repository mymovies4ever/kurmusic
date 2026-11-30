const { withAndroidManifest, withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

/**
 * Expo Config Plugin to enable Android Auto support for Kur Music.
 * This adds the necessary meta-data to AndroidManifest.xml and creates the
 * automotive_app_desc.xml resource file required for Android Auto media apps.
 */
const withAndroidAuto = (config) => {
	// 1. Add meta-data to AndroidManifest.xml
	config = withAndroidManifest(config, (config) => {
		const mainApplication = config.modResults.manifest.application[0];

		if (!mainApplication['meta-data']) {
			mainApplication['meta-data'] = [];
		}

		const hasAndroidAutoMetadata = mainApplication['meta-data'].some(
			(meta) => meta.$['android:name'] === 'com.google.android.gms.car.application'
		);

		if (!hasAndroidAutoMetadata) {
			mainApplication['meta-data'].push({
				$: {
					'android:name': 'com.google.android.gms.car.application',
					'android:resource': '@xml/automotive_app_desc',
				},
			});
		}

		const hasCarSmallIcon = mainApplication['meta-data'].some(
			(meta) => meta.$['android:name'] === 'com.google.android.gms.car.notification.SmallIcon'
		);
		if (!hasCarSmallIcon) {
			mainApplication['meta-data'].push({
				$: {
					'android:name': 'com.google.android.gms.car.notification.SmallIcon',
					'android:resource': '@mipmap/ic_launcher',
				},
			});
		}

		// 1b. Add Android 11+ <queries> for Android Auto, Assistant, and Wear OS
		if (!config.modResults.manifest.queries) {
			config.modResults.manifest.queries = [{}];
		}
		const queriesBlock = config.modResults.manifest.queries[0];
		if (!queriesBlock.package) {
			queriesBlock.package = [];
		}
		const autoPackages = [
			'com.google.android.projection.gearhead',
			'com.google.android.autosimulator',
			'com.google.android.googlequicksearchbox',
			'com.google.android.carassistant',
			'com.google.android.wearable.app',
		];
		autoPackages.forEach((pkg) => {
			const exists = queriesBlock.package.some((p) => p.$['android:name'] === pkg);
			if (!exists) {
				queriesBlock.package.push({ $: { 'android:name': pkg } });
			}
		});

		// 1c. Add MEDIA_PLAY_FROM_SEARCH intent filter on MainActivity for Google Assistant voice search
		if (Array.isArray(mainApplication.activity)) {
			const mainActivity = mainApplication.activity.find(
				(a) =>
					a.$['android:name'] === '.MainActivity' ||
					a.$['android:name']?.endsWith('.MainActivity')
			);
			if (mainActivity) {
				if (!mainActivity['intent-filter']) {
					mainActivity['intent-filter'] = [];
				}
				const hasPlayFromSearch = mainActivity['intent-filter'].some((f) =>
					f.action?.some(
						(a) => a.$['android:name'] === 'android.media.action.MEDIA_PLAY_FROM_SEARCH'
					)
				);
				if (!hasPlayFromSearch) {
					mainActivity['intent-filter'].push({
						action: [
							{
								$: {
									'android:name': 'android.media.action.MEDIA_PLAY_FROM_SEARCH',
								},
							},
						],
						category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
					});
				}
			}
		}

		// 2. Ensure MusicService has the MediaBrowserService intent-filter
		if (!mainApplication['service']) {
			mainApplication['service'] = [];
		}

		let musicService = mainApplication['service'].find(
			(s) => s.$['android:name'] === 'com.doublesymmetry.trackplayer.service.MusicService'
		);

		if (!musicService) {
			musicService = {
				$: {
					'android:name': 'com.doublesymmetry.trackplayer.service.MusicService',
					'android:enabled': 'true',
					'android:exported': 'true',
					'android:foregroundServiceType': 'mediaPlayback',
				},
				'intent-filter': [],
			};
			mainApplication['service'].push(musicService);
		}

		if (!musicService['intent-filter']) {
			musicService['intent-filter'] = [];
		}

		const hasMediaBrowserAction = musicService['intent-filter'].some((filter) =>
			filter.action?.some(
				(action) => action.$['android:name'] === 'android.media.browse.MediaBrowserService'
			)
		);

		if (!hasMediaBrowserAction) {
			musicService['intent-filter'].push({
				action: [
					{
						$: { 'android:name': 'android.media.browse.MediaBrowserService' },
					},
				],
			});
		}

		// 2b. Ensure MediaButtonReceiver is registered for steering-wheel / Bluetooth media keys
		if (!mainApplication.receiver) {
			mainApplication.receiver = [];
		}
		const hasMediaButtonReceiver = mainApplication.receiver.some(
			(r) => r.$['android:name'] === 'androidx.media.session.MediaButtonReceiver'
		);
		if (!hasMediaButtonReceiver) {
			mainApplication.receiver.push({
				$: {
					'android:name': 'androidx.media.session.MediaButtonReceiver',
					'android:exported': 'true',
				},
				'intent-filter': [
					{
						action: [{ $: { 'android:name': 'android.intent.action.MEDIA_BUTTON' } }],
					},
				],
			});
		}

		// 3. Add required permissions
		if (!config.modResults.manifest['uses-permission']) {
			config.modResults.manifest['uses-permission'] = [];
		}

		const permissions = [
			'android.permission.FOREGROUND_SERVICE',
			'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
		];

		permissions.forEach((perm) => {
			const hasPerm = config.modResults.manifest['uses-permission'].some(
				(p) => p.$['android:name'] === perm
			);
			if (!hasPerm) {
				config.modResults.manifest['uses-permission'].push({
					$: { 'android:name': perm },
				});
			}
		});

		return config;
	});

	// 4. Add automotive_app_desc.xml resource file
	config = withDangerousMod(config, [
		'android',
		async (config) => {
			const resXmlDir = path.join(
				config.modRequest.platformProjectRoot,
				'app/src/main/res/xml'
			);

			if (!fs.existsSync(resXmlDir)) {
				fs.mkdirSync(resXmlDir, { recursive: true });
			}

			const automotiveAppDescContent = `<?xml version="1.0" encoding="utf-8"?>
<automotiveApp>
    <uses name="media"/>
</automotiveApp>`;

			fs.writeFileSync(
				path.join(resXmlDir, 'automotive_app_desc.xml'),
				automotiveAppDescContent
			);

			// 5. Correct JitPack repository URL in root android/build.gradle (replace www.jitpack.io with jitpack.io)
			const buildGradlePath = path.join(
				config.modRequest.platformProjectRoot,
				'build.gradle'
			);

			if (fs.existsSync(buildGradlePath)) {
				let content = fs.readFileSync(buildGradlePath, 'utf8');
				if (content.includes('https://www.jitpack.io')) {
					content = content.replace(/https:\/\/www\.jitpack\.io/g, 'https://jitpack.io');
					fs.writeFileSync(buildGradlePath, content, 'utf8');
				}
			}

			// 6. Add ProGuard/R8 keep rules for TrackPlayer & MediaSession reflection in release builds
			const proguardPath = path.join(
				config.modRequest.platformProjectRoot,
				'app/proguard-rules.pro'
			);
			const keepMarker = '# KurMusic Android Auto Keep Rules';
			const keepRules = `
${keepMarker}
-keep class com.doublesymmetry.trackplayer.** { *; }
-keep class com.doublesymmetry.kotlinaudio.** { *; }
-keep class android.support.v4.media.** { *; }
-keep class androidx.media.** { *; }
`;
			if (fs.existsSync(proguardPath)) {
				const existingRules = fs.readFileSync(proguardPath, 'utf8');
				if (!existingRules.includes(keepMarker)) {
					fs.appendFileSync(proguardPath, keepRules, 'utf8');
				}
			}

			return config;
		},
	]);

	return config;
};

module.exports = withAndroidAuto;
