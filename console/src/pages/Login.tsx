import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/auth';

export function LoginPage() {
  const [value, setValue] = useState('');
  const login = useAuthStore((s) => s.login);
  const navigate = useNavigate();

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cleaned = value.trim().toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32);
    if (!cleaned) return;
    login(cleaned);
    navigate('/');
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-950">
      <form
        onSubmit={handleSubmit}
        className="bg-gray-900 border border-gray-800 rounded-xl p-8 w-full max-w-sm shadow-lg"
      >
        <h1 className="text-2xl font-bold text-white mb-2">Alan Console</h1>
        <p className="text-gray-400 text-sm mb-6">Enter a nickname to get started.</p>
        <input
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="your-nickname"
          maxLength={32}
          autoFocus
          className="w-full px-4 py-2 rounded-lg bg-gray-800 border border-gray-700 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500 mb-4"
        />
        <button
          type="submit"
          disabled={!value.trim()}
          className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-medium transition-colors"
        >
          Enter
        </button>
      </form>
    </div>
  );
}
