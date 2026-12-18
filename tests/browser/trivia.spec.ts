import { test, expect } from '@playwright/test';
import { setup, admin } from './fixtures';

for (const width of [390, 1440]) {
  test(`Trivia controls and long names fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await setup(page);
    let state = { type: 'state', version: 0, questionId: null as string | null, phase: 'closed', selfId: 'admin', buzzes: [] as object[] };
    await page.routeWebSocket('**/api/trivia/socket', ws => {
      ws.send(JSON.stringify(state));
      ws.onMessage(raw => {
        const message = JSON.parse(String(raw));
        if (message.type === 'clock') ws.send(JSON.stringify({ ...message, serverReceived: Date.now(), serverSent: Date.now() }));
        else {
          state = { ...state, version: state.version + 1, questionId: 'question', phase: message.type === 'open' ? 'open' : 'closed', buzzes: [] };
          ws.send(JSON.stringify(state));
        }
      });
    });
    await page.goto('/admin/trivia');
    await page.getByRole('button', { name: 'Open buzzers', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Buzzers are open.');
    await page.getByRole('button', { name: 'Reset buzzers', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Waiting for the next question.');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `.artifacts/review/trivia-admin-local-${width}.png`, fullPage: true });
    await page.goto('/admin/trivia/presentation');
    await expect(page.getByLabel('Question slide')).toBeVisible();
  });
}

test('leader can buzz once and see final order; non-leader has an empty Trivia view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const fixtures = await setup(page);
  fixtures.user = { ...admin, id: 'leader', role: 'leader' };
  let buzzes = 0;
  const state = { type: 'state', version: 1, questionId: 'question', phase: 'open', selfId: 'leader', buzzes: [] as object[] };
  await page.routeWebSocket('**/api/trivia/socket', ws => {
    ws.send(JSON.stringify(state));
    ws.onMessage(raw => {
      const message = JSON.parse(String(raw));
      if (message.type === 'clock') ws.send(JSON.stringify({ ...message, serverReceived: Date.now(), serverSent: Date.now() }));
      if (message.type === 'buzz') {
        expect(Number.isFinite(message.correction)).toBe(true);
        buzzes++;
        ws.send(JSON.stringify({ ...state, version: 2, phase: 'finished', buzzes: [{ userId: 'leader', rank: 1, name: 'Lakshminarayanan Krishnamurthy and the Chennai family team' }] }));
      }
    });
  });
  await page.goto('/trivia');
  await page.getByRole('button', { name: 'Buzz', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Buzzed' })).toBeDisabled();
  await expect(page.getByText('1. Lakshminarayanan Krishnamurthy and the Chennai family team (you)')).toBeVisible();
  expect(buzzes).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '.artifacts/review/trivia-leader-local-390.png', fullPage: true });
  fixtures.user = { ...fixtures.user, role: 'player' };
  await page.reload();
  await expect(page.getByRole('region', { name: 'Trivia' })).toHaveCount(0);
});
