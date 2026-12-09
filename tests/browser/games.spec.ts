import { test, expect } from '@playwright/test';
import { admin, longDialogue, longTeamName, otherTeamDialogue, secondDialogue, setup, thirdDialogue } from './fixtures';

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test(`game configuration fits with long content at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await setup(page);
    await page.goto('/admin/game/configuration');
    await expect(page.getByRole('heading', { name: 'Configuration', exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Movie or show').first()).toHaveValue(longTeamName);
    await expect(page.getByLabel('Dialogue 1').first()).toHaveValue(longDialogue);
    await expect(page.getByLabel('Dialogue 2').first()).toHaveValue(secondDialogue);
    const save = page.getByRole('button', { name: 'Save configuration', exact: true });
    await save.scrollIntoViewIfNeeded();
    await expect(save).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const name = page.getByLabel('Movie or show').first();
    await name.fill('The Updated Chennai Team');
    await save.click();
    await expect(page.getByRole('status')).toContainText('Configuration saved.');
    await expect(name).toHaveValue('The Updated Chennai Team');
    await page.screenshot({ path: `.artifacts/review/multiple-dialogues-${viewport.width === 1440 ? 'laptop' : '390'}.png`, fullPage: true });
  });
}

test('admin starts a game and a player receives dialogue; transient errors retain it', async ({ browser }) => {
  const adminContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const adminPage = await adminContext.newPage();
  const state = await setup(adminPage);
  await adminPage.goto('/admin/game/control');
  await expect(adminPage.getByText('Not started.', { exact: true })).toBeVisible();
  await expect(adminPage.getByText('4 different dialogues configured for 5 participants. Extra dialogues reduce sharing.')).toBeVisible();
  await expect(adminPage.getByText('Some participants will receive the same dialogue. Add 1 more different dialogue to avoid sharing, or start with the current configuration.')).toBeVisible();
  await expect(adminPage.getByRole('button', { name: 'Start Team hunt', exact: true })).toBeEnabled();
  await adminPage.getByRole('button', { name: 'Start Team hunt', exact: true }).click();
  await expect(adminPage.getByText('Running with 5 participants.')).toBeVisible();
  await expect(adminPage.getByText('1 assignment reuses a dialogue. Repeats were spread as evenly as possible.')).toBeVisible();

  const playerContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const playerPage = await playerContext.newPage();
  const playerState = await setup(playerPage);
  playerState.user = { ...admin, id: 'player', role: 'player', username: 'testplayer' };
  playerState.game = state.game;
  playerState.playerDialogue = secondDialogue;
  await playerPage.goto('/');
  await expect(playerPage.getByRole('heading', { name: 'Team hunt', exact: true })).toBeVisible();
  await expect(playerPage.getByRole('blockquote')).toHaveText(secondDialogue);
  await expect(playerPage.getByText(longDialogue, { exact: true })).toHaveCount(0);
  await expect(playerPage.getByText(otherTeamDialogue, { exact: true })).toHaveCount(0);
  await expect(playerPage.getByText(thirdDialogue, { exact: true })).toHaveCount(0);
  await playerPage.screenshot({ path: '.artifacts/review/game-player-dialogue-390.png', fullPage: true });
  playerState.playerError = 503;
  await playerPage.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(playerPage.getByRole('alert')).toContainText('Could not sync the game. Retrying…');
  await expect(playerPage.getByRole('blockquote')).toHaveText(secondDialogue);
  await expect(playerPage.getByText(longDialogue, { exact: true })).toHaveCount(0);
  await expect(playerPage.getByText(otherTeamDialogue, { exact: true })).toHaveCount(0);
  await expect(playerPage.getByText(thirdDialogue, { exact: true })).toHaveCount(0);
  await playerContext.close();
  await adminContext.close();
});


test('add, remove, save, and reopen multiple dialogues within one team', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/admin/game/configuration');
  const team = page.getByRole('group', { name: 'Team 1' });
  await expect(team.getByRole('textbox', { name: 'Dialogue 1' })).toHaveValue(longDialogue);
  await expect(team.getByRole('textbox', { name: 'Dialogue 2' })).toHaveValue(secondDialogue);
  await team.getByRole('button', { name: 'Add dialogue', exact: true }).click();
  await team.getByRole('textbox', { name: 'Dialogue 3' }).fill(thirdDialogue);
  await team.getByRole('button', { name: 'Remove dialogue 2', exact: true }).click();
  await expect(team.getByRole('textbox', { name: 'Dialogue 1' })).toHaveValue(longDialogue);
  await expect(team.getByRole('textbox', { name: 'Dialogue 2' })).toHaveValue(thirdDialogue);
  await expect(team.getByRole('textbox', { name: 'Dialogue 3' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Save configuration', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Configuration saved.');
  await expect(team.getByRole('textbox', { name: 'Dialogue 1' })).toHaveValue(longDialogue);
  await expect(team.getByRole('textbox', { name: 'Dialogue 2' })).toHaveValue(thirdDialogue);
  expect(state.game.config.teams[0].dialogues).toEqual([longDialogue, thirdDialogue]);
  await page.reload();
  const reopenedTeam = page.getByRole('group', { name: 'Team 1' });
  await expect(reopenedTeam.getByRole('textbox', { name: 'Dialogue 1' })).toHaveValue(longDialogue);
  await expect(reopenedTeam.getByRole('textbox', { name: 'Dialogue 2' })).toHaveValue(thirdDialogue);
});

test('configuration drafts survive switching between game tabs', async ({ page }) => {
  await setup(page);
  await page.goto('/admin/game/configuration');
  const name = page.getByLabel('Movie or show').first();
  await name.fill('Unsaved team draft');
  await page.getByRole('link', { name: 'Control', exact: true }).click();
  await expect(page.getByText('You have unsaved configuration changes.')).toBeVisible();
  await page.getByRole('link', { name: 'Configuration', exact: true }).click();
  await expect(page.getByLabel('Movie or show').first()).toHaveValue('Unsaved team draft');
});

test('stale configuration save reports conflict and prevents another save', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/admin/game/configuration');
  await page.getByLabel('Movie or show').first().fill('Stale team draft');
  state.game.version++;
  await page.getByRole('button', { name: 'Save configuration', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('This game changed. Reload before saving.');
  await expect(page.getByRole('button', { name: 'Save configuration', exact: true })).toBeDisabled();
});

test('non-admin users cannot access admin routes and navigation has no Home link', async ({ page }) => {
  const state = await setup(page);
  state.user = { ...admin, id: 'player', role: 'player', username: 'testplayer' };
  await page.goto('/admin/game/control');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('link', { name: 'Users', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Home', exact: true })).toHaveCount(0);
});

test('older game poll response cannot replace a newer start result', async ({ page }) => {
  const state = await setup(page);
  let release!: () => void;
  let held = false;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/admin/game', async route => {
    if (route.request().method() === 'GET' && held) {
      held = false;
      const snapshot = structuredClone(state.game);
      await pending;
      return route.fulfill({ json: snapshot });
    }
    return route.fallback();
  });
  await page.goto('/admin/game/control');
  await expect(page.getByText('Not started.', { exact: true })).toBeVisible();
  held = true;
  const nextPoll = page.waitForRequest(request => new URL(request.url()).pathname === '/api/admin/game' && request.method() === 'GET');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await nextPoll;
  await page.getByRole('button', { name: 'Start Team hunt', exact: true }).click();
  await expect(page.getByText('Running with 5 participants.')).toBeVisible();
  const response = page.waitForResponse(response => new URL(response.url()).pathname === '/api/admin/game');
  release();
  await (await response).finished();
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(page.getByRole('button', { name: 'End Team hunt', exact: true })).toBeVisible();
});

test('failed sign-out keeps the admin page and shows an error', async ({ page }) => {
  await setup(page);
  await page.route('**/api/auth/sign-out', route => route.fulfill({ status: 503, json: { message: 'Sign-out is temporarily unavailable.' } }));
  await page.goto('/admin/game/control');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText("Couldn't sign out. Please try again.");
  await expect(page.getByRole('heading', { name: 'Game', exact: true })).toBeVisible();
});
