import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { getSupabase, isSupabaseConfigured } from '../lib/supabase';
import type { NoteTemplate } from '../types';
import {
  clearWorkspaceLocalStorage,
  eventRepository,
  folderRepository,
  normalizeDuration,
  noteRepository,
  notifyLocalMutation,
  parsePriority,
  prefsRepository,
  registerSyncDirtyListener,
  SCRATCH_META_KEY,
  SCRATCH_STORAGE_KEY,
  TASKS_META_KEY,
  TASKS_STORAGE_KEY,
  type EventRow,
  type FolderRow,
  type NoteRow,
  type SyncedTaskItem,
  type TaskTombstoneMap,
} from './storage';
import { templateRepository } from './templates';

const LAST_SYNC_USER_KEY = 'simplicity_last_sync_user_v1';
const SCRATCH_PREF_KEY = '__simplicity_scratch_v1__';
const TEMPLATES_BUNDLE_PREF_KEY = '__simplicity_templates_bundle_v1__';
const TASKS_BUNDLE_PREF_KEY = '__simplicity_tasks_bundle_v1__';
const PINNED_NOTES_PREF_KEY = '__simplicity_pinned_note_uuids_v1__';
const ARCHIVED_NOTES_PREF_KEY = '__simplicity_archived_note_uuids_v1__';
const DEBOUNCE_PUSH_MS = 280;
const DEBOUNCE_PULL_MS = 220;

export type CloudSyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface NoteVersionSnapshot {
  title: string;
  content: string;
  tags: string[];
  folderId: string;
  isPinned: boolean;
  isArchived: boolean;
  isDeleted: boolean;
  updatedAt: string;
}

export interface NoteConflict {
  uuid: string;
  localId: number;
  local: NoteVersionSnapshot;
  remote: NoteVersionSnapshot;
  baseUpdatedAt: string | null;
  detectedAt: string;
}

export type ConflictResolutionChoice = 'local' | 'remote' | 'both';

export interface CloudSyncSnapshot {
  configured: boolean;
  userId: string | null;
  status: CloudSyncStatus;
  lastSyncedAt: string | null;
  lastError: string | null;
  pendingCount: number;
  conflictCount: number;
}

export interface SyncRefreshPayload {
  notesUpdated: boolean;
  foldersUpdated: boolean;
  eventsUpdated: boolean;
  prefsUpdated: boolean;
  templatesUpdated: boolean;
  tasksUpdated: boolean;
  scratchUpdated: boolean;
}

interface TasksMeta {
  tombstones: TaskTombstoneMap;
  updatedAt: string;
}

type SyncStateListener = (snapshot: CloudSyncSnapshot) => void;
type SyncRefreshListener = (payload: SyncRefreshPayload) => void;
type SyncConflictListener = (conflicts: NoteConflict[]) => void;

const syncStateListeners = new Set<SyncStateListener>();
const syncRefreshListeners = new Set<SyncRefreshListener>();
const syncConflictListeners = new Set<SyncConflictListener>();

let pendingConflicts: NoteConflict[] = [];

let stateSnapshot: CloudSyncSnapshot = {
  configured: isSupabaseConfigured(),
  userId: null,
  status: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'idle',
  lastSyncedAt: null,
  lastError: null,
  pendingCount: 0,
  conflictCount: 0,
};

let activeUserId: string | null = null;
let realtimeChannel: RealtimeChannel | null = null;
let unregisterDirtyListener: (() => void) | null = null;
let lifecycleCleanup: (() => void) | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let pullTimer: ReturnType<typeof setTimeout> | null = null;
let syncInFlight: Promise<boolean> | null = null;
let resyncRequested = false;

function emitSyncState(patch?: Partial<CloudSyncSnapshot>): void {
  stateSnapshot = {
    ...stateSnapshot,
    configured: isSupabaseConfigured(),
    ...patch,
  };
  syncStateListeners.forEach((fn) => {
    try {
      fn(stateSnapshot);
    } catch {
      // ignore listener error
    }
  });
}

function emitSyncRefresh(payload: SyncRefreshPayload): void {
  if (
    !payload.notesUpdated &&
    !payload.foldersUpdated &&
    !payload.eventsUpdated &&
    !payload.prefsUpdated &&
    !payload.templatesUpdated &&
    !payload.tasksUpdated &&
    !payload.scratchUpdated
  ) {
    return;
  }
  syncRefreshListeners.forEach((fn) => {
    try {
      fn(payload);
    } catch {
      // ignore listener error
    }
  });
}

export function getSyncState(): CloudSyncSnapshot {
  return stateSnapshot;
}

export function getPendingConflicts(): NoteConflict[] {
  return pendingConflicts;
}

export function subscribeSyncState(listener: SyncStateListener): () => void {
  syncStateListeners.add(listener);
  listener(stateSnapshot);
  return () => {
    syncStateListeners.delete(listener);
  };
}

export function subscribeSyncRefresh(listener: SyncRefreshListener): () => void {
  syncRefreshListeners.add(listener);
  return () => {
    syncRefreshListeners.delete(listener);
  };
}

export function subscribeSyncConflicts(listener: SyncConflictListener): () => void {
  syncConflictListeners.add(listener);
  listener(pendingConflicts);
  return () => {
    syncConflictListeners.delete(listener);
  };
}

function setPendingConflicts(next: NoteConflict[]): void {
  pendingConflicts = next;
  syncConflictListeners.forEach((fn) => {
    try {
      fn(pendingConflicts);
    } catch {
      // ignore listener error
    }
  });
  emitSyncState({ conflictCount: pendingConflicts.length });
}

function countPendingLocalItems(): number {
  if (typeof localStorage === 'undefined') return 0;
  try {
    const notesPending = noteRepository.getAllRowsRaw().filter((n) => n.is_synced !== 1).length;
    const foldersPending = folderRepository.getAllRowsRaw().filter((f) => f.is_synced !== 1).length;
    const eventsPending = eventRepository.getAllRowsRaw().filter((e) => e.is_synced !== 1).length;
    return notesPending + foldersPending + eventsPending;
  } catch {
    return 0;
  }
}

export function loadSyncedTasks(fallbackDefaults: SyncedTaskItem[]): SyncedTaskItem[] {
  if (typeof localStorage === 'undefined') return fallbackDefaults;
  try {
    const raw = localStorage.getItem(TASKS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed as SyncedTaskItem[];
      }
    }
  } catch {
    // ignore corrupted tasks
  }
  return fallbackDefaults;
}

export function loadTasksMeta(): TasksMeta {
  if (typeof localStorage === 'undefined') return { tombstones: {}, updatedAt: '' };
  try {
    const raw = localStorage.getItem(TASKS_META_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TasksMeta>;
      return {
        tombstones:
          parsed.tombstones && typeof parsed.tombstones === 'object' ? parsed.tombstones : {},
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      };
    }
  } catch {
    // ignore
  }
  return { tombstones: {}, updatedAt: '' };
}

