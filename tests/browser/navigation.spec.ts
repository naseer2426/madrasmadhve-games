import { test, expect, type Page } from '@playwright/test';

import { admin, setup } from './fixtures';

for (const width of [320, 390, 690, 691, 1366]) {
  test(`game header keeps navigation and sign-out aligned at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 860 });
    await setup(page);
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/auth/sign-out', async route => {
      await pending;
      await route.fulfill({ status: 503, json: { message: 'Sign-out temporarily unavailable.' } });
    });
    async function checkAlignment(label: string) {
      const nav = await page.getByRole('navigation', { name: 'Main navigation' }).boundingBox();
      const button = await page.getByRole('button', { name: label, exact: true }).boundingBox();
      expect(nav).not.toBeNull();
      expect(button).not.toBeNull();
      expect(Math.abs(nav!.y + nav!.height / 2 - button!.y - button!.height / 2)).toBeLessThan(1);
      const lastLink = await page.getByRole('link', { name: 'Game', exact: true }).boundingBox();
      expect(lastLink!.x + lastLink!.width).toBeLessThanOrEqual(button!.x);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await page.goto('/admin/game/control');
    await page.getByRole('heading', { name: 'Team hunt', exact: true }).waitFor();
    await checkAlignment('Sign out');
    await page.getByRole('link', { name: 'Configuration', exact: true }).click();
    await page.getByLabel('Movie or show').first().waitFor();
    await checkAlignment('Sign out');
    if (width === 390 || width === 1366) {
      await page.screenshot({ path: `.artifacts/review/header-local-${width}.png`, fullPage: true });
    }
    await page.getByRole('link', { name: 'Users', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Search users' }).waitFor();
    await checkAlignment('Sign out');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Signing out…', exact: true })).toBeDisabled();
    await checkAlignment('Signing out…');
    release();
    await expect(page.getByRole('alert')).toContainText("Couldn't sign out.");
  });
}

async function holdRefresh(page: Page, state: Awaited<ReturnType<typeof setup>>) {
  let release!: () => void;
  state.hold = new Promise<void>(resolve => { release = resolve; });
  const request = page.waitForRequest(request => new URL(request.url()).pathname === '/api/me');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await request;
  return async () => {
    const response = page.waitForResponse(response => new URL(response.url()).pathname === '/api/me');
    release();
    await response;
    state.hold = null;
  };
}

test('focus refresh preserves an anonymous login draft while the request is pending', async ({ page }) => {
  const state = await setup(page, false);
  await page.goto('/');
  await page.getByLabel('Username', { exact: true }).fill('unfinished-login');
  const release = await holdRefresh(page, state);
  await expect(page.getByLabel('Username', { exact: true })).toHaveValue('unfinished-login');
  await expect(page.getByText('Loading your account…')).toHaveCount(0);
  await release();
  await expect(page.getByLabel('Username', { exact: true })).toHaveValue('unfinished-login');
});

test('admin landing and navigation use same-document routes with back and forward', async ({ page }) => {
  await setup(page);
  await page.goto('/');
  await expect(page).toHaveURL(/\/admin\/game\/control$/);
  await expect(page.getByRole('heading', { name: 'Game', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Home', exact: true })).toHaveCount(0);
  const requests: string[] = [];
  page.on('request', request => { if (request.isNavigationRequest()) requests.push(request.url()); });
  await page.getByRole('link', { name: 'Users', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Users', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Game', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/game\/control$/);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Users', exact: true })).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/\/admin\/game\/control$/);
  expect(requests).toEqual([]);
});

test('background refresh preserves directory filters and an unsaved access editor', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/admin/users');
  await page.getByRole('searchbox').fill('Test Admin');
  await page.getByRole('button', { name: 'Edit Test Admin', exact: true }).click();
  await page.getByLabel('Groups', { exact: true }).fill('Unsaved group');
  const release = await holdRefresh(page, state);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByLabel('Groups', { exact: true })).toHaveValue('Unsaved group');
  await expect(page.getByText('Loading your account…')).toHaveCount(0);
  await release();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('searchbox', { includeHidden: true })).toHaveValue('Test Admin');
  await expect(page.getByLabel('Groups', { exact: true })).toHaveValue('Unsaved group');
});

for (const change of ['sign-out', 'demotion']) {
  test(`foreground refresh still clears admin content after ${change}`, async ({ page }) => {
    const state = await setup(page);
    await page.goto('/admin/users');
    await expect(page.getByRole('heading', { name: 'Users', exact: true })).toBeVisible();
    state.user = change === 'sign-out' ? null : { ...admin, role: 'player' };
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByRole('heading', { name: 'Users', exact: true })).toHaveCount(0);
    if (change === 'sign-out') await expect(page.getByLabel('Username', { exact: true })).toBeVisible();
    else await expect(page.getByRole('heading', { name: 'Signed in' })).toBeVisible();
  });
}

test('explicit reload still fetches fresh directory data after a stale edit', async ({ page }) => {
  const state = await setup(page);
  state.users.push({ ...admin, id: 'target', name: 'Target User' });
  await page.route('**/api/admin/users/target', route => route.fulfill({ status: 409, json: { message: 'This user changed. Reload before saving.' } }));
  await page.goto('/admin/users');
  await page.getByRole('button', { name: 'Edit Target User', exact: true }).click();
  const target = state.users.findIndex(user => user.id === 'target');
  state.users[target] = { ...state.users[target], role: 'leader', version: 1 };
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await page.getByRole('button', { name: 'Reload user details', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit Target User', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('combobox', { name: /^Role/ })).toHaveValue('leader');
});
