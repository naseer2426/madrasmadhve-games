import { api, ApiError } from './account';
import { useEffect, useRef, useState } from 'react';
import { clockCorrection, recordClock } from './clock';
export interface TriviaState {
  version: number; questionId: string | null; openedAt: number | null; deadline: number | null;
  phase: 'closed' | 'open' | 'collecting' | 'finished'; selfId: string;
  buzzes: { userId: string; name: string; rank: number | null }[];
}
export function useTrivia(denied: () => void) {
  const [data, setData] = useState<TriviaState | null>(null);
  const [connected, setConnected] = useState(false);
  const [synced, setSynced] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const socket = useRef<WebSocket | null>(null);
  useEffect(() => {
    let disposed = false;
    let retry: ReturnType<typeof setTimeout>;
    let heartbeat: ReturnType<typeof setInterval>;
    let watchdog: ReturnType<typeof setTimeout>;
    let failures = 0;
    const clocks = new Set<number>();
    function connect() {
      if (disposed) return;
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/api/trivia/socket`);
      socket.current = ws;
      ws.onopen = () => {
        failures = 0; setConnected(true); setError('');
        const ping = () => {
          const deviceTime = Date.now(); clocks.add(deviceTime);
          ws.send(JSON.stringify({ type: 'clock', deviceTime }));
          watchdog = setTimeout(() => ws.close(), 10000);
        };
        ping(); heartbeat = setInterval(ping, 15000);
      };
      ws.onmessage = event => {
        const received = Date.now();
        const message = JSON.parse(event.data);
        if (message.type === 'clock' && clocks.delete(message.deviceTime)) {
          clearTimeout(watchdog);
          recordClock(message.deviceTime, message.serverReceived, message.serverSent, received);
          setSynced(clockCorrection() !== null);
        } else if (message.type === 'state') {
          setData(previous => !previous || message.version >= previous.version ? message : previous);
          setPending(false);
        } else if (message.type === 'error') { setError(message.message); setPending(false); }
      };
      ws.onclose = event => {
        clearInterval(heartbeat); clearTimeout(watchdog); clocks.clear();
        if (disposed) return;
        setConnected(false); setSynced(false); setPending(false);
        if (event.code === 1008) { setData(null); denied(); return; }
        void api<{ user: { role: string } }>('/api/me').then(({ user }) => {
          if (!disposed && !['admin', 'leader'].includes(user.role)) denied();
        }).catch(error => {
          if (!disposed && error instanceof ApiError && [401, 403].includes(error.status)) denied();
        });
        setError('Connection lost. Reconnecting…');
        retry = setTimeout(connect, Math.min(15000, 1000 * 2 ** Math.min(failures++, 4)));
      };
    }
    const wake = () => {
      if (document.visibilityState === 'visible' && socket.current?.readyState === WebSocket.OPEN) {
        const deviceTime = Date.now(); clocks.add(deviceTime);
        socket.current.send(JSON.stringify({ type: 'clock', deviceTime }));
        setSynced(clockCorrection() !== null);
      }
    };
    connect();
    document.addEventListener('visibilitychange', wake);
    return () => { disposed = true; clearTimeout(retry); clearInterval(heartbeat); clearTimeout(watchdog); socket.current?.close(); document.removeEventListener('visibilitychange', wake); };
  }, [denied]);
  function send(type: 'open' | 'reset' | 'buzz') {
    if (!data || socket.current?.readyState !== WebSocket.OPEN || pending) return;
    const deviceTime = Date.now();
    const correction = clockCorrection();
    if (type === 'buzz' && correction === null) { setSynced(false); setError('Your clock is syncing. Wait a moment and try again.'); return; }
    setPending(true); setError('');
    socket.current.send(JSON.stringify({ type, version: data.version, questionId: data.questionId, deviceTime, correction }));
  }
  return { data, connected, synced, error, pending, send };
}