export function saveSyncedTasks(tasks: SyncedTaskItem[], prevTasks?: SyncedTaskItem[]): void {
  if (typeof localStorage === 'undefined') return;
  const now = new Date().toISOString();
  const nextIds = new Set(tasks.map((t) => t.id));
  const meta = loadTasksMeta();
  if (prevTasks) {
    for (const prev of prevTasks) {
      if (!nextIds.has(prev.id)) {
        meta.tombstones[String(prev.id)] = now;
      }
    }
  }
  const normalized = tasks.map((t) => {
    delete meta.tombstones[String(t.id)];
    return {
      ...t,
      updatedAt: t.updatedAt ?? now,
    };
  });
  meta.updatedAt = now;
  localStorage.setItem(TASKS_STORAGE_KEY, JSON.stringify(normalized));
  localStorage.setItem(TASKS_META_KEY, JSON.stringify(meta));
  notifyLocalMutation();
}

export function loadSyncedScratch(): { text: string; updatedAt: string } {
  if (typeof localStorage === 'undefined') return { text: '', updatedAt: '' };
  const text = localStorage.getItem(SCRATCH_STORAGE_KEY) ?? '';
  let updatedAt = '';
  try {
    const rawMeta = localStorage.getItem(SCRATCH_META_KEY);
    if (rawMeta) {
      const parsed = JSON.parse(rawMeta) as { updatedAt?: string };
      if (typeof parsed.updatedAt === 'string') updatedAt = parsed.updatedAt;
    }
  } catch {
    // ignore
  }
  return { text, updatedAt };
}

export function saveSyncedScratch(text: string): void {
  if (typeof localStorage === 'undefined') return;
  const current = localStorage.getItem(SCRATCH_STORAGE_KEY) ?? '';
  if (current === text && localStorage.getItem(SCRATCH_META_KEY)) return;
  const now = new Date().toISOString();
  localStorage.setItem(SCRATCH_STORAGE_KEY, text);
  localStorage.setItem(SCRATCH_META_KEY, JSON.stringify({ updatedAt: now }));
  notifyLocalMutation();
}

interface PendingDraftRecord {
  id: number;
  title: string;
  content: string;
  updatedAt: string;
}

function readDraftMap(): Map<number, PendingDraftRecord> {
  if (typeof localStorage === 'undefined') return new Map();
  try {
    const raw = localStorage.getItem('simplicity_note_drafts_v1');
    if (!raw) return new Map();
    const parsed = JSON.parse(raw) as Record<string, Partial<PendingDraftRecord>>;
    const map = new Map<number, PendingDraftRecord>();
    Object.values(parsed).forEach((entry) => {
      if (typeof entry?.id === 'number' && typeof entry.content === 'string') {
        map.set(entry.id, {
          id: entry.id,
          title: typeof entry.title === 'string' ? entry.title : '',
          content: entry.content,
          updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : new Date().toISOString(),
        });
      }
    });
    return map;
  } catch {
    return new Map();
  }
}

function clearDraftById(noteId: number): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem('simplicity_note_drafts_v1');
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object' && String(noteId) in parsed) {
      delete parsed[String(noteId)];
      if (Object.keys(parsed).length === 0) {
        localStorage.removeItem('simplicity_note_drafts_v1');
      } else {
        localStorage.setItem('simplicity_note_drafts_v1', JSON.stringify(parsed));
      }
    }
  } catch {
    // ignore storage errors
  }
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).substring(2, 15) + Date.now().toString(36);
}

function noteSnapshotsMatch(
  a: NoteVersionSnapshot,
  b: NoteVersionSnapshot,
  comparePinned: boolean,
  compareArchived: boolean
): boolean {
  if (a.title !== b.title) return false;
  if (a.content !== b.content) return false;
  if (a.folderId !== b.folderId) return false;
  if (a.isDeleted !== b.isDeleted) return false;
  if (comparePinned && a.isPinned !== b.isPinned) return false;
  if (compareArchived && a.isArchived !== b.isArchived) return false;
  if (a.tags.length !== b.tags.length) return false;
  for (let i = 0; i < a.tags.length; i += 1) {
    if (a.tags[i] !== b.tags[i]) return false;
  }
  return true;
}

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  if (err.code === '42P01' || err.code === 'PGRST205') return true;
  const msg = (err.message ?? '').toLowerCase();
  return msg.includes('could not find the table') || msg.includes('does not exist');
}

function isConflictConstraintError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  if (err.code === '42P10') return true;
  const msg = (err.message ?? '').toLowerCase();
  return msg.includes('no unique or exclusion constraint') || msg.includes('on conflict');
}

function isMissingColumnError(err: { code?: string; message?: string } | null, column: string): boolean {
  if (!err) return false;
  const msg = (err.message ?? '').toLowerCase();
  return (
    (err.code === '42703' || err.code === 'PGRST204' || msg.includes('column')) &&
    msg.includes(column.toLowerCase())
  );
}

async function upsertRowsWithFallback(
  supabase: SupabaseClient,
  table: string,
  rows: Record<string, unknown>[],
  primaryConflict: string,
  legacyConflict: string
): Promise<{ error: { code?: string; message?: string } | null }> {
  if (rows.length === 0) return { error: null };
  const first = await supabase.from(table).upsert(rows, { onConflict: primaryConflict });
  if (first.error && isConflictConstraintError(first.error)) {
    const fallback = await supabase.from(table).upsert(rows, { onConflict: legacyConflict });
    return { error: fallback.error };
  }
  return { error: first.error };
}

function parseTagsArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

async function syncFolders(
  supabase: SupabaseClient,
  userId: string
): Promise<{ updated: boolean }> {
  const { data: remoteRows, error } = await supabase
    .from('folders')
    .select('id, uuid, label, parent_id, is_deleted, created_at, updated_at')
    .eq('user_id', userId);

  if (error) throw new Error(error.message);

  const localRows = folderRepository.getAllRowsRaw();
  const localById = new Map(localRows.map((f) => [f.id, f]));
  const remoteById = new Map((remoteRows ?? []).map((r) => [String(r.id), r]));
  let updated = false;

  for (const r of remoteRows ?? []) {
    const id = String(r.id);
    const local = localById.get(id);
    const remoteUpdatedAt = String(r.updated_at ?? '');
    if (!local || remoteUpdatedAt > local.updated_at) {
      localById.set(id, {
        id,
        uuid: String(r.uuid),
        label: String(r.label ?? 'Folder'),
        parent_id: r.parent_id ? String(r.parent_id) : null,
        is_deleted: Number(r.is_deleted ?? 0),
        created_at: String(r.created_at ?? remoteUpdatedAt),
        updated_at: remoteUpdatedAt,
        is_synced: 1,
      });
      updated = true;
    } else if (local.updated_at === remoteUpdatedAt && local.is_synced !== 1) {
      localById.set(id, { ...local, is_synced: 1 });
    }
  }

  const mergedRows = Array.from(localById.values());
  const toPush = mergedRows.filter((f) => {
    const remote = remoteById.get(f.id);
    if (!remote) return true;
    if (f.is_synced !== 1) return true;
    return f.updated_at > String(remote.updated_at ?? '');
  });

  if (toPush.length > 0) {
    const payload = toPush.map((f) => ({
      id: f.id,
      uuid: f.uuid,
      user_id: userId,
      label: f.label,
      parent_id: f.parent_id,
      is_deleted: f.is_deleted,
      created_at: f.created_at,
      updated_at: f.updated_at,
    }));
    const { error: upsertErr } = await upsertRowsWithFallback(
      supabase,
      'folders',
      payload,
      'user_id,id',
      'id'
    );
    if (upsertErr) throw new Error(upsertErr.message);

    const pushedIds = new Set(toPush.map((f) => f.id));
    for (let i = 0; i < mergedRows.length; i += 1) {
      if (pushedIds.has(mergedRows[i]!.id)) {
        mergedRows[i] = { ...mergedRows[i]!, is_synced: 1 };
      }
    }
  }

  folderRepository.replaceAllRowsRaw(mergedRows);
  return { updated };
}

