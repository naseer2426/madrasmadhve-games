import { NavLink } from 'react-router-dom';

export function AdminNav({ className }: { className?: string }) {
  return <nav className={className} aria-label="Main navigation">
    <NavLink to="/admin/users">Users</NavLink>
    <NavLink to="/admin/game">Game</NavLink>
  </nav>;
}
