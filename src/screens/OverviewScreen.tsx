import { useCallback, useEffect, useMemo, useRef, useState, type TouchEvent } from 'react';
import { RefreshCw, Tag, X } from 'lucide-react';
import { Layout, Radius, Typography, type Theme } from '../theme';
import { getAppPlatform, reloadApp } from '../utils';
import type {
  CalendarEvent,
  Folder,
  LayoutOrder,
  LayoutPrefs,
  Note,
  Task,
} from '../types';
import { SectionHeader } from '../components/shared/SectionHeader';
import { NotesCardRow, type NoteCardActions } from '../components/cards/NotesCardRow';
import { UpcomingEventsCard } from '../components/cards/UpcomingEventsCard';
import { TasksCard } from '../components/cards/TasksCard';
import { ScratchPadCard } from '../components/cards/ScratchPadCard';

const PULL_RELOAD_THRESHOLD_PX = 54;
const PULL_RELOAD_HOLD_MS = 450;

const NOTES_TABS = ['Recents', 'Suggested'];

export interface TagCount {
  tag: string;
  count: number;
}

export function OverviewScreen({
  theme,
  isMobile,
  isLoading,
  layout,
  order,
  notesTab,
  onNotesTab,
  dashboardNotes,
  folders,
  onOpenNote,
  actions,
  availableTags = [],
  selectedTag = null,
  onSelectTag,
  upcomingEvents,
  tasks,
  newTask,
  onNewTaskChange,
  onAddTask,
  onToggleTask,
  scratch,
  onScratchChange,
  onSaveScratch,
  showSectionTitles,
  onReloadApp,
}: {
  theme: Theme;
  isMobile: boolean;
  isLoading: boolean;
  layout: LayoutPrefs;
  order: LayoutOrder;
  notesTab: string;
  onNotesTab: (t: string) => void;
  dashboardNotes: Note[];
  folders: Folder[];
  onOpenNote: (n: Note) => void;
  actions: NoteCardActions;
  availableTags?: TagCount[];
  selectedTag?: string | null;
  onSelectTag?: (tag: string | null) => void;
  upcomingEvents: CalendarEvent[];
  tasks: Task[];
  newTask: string;
  onNewTaskChange: (t: string) => void;
  onAddTask: () => void;
  onToggleTask: (id: number) => void;
  scratch: string;
  onScratchChange: (t: string) => void;
  onSaveScratch: () => void;
  showSectionTitles: boolean;
  onReloadApp?: () => Promise<void> | void;
}) {
  const [windowWidth, setWindowWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const platform = useMemo(() => getAppPlatform(), []);
  const enableSwipeHoldReload = platform.isMobileApp;

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });
  const holdStartRef = useRef<number | null>(null);
  const holdRafRef = useRef<number | null>(null);
  const reloadingRef = useRef(false);
  const [pullDistance, setPullDistance] = useState(0);
  const [holdProgress, setHoldProgress] = useState(0);
  const [isReloading, setIsReloading] = useState(false);

  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const stopHoldTimer = useCallback(() => {
    if (holdRafRef.current !== null) {
      cancelAnimationFrame(holdRafRef.current);
      holdRafRef.current = null;
    }
    holdStartRef.current = null;
    setHoldProgress(0);
  }, []);

  useEffect(() => stopHoldTimer, [stopHoldTimer]);

  const triggerAutoReload = useCallback(async () => {
    if (reloadingRef.current) return;
    reloadingRef.current = true;
    stopHoldTimer();
    setIsReloading(true);
    setPullDistance(PULL_RELOAD_THRESHOLD_PX);
    try {
      await onReloadApp?.();
    } finally {
      reloadApp();
    }
  }, [onReloadApp, stopHoldTimer]);

  const startHoldTimer = useCallback(() => {
    if (holdStartRef.current !== null || reloadingRef.current) return;
    holdStartRef.current = performance.now();
    const tick = (now: number) => {
      if (holdStartRef.current === null || reloadingRef.current) return;
      const elapsed = now - holdStartRef.current;
      const pct = Math.min(1, elapsed / PULL_RELOAD_HOLD_MS);
      setHoldProgress(pct);
      if (pct >= 1) {
        void triggerAutoReload();
        return;
      }
      holdRafRef.current = requestAnimationFrame(tick);
    };
    holdRafRef.current = requestAnimationFrame(tick);
  }, [triggerAutoReload]);

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (!enableSwipeHoldReload || reloadingRef.current) return;
    if (e.touches.length !== 1) return;
    const el = scrollRef.current;
    if (!el || el.scrollTop > 0) return;
    const t = e.touches[0]!;
    touchStartRef.current = { x: t.clientX, y: t.clientY, active: true };
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (!enableSwipeHoldReload || !touchStartRef.current.active || reloadingRef.current) return;
    const el = scrollRef.current;
    if (!el || el.scrollTop > 0) {
      touchStartRef.current.active = false;
      setPullDistance(0);
      stopHoldTimer();
      return;
    }
    const t = e.touches[0];
    if (!t) return;
    const dy = t.clientY - touchStartRef.current.y;
    const dx = Math.abs(t.clientX - touchStartRef.current.x);

    if (dy <= 0 || dx > dy * 0.85) {
      if (dy <= 0 || dx > 16) {
        touchStartRef.current.active = false;
        setPullDistance(0);
        stopHoldTimer();
      }
      return;
    }

    const damped = Math.min(96, dy * 0.48);
    setPullDistance(damped);
    if (damped >= PULL_RELOAD_THRESHOLD_PX) {
      startHoldTimer();
    } else {
      stopHoldTimer();
    }
  };

  const handleTouchEnd = () => {
    if (!enableSwipeHoldReload) return;
    touchStartRef.current.active = false;
    if (!reloadingRef.current) {
      setPullDistance(0);
      stopHoldTimer();
    }
  };

  const isStacked = isMobile || windowWidth < 1200;
  const isPaired =
    order.indexOf('tasks') === order.indexOf('scratchPad') - 1 &&
    layout.tasks &&
    layout.scratchPad;

  const renderBlock = (section: LayoutOrder[number], isPrimary: boolean) => {
    if (section === 'tasks' && isPaired) {
      return (
        <div
          style={{
            display: 'flex',
            flexDirection: isStacked ? 'column' : 'row',
            gap: 16,
            alignItems: 'stretch',
            width: '100%',
          }}
        >
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {showSectionTitles ? <SectionHeader theme={theme} title="Tasks" /> : null}
            <TasksCard
              theme={theme}
              primary={isPrimary}
              tasks={tasks}
              newTask={newTask}
              onNewTaskChange={onNewTaskChange}
              onAddTask={onAddTask}
              onToggleTask={onToggleTask}
              expanded={!showSectionTitles}
              style={{ flex: 1 }}
            />
          </div>

          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {showSectionTitles ? <SectionHeader theme={theme} title="Scratch Pad" /> : null}
            <ScratchPadCard
              theme={theme}
              value={scratch}
              onChangeText={onScratchChange}
              onCreateNote={onSaveScratch}
              expanded={!showSectionTitles}
              style={{ flex: 1 }}
            />
          </div>
        </div>
      );
    }

    if (section === 'scratchPad' && isPaired) return null;

    if (section === 'tasks') {
      return (
        <div>
          {showSectionTitles ? <SectionHeader theme={theme} title="Tasks" /> : null}
          <TasksCard
            theme={theme}
            primary={isPrimary}
            tasks={tasks}
            newTask={newTask}
            onNewTaskChange={onNewTaskChange}
            onAddTask={onAddTask}
            onToggleTask={onToggleTask}
            expanded={!showSectionTitles}
          />
        </div>
      );
    }

    if (section === 'scratchPad') {
      return (
        <div>
          {showSectionTitles ? <SectionHeader theme={theme} title="Scratch Pad" /> : null}
          <ScratchPadCard
            theme={theme}
            primary={isPrimary}
            value={scratch}
            onChangeText={onScratchChange}
            onCreateNote={onSaveScratch}
            expanded={!showSectionTitles}
          />
        </div>
      );
    }

    if (section === 'notes') {
      return (
        <div>
          <div style={{ marginTop: 4 }}>
            <SectionHeader
              theme={theme}
              title={showSectionTitles ? 'Notes' : undefined}
              tabs={NOTES_TABS}
              activeTab={notesTab}
              onSelectTab={onNotesTab}
            />
            {availableTags.length > 0 ? (
              <div
                role="group"
                aria-label="Filter notes by label"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  overflowX: 'auto',
                  paddingBottom: 6,
                }}
              >
                <button
                  type="button"
                  aria-pressed={selectedTag === null}
                  onClick={() => onSelectTag?.(null)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    height: 28,
                    padding: '0 10px',
                    borderRadius: Radius.button,
                    border: `1px solid ${selectedTag === null ? theme.selectedFill : theme.border}`,
                    backgroundColor: selectedTag === null ? theme.selectedFill : theme.surface,
                    color: selectedTag === null ? theme.selectedText : theme.textMuted,
                    cursor: 'pointer',
                    flexShrink: 0,
                    ...Typography.app.captionStrong,
                  }}
                >
                  All
                </button>
                {availableTags.map(({ tag, count }) => {
                  const active = selectedTag?.toLowerCase() === tag.toLowerCase();
                  return (
                    <button
                      key={tag}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onSelectTag?.(active ? null : tag)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        height: 28,
                        padding: '0 10px',
                        borderRadius: Radius.button,
                        border: `1px solid ${active ? theme.accent : theme.border}`,
                        backgroundColor: active ? theme.accent : theme.surface,
                        color: active ? theme.accentText : theme.text,
                        cursor: 'pointer',
                        flexShrink: 0,
                        ...Typography.app.captionStrong,
                      }}
                    >
                      <Tag size={11} color={active ? theme.accentText : theme.accent} />
                      <span>{tag}</span>
                      <span
                        style={{
                          opacity: 0.75,
                          fontVariantNumeric: 'tabular-nums',
                          ...Typography.app.caption,
                        }}
                      >
                        {count}
                      </span>
                      {active ? <X size={11} /> : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
          <NotesCardRow
            notes={dashboardNotes}
            folders={folders}
            theme={theme}
            primary={isPrimary}
            onOpenNote={onOpenNote}
            actions={actions}
            expanded={!showSectionTitles}
            selectedTag={selectedTag}
            onSelectTag={onSelectTag}
          />
        </div>
      );
    }

    return (
      <div>
        {showSectionTitles ? <SectionHeader theme={theme} title="Upcoming" /> : null}
        <UpcomingEventsCard
          theme={theme}
          primary={isPrimary}
          events={upcomingEvents}
          expanded={!showSectionTitles}
        />
      </div>
    );
  };

  const visible = order.filter((section) => layout[section]);
  const primarySection = visible.find((section) => !(section === 'scratchPad' && isPaired));

  const blocks = visible
    .map((section) => ({
      section,
      node: renderBlock(section, section === primarySection),
    }))
    .filter((block) => block.node !== null);

  const showPullIndicator = enableSwipeHoldReload && (pullDistance > 4 || isReloading);
  const ringCircumference = 2 * Math.PI * 8;

  return (
    <div
      ref={scrollRef}
      onTouchStart={enableSwipeHoldReload ? handleTouchStart : undefined}
      onTouchMove={enableSwipeHoldReload ? handleTouchMove : undefined}
      onTouchEnd={enableSwipeHoldReload ? handleTouchEnd : undefined}
      onTouchCancel={enableSwipeHoldReload ? handleTouchEnd : undefined}
      style={{
        flex: 1,
        overflowY: 'auto',
        overscrollBehaviorY: enableSwipeHoldReload ? 'contain' : undefined,
      }}
    >
      {showPullIndicator ? (
        <div
          role="status"
          aria-live="polite"
          style={{
            height: isReloading ? 48 : Math.max(0, pullDistance),
            overflow: 'hidden',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            color: theme.textMuted,
            transition: pullDistance === 0 && !isReloading ? 'height 180ms ease' : undefined,
            ...Typography.app.captionStrong,
          }}
        >
          {isReloading ? (
            <RefreshCw size={16} color={theme.accent} className="spin-slow" />
          ) : (
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <circle
                cx="10"
                cy="10"
                r="8"
                fill="none"
                stroke={theme.border}
                strokeWidth="2"
              />
              <circle
                cx="10"
                cy="10"
                r="8"
                fill="none"
                stroke={theme.accent}
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={
                  ringCircumference *
                  (1 -
                    (holdProgress > 0
                      ? holdProgress
                      : Math.min(0.25, (pullDistance / PULL_RELOAD_THRESHOLD_PX) * 0.25)))
                }
                transform="rotate(-90 10 10)"
              />
            </svg>
          )}
          <span>
            {isReloading
              ? 'Reloading app…'
              : pullDistance >= PULL_RELOAD_THRESHOLD_PX
                ? 'Hold to reload…'
                : 'Swipe down to reload'}
          </span>
        </div>
      ) : null}

      <div
        style={{
          width: '100%',
          maxWidth: Layout.contentMaxWidth,
          margin: '0 auto',
          padding: isMobile ? '16px 16px 140px 16px' : '16px 16px 120px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        {blocks.map(({ section, node }) => (
          <div key={section}>{node}</div>
        ))}

        {isLoading ? (
          <div style={{ textAlign: 'center', color: theme.textMuted, marginTop: 8 }}>Loading…</div>
        ) : null}
      </div>
    </div>
  );
}
