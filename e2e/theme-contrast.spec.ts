import { test, expect } from '@playwright/test';

test.describe('Theme Contrast & Light/Dark Rendering', () => {
	for (const colorScheme of ['light', 'dark'] as const) {
		test(`renders key routes cleanly in ${colorScheme} mode`, async ({ page }) => {
			await page.emulateMedia({ colorScheme });
			const pageErrors: string[] = [];
			page.on('pageerror', (err) => pageErrors.push(err.message));

			for (const route of ['/', '/search', '/library', '/settings']) {
				await page.goto(route);
				await page.waitForLoadState('networkidle');

				const textLen = await page.evaluate(() => document.body.innerText.trim().length);
				expect(textLen).toBeGreaterThan(0);

				if (route === '/search') {
					// Verify "Explore by Language" header is visible and not blending into light background
					const heading = page.getByText('Explore by Language');
					if (await heading.isVisible()) {
						const color = await heading.evaluate((el) => getComputedStyle(el).color);
						if (colorScheme === 'light') {
							expect(color).not.toBe('rgb(255, 255, 255)');
						}
					}
				}
			}

			expect(pageErrors).toEqual([]);
		});
	}
});