async function syncNotes(
  supabase: SupabaseClient,
  userId: string
): Promise<{
  updated: boolean;
  supportsPinnedColumn: boolean;
  supportsArchivedColumn: boolean;
  conflicts: NoteConflict[];
}> {
  let supportsPinnedColumn = true;
  let supportsArchivedColumn = true;
  let remoteRows: Record<string, unknown>[] | null = null;

  const selectNotes = async (includePinned: boolean, includeArchived: boolean) => {
    const cols = [
      'uuid',
      'title',
      'content',
      'tags',
      'folder_id',
      ...(includePinned ? ['is_pinned'] : []),
      ...(includeArchived ? ['is_archived'] : []),
      'created_at',
      'updated_at',
      'is_deleted',
    ].join(', ');
    return supabase.from('notes').select(cols).eq('user_id', userId);
  };

  let queryRes = await selectNotes(supportsPinnedColumn, supportsArchivedColumn);
  if (queryRes.error && isMissingColumnError(queryRes.error, 'is_archived')) {
    supportsArchivedColumn = false;
    queryRes = await selectNotes(supportsPinnedColumn, supportsArchivedColumn);
  }
  if (queryRes.error && isMissingColumnError(queryRes.error, 'is_pinned')) {
    supportsPinnedColumn = false;
    queryRes = await selectNotes(supportsPinnedColumn, supportsArchivedColumn);
  }
  if (queryRes.error && supportsArchivedColumn && isMissingColumnError(queryRes.error, 'is_archived')) {
    supportsArchivedColumn = false;
    queryRes = await selectNotes(supportsPinnedColumn, supportsArchivedColumn);
  }
  if (queryRes.error) {
    throw new Error(queryRes.error.message);
  }
  remoteRows = (queryRes.data ?? []) as unknown as Record<string, unknown>[];

  const localRows = noteRepository.getAllRowsRaw();
  const draftMap = readDraftMap();
  const localByUuid = new Map(localRows.map((n) => [n.uuid, n]));
  const remoteByUuid = new Map(remoteRows.map((r) => [String(r.uuid), r]));
  let nextId = localRows.reduce((max, n) => Math.max(max, n.id), 0) + 1;
  let updated = false;
  const conflicts: NoteConflict[] = [];
  const conflictedUuids = new Set<string>();
  const nowIso = new Date().toISOString();

  for (const r of remoteRows) {
    const uuid = String(r.uuid);
    const local = localByUuid.get(uuid);
    const remoteUpdatedAt = String(r.updated_at ?? '');
    const remoteTags = parseTagsArray(r.tags);
    const tagsJson =
      typeof r.tags === 'string' ? r.tags : JSON.stringify(remoteTags);

    const remoteSnapshot: NoteVersionSnapshot = {
      title: String(r.title ?? 'Untitled'),
      content: String(r.content ?? ''),
      tags: remoteTags,
      folderId: String(r.folder_id ?? 'main'),
      isPinned: Number(r.is_pinned ?? 0) === 1,
      isArchived: Number(r.is_archived ?? 0) === 1,
      isDeleted: Number(r.is_deleted ?? 0) === 1,
      updatedAt: remoteUpdatedAt,
    };

    if (!local) {
      localByUuid.set(uuid, {
        id: nextId++,
        uuid,
        title: remoteSnapshot.title,
        content: remoteSnapshot.content,
        tags: tagsJson,
        folder_id: remoteSnapshot.folderId,
        is_pinned: remoteSnapshot.isPinned ? 1 : 0,
        is_archived: remoteSnapshot.isArchived ? 1 : 0,
        created_at: String(r.created_at ?? remoteUpdatedAt),
        updated_at: remoteUpdatedAt,
        base_updated_at: remoteUpdatedAt,
        is_deleted: remoteSnapshot.isDeleted ? 1 : 0,
        is_synced: 1,
      });
      updated = true;
      continue;
    }

    const activeDraft = draftMap.get(local.id);
    const localHasUnsavedDraft = Boolean(activeDraft);
    const localDirty = local.is_synced !== 1 || localHasUnsavedDraft;
    const localSnapshot: NoteVersionSnapshot = {
      title: activeDraft?.title || local.title,
      content: activeDraft ? activeDraft.content : local.content,
      tags: parseTagsArray(local.tags),
      folderId: local.folder_id,
      isPinned: local.is_pinned === 1,
      isArchived: local.is_archived === 1,
      isDeleted: local.is_deleted === 1,
      updatedAt: activeDraft?.updatedAt ?? local.updated_at,
    };

    if (!localDirty) {
      if (remoteUpdatedAt > local.updated_at) {
        localByUuid.set(uuid, {
          ...local,
          title: remoteSnapshot.title,
          content: remoteSnapshot.content,
          tags: tagsJson,
          folder_id: remoteSnapshot.folderId,
          is_pinned:
            r.is_pinned !== undefined ? Number(r.is_pinned ?? 0) : (local.is_pinned ?? 0),
          is_archived:
            r.is_archived !== undefined ? Number(r.is_archived ?? 0) : (local.is_archived ?? 0),
          created_at: String(r.created_at ?? local.created_at),
          updated_at: remoteUpdatedAt,
          base_updated_at: remoteUpdatedAt,
          is_deleted: remoteSnapshot.isDeleted ? 1 : 0,
          is_synced: 1,
        });
        updated = true;
      } else if (!local.base_updated_at) {
        localByUuid.set(uuid, {
          ...local,
          base_updated_at: local.updated_at,
          is_synced: 1,
        });
      }
      continue;
    }

    // Local has unpushed edits or an unsaved draft.
    const effectiveBase = local.base_updated_at ?? '';
    const remoteChangedSinceBase = effectiveBase
      ? remoteUpdatedAt !== effectiveBase
      : remoteUpdatedAt !== local.updated_at;

    if (remoteChangedSinceBase) {
      if (
        noteSnapshotsMatch(
          localSnapshot,
          remoteSnapshot,
          supportsPinnedColumn,
          supportsArchivedColumn
        )
      ) {
        // Identical changes made on both sides — reconcile cleanly without conflict modal.
        if (!localHasUnsavedDraft) {
          localByUuid.set(uuid, {
            ...local,
            updated_at:
              remoteUpdatedAt >= local.updated_at ? remoteUpdatedAt : local.updated_at,
            base_updated_at: remoteUpdatedAt,
            is_synced: 1,
          });
        }
      } else {
        conflictedUuids.add(uuid);
        conflicts.push({
          uuid,
          localId: local.id,
          local: localSnapshot,
          remote: remoteSnapshot,
          baseUpdatedAt: effectiveBase || null,
          detectedAt: nowIso,
        });
      }
    }
  }

  const mergedRows = Array.from(localByUuid.values());
  const toPush = mergedRows.filter((n) => {
    if (conflictedUuids.has(n.uuid)) return false;
    const remote = remoteByUuid.get(n.uuid);
    if (!remote) return true;
    if (n.is_synced !== 1) return true;
    return n.updated_at > String(remote.updated_at ?? '');
  });

  if (toPush.length > 0) {
    const buildPayload = (includePinned: boolean, includeArchived: boolean) =>
      toPush.map((n) => ({
        uuid: n.uuid,
        user_id: userId,
        title: n.title,
        content: n.content,
        tags: n.tags,
        folder_id: n.folder_id,
        ...(includePinned ? { is_pinned: n.is_pinned ? 1 : 0 } : {}),
        ...(includeArchived ? { is_archived: n.is_archived ? 1 : 0 } : {}),
        created_at: n.created_at,
        updated_at: n.updated_at,
        is_deleted: n.is_deleted,
        is_synced: 1,
      }));

    let upsertRes = await upsertRowsWithFallback(
      supabase,
      'notes',
      buildPayload(supportsPinnedColumn, supportsArchivedColumn),
      'user_id,uuid',
      'uuid'
    );

    if (upsertRes.error && supportsArchivedColumn && isMissingColumnError(upsertRes.error, 'is_archived')) {
      supportsArchivedColumn = false;
      upsertRes = await upsertRowsWithFallback(
        supabase,
        'notes',
        buildPayload(supportsPinnedColumn, false),
        'user_id,uuid',
        'uuid'
      );
    }

    if (upsertRes.error && supportsPinnedColumn && isMissingColumnError(upsertRes.error, 'is_pinned')) {
      supportsPinnedColumn = false;
      upsertRes = await upsertRowsWithFallback(
        supabase,
        'notes',
        buildPayload(false, supportsArchivedColumn),
        'user_id,uuid',
        'uuid'
      );
    }

    if (upsertRes.error) throw new Error(upsertRes.error.message);

    const pushedUuids = new Set(toPush.map((n) => n.uuid));
    for (let i = 0; i < mergedRows.length; i += 1) {
      if (pushedUuids.has(mergedRows[i]!.uuid)) {
        mergedRows[i] = {
          ...mergedRows[i]!,
          base_updated_at: mergedRows[i]!.updated_at,
          is_synced: 1,
        };
      }
    }
  }

  noteRepository.replaceAllRowsRaw(mergedRows);
  return { updated, supportsPinnedColumn, supportsArchivedColumn, conflicts };
}

