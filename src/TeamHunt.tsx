import { useGamePolling, type PlayerGameState } from './game';

export function TeamHunt({ denied, leader }: { denied: () => void; leader: boolean }) {
  if (leader) return <><h2>Waiting for your team</h2>
    <p className="description">Your game master will assign a team to you.</p></>;
  return <PlayerTeamHunt denied={denied} />;
}

function PlayerTeamHunt({ denied }: { denied: () => void }) {
  const { data, error, reload } = useGamePolling<PlayerGameState>('/api/game', denied);
  return <>
    {data?.run ? <section aria-label="Team hunt" className="team-hunt">
      <h2>Team hunt</h2>
      <blockquote>{data.run.dialogue}</blockquote>
      <p className="description">Talk to other players to find the people whose dialogues come from the same movie or show.</p>
    </section> : <><h2>{data ? 'Signed in' : 'Loading game…'}</h2>
      <p className="description">Your game master will let you know when it's time to play.</p></>}
    {error && <><p role="alert" className="error">{error}</p><button className="retry" onClick={reload}>Try again</button></>}
  </>;
}
