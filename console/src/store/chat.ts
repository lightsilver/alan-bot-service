import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface ChatState {
  multiTurn: boolean;
  toggleMultiTurn: () => void;
  currentSessionId: string | null;
  setCurrentSessionId: (id: string | null) => void;
}

export const useChatStore = create<ChatState>()(
  persist(
    (set) => ({
      multiTurn: true,
      toggleMultiTurn: () => set((s) => ({ multiTurn: !s.multiTurn })),
      currentSessionId: null,
      setCurrentSessionId: (id) => set({ currentSessionId: id }),
    }),
    { name: 'alan-chat' },
  ),
);