async function syncEvents(
  supabase: SupabaseClient,
  userId: string
): Promise<{ updated: boolean }> {
  const { data: remoteRows, error } = await supabase
    .from('events')
    .select(
      'uuid, title, notes, starts_at, duration_minutes, priority, is_pinned, is_deleted, created_at, updated_at'
    )
    .eq('user_id', userId);

  if (error) throw new Error(error.message);

  const localRows = eventRepository.getAllRowsRaw();
  const localByUuid = new Map(localRows.map((e) => [e.uuid, e]));
  const remoteByUuid = new Map((remoteRows ?? []).map((r) => [String(r.uuid), r]));
  let nextId = localRows.reduce((max, e) => Math.max(max, e.id), 0) + 1;
  let updated = false;

  for (const r of remoteRows ?? []) {
    const uuid = String(r.uuid);
    const local = localByUuid.get(uuid);
    const remoteUpdatedAt = String(r.updated_at ?? '');
    if (!local) {
      localByUuid.set(uuid, {
        id: nextId++,
        uuid,
        title: String(r.title ?? 'Untitled Event'),
        notes: String(r.notes ?? ''),
        starts_at: String(r.starts_at ?? remoteUpdatedAt),
        duration_minutes: normalizeDuration(r.duration_minutes),
        priority: parsePriority(r.priority),
        is_pinned: Number(r.is_pinned ?? 0),
        is_deleted: Number(r.is_deleted ?? 0),
        created_at: String(r.created_at ?? remoteUpdatedAt),
        updated_at: remoteUpdatedAt,
        is_synced: 1,
      });
      updated = true;
    } else if (remoteUpdatedAt > local.updated_at) {
      localByUuid.set(uuid, {
        ...local,
        title: String(r.title ?? local.title),
        notes: String(r.notes ?? local.notes),
        starts_at: String(r.starts_at ?? local.starts_at),
        duration_minutes: normalizeDuration(r.duration_minutes),
        priority: parsePriority(r.priority),
        is_pinned: Number(r.is_pinned ?? 0),
        is_deleted: Number(r.is_deleted ?? 0),
        created_at: String(r.created_at ?? local.created_at),
        updated_at: remoteUpdatedAt,
        is_synced: 1,
      });
      updated = true;
    } else if (local.updated_at === remoteUpdatedAt && local.is_synced !== 1) {
      localByUuid.set(uuid, { ...local, is_synced: 1 });
    }
  }

  const mergedRows = Array.from(localByUuid.values());
  const toPush = mergedRows.filter((e) => {
    const remote = remoteByUuid.get(e.uuid);
    if (!remote) return true;
    if (e.is_synced !== 1) return true;
    return e.updated_at > String(remote.updated_at ?? '');
  });

  if (toPush.length > 0) {
    const payload = toPush.map((e) => ({
      uuid: e.uuid,
      user_id: userId,
      title: e.title,
      notes: e.notes,
      starts_at: e.starts_at,
      duration_minutes: e.duration_minutes,
      priority: e.priority ?? null,
      is_pinned: e.is_pinned ? 1 : 0,
      is_deleted: e.is_deleted ? 1 : 0,
      created_at: e.created_at,
      updated_at: e.updated_at,
    }));
    const { error: upsertErr } = await upsertRowsWithFallback(
      supabase,
      'events',
      payload,
      'user_id,uuid',
      'uuid'
    );
    if (upsertErr) throw new Error(upsertErr.message);

    const pushedUuids = new Set(toPush.map((e) => e.uuid));
    for (let i = 0; i < mergedRows.length; i += 1) {
      if (pushedUuids.has(mergedRows[i]!.uuid)) {
        mergedRows[i] = { ...mergedRows[i]!, is_synced: 1 };
      }
    }
  }

  eventRepository.replaceAllRowsRaw(mergedRows);
  return { updated };
}

