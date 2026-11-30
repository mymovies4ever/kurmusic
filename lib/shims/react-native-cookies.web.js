const CookieManager = {
	get: async () => ({}),
	set: async () => true,
	setFromResponse: async () => true,
	clearAll: async () => true,
	clearByName: async () => true,
	flush: async () => undefined,
};

module.exports = {
	__esModule: true,
	default: CookieManager,
};
