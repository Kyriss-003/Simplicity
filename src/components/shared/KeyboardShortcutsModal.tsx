import { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Keyboard, X } from 'lucide-react';
import { Radius, Typography, surfaceTheme, type Theme } from '../../theme';

export interface ShortcutEntry {
  keys: readonly string[];
  label: string;
  detail: string;
}

export interface ShortcutGroup {
  title: string;
  items: readonly ShortcutEntry[];
}

export function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ??
    navigator.platform ??
    '';
  return /Mac|iPhone|iPad|iPod/i.test(platform);
}

export function buildShortcutGroups(apple = isApplePlatform()): readonly ShortcutGroup[] {
  const mod = apple ? '⌘' : 'Ctrl';
  const alt = apple ? '⌥' : 'Alt';
  const shift = apple ? '⇧' : 'Shift';

  return [
    {
      title: 'Workspace & Actions',
      items: [
        {
          keys: [mod, 'K'],
          label: 'Quick search',
          detail: 'Jump to any note or folder from anywhere.',
        },
        {
          keys: [alt, 'N'],
          label: 'New note',
          detail: 'Create a note in the active folder.',
        },
        {
          keys: [mod, 'S'],
          label: 'Save now',
          detail: 'Flush pending note changes immediately.',
        },
        {
          keys: [mod, '\\'],
          label: 'Toggle sidebar',
          detail: 'Show or hide the workspace navigation rail.',
        },
        {
          keys: [mod, '/'],
          label: 'Keyboard shortcuts',
          detail: 'Open or close this quick reference (also ?).',
        },
        {
          keys: ['Esc'],
          label: 'Dismiss',
          detail: 'Close active modals, menus, search, or drawer.',
        },
      ],
    },
    {
      title: 'Navigation',
      items: [
        {
          keys: [alt, '1'],
          label: 'Overview',
          detail: 'Switch to dashboard cards and scratch pad.',
        },
        {
          keys: [alt, '2'],
          label: 'Notes',
          detail: 'Switch to folders, tabs, and the Markdown editor.',
        },
        {
          keys: [alt, '3'],
          label: 'Agenda',
          detail: 'Switch to calendar events and daily tasks.',
        },
        {
          keys: [alt, '4'],
          label: 'Settings',
          detail: 'Open account, theme, layout, and sync settings.',
        },
      ],
    },
    {
      title: 'Markdown Editor',
      items: [
        {
          keys: [mod, 'B'],
          label: 'Bold',
          detail: 'Wrap or unwrap selection with **.',
        },
        {
          keys: [mod, 'I'],
          label: 'Italic',
          detail: 'Wrap or unwrap selection with *.',
        },
        {
          keys: [mod, 'E'],
          label: 'Inline code',
          detail: 'Toggle backticks around selected text.',
        },
        {
          keys: [mod, 'K'],
          label: 'Insert link',
          detail: 'Format selection as a Markdown link.',
        },
        {
          keys: ['Tab', `${shift}+Tab`],
          label: 'Indent or outdent',
          detail: 'Shift selected lines or insert spaces.',
        },
        {
          keys: ['/template'],
          label: 'Quick template',
          detail: 'Insert a template at cursor (⇧↵ for a new note).',
        },
        {
          keys: ['[', '*', '`', '>'],
          label: 'Auto-pairs & lists',
          detail: 'Auto-close brackets and continue lists on Enter.',
        },
      ],
    },
  ];
}

export function KeyboardShortcutsModal({
  visible,
  theme,
  onClose,
}: {
  visible: boolean;
  theme: Theme;
  onClose: () => void;
}) {
  const ink = surfaceTheme(theme);
  const apple = useMemo(() => isApplePlatform(), []);
  const groups = useMemo(() => buildShortcutGroups(apple), [apple]);
  const modLabel = apple ? '⌘' : 'Ctrl';

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [visible, onClose]);

  if (!visible || typeof document === 'undefined') return null;

  return createPortal(
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        backgroundColor: theme.scrim,
        backdropFilter: 'blur(4px)',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard Shortcuts"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 500,
          maxHeight: '84dvh',
          backgroundColor: theme.surfaceRaised,
          border: `1px solid ${ink.border}`,
          borderRadius: Radius.modal,
          boxShadow: `0 20px 48px ${theme.shadow}`,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 16px',
            borderBottom: `1px solid ${ink.border}`,
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Keyboard size={16} color={theme.accent} />
            <span style={{ ...Typography.app.cardHeader, color: ink.text }}>
              Keyboard Shortcuts
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close keyboard shortcuts"
            style={{
              width: 30,
              height: 30,
              borderRadius: Radius.md,
              border: 'none',
              backgroundColor: 'transparent',
              color: ink.textMuted,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            padding: '14px 16px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          }}
        >
          {groups.map((group) => (
            <div key={group.title} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span
                style={{
                  ...Typography.app.captionStrong,
                  color: theme.accent,
                  textTransform: 'uppercase',
                  letterSpacing: 0.6,
                  paddingLeft: 2,
                }}
              >
                {group.title}
              </span>
              <div
                style={{
                  borderRadius: Radius.lg,
                  border: `1px solid ${ink.border}`,
                  backgroundColor: theme.background,
                  overflow: 'hidden',
                }}
              >
                {group.items.map((item, idx) => (
                  <div
                    key={`${group.title}-${item.label}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      padding: '9px 12px',
                      borderTop: idx > 0 ? `1px solid ${ink.border}` : 'none',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
                      <span style={{ ...Typography.app.bodyStrong, color: ink.text }}>
                        {item.label}
                      </span>
                      <span style={{ ...Typography.app.caption, color: ink.textMuted }}>
                        {item.detail}
                      </span>
                    </div>

                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        flexShrink: 0,
                        flexWrap: 'wrap',
                        justifyContent: 'flex-end',
                      }}
                    >
                      {item.keys.map((keyCap, keyIdx) => (
                        <kbd
                          key={`${item.label}-${keyIdx}`}
                          style={{
                            fontFamily:
                              'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                            fontSize: 11,
                            lineHeight: '16px',
                            padding: '2px 6px',
                            borderRadius: Radius.sm,
                            backgroundColor: ink.pillBg,
                            border: `1px solid ${ink.border}`,
                            color: ink.text,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {keyCap}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div
          style={{
            padding: '10px 16px',
            borderTop: `1px solid ${ink.border}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            ...Typography.app.caption,
            color: ink.textMuted,
            flexShrink: 0,
          }}
        >
          <span>
            Press {modLabel} / or ? anytime to toggle
          </span>
          <button
            type="button"
            onClick={onClose}
            style={{
              height: 28,
              padding: '0 12px',
              borderRadius: Radius.md,
              border: `1px solid ${ink.border}`,
              backgroundColor: ink.pillBg,
              color: ink.text,
              cursor: 'pointer',
              ...Typography.app.captionStrong,
            }}
          >
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
