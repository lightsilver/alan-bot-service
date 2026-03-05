import { NavLink } from 'react-router-dom';
import { useAuthStore } from '../store/auth';
import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

const navItems = [
  { to: '/', label: 'Dashboard' },
  { to: '/setup', label: 'Configuration' },
  { to: '/chat', label: 'Chat' },
  { to: '/traces', label: 'Traces' },
  { to: '/logs', label: 'Logs' },
];

export function Sidebar() {
  const nickname = useAuthStore((s) => s.nickname);
  const logout = useAuthStore((s) => s.logout);
  const [characterName, setCharacterName] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch('/state')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data?.character_name) {
          setCharacterName(data.character_name);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  return (
    <aside className="flex flex-col w-56 shrink-0 h-screen bg-zinc-900 text-zinc-100 border-r border-zinc-800">
      <div className="px-4 py-3 border-b border-zinc-800">
        <div className="text-xs text-zinc-500 uppercase tracking-wider">Logged in as</div>
        <div className="text-sm font-medium truncate">{nickname}</div>
      </div>

      <nav className="flex-1 py-2">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) =>
              `block px-4 py-2 text-sm transition-colors ${
                isActive
                  ? 'bg-zinc-800 text-white font-medium border-l-2 border-blue-500'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50 border-l-2 border-transparent'
              }`
            }
          >
            {item.label}
          </NavLink>
        ))}
      </nav>

      <div className="px-4 py-3 border-t border-zinc-800">
        <div className="text-xs text-zinc-500 uppercase tracking-wider">Character</div>
        <div className="text-sm truncate">{characterName ?? 'No character'}</div>
      </div>

      <div className="px-4 py-3 border-t border-zinc-800">
        <button
          onClick={logout}
          className="text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
        >
          Logout
        </button>
      </div>
    </aside>
  );
}
