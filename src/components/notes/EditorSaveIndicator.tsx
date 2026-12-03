import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Cloud, CloudOff, Laptop } from 'lucide-react';
import { noteRepository } from '../../db/storage';
import {
  subscribeSyncConflicts,
  subscribeSyncState,
  syncNow,
  type CloudSyncSnapshot,
  type NoteConflict,
} from '../../db/supabaseSync';
import type { AutoSaveStatus } from '../../hooks/useNoteAutoSave';
import { Radius, Typography, type Theme } from '../../theme';

function formatSavedTime(ts: number | null): string {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatCloudSyncTime(iso: string | null): string {
  if (!iso) return 'Not synced yet';
  const diffSec = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 10) return 'Synced just now';
  if (diffSec < 60) return `Synced ${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `Synced ${diffMin}m ago`;
  return `Synced at ${new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}

export function EditorSaveIndicator({
  noteUuid,
  noteUpdatedAt,
  noteIsSyncedProp,
  saveStatus,
  lastSavedAt,
  theme,
  onSaveNow,
  onOpenSyncConflicts,
  compact = false,
}: {
  noteUuid: string;
  noteUpdatedAt: string;
  noteIsSyncedProp: boolean;
  saveStatus: AutoSaveStatus;
  lastSavedAt?: number | null;
  theme: Theme;
  onSaveNow?: () => void;
  onOpenSyncConflicts?: () => void;
  compact?: boolean;
}) {
  const [syncSnapshot, setSyncSnapshot] = useState<CloudSyncSnapshot | null>(null);
  const [conflicts, setConflicts] = useState<NoteConflict[]>([]);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [hoveredPart, setHoveredPart] = useState<'local' | 'cloud' | null>(null);

  useEffect(() => {
    const unsubSync = subscribeSyncState(setSyncSnapshot);
    const unsubConflicts = subscribeSyncConflicts(setConflicts);
    return () => {
      unsubSync();
      unsubConflicts();
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const noteSyncedInStorage = useMemo(() => {
    void noteUpdatedAt;
    void noteIsSyncedProp;
    void syncSnapshot;
    void saveStatus;
    return noteRepository.isNoteSyncedByUuid(noteUuid);
  }, [noteUuid, noteUpdatedAt, noteIsSyncedProp, syncSnapshot, saveStatus]);

  const isLight = theme.name === 'Light' || theme.name === 'B&W';
  const greenColor = isLight ? '#16a34a' : '#22c55e';
  const amberColor = isLight ? '#d97706' : '#f59e0b';

  // --- Local Save Status ---
  const isLocalSaving = saveStatus === 'saving';
  const isLocalJustSaved = saveStatus === 'saved';
  const localDotColor = isLocalSaving ? amberColor : greenColor;
  const localLabel = isLocalSaving
    ? compact
      ? 'Saving…'
      : 'Saving locally…'
    : isLocalJustSaved
      ? compact
        ? 'Saved'
        : 'Saved locally'
      : compact
        ? 'Local'
        : 'Saved locally';

  const savedAtLabel = formatSavedTime(lastSavedAt ?? null);
  const localTooltip = isLocalSaving
    ? 'Draft backed up instantly on this device; committing to local storage… Click to save now.'
    : savedAtLabel
      ? `Saved locally on this device at ${savedAtLabel}`
      : 'Local-first: changes are always stored immediately on this device';

  const canFlushLocal = isLocalSaving && Boolean(onSaveNow);

  // --- Cloud Sync Status ---
  const configured = syncSnapshot?.configured ?? false;
  const userId = syncSnapshot?.userId ?? null;
  const syncStatus = syncSnapshot?.status ?? 'idle';
  const hasNoteConflict = conflicts.some((c) => c.uuid === noteUuid);
  const hasWorkspaceConflict = (syncSnapshot?.conflictCount ?? 0) > 0;
  const hasPendingLocalChanges = isLocalSaving || !noteSyncedInStorage;

  let cloudColor = theme.textMuted;
  let cloudPulse = false;
  let cloudLabel = compact ? 'Local' : 'Local only';
  let cloudTooltip = 'Local-only mode — notes stay on this device';
  let cloudIcon: 'cloud' | 'off' | 'conflict' = 'off';
  let cloudClickable = false;

  if (hasNoteConflict) {
    cloudColor = amberColor;
    cloudPulse = true;
    cloudIcon = 'conflict';
    cloudLabel = compact ? 'Conflict' : 'Cloud conflict';
    cloudTooltip = 'This note has conflicting local and cloud edits — click to resolve';
    cloudClickable = Boolean(onOpenSyncConflicts);
  } else if (!configured || !userId) {
    cloudColor = theme.textMuted;
    cloudIcon = 'off';
    cloudLabel = !configured
      ? compact
        ? 'Local only'
        : 'Local only'
      : compact
        ? 'Cloud off'
        : 'Cloud off';
    cloudTooltip = !configured
      ? 'Local-first workspace — cloud sync is not configured'
      : 'Sign in to back up and sync this note to the cloud';
  } else if (!isOnline || syncStatus === 'offline') {
    cloudColor = hasPendingLocalChanges ? amberColor : theme.textMuted;
    cloudIcon = 'off';
    cloudLabel = hasPendingLocalChanges
      ? compact
        ? 'Queued'
        : 'Offline · Queued'
      : 'Offline';
    cloudTooltip = hasPendingLocalChanges
      ? 'Offline — changes are saved locally and queued for cloud sync'
      : 'Offline — changes are saved locally until reconnected';
  } else if (syncStatus === 'error') {
    cloudColor = theme.error;
    cloudIcon = 'off';
    cloudLabel = compact ? 'Error' : 'Cloud error';
    cloudTooltip = syncSnapshot?.lastError
      ? `Cloud sync failed: ${syncSnapshot.lastError}. Click to retry.`
      : 'Cloud sync failed. Click to retry.';
    cloudClickable = true;
  } else if (syncStatus === 'syncing') {
    cloudColor = amberColor;
    cloudPulse = true;
    cloudIcon = 'cloud';
    cloudLabel = compact ? 'Syncing…' : 'Syncing cloud…';
    cloudTooltip = 'Uploading local changes to the cloud…';
  } else if (hasPendingLocalChanges) {
    cloudColor = amberColor;
    cloudPulse = false;
    cloudIcon = 'cloud';
    cloudLabel = compact ? 'Queued' : 'Queued for cloud';
    cloudTooltip = 'Saved on device — queued for cloud sync. Click to sync now.';
    cloudClickable = true;
  } else if (hasWorkspaceConflict) {
    cloudColor = amberColor;
    cloudPulse = true;
    cloudIcon = 'conflict';
    cloudLabel = compact ? 'Conflict' : 'Workspace conflict';
    cloudTooltip = 'Another note has a sync conflict — click to review';
    cloudClickable = Boolean(onOpenSyncConflicts);
  } else {
    cloudColor = greenColor;
    cloudIcon = 'cloud';
    cloudLabel = compact ? 'Cloud' : 'Synced to cloud';
    cloudTooltip = `${formatCloudSyncTime(syncSnapshot?.lastSyncedAt ?? null)} · Click to sync now`;
    cloudClickable = true;
  }

  const handleCloudClick = () => {
    if ((hasNoteConflict || hasWorkspaceConflict) && onOpenSyncConflicts) {
      onOpenSyncConflicts();
      return;
    }
    if (!cloudClickable) return;
    if (isLocalSaving) {
      onSaveNow?.();
    }
    void syncNow();
  };

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`Save status: ${localLabel}, ${cloudLabel}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        height: 28,
        padding: '0 4px',
        borderRadius: Radius.md,
        border: `1px solid ${theme.border}`,
        backgroundColor: theme.surface,
        minWidth: 0,
        maxWidth: '100%',
        overflow: 'hidden',
        flexShrink: 1,
      }}
    >
      <button
        type="button"
        onClick={canFlushLocal ? onSaveNow : undefined}
        disabled={!canFlushLocal}
        onMouseEnter={() => setHoveredPart('local')}
        onMouseLeave={() => setHoveredPart((p) => (p === 'local' ? null : p))}
        title={localTooltip}
        aria-label={`Local storage: ${localLabel}`}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          height: 22,
          padding: compact ? '0 6px' : '0 8px',
          borderRadius: Radius.sm,
          border: 'none',
          backgroundColor: hoveredPart === 'local' && canFlushLocal ? theme.pillBg : 'transparent',
          color: isLocalSaving || isLocalJustSaved ? theme.text : theme.textMuted,
          cursor: canFlushLocal ? 'pointer' : 'default',
          whiteSpace: 'nowrap',
          flexShrink: 0,
          transition: 'background-color 140ms ease, color 140ms ease',
        }}
      >
        <Laptop size={12} color={isLocalSaving ? amberColor : theme.textMuted} style={{ flexShrink: 0 }} />
        <span
          aria-hidden="true"
          className={isLocalSaving ? 'sync-pulse-dot' : undefined}
          style={{
            width: 6,
            height: 6,
            borderRadius: '9999px',
            backgroundColor: localDotColor,
            flexShrink: 0,
            transition: 'background-color 160ms ease',
          }}
        />
        <span
          style={{
            ...Typography.app.caption,
            fontSize: 11.5,
            fontWeight: isLocalSaving || isLocalJustSaved ? 600 : 500,
            lineHeight: '16px',
            color: 'inherit',
          }}
        >
          {localLabel}
        </span>
        {isLocalJustSaved ? (
          <Check size={11} color={greenColor} style={{ flexShrink: 0 }} />
        ) : null}
      </button>

      <span
        aria-hidden="true"
        style={{
          width: 1,
          height: 13,
          backgroundColor: theme.border,
          flexShrink: 0,
          margin: '0 2px',
        }}
      />

      <button
        type="button"
        onClick={handleCloudClick}
        disabled={!cloudClickable}
        onMouseEnter={() => setHoveredPart('cloud')}
        onMouseLeave={() => setHoveredPart((p) => (p === 'cloud' ? null : p))}
        title={cloudTooltip}
        aria-label={`Cloud sync: ${cloudLabel}. ${cloudTooltip}`}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          height: 22,
          padding: compact ? '0 6px' : '0 8px',
          borderRadius: Radius.sm,
          border: 'none',
          backgroundColor: hoveredPart === 'cloud' && cloudClickable ? theme.pillBg : 'transparent',
          color:
            hasNoteConflict || syncStatus === 'error' || syncStatus === 'syncing'
              ? theme.text
              : theme.textMuted,
          cursor: cloudClickable ? 'pointer' : 'default',
          whiteSpace: 'nowrap',
          minWidth: 0,
          overflow: 'hidden',
          transition: 'background-color 140ms ease, color 140ms ease',
        }}
      >
        {cloudIcon === 'conflict' ? (
          <AlertTriangle size={12} color={cloudColor} style={{ flexShrink: 0 }} />
        ) : cloudIcon === 'off' ? (
          <CloudOff size={12} color={cloudColor} style={{ flexShrink: 0 }} />
        ) : (
          <Cloud size={12} color={cloudColor} style={{ flexShrink: 0 }} />
        )}
        <span
          aria-hidden="true"
          className={cloudPulse ? 'sync-pulse-dot' : undefined}
          style={{
            width: 6,
            height: 6,
            borderRadius: '9999px',
            backgroundColor: cloudColor,
            flexShrink: 0,
            transition: 'background-color 160ms ease',
          }}
        />
        <span
          style={{
            ...Typography.app.caption,
            fontSize: 11.5,
            fontWeight:
              hasNoteConflict || syncStatus === 'error' || syncStatus === 'syncing' ? 600 : 500,
            lineHeight: '16px',
            color: 'inherit',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {cloudLabel}
        </span>
      </button>
    </div>
  );
}
