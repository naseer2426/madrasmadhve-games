import type { Page } from '@playwright/test';
import type { User } from '../../src/account';

export const admin: User = { id: 'admin', name: 'Test Admin', email: 'admin@example.com', image: null,
  username: 'testadmin', role: 'admin', groups: [], createdAt: '2026-12-08T00:00:00Z', version: 0 };
export const directoryFixtures: User[] = [
  admin,
  { ...admin, id: 'protected', name: 'Protected Admin', email: 'admin@gmail.com', username: 'protectedadmin', protectedAdmin: true },
  { ...admin, id: 'long', name: 'Lakshminarayanan Krishnamurthy', email: 'lakshminarayanan.krishnamurthy.long.contact@example.com',
    username: 'lakshminarayanan', role: 'leader', groups: ['Family and friends travelling from outside Chennai', 'Morning games', 'Evening games', 'Chennai', 'Close family'] },
  { ...admin, id: 'player', name: 'Test Player', email: 'player@example.com', username: 'testplayer', role: 'player' },
];

export async function setup(page: Page, signedIn = true) {
  const state = { user: signedIn ? { ...admin } : null, users: structuredClone(directoryFixtures),
    hold: null as Promise<void> | null, listError: null as number | null };
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/me' && state.hold) await state.hold;
    if (path === '/api/admin/users' && state.listError) {
      return route.fulfill({ status: state.listError, json: { message: 'Directory temporarily unavailable.' } });
    }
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
