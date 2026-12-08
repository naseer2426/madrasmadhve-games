import { test, expect, type Page } from '@playwright/test';

const admin = { id: 'admin', name: 'Test Admin', email: 'admin@example.com', image: null,
  username: 'testadmin', role: 'admin', groups: [], createdAt: new Date().toISOString(), version: 0 };

async function setup(page: Page, signedIn = true) {
  const state = { user: signedIn ? { ...admin } : null, users: [{ ...admin }], hold: null as Promise<void> | null };
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/me' && state.hold) await state.hold;
    const data = path === '/api/config' ? { googleSignIn: false, passwordSignIn: true }
      : path === '/api/auth/get-session' ? state.user && { user: state.user, session: {
        id: 'session', userId: 'admin', expiresAt: new Date(Date.now() + 86400000).toISOString(),
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), token: 'test-session',
      } }
      : path === '/api/admin/users' ? { users: state.users, total: state.users.length }
      : state.user ? { user: state.user } : { message: 'Sign in to continue.' };
    await route.fulfill({ status: path === '/api/me' && !state.user ? 401 : 200, json: data });
  });
  return state;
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

test('Home and Users use same-document navigation and support back and forward', async ({ page }) => {
  await setup(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Signed in' })).toBeVisible();
  const requests: string[] = [];
  page.on('request', request => { if (request.isNavigationRequest()) requests.push(request.url()); });
  await page.getByRole('link', { name: 'Users', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Users', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Signed in' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Users', exact: true })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'Signed in' })).toBeVisible();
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
  await expect(page.getByRole('searchbox')).toHaveValue('Test Admin');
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
  state.users[1] = { ...state.users[1], role: 'leader', version: 1 };
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await page.getByRole('button', { name: 'Reload user details', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit Target User', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('combobox', { name: /^Role/ })).toHaveValue('leader');
});
