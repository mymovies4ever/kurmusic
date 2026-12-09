import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { isAllowedMediaHost } = require('../../lib/web-proxy');

describe('web-proxy allowlist', () => {
	it('allows valid JioSaavn and CDN media hostnames', () => {
		expect(isAllowedMediaHost('www.jiosaavn.com')).toBe(true);
		expect(isAllowedMediaHost('web.saavncdn.com')).toBe(true);
		expect(isAllowedMediaHost('c.saavncdn.com')).toBe(true);
		expect(isAllowedMediaHost('aac.saavncdn.com')).toBe(true);
	});

	it('rejects non-JioSaavn arbitrary hosts to prevent SSRF', () => {
		expect(isAllowedMediaHost('localhost')).toBe(false);
		expect(isAllowedMediaHost('127.0.0.1')).toBe(false);
		expect(isAllowedMediaHost('169.254.169.254')).toBe(false);
		expect(isAllowedMediaHost('evil-saavncdn.com')).toBe(false);
		expect(isAllowedMediaHost('example.com')).toBe(false);
	});
});
