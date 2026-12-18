import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Alert } from '@/components/ui/alert';
import { AdminLayout, type AdminLayoutProps } from './AdminLayout';
import { useTrivia } from './trivia';

export function Trivia({ denied, admin = false, presentation = false }: { denied: () => void; admin?: boolean; presentation?: boolean }) {
  const { data, connected, synced, error, pending, send } = useTrivia(denied);
  const buzzed = data?.buzzes.some(buzz => buzz.userId === data.selfId);
  const open = data && ['open', 'collecting'].includes(data.phase);
  const status = !connected ? 'Connecting…' : !data ? 'Loading Trivia…' : data.phase === 'closed' ? 'Waiting for the next question.'
    : data.phase === 'open' ? 'Buzzers are open.' : data.phase === 'collecting' ? 'Collecting buzzes…' : 'Buzzers are closed.';
  return <section aria-label="Trivia" className="space-y-6">
    <h1 className="text-3xl font-bold">Trivia</h1>
    {presentation && <div aria-label="Question slide" className="aspect-video rounded-xl border bg-card" />}
    <p role="status">{status}</p>
    {admin ? <>
      <div className="flex flex-wrap gap-3">
        <Button disabled={!connected || !data || pending || !!open} onClick={() => send('open')}>Open buzzers</Button>
        <Button variant="outline" disabled={!connected || !data || pending} onClick={() => send('reset')}>Reset buzzers</Button>
        {!presentation && <Button variant="outline" asChild><Link to="/admin/trivia/presentation" target="_blank">Open presentation</Link></Button>}
        {presentation && <Button variant="outline" onClick={() => void document.documentElement.requestFullscreen().catch(() => {})}>Full screen</Button>}
      </div>
    </> : <Button className="h-56 w-full rounded-full text-4xl touch-manipulation select-none" disabled={!connected || !synced || !open || buzzed || pending}
      onPointerDown={event => { if (event.button === 0) { event.preventDefault(); send('buzz'); } }}
      onClick={event => { if (event.detail === 0) send('buzz'); }}>
      {buzzed ? 'Buzzed' : pending ? 'Sending…' : !synced ? 'Syncing…' : 'Buzz'}
    </Button>}
    {error && <Alert variant="destructive" className="p-4">{error}</Alert>}
    {(admin || buzzed || data?.phase === 'finished') && <Card className="p-5">
      <h2 className="text-xl font-semibold">Buzz order</h2>
      {data?.phase === 'collecting' ? <p>Waiting for the remaining buzzes.</p>
        : data?.buzzes.length ? <ol className="space-y-3">{data.buzzes.map(buzz => <li key={buzz.userId} className="wrap-anywhere">{buzz.rank}. {buzz.name}{buzz.userId === data.selfId ? ' (you)' : ''}</li>)}</ol>
        : <p>No buzzes yet.</p>}
    </Card>}
  </section>;
}
export function AdminTrivia({ denied, presentation, ...layout }: Omit<AdminLayoutProps, 'children'> & { denied: () => void; presentation: boolean }) {
  return <AdminLayout {...layout}><Trivia admin denied={denied} presentation={presentation} /></AdminLayout>;
}
