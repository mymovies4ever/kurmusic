import type { PluginModule } from '@plugins/core/interfaces/plugin-module';
import type { PlaybackProvider } from '@plugins/core/interfaces/playback-provider';
import { PLUGIN_MANIFEST } from './config';
import { WebAudioPlaybackProvider } from '../web-audio/web-audio-provider';

export const RNTPPluginModule: PluginModule<PlaybackProvider> = {
	manifest: PLUGIN_MANIFEST,

	async create() {
		return new WebAudioPlaybackProvider();
	},

	async validate() {},
};

export default RNTPPluginModule;
