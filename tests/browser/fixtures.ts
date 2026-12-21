import type { Page } from '@playwright/test';
import type { User } from '../../src/account';
import type { AdminGameState, PlayerGameState } from '../../src/game';

export const admin: User = { id: 'admin', name: 'Test Admin', email: 'admin@example.com', image: null,
  username: 'testadmin', role: 'admin', groups: [], createdAt: '2026-12-08T00:00:00Z', version: 0 };
export const directoryFixtures: User[] = [
  admin,
  { ...admin, id: 'protected', name: 'Protected Admin', email: 'admin@gmail.com', username: 'protectedadmin', protectedAdmin: true },
  { ...admin, id: 'long', name: 'Lakshminarayanan Krishnamurthy', email: 'lakshminarayanan.krishnamurthy.long.contact@example.com',
    username: 'lakshminarayanan', role: 'leader', groups: ['Family and friends travelling from outside Chennai', 'Morning games', 'Evening games', 'Chennai', 'Close family'] },
  { ...admin, id: 'player', name: 'Test Player', email: 'player@example.com', username: 'testplayer', role: 'player' },
  ...Array.from({ length: 4 }, (_, index) => ({ ...admin, id: `player-${index + 2}`, name: `Test Player ${index + 2}`,
    email: `player${index + 2}@example.com`, username: `testplayer${index + 2}`, role: 'player' as const })),
];

export const longTeamName = 'The Extremely Long Cinema and Television Team Name for Responsive Review';
export const longDialogue = 'When the monsoon clouds gather over Chennai, the old friends return to the station and remember every promise they made before the last train left.';
export const secondDialogue = 'The lighthouse keeper opened the final letter and discovered that the missing map had been hidden inside the music box all along.';
export const otherTeamDialogue = 'At dawn, the detective followed the painted footprints through the crowded market and found the key beneath a basket of jasmine.';
export const thirdDialogue = 'The drummer counted four beats, raised the curtain, and watched the whole theater join the chorus.';
export const markdownDraft = '- "Opening line"\n  continued dialogue\n\n  still same\n  - a literal bullet\n* Second dialogue\n  continuation\n+ Third line\n- ';
export const parsedMarkdown = [
  '"Opening line"\ncontinued dialogue\n\nstill same\n- a literal bullet',
  'Second dialogue\ncontinuation', 'Third line',
];
export const formattedMarkdown = '- "Opening line"\n  continued dialogue\n  \n  still same\n  - a literal bullet\n- Second dialogue\n  continuation\n- Third line';

