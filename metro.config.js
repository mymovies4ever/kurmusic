const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const { handleSaavnProxy, handleStreamProxy } = require('./lib/web-proxy');

const config = getDefaultConfig(__dirname);

config.transformer = {
	...config.transformer,
	babelTransformerPath: require.resolve('react-native-svg-transformer'),
};

config.resolver = {
	...config.resolver,
	assetExts: [...config.resolver.assetExts.filter((ext) => ext !== 'svg'), 'wasm'],
	sourceExts: [...config.resolver.sourceExts, 'svg'],
	resolveRequest: (context, moduleName, platform) => {
		if (platform === 'web' && moduleName === 'shaka-player/dist/shaka-player.ui') {
			return {
				filePath: path.resolve(__dirname, 'lib/shims/shaka-player.web.js'),
				type: 'sourceFile',
			};
		}
		if (platform === 'web' && moduleName === '@lottiefiles/dotlottie-react') {
			return {
				filePath: path.resolve(__dirname, 'lib/shims/dotlottie-react.web.js'),
				type: 'sourceFile',
			};
		}
		if (platform === 'web' && moduleName === '@react-native-cookies/cookies') {
			return {
				filePath: path.resolve(__dirname, 'lib/shims/react-native-cookies.web.js'),
				type: 'sourceFile',
			};
		}
		if (platform === 'web' && moduleName === 'apk-installer') {
			return {
				filePath: path.resolve(__dirname, 'modules/apk-installer/src/index.ts'),
				type: 'sourceFile',
			};
		}
		if (platform === 'web' && (moduleName === 'zustand' || moduleName.startsWith('zustand/'))) {
			const subpath =
				moduleName === 'zustand' ? 'index.js' : `${moduleName.slice('zustand/'.length)}.js`;
			const cjsPath = path.resolve(__dirname, 'node_modules/zustand', subpath);
			return {
				filePath: cjsPath,
				type: 'sourceFile',
			};
		}
		return context.resolveRequest(context, moduleName, platform);
	},
};

config.server = {
	...config.server,
	enhanceMiddleware: (middleware) => {
		return (req, res, next) => {
			if (req.url && req.url.startsWith('/api/saavn')) {
				return handleSaavnProxy(req, res);
			}
			if (req.url && req.url.startsWith('/api/stream')) {
				return handleStreamProxy(req, res);
			}
			res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
			res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
			return middleware(req, res, next);
		};
	},
};

module.exports = config;
