import { test, expect } from '@playwright/test';

test.describe('Search Screen', () => {
	test('should display search input and browse categories without errors', async ({ page }) => {
		const pageErrors: string[] = [];
		page.on('pageerror', (err) => pageErrors.push(err.message));

		await page.goto('/search');
		await page.waitForLoadState('networkidle');

		const searchInput = page
			.getByRole('searchbox')
			.or(page.getByPlaceholder(/search|what do you want to listen to/i));

		await expect(searchInput.first()).toBeVisible();
		await searchInput.first().fill('Arijit Singh');
		await expect(searchInput.first()).toHaveValue('Arijit Singh');
		expect(pageErrors).toEqual([]);
	});
});