export async function setup(page: Page, signedIn = true) {
  const state = { user: signedIn ? { ...admin } : null, users: structuredClone(directoryFixtures),
    hold: null as Promise<void> | null, listError: null as number | null,
    game: { version: 0, config: { teamCount: 2, allottedPoints: [50, 25], wrongLinkPenalty: 5, teams: [
      { name: longTeamName, dialogues: [longDialogue, secondDialogue] },
      { name: 'Second team', dialogues: [otherTeamDialogue, 'The old cinema reopened after the rain, and every neighbor brought a story from the last show.'] },
    ] }, participantCount: directoryFixtures.filter(user => user.role === 'player').length, run: null } as AdminGameState,
    playerDialogue: longDialogue, playerQRCodeToken: 'player-token',
    playerMembers: null as { id: string; name: string; self: boolean }[] | null,
    playerPenalties: [] as { scanner: string; points: number; at: string }[],
    playerPenaltyPoints: 0, playerAwardedPoints: 0, playerScore: 0,
    playerRank: null as number | null, playerCompletedAt: null as string | null,
    playerError: null as number | null, gameRequests: 0, linkPosts: 0 };
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/admin/circle') return route.fulfill({ json: { version: 0, multipliers: [3, 5, 10], teams: [], rounds: [], adjustments: [], leaders: [] } });
    if (path === '/api/me' && state.hold) await state.hold;
    if (path === '/api/admin/users' && state.listError) {
      return route.fulfill({ status: state.listError, json: { message: 'Directory temporarily unavailable.' } });
    }
    if (path.startsWith('/api/admin/users/') && request.method() === 'PATCH') {
      const user = state.users.find(user => user.id === decodeURIComponent(path.split('/').at(-1)!))!;
      const body = request.postDataJSON();
      if (body.version !== user.version) return route.fulfill({ status: 409, json: { message: 'This user changed. Reload before saving.' } });
      Object.assign(user, { role: body.role, groups: body.groups, version: user.version + 1 });
      return route.fulfill({ json: { user } });
    }
    if (path === '/api/admin/game' && request.method() === 'GET') {
      return route.fulfill({ json: state.game });
    }
    if (path === '/api/admin/game/config' && request.method() === 'PUT') {
      const body = request.postDataJSON() as { version: number; teamCount: number; teams: AdminGameState['config']['teams'] };
      if (body.version !== state.game.version) return route.fulfill({ status: 409, json: { message: 'This game changed. Reload before saving.' } });
      state.game = { ...state.game, version: state.game.version + 1, config: { teamCount: body.teamCount, allottedPoints: body.allottedPoints, wrongLinkPenalty: body.wrongLinkPenalty, teams: body.teams } };
      return route.fulfill({ json: state.game });
    }
    if (path === '/api/admin/game/start' && request.method() === 'POST') {
      const body = request.postDataJSON() as { version: number };
      if (body.version !== state.game.version) return route.fulfill({ status: 409, json: { message: 'This game changed. Reload before saving.' } });
      state.game = { ...state.game, version: state.game.version + 1,
        run: { id: 'run-1', startedAt: new Date().toISOString(), participantCount: state.game.participantCount,
          reusedDialogueCount: Math.max(0, state.game.participantCount - new Set(state.game.config.teams.flatMap(team => team.dialogues.map(line => line.trim()).filter(Boolean))).size),
          standings: state.game.config.teams.map(team => ({ name: team.name, rank: null, completedAt: null, connected: 1,
            size: Math.max(1, Math.ceil(state.game.participantCount / state.game.config.teamCount)), penalties: 0, awarded: 0, score: 0 })) } };
      return route.fulfill({ json: state.game });
    }
    if (path === '/api/admin/game/end' && request.method() === 'POST') {
      state.game = { ...state.game, version: state.game.version + 1, run: null };
      return route.fulfill({ json: state.game });
    }
    if (path === '/api/game' && request.method() === 'GET') {
      state.gameRequests++;
      if (state.playerError) return route.fulfill({ status: state.playerError, json: { message: 'Game temporarily unavailable.' } });
      const result: PlayerGameState = { version: state.game.version, run: state.game.run ? { id: state.game.run.id,
        startedAt: state.game.run.startedAt, dialogue: state.playerDialogue, qrToken: state.playerQRCodeToken,
        members: state.playerMembers ?? [{ id: state.user?.id ?? 'player', name: state.user?.name ?? 'Test Player', self: true }], teamSize: 2,
        penalties: state.playerPenalties, penaltyPoints: state.playerPenaltyPoints, awardedPoints: state.playerAwardedPoints,
        score: state.playerScore, rank: state.playerRank, completedAt: state.playerCompletedAt } : null };
      return route.fulfill({ json: result });
    }
    if (path === '/api/game/link' && request.method() === 'POST') {
      state.linkPosts++;
      const body = request.postDataJSON() as { runId: string; token: string };
      if (body.runId !== state.game.run?.id || body.token !== 'target-token')
        return route.fulfill({ status: 400, json: { message: 'This is not a current Team hunt QR code.' } });
      state.playerMembers = [{ id: 'player', name: 'Test Player', self: true }, { id: 'target', name: 'Target Player', self: false }];
      return route.fulfill({ json: { version: state.game.version, run: {
        id: state.game.run.id, startedAt: state.game.run.startedAt, dialogue: state.playerDialogue,
        qrToken: state.playerQRCodeToken, members: state.playerMembers, teamSize: 2, penalties: state.playerPenalties,
        penaltyPoints: state.playerPenaltyPoints, awardedPoints: state.playerAwardedPoints,
        score: state.playerScore, rank: state.playerRank, completedAt: state.playerCompletedAt,
      }, message: 'Teams linked. Both groups are now connected.' } });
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