async function syncTemplatesAndTasksViaPrefs(
  supabase: SupabaseClient,
  userId: string,
  remotePrefsMap: Map<string, { value: string; updatedAt: string }>,
  state: {
    needTemplateFallback: boolean;
    needTasksFallback: boolean;
    supportsNotePinnedCol: boolean;
    supportsNoteArchivedCol: boolean;
  }
): Promise<{
  prefsUpdated: boolean;
  templatesUpdated: boolean;
  tasksUpdated: boolean;
  scratchUpdated: boolean;
  notesUpdated: boolean;
}> {
  const localPrefs = await prefsRepository.getAll();
  const localTs = prefsRepository.getTimestamps();
  const mergedPrefs: Record<string, string> = { ...localPrefs };
  const mergedTs: Record<string, string> = { ...localTs };
  let prefsUpdated = false;
  let scratchUpdated = false;
  let templatesUpdated = false;
  let tasksUpdated = false;
  let notesUpdated = false;

  const prefsToPush: Array<{ user_id: string; key: string; value: string; updated_at: string }> = [];

  // 1) Standard preference keys
  const allPrefKeys = new Set<string>([
    ...Object.keys(localPrefs),
    ...Array.from(remotePrefsMap.keys()).filter((k) => !k.startsWith('__simplicity_')),
  ]);

  for (const key of allPrefKeys) {
    if (key.startsWith('__simplicity_')) continue;
    const remote = remotePrefsMap.get(key);
    const localVal = localPrefs[key];
    const localTime = localTs[key] ?? '';

    if (remote && (localVal === undefined || (remote.updatedAt && remote.updatedAt > localTime))) {
      if (localVal !== remote.value) {
        mergedPrefs[key] = remote.value;
        prefsUpdated = true;
      }
      mergedTs[key] = remote.updatedAt || new Date().toISOString();
    } else if (localVal !== undefined) {
      if (!remote || remote.value !== localVal || (localTime && localTime > remote.updatedAt)) {
        const ts = localTime || new Date().toISOString();
        mergedTs[key] = ts;
        prefsToPush.push({ user_id: userId, key, value: localVal, updated_at: ts });
      }
    }
  }

  prefsRepository.replaceAllRaw(mergedPrefs, mergedTs);

  // 2) Scratch pad sync via prefs key
  const localScratch = loadSyncedScratch();
  const remoteScratch = remotePrefsMap.get(SCRATCH_PREF_KEY);
  if (
    remoteScratch &&
    (!localScratch.updatedAt || (remoteScratch.updatedAt && remoteScratch.updatedAt > localScratch.updatedAt))
  ) {
    if (remoteScratch.value !== localScratch.text) {
      localStorage.setItem(SCRATCH_STORAGE_KEY, remoteScratch.value);
      localStorage.setItem(
        SCRATCH_META_KEY,
        JSON.stringify({ updatedAt: remoteScratch.updatedAt || new Date().toISOString() })
      );
      scratchUpdated = true;
    }
  } else if (
    localScratch.text !== (remoteScratch?.value ?? '') &&
    (localScratch.updatedAt || localScratch.text.length > 0)
  ) {
    const ts = localScratch.updatedAt || new Date().toISOString();
    localStorage.setItem(SCRATCH_META_KEY, JSON.stringify({ updatedAt: ts }));
    prefsToPush.push({
      user_id: userId,
      key: SCRATCH_PREF_KEY,
      value: localScratch.text,
      updated_at: ts,
    });
  }

  // 3) Pinned notes fallback if remote notes table has no is_pinned column
  if (!state.supportsNotePinnedCol) {
    const noteRows = noteRepository.getAllRowsRaw();
    const remotePins = remotePrefsMap.get(PINNED_NOTES_PREF_KEY);
    if (remotePins) {
      try {
        const parsed = JSON.parse(remotePins.value) as Record<string, { pinned: boolean; updatedAt: string }>;
        let changed = false;
        const nextRows = noteRows.map((n) => {
          const entry = parsed[n.uuid];
          if (entry && entry.updatedAt > n.updated_at) {
            const want = entry.pinned ? 1 : 0;
            if ((n.is_pinned ?? 0) !== want) {
              changed = true;
              return { ...n, is_pinned: want, updated_at: entry.updatedAt, is_synced: 1 };
            }
          }
          return n;
        });
        if (changed) {
          noteRepository.replaceAllRowsRaw(nextRows);
          notesUpdated = true;
        }
      } catch {
        // ignore invalid remote pin map
      }
    }
    const latestRows = noteRepository.getAllRowsRaw();
    const pinMap: Record<string, { pinned: boolean; updatedAt: string }> = {};
    let maxPinTs = '';
    latestRows.forEach((n) => {
      if (n.is_pinned === 1) {
        pinMap[n.uuid] = { pinned: true, updatedAt: n.updated_at };
        if (n.updated_at > maxPinTs) maxPinTs = n.updated_at;
      }
    });
    const serializedPins = JSON.stringify(pinMap);
    if (serializedPins !== (remotePins?.value ?? '')) {
      prefsToPush.push({
        user_id: userId,
        key: PINNED_NOTES_PREF_KEY,
        value: serializedPins,
        updated_at: maxPinTs || new Date().toISOString(),
      });
    }
  }

  // 3b) Archived notes fallback if remote notes table has no is_archived column
  if (!state.supportsNoteArchivedCol) {
    const noteRows = noteRepository.getAllRowsRaw();
    const remoteArchive = remotePrefsMap.get(ARCHIVED_NOTES_PREF_KEY);
    if (remoteArchive) {
      try {
        const parsed = JSON.parse(remoteArchive.value) as Record<
          string,
          { archived: boolean; updatedAt: string }
        >;
        let changed = false;
        const nextRows = noteRows.map((n) => {
          const entry = parsed[n.uuid];
          if (entry && entry.updatedAt > n.updated_at) {
            const want = entry.archived ? 1 : 0;
            if ((n.is_archived ?? 0) !== want) {
              changed = true;
              return { ...n, is_archived: want, updated_at: entry.updatedAt, is_synced: 1 };
            }
          }
          return n;
        });
        if (changed) {
          noteRepository.replaceAllRowsRaw(nextRows);
          notesUpdated = true;
        }
      } catch {
        // ignore invalid remote archive map
      }
    }
    const latestRows = noteRepository.getAllRowsRaw();
    const archiveMap: Record<string, { archived: boolean; updatedAt: string }> = {};
    let maxArchTs = '';
    latestRows.forEach((n) => {
      if (n.is_archived === 1) {
        archiveMap[n.uuid] = { archived: true, updatedAt: n.updated_at };
        if (n.updated_at > maxArchTs) maxArchTs = n.updated_at;
      }
    });
    const serializedArchive = JSON.stringify(archiveMap);
    if (serializedArchive !== (remoteArchive?.value ?? '')) {
      prefsToPush.push({
        user_id: userId,
        key: ARCHIVED_NOTES_PREF_KEY,
        value: serializedArchive,
        updated_at: maxArchTs || new Date().toISOString(),
      });
    }
  }

  // 4) Templates fallback if note_templates table does not exist yet
  if (state.needTemplateFallback) {
    const localTemplates = templateRepository.getAllRaw();
    const localTombstones = templateRepository.getTombstones();
    const remoteBundle = remotePrefsMap.get(TEMPLATES_BUNDLE_PREF_KEY);
    if (remoteBundle) {
      try {
        const parsed = JSON.parse(remoteBundle.value) as {
          templates?: NoteTemplate[];
          tombstones?: Record<string, string>;
        };
        const mergedMap = new Map<string, NoteTemplate>(localTemplates.map((t) => [t.id, t]));
        const mergedTombstones: Record<string, string> = { ...localTombstones };

        for (const [tid, delAt] of Object.entries(parsed.tombstones ?? {})) {
          const curT = mergedMap.get(tid);
          if (!mergedTombstones[tid] || delAt > mergedTombstones[tid]!) {
            mergedTombstones[tid] = delAt;
          }
          if (curT && delAt >= curT.updatedAt) {
            mergedMap.delete(tid);
            templatesUpdated = true;
          }
        }
        for (const rt of parsed.templates ?? []) {
          const delAt = mergedTombstones[rt.id];
          if (delAt && delAt >= rt.updatedAt) continue;
          const lt = mergedMap.get(rt.id);
          if (!lt || rt.updatedAt > lt.updatedAt) {
            mergedMap.set(rt.id, rt);
            templatesUpdated = true;
          }
        }
        const mergedList = Array.from(mergedMap.values());
        templateRepository.replaceAllRaw(mergedList, mergedTombstones);
        const serialized = JSON.stringify({
          templates: mergedList,
          tombstones: mergedTombstones,
        });
        if (serialized !== remoteBundle.value) {
          prefsToPush.push({
            user_id: userId,
            key: TEMPLATES_BUNDLE_PREF_KEY,
            value: serialized,
            updated_at: new Date().toISOString(),
          });
        }
      } catch {
        // ignore invalid bundle
      }
    } else {
      prefsToPush.push({
        user_id: userId,
        key: TEMPLATES_BUNDLE_PREF_KEY,
        value: JSON.stringify({ templates: localTemplates, tombstones: localTombstones }),
        updated_at: new Date().toISOString(),
      });
    }
  }

  // 5) Tasks fallback if tasks table does not exist yet
  if (state.needTasksFallback) {
    const localTasks = loadSyncedTasks([]);
    const localMeta = loadTasksMeta();
    const remoteBundle = remotePrefsMap.get(TASKS_BUNDLE_PREF_KEY);
    if (
      remoteBundle &&
      (!localMeta.updatedAt || (remoteBundle.updatedAt && remoteBundle.updatedAt > localMeta.updatedAt))
    ) {
      try {
        const parsed = JSON.parse(remoteBundle.value) as {
          tasks?: SyncedTaskItem[];
          tombstones?: TaskTombstoneMap;
          updatedAt?: string;
        };
        if (Array.isArray(parsed.tasks)) {
          localStorage.setItem(TASKS_STORAGE_KEY, JSON.stringify(parsed.tasks));
          localStorage.setItem(
            TASKS_META_KEY,
            JSON.stringify({
              tombstones: parsed.tombstones ?? {},
              updatedAt: parsed.updatedAt ?? remoteBundle.updatedAt ?? new Date().toISOString(),
            })
          );
          tasksUpdated = true;
        }
      } catch {
        // ignore
      }
    } else if (localMeta.updatedAt || localTasks.length > 0) {
      const serialized = JSON.stringify({
        tasks: localTasks,
        tombstones: localMeta.tombstones,
        updatedAt: localMeta.updatedAt || new Date().toISOString(),
      });
      if (serialized !== (remoteBundle?.value ?? '')) {
        prefsToPush.push({
          user_id: userId,
          key: TASKS_BUNDLE_PREF_KEY,
          value: serialized,
          updated_at: localMeta.updatedAt || new Date().toISOString(),
        });
      }
    }
  }

  if (prefsToPush.length > 0) {
    let res = await upsertRowsWithFallback(supabase, 'prefs', prefsToPush, 'user_id,key', 'key');
    if (res.error && isMissingColumnError(res.error, 'updated_at')) {
      const noTs = prefsToPush.map(({ user_id, key, value }) => ({ user_id, key, value }));
      res = await upsertRowsWithFallback(supabase, 'prefs', noTs, 'user_id,key', 'key');
    }
    if (res.error) throw new Error(res.error.message);
  }

  return { prefsUpdated, templatesUpdated, tasksUpdated, scratchUpdated, notesUpdated };
}

