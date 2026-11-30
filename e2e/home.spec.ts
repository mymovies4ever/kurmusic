import { test, expect } from '@playwright/test';

test.describe('Home & Navigation Smoke Tests', () => {
	test('should load Kur Music without uncaught runtime errors', async ({ page }) => {
		const pageErrors: string[] = [];
		page.on('pageerror', (err) => pageErrors.push(err.message));

		await page.goto('/');
		await page.waitForLoadState('networkidle');

		const bodyText = await page.locator('body').innerText();
		expect(bodyText.trim().length).toBeGreaterThan(0);
		expect(pageErrors).toEqual([]);
	});

	test('should display main navigation tabs and switch to Search', async ({ page }) => {
		await page.goto('/');
		await page.waitForLoadState('networkidle');

		const tabBar = page.getByRole('tablist');
		await expect(tabBar).toBeVisible();

		const searchTab = page.getByRole('tab', { name: /search/i });
		if (await searchTab.isVisible()) {
			await searchTab.click();
			await expect(page).toHaveURL(/search/);
		}
	});
});
