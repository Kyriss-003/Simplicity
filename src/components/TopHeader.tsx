import { useRef, useState } from 'react';
import { ChevronLeft, ChevronsLeft, ChevronsRight, Menu, MoreVertical, RefreshCw, Search } from 'lucide-react';
import { useAuthStore } from '../store/useAuthStore';
import { Layout, Radius, Typography, surfaceTheme, type Theme } from '../theme';
import { ContextMenu, type ContextMenuAction } from './shared/ContextMenu';
import { SyncStatusIndicator } from './shared/SyncStatusIndicator';

export function TopHeader({
  theme,
  isMobile,
  userName,
  greetingText,
  showGreeting,
  showSidebarToggle,
  onBack,
  onToggleSidebar,
  onOpenSearch,
  onRefresh,
  onToggleList,
  isListCollapsed,
  menuActions,
  onUpdateUserName,
  onOpenSyncConflicts,
}: {
  theme: Theme;
  isMobile: boolean;
  userName: string;
  greetingText: string;
  showGreeting: boolean;
  showSidebarToggle: boolean;
  onBack?: () => void;
  onToggleSidebar: () => void;
  onOpenSearch?: () => void;
  onRefresh?: () => Promise<void> | void;
  onToggleList?: () => void;
  isListCollapsed?: boolean;
  menuActions?: ContextMenuAction[];
  onUpdateUserName?: (name: string) => void;
  onOpenSyncConflicts?: () => void;
}) {
  const ink = surfaceTheme(theme);
  const user = useAuthStore((s) => s.user);
  const openAccountCreation = useAuthStore((s) => s.openAccountCreation);
  const [menuAnchor, setMenuAnchor] = useState<{ x: number; y: number } | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [localHovered, setLocalHovered] = useState(false);
  const [hoveredAction, setHoveredAction] = useState<string | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const isLocalOnly = user?.provider === 'local';
  const actionBtnSize = isMobile ? 32 : 36;
  const actionIconSize = isMobile ? 18 : 19;
  const navBtnWidth = isMobile ? 36 : 40;

  const openMenu = () => {
    const rect = menuBtnRef.current?.getBoundingClientRect();
    if (!rect) return;
    setMenuAnchor({ x: rect.left + rect.width / 2, y: rect.bottom });
  };

  const handleRefresh = async () => {
    if (!onRefresh || isRefreshing) return;
    setIsRefreshing(true);
    try {
      await Promise.all([
        onRefresh(),
        new Promise<void>((resolve) => setTimeout(resolve, 450)),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  };

  const trimmedName = userName.trim();
  const fullGreeting = trimmedName ? `${greetingText}, ${trimmedName}` : greetingText;
  const greetingType = isMobile
    ? { ...Typography.app.pageHeader, fontSize: 24, lineHeight: '28px' }
    : Typography.app.pageHeader;

  const startEditingName = () => {
    if (!onUpdateUserName) return;
    setNameDraft(trimmedName);
    setEditingName(true);
  };

  const commitNameEdit = () => {
    setEditingName(false);
    onUpdateUserName?.(nameDraft.trim());
  };

  return (
    <>
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: isMobile ? '0 10px 0 8px' : '0 20px',
          minHeight: Layout.headerHeight,
          backgroundColor: theme.background,
          borderBottom: `1px solid ${theme.border}`,
          gap: isMobile ? 6 : 12,
          flexShrink: 0,
        }}
      >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: isMobile ? 6 : 12,
          flex: 1,
          minWidth: 0,
        }}
      >
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            style={{
              width: navBtnWidth,
              height: 38,
              borderRadius: Radius.md,
              border: 'none',
              backgroundColor: 'transparent',
              color: ink.text,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <ChevronLeft size={20} />
          </button>
        ) : showSidebarToggle ? (
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label="Open sidebar"
            style={{
              width: navBtnWidth,
              height: 38,
              borderRadius: Radius.md,
              border: 'none',
              backgroundColor: 'transparent',
              color: ink.text,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <Menu size={20} />
          </button>
        ) : null}

        {showGreeting ? (
          <div style={{ flex: 1, minWidth: 0, padding: '4px 0' }}>
            {editingName ? (
              <div
                style={{
                  ...greetingType,
                  color: theme.text,
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                <span>{greetingText},</span>
                <input
                  type="text"
                  autoFocus
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onBlur={commitNameEdit}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitNameEdit();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setEditingName(false);
                    }
                  }}
                  placeholder="your name"
                  aria-label="Your name for greeting"
                  style={{
                    ...greetingType,
                    color: theme.text,
                    backgroundColor: 'transparent',
                    border: 'none',
                    borderBottom: `1.5px solid ${theme.accent}`,
                    outline: 'none',
                    padding: '0 2px',
                    minWidth: 110,
                    maxWidth: 260,
                    width: `${Math.max(9, nameDraft.length + 1)}ch`,
                  }}
                />
              </div>
            ) : (
              <div
                onClick={onUpdateUserName ? startEditingName : undefined}
                onKeyDown={
                  onUpdateUserName
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          startEditingName();
                        }
                      }
                    : undefined
                }
                role={onUpdateUserName ? 'button' : undefined}
                tabIndex={onUpdateUserName ? 0 : undefined}
                title={
                  onUpdateUserName
                    ? trimmedName
                      ? 'Click to update your name'
                      : 'Click to personalize with your name'
                    : undefined
                }
                style={{
                  ...greetingType,
                  color: theme.text,
                  overflow: 'hidden',
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflowWrap: 'break-word',
                  wordBreak: 'normal',
                  cursor: onUpdateUserName ? 'pointer' : 'default',
                }}
              >
                {fullGreeting}
              </div>
            )}
          </div>
        ) : null}
      </div>

      {showGreeting ? null : (
        <div
          style={{
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            maxWidth: '60%',
            pointerEvents: 'none',
          }}
        >
          <span style={{ ...Typography.app.wordmark, color: theme.text, textAlign: 'center' }}>
            SIMPLICITY
          </span>
        </div>
      )}

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: isMobile ? 2 : 4,
          ...(showGreeting ? { flexShrink: 0 } : { flex: 1 }),
        }}
      >
        <SyncStatusIndicator
          theme={theme}
          compact={isMobile}
          onOpenConflicts={onOpenSyncConflicts}
        />

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: isMobile ? 1 : 2,
          }}
        >
          {onOpenSearch ? (
            <button
              type="button"
              onClick={onOpenSearch}
              onMouseEnter={() => setHoveredAction('search')}
              onMouseLeave={() => setHoveredAction(null)}
              aria-label="Search notes"
              title="Search notes (Ctrl/⌘ + K)"
              style={{
                width: actionBtnSize,
                height: 36,
                borderRadius: Radius.md,
                border: 'none',
                backgroundColor: hoveredAction === 'search' ? ink.pillBg : 'transparent',
                color: ink.text,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'background-color 140ms ease',
              }}
            >
              <Search size={actionIconSize} />
            </button>
          ) : null}

          {onRefresh ? (
            <button
              type="button"
              onClick={() => void handleRefresh()}
              onMouseEnter={() => setHoveredAction('refresh')}
              onMouseLeave={() => setHoveredAction(null)}
              disabled={isRefreshing}
              aria-label={isRefreshing ? 'Refreshing overview' : 'Refresh overview'}
              title="Refresh overview"
              style={{
                width: actionBtnSize,
                height: 36,
                borderRadius: Radius.md,
                border: 'none',
                backgroundColor: hoveredAction === 'refresh' && !isRefreshing ? ink.pillBg : 'transparent',
                color: ink.text,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: isRefreshing ? 'default' : 'pointer',
                transition: 'background-color 140ms ease',
              }}
            >
              <RefreshCw size={actionIconSize} className={isRefreshing ? 'spin-slow' : undefined} />
            </button>
          ) : null}

          {onToggleList ? (
            <button
              type="button"
              onClick={onToggleList}
              onMouseEnter={() => setHoveredAction('list')}
              onMouseLeave={() => setHoveredAction(null)}
              aria-label={isListCollapsed ? 'Show note list' : 'Hide note list'}
              style={{
                width: actionBtnSize,
                height: 36,
                borderRadius: Radius.md,
                border: 'none',
                backgroundColor: hoveredAction === 'list' ? ink.pillBg : 'transparent',
                color: ink.text,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'background-color 140ms ease',
              }}
            >
              {isListCollapsed ? (
                <ChevronsRight size={actionIconSize} />
              ) : (
                <ChevronsLeft size={actionIconSize} />
              )}
            </button>
          ) : null}

          {menuActions && menuActions.length > 0 ? (
            <button
              ref={menuBtnRef}
              type="button"
              onClick={openMenu}
              onMouseEnter={() => setHoveredAction('menu')}
              onMouseLeave={() => setHoveredAction(null)}
              aria-label="Page menu"
              style={{
                width: actionBtnSize,
                height: 36,
                borderRadius: Radius.md,
                border: 'none',
                backgroundColor: hoveredAction === 'menu' ? ink.pillBg : 'transparent',
                color: ink.text,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'background-color 140ms ease',
              }}
            >
              <MoreVertical size={actionIconSize} />
            </button>
          ) : null}
        </div>
      </div>

      <ContextMenu
        anchor={menuAnchor}
        actions={menuActions ?? []}
        onDismiss={() => setMenuAnchor(null)}
        align="right"
        theme={theme}
      />
    </header>
      {isLocalOnly ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: showGreeting ? 'flex-start' : 'center',
            padding: showGreeting
              ? `6px 20px 2px ${showSidebarToggle && !onBack ? (isMobile ? 42 : 62) : isMobile ? 10 : 20}px`
              : '6px 16px 2px 16px',
            backgroundColor: theme.background,
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            onClick={openAccountCreation}
            onMouseEnter={() => setLocalHovered(true)}
            onMouseLeave={() => setLocalHovered(false)}
            title="Local workspace — click to create an account and sync"
            aria-label="Local workspace. Click to create an account"
            style={{
              height: 22,
              padding: '0 8px',
              borderRadius: Radius.button,
              border: `1px solid ${localHovered ? theme.border : 'transparent'}`,
              backgroundColor: localHovered ? ink.pillBg : 'transparent',
              color: localHovered ? ink.text : ink.textMuted,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              cursor: 'pointer',
              transition: 'background-color 140ms ease, color 140ms ease, border-color 140ms ease',
            }}
          >
            <span
              style={{
                fontFamily: "var(--font-mono, 'Space Mono', monospace)",
                fontSize: 10.5,
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                lineHeight: '16px',
                color: 'inherit',
              }}
            >
              Local Workspace · Sign in to sync
            </span>
          </button>
        </div>
      ) : null}
    </>
  );
}
