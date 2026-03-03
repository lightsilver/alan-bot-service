'use client';

import { useState } from 'react';
import { ChatPanel } from '@/components/chat/ChatPanel';
import { AssetControls } from '@/components/chat/AssetControls';
import { CompanionConsole } from '@/components/chat/CompanionConsole';
import { StatePanel } from '@/components/character/StatePanel';
import { CardList } from '@/components/character/CardList';
import { CardDetail } from '@/components/character/CardDetail';
import { useCharacterState } from '@/hooks/useCharacterState';

export default function ChatPage() {
  const { state, refresh } = useCharacterState(3000);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);

  return (
    <div className="flex h-full min-h-0">
      {/* Left — Card List */}
      <div className="w-[240px] border-r border-[var(--border)] overflow-y-auto bg-[var(--bg-surface)]">
        <CardList onSelectCard={setSelectedCardId} />
      </div>

      {/* Center — Chat */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <div className="border-b border-[var(--border)] bg-[var(--bg-surface)]">
          <div className="px-4 py-2 text-sm font-medium">
            {state?.card?.character_name ?? 'Alan Chat'}
          </div>
          <AssetControls onChanged={refresh} />
          <CompanionConsole />
        </div>
        <ChatPanel />
      </div>

      {/* Right — State Panel */}
      <div className="w-[280px] border-l border-[var(--border)] bg-[var(--bg-surface)]">
        <StatePanel state={state} />
      </div>

      {/* Card Detail Drawer */}
      {selectedCardId && (
        <CardDetail cardId={selectedCardId} onClose={() => setSelectedCardId(null)} />
      )}
    </div>
  );
}
