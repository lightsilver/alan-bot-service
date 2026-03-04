'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  clearGoalMission,
  getGoalState,
  getMemoryCommitments,
  getMemoryExtractionInfo,
  getProactiveMessages,
  getProactiveStatus,
  markProactiveMessageRead,
  muteProactiveMessage,
  reloadMemoryExtractionProfile,
  setGoalMission,
  setMemoryCommitmentStatus,
} from '@/lib/api';
import type {
  GoalRuntimeState,
  MemoryCommitment,
  MemoryExtractionProfile,
  ProactiveMessage,
  ProactiveStatus,
} from '@/lib/types';
import { timeAgo } from '@/lib/utils';

function profileRuleCount(profile: MemoryExtractionProfile): number {
  const facts = profile.facts?.length ?? 0;
  const commitments = profile.commitments?.length ?? 0;
  const affective = profile.affective?.length ?? 0;
  return facts + commitments + affective;
}

export function CompanionConsole() {
  const [status, setStatus] = useState<ProactiveStatus | null>(null);
  const [goalState, setGoalState] = useState<GoalRuntimeState | null>(null);
  const [messages, setMessages] = useState<ProactiveMessage[]>([]);
  const [commitments, setCommitments] = useState<MemoryCommitment[]>([]);
  const [profile, setProfile] = useState<{
    file_exists: boolean;
    profile: MemoryExtractionProfile;
  } | null>(null);
  const [primaryGoalId, setPrimaryGoalId] = useState('');
  const [secondaryGoalId, setSecondaryGoalId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [statusData, goalData, messageData, commitmentData, profileData] = await Promise.all([
        getProactiveStatus(),
        getGoalState(),
        getProactiveMessages({ limit: 5 }),
        getMemoryCommitments({ status: 'open', limit: 5 }),
        getMemoryExtractionInfo(),
      ]);
      setStatus(statusData);
      setGoalState(goalData);
      setMessages(messageData.messages);
      setCommitments(commitmentData.commitments);
      setProfile({
        file_exists: profileData.file_exists,
        profile: profileData.profile,
      });
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load companion data');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const id = setInterval(() => {
      void load(true);
    }, 6000);
    return () => clearInterval(id);
  }, [load]);

  const unreadMessages = useMemo(
    () => messages.filter((item) => !item.isRead),
    [messages],
  );

  const handleRead = useCallback(async (id: string) => {
    setBusy(`read:${id}`);
    try {
      await markProactiveMessageRead(id);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark message as read');
    } finally {
      setBusy(null);
    }
  }, [load]);

  const handleMute = useCallback(async (id: string) => {
    setBusy(`mute:${id}`);
    try {
      await muteProactiveMessage(id);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mute proactive message');
    } finally {
      setBusy(null);
    }
  }, [load]);

  const handleCommitment = useCallback(async (
    id: number,
    nextStatus: 'open' | 'done' | 'cancelled',
  ) => {
    setBusy(`commitment:${id}:${nextStatus}`);
    try {
      await setMemoryCommitmentStatus(id, nextStatus);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update commitment status');
    } finally {
      setBusy(null);
    }
  }, [load]);

  const handleReloadProfile = useCallback(async () => {
    setBusy('reload-profile');
    try {
      await reloadMemoryExtractionProfile();
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reload extraction profile');
    } finally {
      setBusy(null);
    }
  }, [load]);

  const handleSetMission = useCallback(async () => {
    const primary = primaryGoalId.trim();
    const secondary = secondaryGoalId.trim();
    if (!primary) {
      setError('Primary goal ID is required');
      return;
    }

    setBusy('goals:set-mission');
    try {
      await setGoalMission({
        primary_goal_id: primary,
        secondary_goal_id: secondary || undefined,
      });
      setPrimaryGoalId('');
      setSecondaryGoalId('');
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to set mission goals');
    } finally {
      setBusy(null);
    }
  }, [load, primaryGoalId, secondaryGoalId]);

  const handleClearMission = useCallback(async () => {
    setBusy('goals:clear-mission');
    try {
      await clearGoalMission();
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear mission goals');
    } finally {
      setBusy(null);
    }
  }, [load]);

  if (loading) {
    return (
      <div className="px-4 py-2 text-xs text-[var(--text-muted)] border-t border-[var(--border)]">
        Loading companion console...
      </div>
    );
  }

  return (
    <div className="px-4 py-3 border-t border-[var(--border)] bg-[var(--bg-surface)] space-y-3">
      <div className="flex items-center justify-between">
        <div className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider">
          Companion
        </div>
        <button
          type="button"
          className="text-xs px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
          onClick={() => void load()}
          disabled={busy !== null}
        >
          Refresh
        </button>
      </div>

      <div className="text-xs text-[var(--text-muted)] space-y-1">
        <div>
          Typing: <span className={status?.isTyping ? 'text-[var(--success)]' : 'text-[var(--text)]'}>
            {status?.isTyping ? 'yes' : 'no'}
          </span>
          {' · '}
          Unread: <span className="text-[var(--text)]">{status?.unreadCount ?? 0}</span>
        </div>
        <div>
          Last proactive: <span className="text-[var(--text)]">
            {status?.lastMessageTime ? timeAgo(status.lastMessageTime) : 'none'}
          </span>
          {' · '}
          Extraction rules: <span className="text-[var(--text)]">
            {profile ? profileRuleCount(profile.profile) : 0}
          </span>
          {' · '}
          Profile file: <span className="text-[var(--text)]">{profile?.file_exists ? 'present' : 'default'}</span>
        </div>
      </div>

      <div className="space-y-2">
        <div className="text-xs font-medium text-[var(--text)]">
          Goal runtime
        </div>
        <div className="text-xs text-[var(--text-muted)] space-y-1">
          <div>
            Source: <span className="text-[var(--text)]">{goalState?.active.source ?? 'unknown'}</span>
            {' · '}
            Primary: <span className="text-[var(--text)]">{goalState?.active.primary_goal_id ?? 'none'}</span>
            {' · '}
            Secondary: <span className="text-[var(--text)]">{goalState?.active.secondary_goal_id ?? 'none'}</span>
          </div>
          <div>
            Mission: <span className="text-[var(--text)]">
              {goalState?.mission
                ? `${goalState.mission.primary_goal_id}${goalState.mission.secondary_goal_id ? ` + ${goalState.mission.secondary_goal_id}` : ''}`
                : 'none'}
            </span>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2">
          <input
            type="text"
            value={primaryGoalId}
            onChange={(event) => setPrimaryGoalId(event.target.value)}
            placeholder="primary goal id (required)"
            className="w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)] outline-none focus:border-[var(--text-muted)]"
            disabled={busy !== null}
          />
          <input
            type="text"
            value={secondaryGoalId}
            onChange={(event) => setSecondaryGoalId(event.target.value)}
            placeholder="secondary goal id (optional)"
            className="w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)] outline-none focus:border-[var(--text-muted)]"
            disabled={busy !== null}
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="text-xs px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
            onClick={() => void handleSetMission()}
            disabled={busy !== null}
          >
            Set mission
          </button>
          <button
            type="button"
            className="text-xs px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
            onClick={() => void handleClearMission()}
            disabled={busy !== null}
          >
            Clear mission
          </button>
        </div>
      </div>

      <div className="space-y-2">
        <div className="text-xs font-medium text-[var(--text)]">
          Proactive messages ({unreadMessages.length} unread)
        </div>
        {messages.length === 0 && (
          <div className="text-xs text-[var(--text-muted)]">No proactive messages yet.</div>
        )}
        {messages.map((item) => (
          <div
            key={item.id}
            className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-2"
          >
            <div className="text-xs text-[var(--text)] whitespace-pre-wrap break-words">
              {item.content}
            </div>
            <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
              <span>{timeAgo(item.createdAt)}</span>
              <div className="flex items-center gap-1">
                {!item.isRead && (
                  <button
                    type="button"
                    className="px-1.5 py-0.5 rounded border border-[var(--border)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                    onClick={() => void handleRead(item.id)}
                    disabled={busy !== null}
                  >
                    Read
                  </button>
                )}
                <button
                  type="button"
                  className="px-1.5 py-0.5 rounded border border-[var(--border)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                  onClick={() => void handleMute(item.id)}
                  disabled={busy !== null}
                >
                  Mute
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <div className="text-xs font-medium text-[var(--text)]">
          Open commitments ({commitments.length})
        </div>
        {commitments.length === 0 && (
          <div className="text-xs text-[var(--text-muted)]">No open commitments.</div>
        )}
        {commitments.map((item) => (
          <div
            key={item.id}
            className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-2"
          >
            <div className="text-xs text-[var(--text)] whitespace-pre-wrap break-words">
              {item.content}
            </div>
            <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
              <span>
                {item.due_at ? `due ${timeAgo(item.due_at)}` : 'no due date'}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className="px-1.5 py-0.5 rounded border border-[var(--border)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                  onClick={() => void handleCommitment(item.id, 'done')}
                  disabled={busy !== null}
                >
                  Done
                </button>
                <button
                  type="button"
                  className="px-1.5 py-0.5 rounded border border-[var(--border)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                  onClick={() => void handleCommitment(item.id, 'cancelled')}
                  disabled={busy !== null}
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="pt-1">
        <button
          type="button"
          className="text-xs px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
          onClick={() => void handleReloadProfile()}
          disabled={busy !== null}
        >
          Reload extraction profile
        </button>
      </div>

      {error && (
        <div className="text-xs text-red-500">
          {error}
        </div>
      )}
    </div>
  );
}