async function syncTemplates(
  supabase: SupabaseClient,
  userId: string
): Promise<{ updated: boolean; tableMissing: boolean }> {
  const { data: remoteRows, error } = await supabase
    .from('note_templates')
    .select(
      'id, name, category, description, content, tags, is_built_in, is_deleted, created_at, updated_at'
    )
    .eq('user_id', userId);

  if (error) {
    if (isMissingTableError(error)) {
      return { updated: false, tableMissing: true };
    }
    throw new Error(error.message);
  }

  const localList = templateRepository.getAllRaw();
  const tombstones = templateRepository.getTombstones();
  const localById = new Map<string, NoteTemplate>(localList.map((t) => [t.id, t]));
  const remoteById = new Map((remoteRows ?? []).map((r) => [String(r.id), r]));
  let updated = false;

  for (const r of remoteRows ?? []) {
    const id = String(r.id);
    const remoteUpdatedAt = String(r.updated_at ?? '');
    const remoteDeleted = Number(r.is_deleted ?? 0) === 1;
    const local = localById.get(id);
    const localDelAt = tombstones[id];

    if (remoteDeleted) {
      if (!localDelAt || remoteUpdatedAt >= localDelAt) {
        tombstones[id] = remoteUpdatedAt;
      }
      if (local && remoteUpdatedAt >= local.updatedAt) {
        localById.delete(id);
        updated = true;
      }
    } else {
      if (localDelAt && localDelAt > remoteUpdatedAt) continue;
      if (localDelAt) delete tombstones[id];

      if (!local || remoteUpdatedAt > local.updatedAt) {
        localById.set(id, {
          id,
          name: String(r.name ?? 'Untitled Template'),
          category: String(r.category ?? 'Custom') as NoteTemplate['category'],
          description: String(r.description ?? ''),
          content: String(r.content ?? ''),
          tags: parseTagsArray(r.tags),
          isBuiltIn: Number(r.is_built_in ?? 0) === 1,
          createdAt: String(r.created_at ?? remoteUpdatedAt),
          updatedAt: remoteUpdatedAt,
        });
        updated = true;
      }
    }
  }

  const mergedList = Array.from(localById.values());
  templateRepository.replaceAllRaw(mergedList, tombstones);

  const toPush: Array<Record<string, unknown>> = [];
  for (const t of mergedList) {
    const remote = remoteById.get(t.id);
    if (
      !remote ||
      Number(remote.is_deleted ?? 0) === 1 ||
      t.updatedAt > String(remote.updated_at ?? '')
    ) {
      toPush.push({
        id: t.id,
        user_id: userId,
        name: t.name,
        category: t.category,
        description: t.description,
        content: t.content,
        tags: JSON.stringify(t.tags),
        is_built_in: t.isBuiltIn ? 1 : 0,
        is_deleted: 0,
        created_at: t.createdAt,
        updated_at: t.updatedAt,
      });
    }
  }
  for (const [delId, delAt] of Object.entries(tombstones)) {
    if (localById.has(delId)) continue;
    const remote = remoteById.get(delId);
    if (!remote || Number(remote.is_deleted ?? 0) !== 1 || delAt > String(remote.updated_at ?? '')) {
      toPush.push({
        id: delId,
        user_id: userId,
        name: String(remote?.name ?? 'Deleted'),
        category: String(remote?.category ?? 'Custom'),
        description: '',
        content: '',
        tags: '[]',
        is_built_in: Number(remote?.is_built_in ?? 0),
        is_deleted: 1,
        created_at: String(remote?.created_at ?? delAt),
        updated_at: delAt,
      });
    }
  }

  if (toPush.length > 0) {
    const { error: upsertErr } = await upsertRowsWithFallback(
      supabase,
      'note_templates',
      toPush,
      'user_id,id',
      'id'
    );
    if (upsertErr) throw new Error(upsertErr.message);
  }

  return { updated, tableMissing: false };
}

