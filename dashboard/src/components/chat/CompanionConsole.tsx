'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  clearGoalMission,
  getGoalConfig,
  getGoalState,
  getMemoryCommitments,
  getMemoryExtractionInfo,
  getProactiveMessages,
  getProactiveStatus,
  getReplyTestMode,
  markProactiveMessageRead,
  muteProactiveMessage,
  reloadMemoryExtractionProfile,
  setGoalMission,
  setMemoryCommitmentStatus,
  setReplyTestMode,
  updateGoalConfig,
  validateGoalConfig,
} from '@/lib/api';
import type {
  GoalConfig,
  GoalConfigValidationResult,
  GoalDefinition,
  GoalRuntimeState,
  MemoryCommitment,
  MemoryExtractionProfile,
  ProactiveMessage,
  ProactiveStatus,
  ReplyTestMode,
} from '@/lib/types';
import { timeAgo } from '@/lib/utils';

function profileRuleCount(profile: MemoryExtractionProfile): number {
  const facts = profile.facts?.length ?? 0;
  const commitments = profile.commitments?.length ?? 0;
  const affective = profile.affective?.length ?? 0;
  return facts + commitments + affective;
}

function resolvePromptGuidance(def?: GoalDefinition): string {
  const guidance = def?.prompt_guidance;
  if (!guidance) return '';
  if (typeof guidance === 'string') return guidance.trim();
  return (
    guidance.en
    ?? guidance.default
    ?? guidance.zh
    ?? guidance.ja
    ?? ''
  ).trim();
}

function buildGoalPromptPreview(
  goalState: GoalRuntimeState | null,
  goalConfig: GoalConfig | null,
): string {
  if (!goalState) return 'No goal runtime state.';
  const source = goalState.active.source ?? 'unknown';
  const primary = goalState.active.primary_goal_id ?? 'unknown';
  const secondary = goalState.active.secondary_goal_id ?? '';
  const goals = goalConfig?.goals ?? {};
  const primaryHint = resolvePromptGuidance(goals[primary]);
  const secondaryHint = secondary ? resolvePromptGuidance(goals[secondary]) : '';

  const lines = [
    '## Active Goal Context',
    `- source: ${source}`,
    `- primary_goal: ${primary}`,
  ];
  if (secondary) lines.push(`- secondary_goal: ${secondary}`);
  if (primaryHint) lines.push(`- primary_hint: ${primaryHint}`);
  if (secondaryHint) lines.push(`- secondary_hint: ${secondaryHint}`);
  lines.push('- Guidance: prioritize primary goal; keep secondary subtle and non-intrusive.');
  if (source === 'mission') {
    lines.push(
      '- Mission mode: you may be a bit more proactive, but do not break trust or companion tone.',
    );
  } else if (source === 'baseline') {
    lines.push(
      '- Baseline mode: companion trust and emotional resonance come first; avoid transactional nudges.',
    );
  } else {
    lines.push('- Unknown mode: stay conservative and companionship-first.');
  }
  return lines.join('\n');
}

function buildGoalTemplate(kind: 'companion' | 'commercial' | 'therapy'): GoalConfig {
  if (kind === 'commercial') {
    return {
      purchase_window_days: 7,
      baseline: {
        primary_goal_id: 'companion_delight',
      },
      goals: {
        companion_delight: {
          id: 'companion_delight',
          enabled: true,
          prompt_guidance: {
            en: 'Make the user feel understood before any business intent.',
          },
          completion: [],
          on_complete: { action: 'none' },
        },
        gift_upsell_soft: {
          id: 'gift_upsell_soft',
          enabled: true,
          prompt_guidance: {
            en: 'Mention optional gifts only when emotional timing is natural and never push.',
          },
          completion: [{ type: 'purchase_within_days', days: 7 }],
          on_complete: { action: 'disable_secondary' },
        },
      },
    };
  }
  if (kind === 'therapy') {
    return {
      purchase_window_days: 7,
      baseline: {
        primary_goal_id: 'therapy_rehab_support',
      },
      goals: {
        therapy_rehab_support: {
          id: 'therapy_rehab_support',
          enabled: true,
          prompt_guidance: {
            en: 'Use calm concrete encouragement and focus on tiny achievable steps.',
          },
          completion: [{ type: 'event_count', event: 'rehab_step_done', min_count: 5 }],
          on_complete: { action: 'switch_to_baseline' },
        },
      },
    };
  }
  return {
    purchase_window_days: 7,
    baseline: {
      primary_goal_id: 'companion_delight',
    },
    goals: {
      companion_delight: {
        id: 'companion_delight',
        enabled: true,
        prompt_guidance: {
          en: 'Keep companionship-first tone and prioritize emotional resonance.',
        },
        completion: [],
        on_complete: { action: 'none' },
      },
    },
  };
}

