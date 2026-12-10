import { useEffect, useState } from 'react';
import { api, ApiError } from './account';

export interface Team { name: string; dialogues: string[] }
export interface GameConfig { teamCount: number; teams: Team[]; allottedPoints: number[]; wrongLinkPenalty: number }
export interface AdminGameState {
  version: number; config: GameConfig; participantCount: number;
  run: { id: string; startedAt: string; participantCount: number; reusedDialogueCount: number; standings: { name: string; rank: number | null; completedAt: string | null;
    connected: number; size: number; penalties: number; awarded: number; score: number }[] } | null;
}
export interface PlayerGameState { version: number; run: { id: string; startedAt: string; dialogue: string;
  qrToken: string | null; members: { id: string; name: string; self: boolean }[]; teamSize: number;
  penalties: { scanner: string; points: number; at: string }[]; penaltyPoints: number; awardedPoints: number;
  score: number; rank: number | null; completedAt: string | null;
} | null }

export function useGamePolling<T>(url: string, denied: () => void) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    let controller: AbortController | null = null;
    let failures = 0;
    async function load() {
      if (disposed || controller || document.visibilityState === 'hidden') return;
      controller = new AbortController();
      const timeout = setTimeout(() => controller?.abort(), 10000);
      try {
        const next = await api<T>(url, { signal: controller.signal });
        if (!disposed) { setData(previous => {
          const oldVersion = (previous as { version?: number } | null)?.version;
          const newVersion = (next as { version?: number })?.version;
          return oldVersion !== undefined && newVersion !== undefined && oldVersion > newVersion ? previous : next;
        }); setError(''); failures = 0; }
      } catch (err) {
        if (!disposed) {
          if (err instanceof ApiError && [401, 403].includes(err.status)) { setData(null); denied(); }
          setError('Could not sync the game. Retrying…');
          failures++;
        }
      } finally {
        clearTimeout(timeout);
        controller = null;
        if (!disposed) timer = setTimeout(load, Math.min(30000, 2000 * 2 ** Math.min(failures, 4)) + Math.random() * 200);
      }
    }
    const wake = () => { clearTimeout(timer); void load(); };
    void load();
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
      disposed = true; clearTimeout(timer); controller?.abort();
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
    };
  // denied is supplied through a stable callback by App.
  }, [url, attempt, denied]);
  return { data, setData, error, reload: () => setAttempt(value => value + 1) };
}