async function syncTasks(
  supabase: SupabaseClient,
  userId: string
): Promise<{ updated: boolean; tableMissing: boolean }> {
  const { data: remoteRows, error } = await supabase
    .from('tasks')
    .select('id, label, source_note, done, updated_at, is_deleted')
    .eq('user_id', userId);

  if (error) {
    if (isMissingTableError(error)) {
      return { updated: false, tableMissing: true };
    }
    throw new Error(error.message);
  }

  const hasLocalTasksRaw = localStorage.getItem(TASKS_STORAGE_KEY) !== null;
  const localList = loadSyncedTasks([]);
  const meta = loadTasksMeta();
  const localById = new Map<number, SyncedTaskItem>(localList.map((t) => [t.id, t]));
  const remoteById = new Map((remoteRows ?? []).map((r) => [Number(r.id), r]));
  let updated = false;

  if (!hasLocalTasksRaw && (remoteRows ?? []).length > 0) {
    updated = true;
  }

  for (const r of remoteRows ?? []) {
    const id = Number(r.id);
    const remoteUpdatedAt = String(r.updated_at ?? '');
    const remoteDeleted = Number(r.is_deleted ?? 0) === 1;
    const local = localById.get(id);
    const localDelAt = meta.tombstones[String(id)];

    if (remoteDeleted) {
      if (!localDelAt || remoteUpdatedAt >= localDelAt) {
        meta.tombstones[String(id)] = remoteUpdatedAt;
      }
      if (local && remoteUpdatedAt >= (local.updatedAt ?? '')) {
        localById.delete(id);
        updated = true;
      }
    } else {
      if (localDelAt && localDelAt > remoteUpdatedAt) continue;
      if (localDelAt) delete meta.tombstones[String(id)];

      if (!local || remoteUpdatedAt > (local.updatedAt ?? '')) {
        localById.set(id, {
          id,
          label: String(r.label ?? ''),
          sourceNote: String(r.source_note ?? ''),
          done: Number(r.done ?? 0) === 1,
          updatedAt: remoteUpdatedAt,
        });
        updated = true;
      }
    }
  }

  const merged = Array.from(localById.values());
  if (updated || hasLocalTasksRaw) {
    localStorage.setItem(TASKS_STORAGE_KEY, JSON.stringify(merged));
    localStorage.setItem(TASKS_META_KEY, JSON.stringify(meta));
  }

  const toPush: Array<Record<string, unknown>> = [];
  for (const t of merged) {
    const remote = remoteById.get(t.id);
    const ts = t.updatedAt ?? meta.updatedAt ?? new Date().toISOString();
    if (!remote || Number(remote.is_deleted ?? 0) === 1 || ts > String(remote.updated_at ?? '')) {
      toPush.push({
        id: t.id,
        user_id: userId,
        label: t.label,
        source_note: t.sourceNote,
        done: t.done ? 1 : 0,
        updated_at: ts,
        is_deleted: 0,
      });
    }
  }
  for (const [delIdStr, delAt] of Object.entries(meta.tombstones)) {
    const delId = Number(delIdStr);
    if (!Number.isFinite(delId) || localById.has(delId)) continue;
    const remote = remoteById.get(delId);
    if (!remote || Number(remote.is_deleted ?? 0) !== 1 || delAt > String(remote.updated_at ?? '')) {
      toPush.push({
        id: delId,
        user_id: userId,
        label: String(remote?.label ?? 'Deleted task'),
        source_note: String(remote?.source_note ?? ''),
        done: 0,
        updated_at: delAt,
        is_deleted: 1,
      });
    }
  }

  if (toPush.length > 0) {
    const { error: upsertErr } = await upsertRowsWithFallback(
      supabase,
      'tasks',
      toPush,
      'user_id,id',
      'id'
    );
    if (upsertErr) throw new Error(upsertErr.message);
  }

  return { updated, tableMissing: false };
}

async function runFullSyncInternal(userId: string): Promise<boolean> {
  const supabase = getSupabase();
  if (!supabase) return false;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    emitSyncState({
      userId,
      status: 'offline',
      pendingCount: countPendingLocalItems(),
    });
    return false;
  }

  const prevUser = localStorage.getItem(LAST_SYNC_USER_KEY);
  if (prevUser && prevUser !== userId) {
    clearWorkspaceLocalStorage();
  }
  localStorage.setItem(LAST_SYNC_USER_KEY, userId);

  emitSyncState({
    userId,
    status: 'syncing',
    lastError: null,
    pendingCount: countPendingLocalItems(),
  });

  try {
    const [foldersRes, notesRes, eventsRes, templatesRes, tasksRes] = await Promise.all([
      syncFolders(supabase, userId),
      syncNotes(supabase, userId),
      syncEvents(supabase, userId),
      syncTemplates(supabase, userId),
      syncTasks(supabase, userId),
    ]);

    // Pull prefs (with optional updated_at fallback)
    const prefsQuery = await supabase
      .from('prefs')
      .select('key, value, updated_at')
      .eq('user_id', userId);

    let remotePrefRows: Array<{ key: unknown; value: unknown; updated_at?: unknown }> = [];
    if (prefsQuery.error && isMissingColumnError(prefsQuery.error, 'updated_at')) {
      const legacyPrefs = await supabase.from('prefs').select('key, value').eq('user_id', userId);
      if (legacyPrefs.error) throw new Error(legacyPrefs.error.message);
      remotePrefRows = (legacyPrefs.data ?? []).map((p) => ({
        key: p.key,
        value: p.value,
        updated_at: '',
      }));
    } else if (prefsQuery.error) {
      throw new Error(prefsQuery.error.message);
    } else {
      remotePrefRows = prefsQuery.data ?? [];
    }

    const remotePrefsMap = new Map<string, { value: string; updatedAt: string }>();
    for (const row of remotePrefRows) {
      remotePrefsMap.set(String(row.key), {
        value: String(row.value ?? ''),
        updatedAt: String(row.updated_at ?? ''),
      });
    }

    const prefsSync = await syncTemplatesAndTasksViaPrefs(supabase, userId, remotePrefsMap, {
      needTemplateFallback: templatesRes.tableMissing,
      needTasksFallback: tasksRes.tableMissing,
      supportsNotePinnedCol: notesRes.supportsPinnedColumn,
      supportsNoteArchivedCol: notesRes.supportsArchivedColumn,
    });

    setPendingConflicts(notesRes.conflicts);

    emitSyncRefresh({
      foldersUpdated: foldersRes.updated,
      notesUpdated: notesRes.updated || prefsSync.notesUpdated,
      eventsUpdated: eventsRes.updated,
      prefsUpdated: prefsSync.prefsUpdated,
      templatesUpdated: templatesRes.updated || prefsSync.templatesUpdated,
      tasksUpdated: tasksRes.updated || prefsSync.tasksUpdated,
      scratchUpdated: prefsSync.scratchUpdated,
    });

    emitSyncState({
      userId,
      status: 'synced',
      lastSyncedAt: new Date().toISOString(),
      lastError: null,
      pendingCount: countPendingLocalItems(),
      conflictCount: notesRes.conflicts.length,
    });
    return true;
  } catch (err) {
    const isOfflineErr = typeof navigator !== 'undefined' && navigator.onLine === false;
    emitSyncState({
      userId,
      status: isOfflineErr ? 'offline' : 'error',
      lastError: isOfflineErr ? null : err instanceof Error ? err.message : 'Sync failed',
      pendingCount: countPendingLocalItems(),
    });
    return false;
  }
}

