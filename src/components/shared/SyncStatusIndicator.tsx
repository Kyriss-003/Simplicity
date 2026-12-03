import { useEffect, useState } from 'react';
import {
  subscribeSyncState,
  syncNow,
  type CloudSyncSnapshot,
} from '../../db/supabaseSync';
import { useAuthStore } from '../../store/useAuthStore';
import { Radius, Typography, surfaceTheme, type Theme } from '../../theme';

function formatRelativeSyncTime(iso: string | null): string {
  if (!iso) return 'Not synced yet';
  const diffSec = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 10) return 'Synced just now';
  if (diffSec < 60) return `Synced ${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `Synced ${diffMin}m ago`;
  return `Synced at ${new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}

export function SyncStatusIndicator({
  theme,
  onOpenConflicts,
  compact = false,
}: {
  theme: Theme;
  onOpenConflicts?: () => void;
  compact?: boolean;
}) {
  const ink = surfaceTheme(theme);
  const user = useAuthStore((s) => s.user);
  const [snapshot, setSnapshot] = useState<CloudSyncSnapshot | null>(null);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    return subscribeSyncState(setSnapshot);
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

  const isLight = theme.name === 'Light' || theme.name === 'B&W';
  const greenDot = isLight ? '#16a34a' : '#22c55e';
  const amberDot = isLight ? '#d97706' : '#f59e0b';
  const grayDot = ink.textMuted;
  const redDot = theme.error;

  const configured = snapshot?.configured ?? false;
  const userId = snapshot?.userId ?? null;
  const status = snapshot?.status ?? 'idle';
  const conflictCount = snapshot?.conflictCount ?? 0;
  const pendingCount = snapshot?.pendingCount ?? 0;

  let dotColor = grayDot;
  let pulse = false;
  let label = 'Offline';
  let tooltip = 'Offline — changes are saved locally';

  const isLocalOnly = user?.provider === 'local';

  if (isLocalOnly) {
    return null;
  }

  if (conflictCount > 0) {
    dotColor = amberDot;
    pulse = true;
    label = conflictCount > 1 ? `Conflicts (${conflictCount})` : 'Conflict';
    tooltip = `${conflictCount} sync conflict${conflictCount === 1 ? '' : 's'} to review — click to resolve`;
  } else if (!isOnline || status === 'offline') {
    dotColor = grayDot;
    label = 'Offline';
    tooltip =
      pendingCount > 0
        ? `Offline — ${pendingCount} change${pendingCount === 1 ? '' : 's'} queued locally`
        : 'Offline — changes saved locally until reconnected';
  } else if (!configured || !userId) {
    dotColor = grayDot;
    label = 'Offline';
    tooltip = !configured
      ? 'Supabase sync unavailable — local workspace mode'
      : 'Sign in to sync workspace with Supabase';
  } else if (status === 'syncing') {
    dotColor = amberDot;
    pulse = true;
    label = 'Syncing';
    tooltip = 'Syncing workspace with Supabase…';
  } else if (status === 'error') {
    dotColor = redDot;
    label = 'Sync error';
    tooltip = snapshot?.lastError
      ? `Sync failed: ${snapshot.lastError}. Click to retry.`
      : 'Sync failed. Click to retry.';
  } else {
    dotColor = greenDot;
    label = 'Synced';
    tooltip = `${formatRelativeSyncTime(snapshot?.lastSyncedAt ?? null)} with Supabase · Click to sync now`;
  }

  const canSync = configured && Boolean(userId) && isOnline && status !== 'syncing';
  const clickable = conflictCount > 0 || canSync;

  const handleClick = () => {
    if (conflictCount > 0 && onOpenConflicts) {
      onOpenConflicts();
      return;
    }
    if (canSync) {
      void syncNow();
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={!clickable}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      title={tooltip}
      aria-label={`Supabase sync status: ${label}. ${tooltip}`}
      style={{
        height: 28,
        padding: compact ? '0 6px' : '0 8px',
        borderRadius: Radius.md,
        border: 'none',
        backgroundColor: hovered && clickable ? ink.pillBg : 'transparent',
        color: conflictCount > 0 || status === 'error' ? ink.text : ink.textMuted,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        cursor: clickable ? 'pointer' : 'default',
        flexShrink: 0,
        whiteSpace: 'nowrap',
        transition: 'background-color 140ms ease, color 140ms ease',
      }}
    >
      <span
        aria-hidden="true"
        className={pulse ? 'sync-pulse-dot' : undefined}
        style={{
          width: 7,
          height: 7,
          borderRadius: '9999px',
          backgroundColor: dotColor,
          flexShrink: 0,
        }}
      />
      <span
        style={{
          ...Typography.app.caption,
          fontSize: 12,
          fontWeight: conflictCount > 0 || status === 'error' ? 600 : 500,
          lineHeight: '16px',
          color: 'inherit',
        }}
      >
        {label}
      </span>
    </button>
  );
}