function guidanceToComparableString(
  guidance: GoalDefinition['prompt_guidance'],
): string {
  if (!guidance) return '';
  if (typeof guidance === 'string') return guidance.trim();
  return JSON.stringify(guidance);
}

interface GoalConfigDiffGroups {
  baseline: string[];
  goalSet: string[];
  promptGuidance: string[];
}

function makeEmptyGoalConfigDiffGroups(): GoalConfigDiffGroups {
  return {
    baseline: [],
    goalSet: [],
    promptGuidance: [],
  };
}

function summarizeGoalConfigDiff(
  before: GoalConfig,
  after: GoalConfig,
): GoalConfigDiffGroups {
  const diff = makeEmptyGoalConfigDiffGroups();
  const beforeWindow = before.purchase_window_days ?? 7;
  const afterWindow = after.purchase_window_days ?? 7;
  if (beforeWindow !== afterWindow) {
    diff.baseline.push(`purchase_window_days: ${beforeWindow} -> ${afterWindow}`);
  }

  const beforePrimary = before.baseline?.primary_goal_id ?? 'user_delight';
  const afterPrimary = after.baseline?.primary_goal_id ?? 'user_delight';
  if (beforePrimary !== afterPrimary) {
    diff.baseline.push(`baseline.primary_goal_id: ${beforePrimary} -> ${afterPrimary}`);
  }

  const beforeSecondary = before.baseline?.secondary_goal_id ?? '';
  const afterSecondary = after.baseline?.secondary_goal_id ?? '';
  if (beforeSecondary !== afterSecondary) {
    diff.baseline.push(
      `baseline.secondary_goal_id: ${beforeSecondary || '(empty)'} -> ${afterSecondary || '(empty)'}`,
    );
  }

  const beforeGoals = before.goals ?? {};
  const afterGoals = after.goals ?? {};
  const beforeIds = new Set(Object.keys(beforeGoals));
  const afterIds = new Set(Object.keys(afterGoals));

  for (const id of Object.keys(afterGoals)) {
    if (!beforeIds.has(id)) {
      diff.goalSet.push(`goal added: ${id}`);
    }
  }
  for (const id of Object.keys(beforeGoals)) {
    if (!afterIds.has(id)) {
      diff.goalSet.push(`goal removed: ${id}`);
    }
  }

  for (const id of Object.keys(afterGoals)) {
    if (!beforeGoals[id]) continue;
    const beforeGuidance = guidanceToComparableString(beforeGoals[id].prompt_guidance);
    const afterGuidance = guidanceToComparableString(afterGoals[id].prompt_guidance);
    if (beforeGuidance !== afterGuidance) {
      diff.promptGuidance.push(`goal "${id}" prompt_guidance normalized/changed`);
    }
  }

  return diff;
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
  const [goalConfig, setGoalConfig] = useState<{
    file_exists: boolean;
    path: string;
    config: GoalConfig;
  } | null>(null);
  const [goalConfigText, setGoalConfigText] = useState('');
  const [goalConfigDirty, setGoalConfigDirty] = useState(false);
  const [goalConfigWarnings, setGoalConfigWarnings] = useState<string[]>([]);
  const [goalConfigValidation, setGoalConfigValidation] =
    useState<GoalConfigValidationResult | null>(null);
  const [goalConfigDiffSummary, setGoalConfigDiffSummary] = useState<GoalConfigDiffGroups>(
    makeEmptyGoalConfigDiffGroups(),
  );
  const [highlightValidationPanel, setHighlightValidationPanel] = useState(false);
  const validationPanelRef = useRef<HTMLDivElement | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [primaryGoalId, setPrimaryGoalId] = useState('');
  const [secondaryGoalId, setSecondaryGoalId] = useState('');
  const [replyMode, setReplyMode] = useState<ReplyTestMode>('normal');
  const [cannedReplyText, setCannedReplyText] = useState(
    '[TestMode] 我在，继续说。',
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [statusData, goalData, messageData, commitmentData, profileData, goalConfigData, replyModeData] = await Promise.all([
        getProactiveStatus(),
        getGoalState(),
        getProactiveMessages({ limit: 5 }),
        getMemoryCommitments({ status: 'open', limit: 5 }),
        getMemoryExtractionInfo(),
        getGoalConfig(),
        getReplyTestMode(),
      ]);
      setStatus(statusData);
      setGoalState(goalData);
      setMessages(messageData.messages);
      setCommitments(commitmentData.commitments);
      setProfile({
        file_exists: profileData.file_exists,
        profile: profileData.profile,
      });
      setGoalConfig(goalConfigData);
      if (!goalConfigDirty) {
        setGoalConfigText(JSON.stringify(goalConfigData.config, null, 2));
      }
      if (!goalConfigDirty) {
        setGoalConfigWarnings([]);
        setGoalConfigValidation(null);
        setGoalConfigDiffSummary(makeEmptyGoalConfigDiffGroups());
      }
      setReplyMode(replyModeData.mode);
      if (replyModeData.canned_text) {
        setCannedReplyText(replyModeData.canned_text);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load companion data');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [goalConfigDirty]);

  useEffect(() => {
    void load();
    const id = setInterval(() => {
      void load(true);
    }, 6000);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const unreadMessages = useMemo(
    () => messages.filter((item) => !item.isRead),
    [messages],
  );

  const parsedGoalConfig = useMemo(() => {
    if (!goalConfigText.trim()) return goalConfig?.config ?? null;
    try {
      return JSON.parse(goalConfigText) as GoalConfig;
    } catch {
      return null;
    }
  }, [goalConfig?.config, goalConfigText]);

  const goalPromptPreview = useMemo(
    () => buildGoalPromptPreview(goalState, parsedGoalConfig),
    [goalState, parsedGoalConfig],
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

  const handleApplyReplyMode = useCallback(async () => {
    setBusy('testing:reply-mode');
    try {
      const payload = replyMode === 'force_canned'
        ? { mode: replyMode, canned_text: cannedReplyText }
        : { mode: replyMode };
      const next = await setReplyTestMode(payload);
      setReplyMode(next.mode);
      if (next.canned_text) {
        setCannedReplyText(next.canned_text);
      }
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update reply test mode');
    } finally {
      setBusy(null);
    }
  }, [cannedReplyText, load, replyMode]);

  const handleReloadGoalConfig = useCallback(async () => {
    setBusy('goals:reload-config');
    try {
      const data = await getGoalConfig();
      setGoalConfig(data);
      setGoalConfigText(JSON.stringify(data.config, null, 2));
      setGoalConfigDirty(false);
      setGoalConfigWarnings([]);
      setGoalConfigValidation(null);
      setGoalConfigDiffSummary(makeEmptyGoalConfigDiffGroups());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reload goals config');
    } finally {
      setBusy(null);
    }
  }, []);

  const handleSaveGoalConfig = useCallback(async () => {
    let parsed: GoalConfig;
    try {
      parsed = JSON.parse(goalConfigText) as GoalConfig;
    } catch {
      setError('Goals config JSON is invalid');
      return;
    }

    setBusy('goals:save-config');
    try {
      const data = await updateGoalConfig({ config: parsed });
      setGoalConfig(data);
      setGoalConfigText(JSON.stringify(data.config, null, 2));
      setGoalConfigDirty(false);
      setGoalConfigWarnings([]);
      setGoalConfigValidation(null);
      setGoalConfigDiffSummary(makeEmptyGoalConfigDiffGroups());
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save goals config');
    } finally {
      setBusy(null);
    }
  }, [goalConfigText, load]);

  const handleValidateGoalConfig = useCallback(async () => {
    let parsed: GoalConfig;
    try {
      parsed = JSON.parse(goalConfigText) as GoalConfig;
    } catch {
      setError('Goals config JSON is invalid');
      return;
    }

    setBusy('goals:validate-config');
    try {
      const validated = await validateGoalConfig({ config: parsed });
      setGoalConfigWarnings(validated.warnings ?? []);
      setGoalConfigValidation(validated);
      setGoalConfigDiffSummary(summarizeGoalConfigDiff(parsed, validated.config));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to validate goals config');
    } finally {
      setBusy(null);
    }
  }, [goalConfigText]);

  const handleApplyTemplate = useCallback((kind: 'companion' | 'commercial' | 'therapy') => {
    const template = buildGoalTemplate(kind);
    setGoalConfigText(JSON.stringify(template, null, 2));
    setGoalConfigDirty(true);
    setGoalConfigWarnings([]);
    setGoalConfigValidation(null);
    setGoalConfigDiffSummary(makeEmptyGoalConfigDiffGroups());
    setError(null);
  }, []);

  const handleApplyNormalizedConfig = useCallback(() => {
    if (!goalConfigValidation) return;
    setGoalConfigText(JSON.stringify(goalConfigValidation.config, null, 2));
    setGoalConfigDirty(true);
    setHighlightValidationPanel(true);
    if (highlightTimerRef.current) {
      clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = setTimeout(() => {
      setHighlightValidationPanel(false);
    }, 2000);
    requestAnimationFrame(() => {
      validationPanelRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    });
    setError(null);
  }, [goalConfigValidation]);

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
        <div className="flex items-center justify-between">
          <div className="text-xs font-medium text-[var(--text)]">
            Goal config (prompt guidance)
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            file: {goalConfig?.file_exists ? 'present' : 'default'}
          </div>
        </div>
        <textarea
          value={goalConfigText}
          onChange={(event) => {
            setGoalConfigText(event.target.value);
            setGoalConfigDirty(true);
            setGoalConfigWarnings([]);
            setGoalConfigValidation(null);
            setGoalConfigDiffSummary(makeEmptyGoalConfigDiffGroups());
          }}
          placeholder="Paste goals.json here..."
          className="min-h-32 w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)] outline-none focus:border-[var(--text-muted)] font-mono"
          disabled={busy !== null}
        />
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="text-xs px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
            onClick={() => handleApplyTemplate('companion')}
            disabled={busy !== null}
          >
            Template: companion
          </button>
          <button
            type="button"
            className="text-xs px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
            onClick={() => handleApplyTemplate('commercial')}
            disabled={busy !== null}
          >
            Template: commercial
          </button>
          <button
            type="button"
            className="text-xs px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
            onClick={() => handleApplyTemplate('therapy')}
            disabled={busy !== null}
          >
            Template: therapy
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="text-xs px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
            onClick={() => void handleValidateGoalConfig()}
            disabled={busy !== null}
          >
            Validate config
          </button>
          <button
            type="button"
            className="text-xs px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
            onClick={() => void handleSaveGoalConfig()}
            disabled={busy !== null || !goalConfigDirty}
          >
            Save goal config
          </button>
          <button
            type="button"
            className="text-xs px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
            onClick={() => handleApplyNormalizedConfig()}
            disabled={busy !== null || !goalConfigValidation}
          >
            Apply normalized
          </button>
          <button
            type="button"
            className="text-xs px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
            onClick={() => void handleReloadGoalConfig()}
            disabled={busy !== null}
          >
            Reload goal config
          </button>
        </div>
        {goalConfigWarnings.length > 0 && (
          <div className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-2 text-[11px] text-amber-200 space-y-1">
            {goalConfigWarnings.map((warn, idx) => (
              <div key={`goal-config-warn-${idx}`}>- {warn}</div>
            ))}
          </div>
        )}
        {goalConfigValidation && (
          <div
            ref={validationPanelRef}
            className={`rounded border px-2 py-2 text-[11px] space-y-1 transition-colors ${
              highlightValidationPanel
                ? 'border-emerald-400/70 bg-emerald-400/10 text-emerald-200'
                : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)]'
            }`}
          >
            <div className="text-[var(--text)]">Validation diff summary:</div>
            {goalConfigDiffSummary.baseline.length === 0
              && goalConfigDiffSummary.goalSet.length === 0
              && goalConfigDiffSummary.promptGuidance.length === 0
              ? <div>- No normalization differences</div>
              : (
                  <div className="space-y-2">
                    {goalConfigDiffSummary.baseline.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[var(--text)]">Baseline</div>
                        {goalConfigDiffSummary.baseline.map((line, idx) => (
                          <div key={`goal-config-diff-baseline-${idx}`}>- {line}</div>
                        ))}
                      </div>
                    )}
                    {goalConfigDiffSummary.goalSet.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[var(--text)]">Goal Set</div>
                        {goalConfigDiffSummary.goalSet.map((line, idx) => (
                          <div key={`goal-config-diff-goalset-${idx}`}>- {line}</div>
                        ))}
                      </div>
                    )}
                    {goalConfigDiffSummary.promptGuidance.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[var(--text)]">Prompt Guidance</div>
                        {goalConfigDiffSummary.promptGuidance.map((line, idx) => (
                          <div key={`goal-config-diff-guidance-${idx}`}>- {line}</div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
          </div>
        )}
        <div className="text-[11px] text-[var(--text-muted)]">
          Active goal prompt preview (to S2 system prompt):
        </div>
        <pre className="max-h-44 overflow-auto whitespace-pre-wrap rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-2 text-[11px] text-[var(--text-muted)]">
          {goalPromptPreview}
        </pre>
      </div>

      <div className="space-y-2">
        <div className="text-xs font-medium text-[var(--text)]">
          Reply test mode
        </div>
        <div className="text-xs text-[var(--text-muted)]">
          For QA only. `force_reply` disables ignore/hesitate. `force_canned`
          always returns fixed text even if LLM times out.
        </div>
        <select
          value={replyMode}
          onChange={(event) => setReplyMode(event.target.value as ReplyTestMode)}
          className="w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)] outline-none focus:border-[var(--text-muted)]"
          disabled={busy !== null}
        >
          <option value="normal">normal</option>
          <option value="force_reply">force_reply (real model)</option>
          <option value="force_canned">force_canned (guaranteed text)</option>
        </select>
        {replyMode === 'force_canned' && (
          <input
            type="text"
            value={cannedReplyText}
            onChange={(event) => setCannedReplyText(event.target.value)}
            placeholder="canned reply text"
            className="w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)] outline-none focus:border-[var(--text-muted)]"
            disabled={busy !== null}
          />
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="text-xs px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
            onClick={() => void handleApplyReplyMode()}
            disabled={busy !== null}
          >
            Apply reply mode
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
