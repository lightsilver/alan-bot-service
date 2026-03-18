/**
 * Worldbook Compilation — compile raw worldbook entries into runtime-usable format.
 * PRD §7.4
 */

export interface RawWorldbookEntry {
  uid?: number;
  key?: string[];
  keysecondary?: string[];
  comment?: string;
  content?: string;
  constant?: boolean;
  selective?: boolean;
  selectiveLogic?: number;
  order?: number;
  position?: number;
  disable?: boolean;
  excludeRecursion?: boolean;
  preventRecursion?: boolean;
  delay_until_recursion?: number;
  scan_depth?: number;
  matchWholeWords?: boolean;
  useGroupScoring?: boolean;
  automationId?: string;
  role?: number;
  sticky?: number;
  cooldown?: number;
  probability?: number;
  displayIndex?: number;
  group?: string;
  groupOverride?: boolean;
  groupWeight?: number;
  extensions?: Record<string, unknown>;
}

export interface CompiledWorldbookEntry {
  uid: number;
  keys: string[];
  secondary_keys: string[];
  content: string;
  comment: string;
  constant: boolean;
  selective: boolean;
  selective_logic: 'AND' | 'OR' | 'NOT';
  order: number;
  position: number;
  disabled: boolean;
  match_whole_words: boolean;
  probability: number;
  group: string | null;
  group_weight: number;
}

export interface WorldbookCompileNote {
  entry_uid: number;
  note_type: 'unsupported_feature' | 'review_needed' | 'group_semantics' | 'info';
  message: string;
}

export interface CompiledWorldbook {
  entries: CompiledWorldbookEntry[];
  compile_notes: WorldbookCompileNote[];
  entry_count: number;
  active_entry_count: number;
}

function mapSelectiveLogic(value?: number): 'AND' | 'OR' | 'NOT' {
  switch (value) {
    case 0: return 'AND';
    case 1: return 'NOT';
    case 2: return 'OR';
    default: return 'AND';
  }
}

function isRegexKey(key: string): boolean {
  return key.startsWith('/') && /\/[gimsuy]*$/.test(key);
}

export function compileWorldbook(rawEntries: RawWorldbookEntry[]): CompiledWorldbook {
  const entries: CompiledWorldbookEntry[] = [];
  const compile_notes: WorldbookCompileNote[] = [];

  for (const raw of rawEntries) {
    const uid = raw.uid ?? 0;
    const keys = raw.key ?? [];
    const content = raw.content ?? '';

    // Skip empty entries
    if (!content.trim() && keys.length === 0) continue;

    const compiled: CompiledWorldbookEntry = {
      uid,
      keys,
      secondary_keys: raw.keysecondary ?? [],
      content,
      comment: raw.comment ?? '',
      constant: raw.constant ?? false,
      selective: raw.selective ?? false,
      selective_logic: mapSelectiveLogic(raw.selectiveLogic),
      order: raw.order ?? 100,
      position: raw.position ?? 0,
      disabled: raw.disable ?? false,
      match_whole_words: raw.matchWholeWords ?? false,
      probability: raw.probability ?? 100,
      group: raw.group ?? null,
      group_weight: raw.groupWeight ?? 100,
    };

    entries.push(compiled);

    // Generate compile notes for unsupported features
    if (raw.sticky && raw.sticky > 0) {
      compile_notes.push({
        entry_uid: uid,
        note_type: 'unsupported_feature',
        message: `sticky=${raw.sticky} not supported in Alan runtime — entry will use standard activation`,
      });
    }

    if (raw.cooldown && raw.cooldown > 0) {
      compile_notes.push({
        entry_uid: uid,
        note_type: 'unsupported_feature',
        message: `cooldown=${raw.cooldown} not supported — entry has no cooldown in Alan runtime`,
      });
    }

    if (raw.delay_until_recursion && raw.delay_until_recursion > 0) {
      compile_notes.push({
        entry_uid: uid,
        note_type: 'unsupported_feature',
        message: `delay_until_recursion=${raw.delay_until_recursion} not supported`,
      });
    }

    if (raw.scan_depth !== undefined && raw.scan_depth !== null) {
      compile_notes.push({
        entry_uid: uid,
        note_type: 'unsupported_feature',
        message: `scan_depth=${raw.scan_depth} — Alan uses global scan depth, per-entry depth ignored`,
      });
    }

    // Check for regex keys
    for (const key of keys) {
      if (isRegexKey(key)) {
        compile_notes.push({
          entry_uid: uid,
          note_type: 'review_needed',
          message: `regex key "${key}" — regex matching may behave differently in Alan runtime`,
        });
      }
    }

    // Group semantics
    if (raw.group && raw.useGroupScoring) {
      compile_notes.push({
        entry_uid: uid,
        note_type: 'group_semantics',
        message: `group="${raw.group}" with scoring — group scoring semantics are simplified in Alan`,
      });
    }
  }

  return {
    entries,
    compile_notes,
    entry_count: entries.length,
    active_entry_count: entries.filter(e => !e.disabled).length,
  };
}
