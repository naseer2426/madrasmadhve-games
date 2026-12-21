import { test, expect } from '@playwright/test';
import { setup, admin, longTeamName } from './fixtures';
import type { CircleState } from '../../worker/circle';

const fixture = () => ({ version: 0, multipliers: [3, 5, 10], leaders: [{ id: 'leader-a', name: 'Lakshminarayanan Krishnamurthy' }, { id: 'leader-b', name: 'Second leader' }],
  teams: [{ id: 'a', name: longTeamName, balance: 100, leaderId: null, members: [] }, { id: 'b', name: 'Second team', balance: 100, leaderId: 'leader-b', members: [] }],
  rounds: [], adjustments: [] } as CircleState & { version: number; leaders: { id: string; name: string }[] });

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test(`circle admin assigns a leader, adjusts points and inspects circles at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await setup(page);
    const state = fixture();
    await page.route('**/api/admin/circle**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON();
        if (body.version !== state.version) return route.fulfill({ status: 409, json: { message: 'The game changed. Reload and try again.' } });
        if (path.endsWith('/leader')) state.teams[0].leaderId = body.leaderId;
        if (path.endsWith('/adjust')) { state.teams[0].balance += body.amount; state.adjustments.push({ teamId: body.teamId, amount: body.amount, reason: body.reason, actor: 'admin', at: new Date().toISOString() }); }
        if (path.endsWith('/start')) state.rounds.push({ id: 'round-1', multiplier: 3, phase: 'send', circles: [['a', 'b']], sends: {}, returns: {} });
        if (path.endsWith('/config')) state.multipliers = body.multipliers;
        if (path.endsWith('/reset')) { state.previousRounds = state.rounds; state.rounds = []; }
        state.version++;
      }
      return route.fulfill({ json: state });
    });
    await page.goto('/admin/game/control');
    await page.getByLabel('Leader for ' + longTeamName).selectOption('leader-a');
    await expect(page.getByLabel('Leader for ' + longTeamName)).toHaveValue('leader-a');
    await page.getByLabel('Team', { exact: true }).selectOption('a');
    await page.getByLabel('Point adjustment', { exact: true }).fill('250');
    await page.getByLabel('Reason', { exact: true }).fill('Starting balance for circle game');
    await page.getByRole('button', { name: 'Review adjustment' }).click();
    await expect(page.getByRole('alertdialog')).toContainText('gain 250 points');
    await page.getByRole('button', { name: 'Apply adjustment' }).click();
    await expect(page.getByText('Points adjusted.', { exact: true })).toBeVisible();
    await expect(page.getByText('350 points', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Start round 1' }).click();
    await expect(page.getByRole('img', { name: /^Circle 1:/ })).toBeVisible();
    await page.getByLabel('Round to inspect').selectOption('round-1');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `.artifacts/review/circle-local-admin-${viewport.width}.png`, fullPage: true });
    await page.getByRole('link', { name: 'Configuration', exact: true }).click();
    await page.getByLabel('Round 2 multiplier').fill('7');
    await page.getByRole('link', { name: 'Control', exact: true }).click();
    await page.getByRole('link', { name: 'Configuration', exact: true }).click();
    await expect(page.getByLabel('Round 2 multiplier')).toHaveValue('7');
    state.rounds[0].phase = 'complete'; state.version++;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.getByRole('button', { name: 'Save round multipliers' }).click();
    await expect(page.getByText('The game changed. Reload and try again.')).toBeVisible();
    await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
    await page.getByLabel('Round 2 multiplier').fill('7');
    await page.getByRole('button', { name: 'Save round multipliers' }).click();
    await expect(page.getByLabel('Round 2 multiplier')).toHaveValue('7');
    await page.getByRole('link', { name: 'Control', exact: true }).click();
    await page.getByRole('button', { name: 'Reset circle rounds', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Reset circle rounds', exact: true }).click();
    await page.getByLabel('Round to inspect').selectOption('round-1');
    await expect(page.getByRole('img', { name: /^Circle 1:/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start round 1', exact: true })).toBeEnabled();
  });
}

test('leader confirms a send, retains state on sync errors and returns points', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const account = await setup(page);
  account.user = { ...admin, id: 'leader-a', role: 'leader' };
  const state = { version: 1, team: { id: 'a', name: longTeamName, balance: 100 }, canDecide: true,
    round: { id: 'round-1', number: 1, multiplier: 3, phase: 'send', sent: null as number | null, returned: null as number | null, received: null as number | null, receivedBack: null as number | null, senderName: null as string | null } };
  let failure = false;
  await page.route('**/api/game/circle**', async route => {
    if (failure) return route.fulfill({ status: 503, json: { message: 'Unavailable' } });
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON();
      if (state.round.phase === 'send') state.round.sent = body.amount;
      else state.round.returned = body.amount;
      state.team.balance -= body.amount;
      state.version++;
    }
    return route.fulfill({ json: state });
  });
  await page.goto('/circle');
  await page.getByLabel('Points to send', { exact: true }).fill('10');
  await page.getByRole('button', { name: 'Review send' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('receives 30 points');
  await page.getByRole('button', { name: 'Send points', exact: true }).click();
  await expect(page.getByText('Decision saved. Waiting for the other teams.')).toBeVisible();
  failure = true;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText('Could not sync the game. Retrying…')).toBeVisible();
  await expect(page.getByText('Your team sent 10 points.')).toBeVisible();
  failure = false; state.round.phase = 'return'; state.round.received = 60; state.round.senderName = 'Second team'; state.team.balance += 60; state.version++;
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.getByText('Your sender: Second team', { exact: true })).toBeVisible();
  await page.getByLabel('Points to return to your sender', { exact: true }).fill('20');
  await page.getByRole('button', { name: 'Review return' }).click();
  await page.getByRole('button', { name: 'Return points', exact: true }).click();
  await expect(page.getByText('Your team returned 20 points to its sender.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '.artifacts/review/circle-local-leader.png', fullPage: true });
  state.canDecide = false; state.round.returned = null; state.version++;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText('Only your team leader can decide how many points to return.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review return' })).toHaveCount(0);
});
