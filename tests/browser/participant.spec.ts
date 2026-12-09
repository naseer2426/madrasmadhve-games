import { test, expect } from '@playwright/test';
import { setup, admin, longDialogue } from './fixtures';

for (const width of [320, 390, 1366]) {
  for (const mode of ['google', 'password', 'closed', 'player', 'leader'] as const) {
    test(`${mode} participant screen fits at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      const signedIn = mode === 'player' || mode === 'leader';
      const state = await setup(page, signedIn);
      if (signedIn) {
        state.user = { ...admin, role: mode === 'leader' ? 'leader' : 'player' };
        state.game.run = { id: 'run', startedAt: new Date().toISOString(), participantCount: 5, reusedDialogueCount: 0 };
      }
      await page.route('**/api/config', route => route.fulfill({ json: {
        googleSignIn: mode === 'google', passwordSignIn: mode === 'password',
      } }));
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'Madras Madhve Games' })).toBeVisible();
      if (mode === 'password') {
        await page.getByRole('tab', { name: 'Register', exact: true }).click();
        await page.getByLabel('Display name', { exact: true }).fill('Lakshminarayanan Krishnamurthy');
        await page.getByLabel('Email', { exact: true }).fill('long.registration.email@example.com');
        await page.getByLabel('Username', { exact: true }).fill('longusername');
        await page.getByLabel('Password').fill('test-password-only');
        await page.route('**/api/auth/sign-up/email', route => route.fulfill({ status: 400,
          json: { message: 'This username is already registered.' } }));
        await page.getByRole('button', { name: 'Create test account', exact: true }).click();
        await expect(page.getByRole('alert')).toContainText('This username is already registered.');
        await expect(page.getByLabel('Username', { exact: true })).toHaveValue('longusername');
      } else if (mode === 'google') {
        await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
      } else if (mode === 'closed') {
        await expect(page.getByText('Sign-in opens soon. Please check back.')).toBeVisible();
      } else if (mode === 'player') {
        await expect(page.getByRole('blockquote')).toHaveText(longDialogue);
      } else {
        await expect(page.getByRole('heading', { name: 'Waiting for your team' })).toBeVisible();
      }
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `.artifacts/review/tailwind-${process.env.CAPTURE_PHASE || 'after'}-${mode}-${width}.png`, fullPage: true });
      if (mode === 'password') {
        await page.getByRole('tab', { name: 'Register', exact: true }).focus();
        await page.keyboard.press('ArrowLeft');
        await expect(page.getByRole('tab', { name: 'Sign in', exact: true })).toHaveAttribute('aria-selected', 'true');
        await expect(page.getByLabel('Display name', { exact: true })).toHaveCount(0);
      }
    });
  }
}
