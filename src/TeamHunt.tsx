import { AccountError, Description } from './ParticipantLayout';
import { Button } from '@/components/ui/button';
import { useGamePolling, type PlayerGameState } from './game';

export function TeamHunt({ denied, leader }: { denied: () => void; leader: boolean }) {
  if (leader) return <><h2>Waiting for your team</h2>
    <Description>Your game master will assign a team to you.</Description></>;
  return <PlayerTeamHunt denied={denied} />;
}

function PlayerTeamHunt({ denied }: { denied: () => void }) {
  const { data, error, reload } = useGamePolling<PlayerGameState>('/api/game', denied);
  return <>
    {data?.run ? <section aria-label="Team hunt">
      <h2>Team hunt</h2>
      <blockquote className="my-5 border-l-3 border-primary bg-lilac p-4 text-[1.2rem] whitespace-pre-wrap text-primary wrap-anywhere">{data.run.dialogue}</blockquote>
      <Description>Talk to other players to find the people whose dialogues come from the same movie or show.</Description>
    </section> : <><h2>{data ? 'Signed in' : 'Loading game…'}</h2>
      <Description>Your game master will let you know when it's time to play.</Description></>}
    {error && <><AccountError>{error}</AccountError><Button variant="outline" className="mt-2 text-primary" onClick={reload}>Try again</Button></>}
  </>;
}
