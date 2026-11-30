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

		// 2c. Ensure KurMusicArtworkProvider is registered for Android Auto local file:// artwork
		if (!mainApplication.provider) {
			mainApplication.provider = [];
		}
		const artworkAuthority = `${config.android?.package || 'com.kurmusic.app'}.artwork`;
		const hasArtworkProvider = mainApplication.provider.some(
			(p) => p.$?.['android:name'] === '.KurMusicArtworkProvider'
		);
		if (!hasArtworkProvider) {
			mainApplication.provider.push({
				$: {
					'android:name': '.KurMusicArtworkProvider',
					'android:authorities': artworkAuthority,
					'android:exported': 'true',
					'android:grantUriPermissions': 'true',
				},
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

			// 5b. Write read-only KurMusicArtworkProvider.kt for Android Auto content:// artwork
			const androidPackage = config.android?.package || 'com.kurmusic.app';
			const packagePath = androidPackage.split('.').join(path.sep);
			const providerDir = path.join(
				config.modRequest.platformProjectRoot,
				'app/src/main/java',
				packagePath
			);
			if (!fs.existsSync(providerDir)) {
				fs.mkdirSync(providerDir, { recursive: true });
			}
			const artworkProviderContent = `package ${androidPackage}

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import java.io.File
import java.io.FileNotFoundException

/**
 * Exposes locally cached or downloaded track artwork files to Android Auto via
 * read-only content:// URIs (${androidPackage}.artwork).
 */
class KurMusicArtworkProvider : ContentProvider() {
    override fun onCreate(): Boolean = true

    override fun getType(uri: Uri): String? {
        val file = resolveSafeFile(uri) ?: return null
        return when (file.extension.lowercase()) {
            "png" -> "image/png"
            "webp" -> "image/webp"
            "gif" -> "image/gif"
            "bmp" -> "image/bmp"
            else -> "image/jpeg"
        }
    }

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        if (mode != "r") {
            throw FileNotFoundException("KurMusicArtworkProvider is read-only")
        }
        val file = resolveSafeFile(uri)
            ?: throw FileNotFoundException("Artwork file not found for URI: $uri")
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    }

    private fun resolveSafeFile(uri: Uri): File? {
        val ctx = context ?: return null
        val expectedAuthority = "\${ctx.packageName}.artwork"
        if (uri.authority != expectedAuthority || uri.path != "/file") {
            return null
        }

        val rawPath = uri.getQueryParameter("path")?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        val decodedPath = if (rawPath.startsWith("file://")) {
            Uri.parse(rawPath).path ?: return null
        } else {
            rawPath
        }

        val target = try {
            File(decodedPath).canonicalFile
        } catch (_: Exception) {
            return null
        }

        if (!target.exists() || !target.isFile) {
            return null
        }

        val targetPath = target.path
        val allowedRoots = listOfNotNull(
            ctx.filesDir,
            ctx.cacheDir,
            ctx.getExternalFilesDir(null),
            ctx.externalCacheDir
        ).mapNotNull { dir ->
            try {
                dir.canonicalPath
            } catch (_: Exception) {
                null
            }
        }

        val insideAllowedRoot = allowedRoots.any { root ->
            targetPath == root || targetPath.startsWith(root + File.separator)
        }
        if (!insideAllowedRoot) {
            return null
        }

        val ext = target.extension.lowercase()
        val isImageExt = ext in IMAGE_EXTENSIONS
        val isArtworkDir = targetPath.contains("artwork") ||
            targetPath.contains("image_cache") ||
            targetPath.contains("downloads") ||
            targetPath.contains("covers")
        if (!isImageExt && !isArtworkDir) {
            return null
        }

        return target
    }

    override fun query(
        uri: Uri,
        projection: Array<out String>?,
        selection: String?,
        selectionArgs: Array<out String>?,
        sortOrder: String?
    ): Cursor? = null

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null

    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0

    override fun update(
        uri: Uri,
        values: ContentValues?,
        selection: String?,
        selectionArgs: Array<out String>?
    ): Int = 0

    companion object {
        private val IMAGE_EXTENSIONS = setOf("jpg", "jpeg", "png", "webp", "gif", "bmp")
    }
}
`;
			fs.writeFileSync(
				path.join(providerDir, 'KurMusicArtworkProvider.kt'),
				artworkProviderContent,
				'utf8'
			);

			// 6. Add ProGuard/R8 keep rules for TrackPlayer & MediaSession reflection in release builds
			const proguardPath = path.join(
				config.modRequest.platformProjectRoot,
				'app/proguard-rules.pro'
			);
			const keepMarker = '# KurMusic Android Auto Keep Rules';
			const providerKeepLine = `-keep class ${androidPackage}.KurMusicArtworkProvider { *; }`;
			const keepRules = `
${keepMarker}
-keep class com.doublesymmetry.trackplayer.** { *; }
-keep class com.doublesymmetry.kotlinaudio.** { *; }
-keep class android.support.v4.media.** { *; }
-keep class androidx.media.** { *; }
${providerKeepLine}
`;
			if (fs.existsSync(proguardPath)) {
				const existingRules = fs.readFileSync(proguardPath, 'utf8');
				if (!existingRules.includes(keepMarker)) {
					fs.appendFileSync(proguardPath, keepRules, 'utf8');
				} else if (!existingRules.includes(providerKeepLine)) {
					fs.appendFileSync(proguardPath, `\n${providerKeepLine}\n`, 'utf8');
				}
			}

			return config;
		},
	]);

	return config;
};

module.exports = withAndroidAuto;
