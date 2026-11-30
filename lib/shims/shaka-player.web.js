class ShakaPlayerStub {
	static isBrowserSupported() {
		return true;
	}

	attach() {}

	detach() {
		return Promise.resolve();
	}

	load() {
		return Promise.resolve();
	}

	unload() {
		return Promise.resolve();
	}

	destroy() {
		return Promise.resolve();
	}

	addEventListener() {}

	removeEventListener() {}
}

const shakaShim = {
	polyfill: {
		installAll: () => {},
	},
	Player: ShakaPlayerStub,
};

module.exports = {
	__esModule: true,
	default: shakaShim,
};
