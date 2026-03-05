import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface AuthState {
  nickname: string | null;
  login: (nickname: string) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      nickname: null,
      login: (nickname: string) => set({ nickname }),
      logout: () => set({ nickname: null }),
    }),
    { name: 'alan-auth' },
  ),
);
