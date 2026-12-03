import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Cloud, Copy, Laptop, X } from 'lucide-react';
import type { ConflictResolutionChoice, NoteConflict } from '../../db/supabaseSync';
import { Radius, Typography, surfaceTheme, type Theme } from '../../theme';

function formatTimestamp(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Unknown time';
  return new Date(ms).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function summarizeLength(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '0 words';
  const words = trimmed.split(/\s+/).length;
  const lines = text.split('\n').length;
  return `${words} ${words === 1 ? 'word' : 'words'} · ${lines} ${lines === 1 ? 'line' : 'lines'}`;
}

export function ConflictResolutionModal({
  visible,
  theme,
  conflicts,
  onResolve,
  onDismiss,
}: {
  visible: boolean;
  theme: Theme;
  conflicts: NoteConflict[];
  onResolve: (uuid: string, choice: ConflictResolutionChoice) => Promise<void> | void;
  onDismiss: () => void;
}) {
  const ink = surfaceTheme(theme);
  const [resolving, setResolving] = useState<ConflictResolutionChoice | null>(null);
  const [isNarrow, setIsNarrow] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 720 : false
  );

  useEffect(() => {
    const onResize = () => setIsNarrow(window.innerWidth < 720);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !resolving) {
        e.stopPropagation();
        onDismiss();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [visible, resolving, onDismiss]);

  const conflict = conflicts[0] ?? null;
  if (!visible || !conflict) return null;

  const isLight = theme.name === 'Light' || theme.name === 'B&W';
  const amberAccent = isLight ? '#d97706' : '#f59e0b';
  const titlesDiffer = conflict.local.title.trim() !== conflict.remote.title.trim();

  const handleChoose = async (choice: ConflictResolutionChoice) => {
    if (resolving) return;
    setResolving(choice);
    try {
      await onResolve(conflict.uuid, choice);
    } finally {
      setResolving(null);
    }
  };

  const renderVersionColumn = ({
    kind,
    title,
    subtitle,
    snapshot,
    buttonLabel,
    primary,
  }: {
    kind: 'local' | 'remote';
    title: string;
    subtitle: string;
    snapshot: NoteConflict['local'];
    buttonLabel: string;
    primary?: boolean;
  }) => {
    const isBusy = resolving === kind;
    const disabled = resolving !== null;
    const previewText = snapshot.content.trim();

    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          minWidth: 0,
          padding: 14,
          borderRadius: Radius.lg,
          border: `1px solid ${ink.border}`,
          backgroundColor: theme.background,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            {kind === 'local' ? (
              <Laptop size={15} color={theme.accent} style={{ flexShrink: 0 }} />
            ) : (
              <Cloud size={15} color={amberAccent} style={{ flexShrink: 0 }} />
            )}
            <span style={{ ...Typography.app.bodyStrong, color: ink.text }}>{title}</span>
          </div>
          <span
            style={{
              ...Typography.app.caption,
              color: ink.textMuted,
              fontVariantNumeric: 'tabular-nums',
              whiteSpace: 'nowrap',
            }}
          >
            {subtitle}
          </span>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            gap: 8,
            paddingBottom: 6,
            borderBottom: `1px solid ${ink.border}`,
          }}
        >
          <span
            style={{
              ...Typography.app.bodyStrong,
              color: ink.text,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              minWidth: 0,
            }}
          >
            {snapshot.title || 'Untitled'}
          </span>
          <span
            style={{
              ...Typography.app.caption,
              color: ink.textMuted,
              fontVariantNumeric: 'tabular-nums',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            {snapshot.isDeleted ? 'Deleted' : summarizeLength(snapshot.content)}
          </span>
        </div>

        <div
          style={{
            flex: 1,
            minHeight: 140,
            maxHeight: 220,
            overflowY: 'auto',
            padding: '8px 10px',
            borderRadius: Radius.md,
            backgroundColor: theme.surface,
            color: snapshot.isDeleted || !previewText ? ink.textMuted : ink.text,
            fontSize: 13,
            lineHeight: '19px',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          {snapshot.isDeleted
            ? 'This note was moved to trash on this version.'
            : previewText || '(Empty note)'}
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={() => void handleChoose(kind)}
          style={{
            height: 40,
            padding: '0 14px',
            borderRadius: Radius.button,
            border: primary ? 'none' : `1px solid ${ink.border}`,
            backgroundColor: primary ? theme.accent : theme.surface,
            color: primary ? theme.accentText : ink.text,
            cursor: disabled ? 'default' : 'pointer',
            opacity: disabled && !isBusy ? 0.6 : 1,
            whiteSpace: 'nowrap',
            ...Typography.app.bodyStrong,
          }}
        >
          {isBusy ? 'Applying…' : buttonLabel}
        </button>
      </div>
    );
  };

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1150,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: isNarrow ? 12 : 24,
        backgroundColor: theme.scrim,
        backdropFilter: 'blur(4px)',
      }}
      onClick={() => {
        if (!resolving) onDismiss();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Resolve note sync conflict"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 760,
          maxHeight: '90dvh',
          overflowY: 'auto',
          backgroundColor: theme.surfaceRaised,
          border: `1px solid ${ink.border}`,
          borderRadius: Radius.modal,
          padding: isNarrow ? 16 : 22,
          boxShadow: `0 18px 48px ${theme.shadow}`,
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ ...Typography.app.cardHeader, color: ink.text }}>
                Offline edit conflict
              </span>
              {conflicts.length > 1 ? (
                <span
                  style={{
                    ...Typography.app.caption,
                    color: ink.textMuted,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  · 1 of {conflicts.length}
                </span>
              ) : null}
            </div>
            <p style={{ ...Typography.app.body, color: ink.textMuted, margin: 0 }}>
              {titlesDiffer
                ? 'This note was edited on two devices while offline. Choose which version to keep and sync.'
                : `“${conflict.local.title || 'Untitled'}” was edited on two devices while offline. Choose which version to keep.`}
            </p>
          </div>

          <button
            type="button"
            disabled={resolving !== null}
            onClick={onDismiss}
            aria-label="Decide later"
            style={{
              width: 34,
              height: 34,
              borderRadius: Radius.md,
              border: 'none',
              backgroundColor: 'transparent',
              color: ink.textMuted,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: resolving ? 'default' : 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={18} />
          </button>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isNarrow ? '1fr' : '1fr 1fr',
            gap: 12,
          }}
        >
          {renderVersionColumn({
            kind: 'local',
            title: 'This device',
            subtitle: formatTimestamp(conflict.local.updatedAt),
            snapshot: conflict.local,
            buttonLabel: 'Keep this version',
            primary: true,
          })}
          {renderVersionColumn({
            kind: 'remote',
            title: 'Other device (Cloud)',
            subtitle: formatTimestamp(conflict.remote.updatedAt),
            snapshot: conflict.remote,
            buttonLabel: 'Keep cloud version',
            primary: false,
          })}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            paddingTop: 4,
          }}
        >
          {!conflict.local.isDeleted ? (
            <button
              type="button"
              disabled={resolving !== null}
              onClick={() => void handleChoose('both')}
              style={{
                height: 38,
                padding: '0 14px',
                borderRadius: Radius.button,
                border: `1px solid ${ink.border}`,
                backgroundColor: 'transparent',
                color: ink.text,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                cursor: resolving ? 'default' : 'pointer',
                opacity: resolving && resolving !== 'both' ? 0.6 : 1,
                whiteSpace: 'nowrap',
                ...Typography.app.body,
              }}
            >
              <Copy size={14} />
              <span>{resolving === 'both' ? 'Saving both…' : 'Keep both (save local as copy)'}</span>
            </button>
          ) : (
            <div />
          )}

          <button
            type="button"
            disabled={resolving !== null}
            onClick={onDismiss}
            style={{
              height: 38,
              padding: '0 14px',
              borderRadius: Radius.button,
              border: 'none',
              backgroundColor: 'transparent',
              color: ink.textMuted,
              cursor: resolving ? 'default' : 'pointer',
              whiteSpace: 'nowrap',
              ...Typography.app.body,
            }}
          >
            Decide later
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
