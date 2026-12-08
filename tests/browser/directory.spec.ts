import { test, expect } from '@playwright/test';
import { setup } from './fixtures';

for (const width of [320, 390, 1366]) {
  test(`populated directory and long-value editor fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await setup(page);
    await page.goto('/admin/users');
    await page.getByRole('button', { name: 'Edit Lakshminarayanan Krishnamurthy', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const save = dialog.getByRole('button', { name: 'Save changes', exact: true });
    await save.scrollIntoViewIfNeeded();
    await expect(save).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const bounds = await dialog.boundingBox();
    expect(bounds!.width).toBeLessThanOrEqual(width);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByRole('button', { name: 'Edit Protected Admin', exact: true }).click();
    await expect(page.getByRole('dialog').getByRole('combobox', { name: /^Role/ })).toBeDisabled();
  });
}

test('a transient list reload error retains existing rows and can be retried', async ({ page }) => {
  const state = await setup(page);
  await page.route('**/api/admin/users/player', route => route.fulfill({ status: 409, json: { message: 'This user changed. Reload before saving.' } }));
  await page.goto('/admin/users');
  await page.getByRole('button', { name: 'Edit Test Player', exact: true }).click();
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  state.listError = 503;
  await page.getByRole('button', { name: 'Reload user details', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit Test Player', exact: true })).toBeVisible();
  state.listError = null;
  await page.getByRole('button', { name: 'Reload users', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit Test Player', exact: true })).toBeVisible();
});