export async function resolveNoteConflict(
  uuid: string,
  choice: ConflictResolutionChoice
): Promise<boolean> {
  const conflict = pendingConflicts.find((c) => c.uuid === uuid);
  if (!conflict) return false;

  const rows = noteRepository.getAllRowsRaw();
  const idx = rows.findIndex((n) => n.uuid === uuid);
  const draftMap = readDraftMap();
  const activeDraft = idx !== -1 ? draftMap.get(rows[idx]!.id) : undefined;
  const nowMs = Date.now();
  const remoteMs = Date.parse(conflict.remote.updatedAt);
  const bumpIso = new Date(
    Math.max(nowMs, Number.isFinite(remoteMs) ? remoteMs + 1 : nowMs)
  ).toISOString();

  if (idx !== -1) {
    const cur = rows[idx]!;
    if (choice === 'local') {
      const localTitle = activeDraft?.title || conflict.local.title || cur.title;
      const localContent = activeDraft ? activeDraft.content : conflict.local.content;
      rows[idx] = {
        ...cur,
        title: localTitle,
        content: localContent,
        tags: JSON.stringify(conflict.local.tags),
        folder_id: conflict.local.folderId,
        is_pinned: conflict.local.isPinned ? 1 : 0,
        is_archived: conflict.local.isArchived ? 1 : 0,
        is_deleted: conflict.local.isDeleted ? 1 : 0,
        updated_at: bumpIso,
        base_updated_at: conflict.remote.updatedAt,
        is_synced: 0,
      };
      clearDraftById(cur.id);
    } else if (choice === 'remote') {
      rows[idx] = {
        ...cur,
        title: conflict.remote.title,
        content: conflict.remote.content,
        tags: JSON.stringify(conflict.remote.tags),
        folder_id: conflict.remote.folderId,
        is_pinned: conflict.remote.isPinned ? 1 : 0,
        is_archived: conflict.remote.isArchived ? 1 : 0,
        is_deleted: conflict.remote.isDeleted ? 1 : 0,
        updated_at: conflict.remote.updatedAt,
        base_updated_at: conflict.remote.updatedAt,
        is_synced: 1,
      };
      clearDraftById(cur.id);
    } else {
      // 'both': apply remote to original uuid, and save local version as a brand new note copy.
      const nextId = rows.reduce((max, n) => Math.max(max, n.id), 0) + 1;
      const localTitle = activeDraft?.title || conflict.local.title || cur.title;
      const localContent = activeDraft ? activeDraft.content : conflict.local.content;

      rows[idx] = {
        ...cur,
        title: conflict.remote.title,
        content: conflict.remote.content,
        tags: JSON.stringify(conflict.remote.tags),
        folder_id: conflict.remote.folderId,
        is_pinned: conflict.remote.isPinned ? 1 : 0,
        is_archived: conflict.remote.isArchived ? 1 : 0,
        is_deleted: conflict.remote.isDeleted ? 1 : 0,
        updated_at: conflict.remote.updatedAt,
        base_updated_at: conflict.remote.updatedAt,
        is_synced: 1,
      };

      if (!conflict.local.isDeleted) {
        rows.unshift({
          id: nextId,
          uuid: makeUuid(),
          title: `${localTitle || 'Untitled'} (Conflict copy)`,
          content: localContent,
          tags: JSON.stringify(conflict.local.tags),
          folder_id: conflict.local.folderId,
          is_pinned: conflict.local.isPinned ? 1 : 0,
          is_archived: conflict.local.isArchived ? 1 : 0,
          created_at: nowIsoFromMs(nowMs),
          updated_at: bumpIso,
          is_deleted: 0,
          is_synced: 0,
        });
      }
      clearDraftById(cur.id);
    }

    noteRepository.replaceAllRowsRaw(rows);
  }

  setPendingConflicts(pendingConflicts.filter((c) => c.uuid !== uuid));

  emitSyncRefresh({
    notesUpdated: true,
    foldersUpdated: false,
    eventsUpdated: false,
    prefsUpdated: false,
    templatesUpdated: false,
    tasksUpdated: false,
    scratchUpdated: false,
  });

  await syncNow();
  return true;
}

function nowIsoFromMs(ms: number): string {
  return new Date(ms).toISOString();
}

export async function syncNow(): Promise<boolean> {
  if (!activeUserId || !isSupabaseConfigured()) return false;
  if (syncInFlight) {
    resyncRequested = true;
    return syncInFlight;
  }

  syncInFlight = (async () => {
    let ok = true;
    do {
      resyncRequested = false;
      if (!activeUserId) break;
      ok = await runFullSyncInternal(activeUserId);
    } while (resyncRequested && activeUserId);
    return ok;
  })().finally(() => {
    syncInFlight = null;
  });

  return syncInFlight;
}

export function scheduleWorkspaceSync(delayMs = DEBOUNCE_PUSH_MS): void {
  if (!activeUserId || !isSupabaseConfigured()) return;
  emitSyncState({ pendingCount: countPendingLocalItems() });
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void syncNow();
  }, delayMs);
}

function schedulePullSync(): void {
  if (!activeUserId || !isSupabaseConfigured()) return;
  if (pullTimer) clearTimeout(pullTimer);
  pullTimer = setTimeout(() => {
    pullTimer = null;
    void syncNow();
  }, DEBOUNCE_PULL_MS);
}

export function startWorkspaceSync(userId: string): void {
  if (!isSupabaseConfigured()) return;
  const supabase = getSupabase();
  if (!supabase) return;

  if (activeUserId === userId && realtimeChannel) {
    void syncNow();
    return;
  }

  stopWorkspaceSync(false);
  activeUserId = userId;
  emitSyncState({ userId, status: 'syncing', lastError: null });

  unregisterDirtyListener = registerSyncDirtyListener(() => {
    scheduleWorkspaceSync(DEBOUNCE_PUSH_MS);
  });

  const channel = supabase.channel(`workspace-sync-${userId}`);
  const tables = ['notes', 'folders', 'events', 'prefs', 'note_templates', 'tasks'];
  tables.forEach((table) => {
    channel.on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table,
        filter: `user_id=eq.${userId}`,
      },
      () => {
        schedulePullSync();
      }
    );
  });
  channel.subscribe();
  realtimeChannel = channel;

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const onOnline = () => void syncNow();
    const onOffline = () => {
      emitSyncState({
        userId,
        status: 'offline',
        pendingCount: countPendingLocalItems(),
      });
    };
    const onFocus = () => void syncNow();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncNow();
      } else {
        if (pushTimer) {
          clearTimeout(pushTimer);
          pushTimer = null;
        }
        void syncNow();
      }
    };
    const onPageHide = () => {
      if (pushTimer) {
        clearTimeout(pushTimer);
        pushTimer = null;
      }
      void syncNow();
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);

    lifecycleCleanup = () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }

  void syncNow();
}

export function stopWorkspaceSync(resetUserState = true): void {
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  if (pullTimer) {
    clearTimeout(pullTimer);
    pullTimer = null;
  }
  if (unregisterDirtyListener) {
    unregisterDirtyListener();
    unregisterDirtyListener = null;
  }
  if (lifecycleCleanup) {
    lifecycleCleanup();
    lifecycleCleanup = null;
  }
  if (realtimeChannel) {
    const supabase = getSupabase();
    if (supabase) {
      void supabase.removeChannel(realtimeChannel);
    }
    realtimeChannel = null;
  }
  if (resetUserState) {
    activeUserId = null;
    setPendingConflicts([]);
    emitSyncState({
      userId: null,
      status: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'idle',
      lastError: null,
      pendingCount: 0,
      conflictCount: 0,
    });
  }
}
