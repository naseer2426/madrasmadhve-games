import { NavLink } from 'react-router-dom';

export function AdminNav() {
  return <nav className="flex self-stretch gap-1" aria-label="Main navigation">
    {[['/admin/users', 'Users'], ['/admin/game', 'Game'], ['/admin/trivia', 'Trivia']].map(([to, label]) =>
      <NavLink key={to} to={to} className="grid min-h-11 items-center border-y-3 border-transparent px-3 font-medium text-secondary no-underline hover:text-paper aria-[current]:border-b-secondary aria-[current]:bg-olive-active aria-[current]:text-paper nav:px-[18px]">{label}</NavLink>)}
  </nav>;
}
