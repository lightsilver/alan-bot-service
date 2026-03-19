/**
 * Worldbook Management — upload, list, detail, activate, enable/disable, entry CRUD.
 *
 * Worldbook source files are stored in workspace/internal/worldbooks/.
 * Imported entries are written into wi_entries with group = `worldbook:{id}`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { backfillEmbeddings } from '../../embedding/backfill.js';
import { extractRawEntries, normalizeKeys, mapSelectiveLogic } from '../../card-import/wi-utils.js';
import type { RawWIEntry } from '../../card-import/wi-utils.js';
import type { AlanEngine } from '../engine.js';
import type { WIEntry } from '../../types/actions.js';

interface WorldbookManifestEntry {
  id: string;
  name: string;
  file: string;
  active: boolean;
  enabled: boolean;
  imported_at: string;
  entry_count: number;
}

interface WorldbookManifest {
  worldbooks: WorldbookManifestEntry[];
}

function worldbooksDir(workspace: string): string {
  return path.join(workspace, 'internal', 'worldbooks');
}

function manifestPath(workspace: string): string {
  return path.join(worldbooksDir(workspace), 'manifest.json');
}

function loadManifest(workspace: string): WorldbookManifest {
  const p = manifestPath(workspace);
  if (fs.existsSync(p)) {
    const raw = JSON.parse(fs.readFileSync(p, 'utf-8')) as WorldbookManifest;
    raw.worldbooks = raw.worldbooks.map((entry) => ({
      ...entry,
      enabled: entry.enabled ?? true,
    }));
    return raw;
  }
  return { worldbooks: [] };
}

function saveManifest(workspace: string, manifest: WorldbookManifest): void {
  const dir = worldbooksDir(workspace);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(manifestPath(workspace), JSON.stringify(manifest, null, 2), 'utf-8');
}

function detectWorldbookName(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== 'object') return fallback;
  const obj = payload as Record<string, unknown>;
  const candidates = [
    obj.name,
    obj.title,
    (obj.worldbook as Record<string, unknown> | undefined)?.name,
    (obj.lorebook as Record<string, unknown> | undefined)?.name,
    (obj.character_book as Record<string, unknown> | undefined)?.name,
  ];
  const found = candidates.find(v => typeof v === 'string' && v.trim().length > 0) as string | undefined;
  return found?.trim() ?? fallback;
}

function buildEntries(worldbookId: string, rawEntries: RawWIEntry[]): WIEntry[] {
  return rawEntries
    .map((raw, idx) => {
      const keys = normalizeKeys(raw.keys);
      const content = (raw.content ?? '').trim();
      if (keys.length === 0 || !content) return null;

      const secondaryKeys = normalizeKeys(raw.secondary_keys);
      const entry: WIEntry = {
        id: `wb-${worldbookId}-${idx}`,
        keys,
        secondary_keys: secondaryKeys.length > 0 ? secondaryKeys : undefined,
        content,
        comment: raw.comment,
        selective_logic: mapSelectiveLogic(raw.selective_logic),
        constant: raw.constant,
        enabled: raw.enabled ?? true,
        position: typeof raw.position === 'number' ? raw.position : undefined,
        depth: raw.depth,
        order: raw.order,
        weight: raw.weight,
        probability: raw.probability,
        sticky: raw.sticky,
        cooldown: raw.cooldown,
        delay: raw.delay,
        group: `worldbook:${worldbookId}`,
        scan_depth: raw.scan_depth,
        case_sensitive: raw.case_sensitive,
        whole_words: raw.whole_words,
        regex: raw.regex,
        embedding: 'pending',
      };
      return entry;
    })
    .filter((e): e is WIEntry => e !== null);
}

function extractWorldbookId(group: string | undefined): string | null {
  if (!group || !group.startsWith('worldbook:')) return null;
  return group.slice('worldbook:'.length);
}

function applyWorldbookRuntimeState(engine: AlanEngine, manifest: WorldbookManifest): void {
  const enabledState = new Map<string, boolean>();
  for (const wb of manifest.worldbooks) {
    enabledState.set(wb.id, wb.active && wb.enabled);
  }

  const allEntries = engine.wiStore.getAllEntries();
  for (const entry of allEntries) {
    const wbId = extractWorldbookId(entry.group);
    if (!wbId) continue;
    const shouldEnable = enabledState.get(wbId) ?? false;
    if ((entry.enabled ?? true) === shouldEnable) continue;
    engine.wiStore.upsertEntry({ ...entry, enabled: shouldEnable });
  }
}

export function worldbookRoutes(engine: AlanEngine) {
  const app = new Hono();
  const ws = engine.config.workspace_path;

  app.get('/admin/worldbooks', (c) => {
    return c.json(loadManifest(ws));
  });

  app.post('/admin/worldbooks/upload', async (c) => {
    const formData = await c.req.formData();
    const file = formData.get('worldbook');

    if (!file || !(file instanceof File)) {
      return c.json({ error: 'worldbook file is required (multipart field "worldbook")' }, 400);
    }
    if (!file.name.endsWith('.json')) {
      return c.json({ error: 'worldbook must be a .json file' }, 400);
    }

    const dir = worldbooksDir(ws);
    fs.mkdirSync(dir, { recursive: true });
    const id = randomUUID();
    const savedName = `${id}.json`;
    const savedPath = path.join(dir, savedName);
    const buffer = Buffer.from(await file.arrayBuffer());
    fs.writeFileSync(savedPath, buffer);

    try {
      const payload = JSON.parse(fs.readFileSync(savedPath, 'utf-8')) as unknown;
      const rawEntries = extractRawEntries(payload);
      const entries = buildEntries(id, rawEntries);
      if (entries.length === 0) {
        fs.unlinkSync(savedPath);
        return c.json({ error: 'no valid worldbook entries found' }, 400);
      }

      for (const entry of entries) {
        engine.wiStore.upsertEntry(entry);
      }

      if (engine.config.embedding_url) {
        await backfillEmbeddings(engine.wiStore, { baseUrl: engine.config.embedding_url }).catch(() => null);
      }

      const manifest = loadManifest(ws);
      for (const wb of manifest.worldbooks) wb.active = false;
      manifest.worldbooks.push({
        id,
        name: detectWorldbookName(payload, file.name.replace(/\.json$/i, '')),
        file: savedName,
        active: true,
        enabled: true,
        imported_at: new Date().toISOString(),
        entry_count: entries.length,
      });
      saveManifest(ws, manifest);
      applyWorldbookRuntimeState(engine, manifest);

      return c.json({
        status: 'ok',
        worldbook: {
          id,
          name: detectWorldbookName(payload, file.name.replace(/\.json$/i, '')),
          entry_count: entries.length,
        },
      }, 201);
    } catch (err) {
      try { if (fs.existsSync(savedPath)) fs.unlinkSync(savedPath); } catch { /* ignore */ }
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 500);
    }
  });

  app.get('/admin/worldbooks/:id', (c) => {
    const id = c.req.param('id');
    const manifest = loadManifest(ws);
    const entry = manifest.worldbooks.find(w => w.id === id);
    if (!entry) return c.json({ error: 'worldbook not found' }, 404);

    const savedPath = path.join(worldbooksDir(ws), entry.file);
    if (!fs.existsSync(savedPath)) {
      return c.json({ error: 'worldbook file missing from storage' }, 500);
    }
    try {
      const raw = JSON.parse(fs.readFileSync(savedPath, 'utf-8'));
      return c.json({ ...entry, raw });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 500);
    }
  });

  app.post('/admin/worldbooks/:id/activate', (c) => {
    const id = c.req.param('id');
    const manifest = loadManifest(ws);
    const entry = manifest.worldbooks.find(w => w.id === id);
    if (!entry) return c.json({ error: 'worldbook not found' }, 404);

    for (const wb of manifest.worldbooks) {
      wb.active = wb.id === id;
      if (wb.id === id) wb.enabled = true;
    }
    saveManifest(ws, manifest);
    applyWorldbookRuntimeState(engine, manifest);

    return c.json({ status: 'ok', worldbook: { id, active: true } });
  });

  app.post('/admin/worldbooks/:id/enable', (c) => {
    const id = c.req.param('id');
    const manifest = loadManifest(ws);
    const entry = manifest.worldbooks.find(w => w.id === id);
    if (!entry) return c.json({ error: 'worldbook not found' }, 404);

    entry.enabled = true;
    saveManifest(ws, manifest);
    applyWorldbookRuntimeState(engine, manifest);
    return c.json({ status: 'ok', worldbook: { id, enabled: true } });
  });

  app.post('/admin/worldbooks/:id/disable', (c) => {
    const id = c.req.param('id');
    const manifest = loadManifest(ws);
    const entry = manifest.worldbooks.find(w => w.id === id);
    if (!entry) return c.json({ error: 'worldbook not found' }, 404);

    entry.enabled = false;
    saveManifest(ws, manifest);
    applyWorldbookRuntimeState(engine, manifest);
    return c.json({ status: 'ok', worldbook: { id, enabled: false } });
  });

  // === Single-entry CRUD (F3) ===

  // List entries for a worldbook
  app.get('/admin/worldbooks/:id/entries', (c) => {
    const id = c.req.param('id');
    const manifest = loadManifest(ws);
    const wb = manifest.worldbooks.find(w => w.id === id);
    if (!wb) return c.json({ error: 'worldbook not found' }, 404);

    const groupPrefix = `worldbook:${id}`;
    const allEntries = engine.wiStore.getAllEntries();
    const entries = allEntries.filter(e => e.group === groupPrefix);
    return c.json({ worldbook_id: id, entries });
  });

  // Get a single entry
  app.get('/admin/worldbooks/:id/entries/:entryId', (c) => {
    const entryId = c.req.param('entryId');
    const entry = engine.wiStore.getEntry(entryId);
    if (!entry) return c.json({ error: 'entry not found' }, 404);
    return c.json(entry);
  });

  // Add a new entry
  app.post('/admin/worldbooks/:id/entries', async (c) => {
    const id = c.req.param('id');
    const manifest = loadManifest(ws);
    const wb = manifest.worldbooks.find(w => w.id === id);
    if (!wb) return c.json({ error: 'worldbook not found' }, 404);

    const body = await c.req.json() as RawWIEntry;
    const keys = normalizeKeys(body.keys);
    const content = (body.content ?? '').trim();
    if (keys.length === 0 || !content) {
      return c.json({ error: 'keys and content are required' }, 400);
    }

    // Find next index
    const groupPrefix = `worldbook:${id}`;
    const allEntries = engine.wiStore.getAllEntries();
    const existingIds = allEntries
      .filter(e => e.group === groupPrefix)
      .map(e => {
        const m = e.id.match(/^wb-[^-]+-(\d+)$/);
        return m ? parseInt(m[1], 10) : 0;
      });
    const nextIdx = existingIds.length > 0 ? Math.max(...existingIds) + 1 : 0;

    const secondaryKeys = normalizeKeys(body.secondary_keys);
    const entry: WIEntry = {
      id: `wb-${id}-${nextIdx}`,
      keys,
      secondary_keys: secondaryKeys.length > 0 ? secondaryKeys : undefined,
      content,
      comment: body.comment,
      selective_logic: mapSelectiveLogic(body.selective_logic),
      constant: body.constant,
      enabled: body.enabled ?? true,
      position: typeof body.position === 'number' ? body.position : undefined,
      depth: body.depth,
      order: body.order,
      weight: body.weight,
      probability: body.probability,
      sticky: body.sticky,
      cooldown: body.cooldown,
      delay: body.delay,
      group: groupPrefix,
      scan_depth: body.scan_depth,
      case_sensitive: body.case_sensitive,
      whole_words: body.whole_words,
      regex: body.regex,
      embedding: 'pending',
    };

    engine.wiStore.upsertEntry(entry);
    wb.entry_count++;
    saveManifest(ws, manifest);

    if (engine.config.embedding_url) {
      await backfillEmbeddings(engine.wiStore, { baseUrl: engine.config.embedding_url }).catch(() => null);
    }

    return c.json({ status: 'ok', entry }, 201);
  });

  // Update an entry
  app.put('/admin/worldbooks/:id/entries/:entryId', async (c) => {
    const entryId = c.req.param('entryId');
    const existing = engine.wiStore.getEntry(entryId);
    if (!existing) return c.json({ error: 'entry not found' }, 404);

    const body = await c.req.json() as Partial<RawWIEntry>;
    const keys = body.keys !== undefined ? normalizeKeys(body.keys) : existing.keys;
    const content = body.content !== undefined ? (body.content ?? '').trim() : existing.content;

    if (keys.length === 0 || !content) {
      return c.json({ error: 'keys and content cannot be empty' }, 400);
    }

    const secondaryKeys = body.secondary_keys !== undefined
      ? normalizeKeys(body.secondary_keys)
      : (existing.secondary_keys ?? []);

    const updated: WIEntry = {
      ...existing,
      keys,
      secondary_keys: secondaryKeys.length > 0 ? secondaryKeys : undefined,
      content,
      comment: body.comment ?? existing.comment,
      selective_logic: body.selective_logic !== undefined
        ? mapSelectiveLogic(body.selective_logic)
        : existing.selective_logic,
      constant: body.constant ?? existing.constant,
      enabled: body.enabled ?? existing.enabled,
      position: (typeof body.position === 'number' ? body.position : undefined) ?? existing.position,
      depth: body.depth ?? existing.depth,
      order: body.order ?? existing.order,
      weight: body.weight ?? existing.weight,
      probability: body.probability ?? existing.probability,
      sticky: body.sticky ?? existing.sticky,
      cooldown: body.cooldown ?? existing.cooldown,
      delay: body.delay ?? existing.delay,
      scan_depth: body.scan_depth ?? existing.scan_depth,
      case_sensitive: body.case_sensitive ?? existing.case_sensitive,
      whole_words: body.whole_words ?? existing.whole_words,
      regex: body.regex ?? existing.regex,
      embedding: 'pending', // Re-embed on update
    };

    engine.wiStore.upsertEntry(updated);

    if (engine.config.embedding_url) {
      await backfillEmbeddings(engine.wiStore, { baseUrl: engine.config.embedding_url }).catch(() => null);
    }

    return c.json({ status: 'ok', entry: updated });
  });

  // Delete an entry
  app.delete('/admin/worldbooks/:id/entries/:entryId', (c) => {
    const id = c.req.param('id');
    const entryId = c.req.param('entryId');

    const deleted = engine.wiStore.deleteEntry(entryId);
    if (!deleted) return c.json({ error: 'entry not found' }, 404);

    const manifest = loadManifest(ws);
    const wb = manifest.worldbooks.find(w => w.id === id);
    if (wb && wb.entry_count > 0) {
      wb.entry_count--;
      saveManifest(ws, manifest);
    }

    return c.json({ status: 'ok', deleted: entryId });
  });

  return app;
}
