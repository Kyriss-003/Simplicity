import { useCallback, useEffect, useRef, useState } from 'react';
import { Archive, ArrowLeft, Download, FileEdit, GripVertical, LayoutTemplate, MoreVertical, Pin, Upload } from 'lucide-react';
import {
  downloadTextFile,
  noteToMarkdown,
  notesToJson,
  slugifyFilename,
} from '../../db/portability';
import { Layout, Radius, Typography, type Theme } from '../../theme';
import { LIST_WIDTH_MAX, LIST_WIDTH_MIN, type Folder, type Note, type NoteTemplate, type NotesLayout } from '../../types';
import type { AutoSaveStatus } from '../../hooks/useNoteAutoSave';
import { relativeTime } from '../../utils';
import { ContextMenu, type ContextMenuAction } from '../shared/ContextMenu';
import { Editor } from './Editor';
import { NoteTabs, type NoteTab } from './NoteTabs';

const RAIL_WIDTH = 48;

export function NotesView({
  theme,
  notes,
  selected,
  tabs,
  folderLabel,
  listWidth,
  onResizeList,
  onResizeListCommit,
  isMobile,
  isEditorOpen,
  isListCollapsed,
  onSelect,
  onSelectTab,
  onCloseTab,
  onNewTab,
  onStepTab,
  onOpenEditor,
  onContentChange,
  onDelete,
  saveStatus,
  lastSavedAt,
  onSaveNow,
  onMoveNote,
  onDuplicateNote,
  onDeleteNote,
  onRenameNote,
  onTogglePinNote,
  onOpenPortability,
  onToggleSidebar,
  templates,
  onOpenTemplates,
  onCreateNoteFromTemplate,
  insertRequest,
  notesLayout,
  onOpenSyncConflicts,
  onReorderNote,
  onOpenShortcuts,
  folders,
  isArchiveView = false,
  archivedCount = 0,
  onArchiveNote,
  onRestoreNote,
  onOpenArchive,
  onExitArchive,
}: {
  theme: Theme;
  notes: Note[];
  selected: Note | null;
  tabs: NoteTab[];
  folderLabel: string;
  listWidth: number;
  onResizeList: (width: number) => void;
  onResizeListCommit: (width: number) => void;
  isMobile: boolean;
  isEditorOpen: boolean;
  isListCollapsed: boolean;
  onSelect: (n: Note) => void;
  onSelectTab: (id: number) => void;
  onCloseTab: (id: number) => void;
  onNewTab: () => void;
  onStepTab: (direction: -1 | 1) => void;
  onOpenEditor: () => void;
  onCloseEditor: () => void;
  onContentChange: (text: string) => void;
  onDelete: () => void;
  saveStatus?: AutoSaveStatus;
  lastSavedAt?: number | null;
  onSaveNow?: () => void;
  onMoveNote?: (noteId: number) => void;
  onDuplicateNote?: (noteId: number) => void;
  onDeleteNote?: (noteId: number) => void;
  onRenameNote?: (noteId: number, title: string) => void;
  onTogglePinNote?: (noteId: number) => void;
  onOpenPortability?: (tab: 'export' | 'import') => void;
  onToggleSidebar?: () => void;
  templates?: NoteTemplate[];
  onOpenTemplates?: (opts?: {
    initialView?: 'browse' | 'create' | 'saveNote';
    initialTemplateId?: string;
    liveTitle?: string;
    liveContent?: string;
  }) => void;
  onCreateNoteFromTemplate?: (
    title: string,
    content: string,
    template: NoteTemplate
  ) => Promise<void> | void;
  insertRequest?: { seq: number; text: string } | null;
  notesLayout: NotesLayout;
  onOpenSyncConflicts?: () => void;
  onReorderNote?: (fromId: number, toId: number, position: 'before' | 'after') => void;
  onOpenShortcuts?: () => void;
  folders?: Folder[];
  isArchiveView?: boolean;
  archivedCount?: number;
  onArchiveNote?: (noteId: number) => void;
  onRestoreNote?: (noteId: number) => void;
  onOpenArchive?: () => void;
  onExitArchive?: () => void;
}) {
  const display = selected;
  const [resizing, setResizing] = useState(false);
  const [handleHovered, setHandleHovered] = useState(false);

  const [menuAnchor, setMenuAnchor] = useState<{ x: number; y: number } | null>(null);
  const [menuNoteId, setMenuNoteId] = useState<number | null>(null);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [hoveredNoteId, setHoveredNoteId] = useState<number | null>(null);
  const [draggedNoteId, setDraggedNoteId] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: number; position: 'before' | 'after' } | null>(null);
  const listScrollRef = useRef<HTMLDivElement>(null);
  const ribbonScrollRef = useRef<HTMLDivElement>(null);
  const rowElementsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const ribbonElementsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const rowButtonRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const suppressClickIdRef = useRef<number | null>(null);
  const activeDragCleanupRef = useRef<(() => void) | null>(null);
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const onReorderNoteRef = useRef(onReorderNote);
  onReorderNoteRef.current = onReorderNote;

  useEffect(() => {
    return () => {
      activeDragCleanupRef.current?.();
      activeDragCleanupRef.current = null;
    };
  }, []);

  const computeDropTarget = useCallback(
    (
      mode: 'list' | 'ribbon',
      dragId: number,
      clientY: number
    ): { id: number; position: 'before' | 'after' } | null => {
      const list = notesRef.current;
      const map = mode === 'list' ? rowElementsRef.current : ribbonElementsRef.current;
      const measured: Array<{
        id: number;
        index: number;
        top: number;
        height: number;
        mid: number;
      }> = [];
      for (let i = 0; i < list.length; i += 1) {
        const item = list[i]!;
        const el = map.get(item.id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        measured.push({
          id: item.id,
          index: i,
          top: rect.top,
          height: rect.height,
          mid: rect.top + rect.height / 2,
        });
      }
      if (measured.length === 0) return null;

      let chosen = measured[measured.length - 1]!;
      let position: 'before' | 'after' = 'after';

      if (clientY <= measured[0]!.mid) {
        chosen = measured[0]!;
        position = 'before';
      } else if (clientY >= measured[measured.length - 1]!.mid) {
        chosen = measured[measured.length - 1]!;
        position = 'after';
      } else {
        for (let i = 0; i < measured.length; i += 1) {
          const entry = measured[i]!;
          if (clientY <= entry.top + entry.height) {
            chosen = entry;
            position = clientY < entry.mid ? 'before' : 'after';
            break;
          }
        }
      }

      const dragIndex = list.findIndex((item) => item.id === dragId);
      if (dragIndex !== -1) {
        if (
          chosen.id === dragId ||
          (chosen.index === dragIndex - 1 && position === 'after') ||
          (chosen.index === dragIndex + 1 && position === 'before')
        ) {
          return null;
        }
      }

      return { id: chosen.id, position };
    },
    []
  );

  const beginPointerDrag = useCallback(
    (
      mode: 'list' | 'ribbon',
      noteId: number,
      startClientX: number,
      startClientY: number,
      pointerId: number,
      thresholdPx: number
    ) => {
      if (!onReorderNoteRef.current || notesRef.current.length <= 1) return;
      activeDragCleanupRef.current?.();

      let active = false;
      let latestDrop: { id: number; position: 'before' | 'after' } | null = null;
      let lastClientY = startClientY;
      let rafId = 0;
      const prevUserSelect =
        typeof document !== 'undefined' ? document.body.style.userSelect : '';

      const activate = () => {
        if (active) return;
        active = true;
        suppressClickIdRef.current = noteId;
        setDraggedNoteId(noteId);
        if (typeof document !== 'undefined') {
          document.body.style.userSelect = 'none';
        }
        const loop = () => {
          if (!active) return;
          const scroller = mode === 'list' ? listScrollRef.current : ribbonScrollRef.current;
          if (scroller && scroller.scrollHeight > scroller.clientHeight) {
            const rect = scroller.getBoundingClientRect();
            const edge = 36;
            let delta = 0;
            if (lastClientY < rect.top + edge) {
              const ratio = Math.min(1, Math.max(0, (rect.top + edge - lastClientY) / edge));
              delta = -Math.ceil(3 + ratio * 9);
            } else if (lastClientY > rect.bottom - edge) {
              const ratio = Math.min(1, Math.max(0, (lastClientY - (rect.bottom - edge)) / edge));
              delta = Math.ceil(3 + ratio * 9);
            }
            if (delta !== 0) {
              scroller.scrollTop += delta;
              const nextDrop = computeDropTarget(mode, noteId, lastClientY);
              latestDrop = nextDrop;
              setDropTarget((prev) =>
                prev?.id === nextDrop?.id && prev?.position === nextDrop?.position ? prev : nextDrop
              );
            }
          }
          rafId = requestAnimationFrame(loop);
        };
        rafId = requestAnimationFrame(loop);
      };

      const cleanup = () => {
        if (rafId) cancelAnimationFrame(rafId);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerCancel);
        if (typeof document !== 'undefined') {
          document.body.style.userSelect = prevUserSelect;
        }
        setDraggedNoteId(null);
        setDropTarget(null);
        if (activeDragCleanupRef.current === cleanup) {
          activeDragCleanupRef.current = null;
        }
      };

      const onPointerMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        lastClientY = ev.clientY;
        if (!active) {
          const dist = Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY);
          if (dist < thresholdPx) return;
          activate();
        }
        const nextDrop = computeDropTarget(mode, noteId, ev.clientY);
        latestDrop = nextDrop;
        setDropTarget((prev) =>
          prev?.id === nextDrop?.id && prev?.position === nextDrop?.position ? prev : nextDrop
        );
      };

      const finish = (commit: boolean) => {
        const wasActive = active;
        const finalDrop = latestDrop;
        cleanup();
        if (wasActive) {
          if (commit && finalDrop) {
            onReorderNoteRef.current?.(noteId, finalDrop.id, finalDrop.position);
          }
          window.setTimeout(() => {
            if (suppressClickIdRef.current === noteId) {
              suppressClickIdRef.current = null;
            }
          }, 0);
        }
      };

      const onPointerUp = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        finish(true);
      };

      const onPointerCancel = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        finish(false);
      };

      activeDragCleanupRef.current = cleanup;
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerCancel);
    },
    [computeDropTarget]
  );

  const activeIndex = tabs.findIndex((t) => t.id === display?.id);
  const canStepBack = activeIndex > 0;
  const canStepForward = activeIndex > -1 && activeIndex < tabs.length - 1;

  const dismissMenu = () => {
    setMenuAnchor(null);
    setMenuNoteId(null);
  };

  const commitRename = (id: number) => {
    const trimmed = draftTitle.trim();
    if (trimmed) onRenameNote?.(id, trimmed);
    setRenamingId(null);
  };

  const noteMenuActions: ContextMenuAction[] =
    menuNoteId === null
      ? []
      : (() => {
          const target = notes.find((n) => n.id === menuNoteId);
          const isPinned = Boolean(target?.isPinned);
          const isArchived = Boolean(target?.isArchived);
          return [
            ...(isArchived && onRestoreNote
              ? [
                  {
                    label: 'Restore from Archive',
                    iconName: 'archive-restore-outline',
                    onPress: () => onRestoreNote(menuNoteId),
                  },
                ]
              : []),
            ...(!isArchived && onTogglePinNote
              ? [
                  {
                    label: isPinned ? 'Unpin note' : 'Pin note',
                    iconName: isPinned ? 'pin-off-outline' : 'pin-outline',
                    onPress: () => onTogglePinNote(menuNoteId),
                  },
                ]
              : []),
            {
              label: 'Rename',
              iconName: 'pencil-outline',
              onPress: () => {
                if (target) {
                  setRenamingId(target.id);
                  setDraftTitle(target.title);
                }
              },
            },
            { label: 'Move to folder', iconName: 'folder-move-outline', onPress: () => onMoveNote?.(menuNoteId) },
            ...(!isArchived && onArchiveNote
              ? [
                  {
                    label: 'Move to Archive',
                    iconName: 'archive-outline',
                    onPress: () => onArchiveNote(menuNoteId),
                  },
                ]
              : []),
            ...(!isArchived
              ? [
                  {
                    label: 'Duplicate',
                    iconName: 'content-duplicate',
                    onPress: () => onDuplicateNote?.(menuNoteId),
                  },
                ]
              : []),
            ...(target
              ? [
                  {
                    label: 'Export Markdown (.md)',
                    iconName: 'download',
                    onPress: () => {
                      onSaveNow?.();
                      downloadTextFile(
                        `${slugifyFilename(target.title, 'note')}.md`,
                        noteToMarkdown(target, folderLabel),
                        'text/markdown;charset=utf-8'
                      );
                    },
                  },
                  {
                    label: 'Export JSON (.json)',
                    iconName: 'file-code',
                    onPress: () => {
                      onSaveNow?.();
                      downloadTextFile(
                        `${slugifyFilename(target.title, 'note')}.json`,
                        notesToJson([target], []),
                        'application/json'
                      );
                    },
                  },
                ]
              : []),
            { label: 'Delete', iconName: 'trash-can-outline', onPress: () => onDeleteNote?.(menuNoteId), destructive: true },
          ];
        })();

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const initial = listWidth;
    let current = listWidth;
    setResizing(true);

    const onMove = (ev: PointerEvent) => {
      current = Math.min(LIST_WIDTH_MAX, Math.max(LIST_WIDTH_MIN, initial + (ev.clientX - startX)));
      onResizeList(current);
    };

    const onUp = () => {
      setResizing(false);
      onResizeListCommit(current);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const showListPane = !isMobile || !isEditorOpen;
  const showEditorPane = !isMobile || isEditorOpen;

  const isRight = !isMobile && notesLayout === 'right';
  const isRibbon = !isMobile && notesLayout === 'ribbon';

  const listPaneContent = showListPane ? (
    <div
      style={{
        position: 'relative',
        width: isMobile ? '100%' : isListCollapsed ? RAIL_WIDTH : listWidth,
        borderRight: isMobile || isRight ? 'none' : `1px solid ${theme.border}`,
        borderLeft: !isMobile && isRight ? `1px solid ${theme.border}` : 'none',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        flexShrink: 0,
        transition: resizing ? 'none' : 'width 180ms ease',
      }}
    >
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          opacity: !isMobile && isListCollapsed ? 0 : 1,
          pointerEvents: !isMobile && isListCollapsed ? 'none' : 'auto',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            height: Layout.headerHeight,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '0 12px 0 16px',
            flexShrink: 0,
          }}
        >
          <span
            style={{
              ...Typography.app.cardHeader,
              color: theme.text,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              minWidth: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            {isArchiveView ? <Archive size={16} color={theme.accent} style={{ flexShrink: 0 }} /> : null}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {folderLabel}
            </span>
          </span>

          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            {isArchiveView && onExitArchive ? (
              <button
                type="button"
                onClick={onExitArchive}
                aria-label="Back to workspace folders"
                title="Back to workspace"
                style={{
                  height: 30,
                  padding: '0 10px',
                  borderRadius: Radius.md,
                  border: `1px solid ${theme.border}`,
                  backgroundColor: 'transparent',
                  color: theme.textMuted,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  cursor: 'pointer',
                  ...Typography.app.captionStrong,
                }}
              >
                <ArrowLeft size={14} />
                <span>Folders</span>
              </button>
            ) : null}

            {!isArchiveView && onOpenArchive ? (
              <button
                type="button"
                onClick={onOpenArchive}
                aria-label={archivedCount > 0 ? `Archive (${archivedCount})` : 'Archive'}
                title={archivedCount > 0 ? `View Archive (${archivedCount})` : 'View Archive'}
                style={{
                  position: 'relative',
                  width: 30,
                  height: 30,
                  borderRadius: Radius.md,
                  border: 'none',
                  backgroundColor: 'transparent',
                  color: theme.textMuted,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <Archive size={15} />
                {archivedCount > 0 ? (
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      top: 5,
                      right: 5,
                      width: 6,
                      height: 6,
                      borderRadius: Radius.full,
                      backgroundColor: theme.accent,
                    }}
                  />
                ) : null}
              </button>
            ) : null}

            {!isArchiveView && onOpenPortability ? (
              <>
                <button
                  type="button"
                  onClick={() => onOpenPortability('import')}
                  aria-label="Import notes"
                  title="Import JSON or Markdown notes"
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: Radius.md,
                    border: 'none',
                    backgroundColor: 'transparent',
                    color: theme.textMuted,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <Upload size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenPortability('export')}
                  aria-label="Export notes"
                  title="Export notes as JSON or Markdown"
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: Radius.md,
                    border: 'none',
                    backgroundColor: 'transparent',
                    color: theme.textMuted,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <Download size={15} />
                </button>
              </>
            ) : null}
          </div>
        </div>

        <div
          ref={listScrollRef}
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: 8,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          {notes.length === 0 ? (
            <div style={{ ...Typography.app.body, color: theme.textMuted, textAlign: 'center', marginTop: 24, padding: '0 12px' }}>
              {isArchiveView
                ? 'No archived notes. Move notes to Archive from any note menu to clean up without deleting.'
                : 'No notes yet.'}
            </div>
          ) : (
            notes.map((n, index) => {
              const active = display?.id === n.id;
              const isRenaming = renamingId === n.id;
              const isDragging = draggedNoteId === n.id;
              const isDropBefore = dropTarget?.id === n.id && dropTarget.position === 'before' && draggedNoteId !== n.id;
              const isDropAfter = dropTarget?.id === n.id && dropTarget.position === 'after' && draggedNoteId !== n.id;
              const canReorder = !isArchiveView && Boolean(onReorderNote) && notes.length > 1 && !isRenaming;
              const originFolder = isArchiveView
                ? (folders?.find((f) => f.id === n.folderId)?.label ?? 'Main')
                : null;
              return (
                <div
                  key={n.id}
                  ref={(el) => {
                    if (el) rowElementsRef.current.set(n.id, el);
                    else rowElementsRef.current.delete(n.id);
                  }}
                  onMouseEnter={() => setHoveredNoteId(n.id)}
                  onMouseLeave={() => setHoveredNoteId((prev) => (prev === n.id ? null : prev))}
                  style={{
                    position: 'relative',
                    display: 'flex',
                    alignItems: 'center',
                    borderRadius: Radius.lg,
                    border: `1px solid ${isDragging || active ? theme.accent : theme.border}`,
                    backgroundColor: isDragging || active ? theme.pillBg : 'transparent',
                    opacity: isDragging ? 0.65 : 1,
                    transform: isDragging ? 'scale(1.015)' : 'scale(1)',
                    boxShadow: isDragging ? `0 8px 20px ${theme.shadow}` : 'none',
                    zIndex: isDragging ? 5 : undefined,
                    transition:
                      'opacity 140ms ease, transform 140ms ease, border-color 140ms ease, background-color 140ms ease, box-shadow 140ms ease',
                  }}
                >
                  {isDropBefore ? (
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        left: 6,
                        right: 6,
                        top: -5,
                        height: 2,
                        borderRadius: Radius.full,
                        backgroundColor: theme.accent,
                        pointerEvents: 'none',
                        zIndex: 6,
                      }}
                    >
                      <div
                        style={{
                          position: 'absolute',
                          left: -3,
                          top: -3,
                          width: 8,
                          height: 8,
                          borderRadius: Radius.full,
                          backgroundColor: theme.accent,
                        }}
                      />
                    </div>
                  ) : null}
                  {isDropAfter ? (
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        left: 6,
                        right: 6,
                        bottom: -5,
                        height: 2,
                        borderRadius: Radius.full,
                        backgroundColor: theme.accent,
                        pointerEvents: 'none',
                        zIndex: 6,
                      }}
                    >
                      <div
                        style={{
                          position: 'absolute',
                          left: -3,
                          top: -3,
                          width: 8,
                          height: 8,
                          borderRadius: Radius.full,
                          backgroundColor: theme.accent,
                        }}
                      />
                    </div>
                  ) : null}

                  {canReorder ? (
                    <div
                      role="presentation"
                      title="Drag to reorder (or Alt + Up/Down)"
                      onPointerDown={(e) => {
                        if (e.button !== 0 && e.pointerType === 'mouse') return;
                        e.stopPropagation();
                        beginPointerDrag('list', n.id, e.clientX, e.clientY, e.pointerId, 2);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        alignSelf: 'stretch',
                        width: 26,
                        paddingLeft: 4,
                        color: isDragging ? theme.accent : theme.textMuted,
                        opacity: hoveredNoteId === n.id || active || isDragging ? 0.85 : 0.4,
                        cursor: isDragging ? 'grabbing' : 'grab',
                        touchAction: 'none',
                        flexShrink: 0,
                        transition: 'opacity 140ms ease, color 140ms ease',
                      }}
                    >
                      <GripVertical size={14} />
                    </div>
                  ) : null}

                  {isRenaming ? (
                    <div style={{ flex: 1, minWidth: 0, padding: 10 }}>
                      <input
                        type="text"
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitRename(n.id);
                          if (e.key === 'Escape') setRenamingId(null);
                        }}
                        onBlur={() => commitRename(n.id)}
                        autoFocus
                        aria-label="Note title"
                        style={{
                          ...Typography.app.bodyStrong,
                          color: theme.text,
                          border: `1px solid ${theme.accent}`,
                          borderRadius: Radius.sm,
                          backgroundColor: theme.background,
                          padding: '2px 6px',
                          width: '100%',
                        }}
                      />
                    </div>
                  ) : (
                    <button
                      ref={(el) => {
                        if (el) rowButtonRefs.current.set(n.id, el);
                        else rowButtonRefs.current.delete(n.id);
                      }}
                      type="button"
                      onPointerDown={(e) => {
                        if (!canReorder || e.pointerType !== 'mouse' || e.button !== 0) return;
                        beginPointerDrag('list', n.id, e.clientX, e.clientY, e.pointerId, 6);
                      }}
                      onClick={() => {
                        if (suppressClickIdRef.current === n.id) {
                          suppressClickIdRef.current = null;
                          return;
                        }
                        onSelect(n);
                        onOpenEditor();
                      }}
                      onKeyDown={(e) => {
                        if (!onReorderNote || !e.altKey) return;
                        if (e.key === 'ArrowUp' && index > 0) {
                          e.preventDefault();
                          onReorderNote(n.id, notes[index - 1]!.id, 'before');
                          requestAnimationFrame(() => rowButtonRefs.current.get(n.id)?.focus());
                        } else if (e.key === 'ArrowDown' && index < notes.length - 1) {
                          e.preventDefault();
                          onReorderNote(n.id, notes[index + 1]!.id, 'after');
                          requestAnimationFrame(() => rowButtonRefs.current.get(n.id)?.focus());
                        }
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setMenuAnchor({ x: e.pageX, y: e.pageY });
                        setMenuNoteId(n.id);
                      }}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        padding: canReorder ? '12px 10px 12px 4px' : 12,
                        border: 'none',
                        backgroundColor: 'transparent',
                        textAlign: 'left',
                        cursor: isDragging ? 'grabbing' : 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 2,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        {n.isPinned ? (
                          <Pin
                            size={12}
                            color={theme.accent}
                            aria-label="Pinned"
                            style={{ flexShrink: 0 }}
                          />
                        ) : null}
                        <span
                          style={{
                            ...Typography.app.bodyStrong,
                            color: theme.text,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {n.title}
                        </span>
                      </div>
                      <span style={{ ...Typography.app.caption, color: theme.textMuted }}>
                        {originFolder ? `${originFolder} · ` : ''}
                        {relativeTime(n.updatedAt)}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      setMenuAnchor({ x: e.clientX, y: e.clientY });
                      setMenuNoteId(n.id);
                    }}
                    aria-label={`Options for ${n.title}`}
                    style={{
                      width: 32,
                      height: 32,
                      marginRight: 6,
                      borderRadius: Radius.md,
                      border: 'none',
                      backgroundColor: 'transparent',
                      color: theme.textMuted,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    <MoreVertical size={16} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {!isMobile ? (
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label="Resize note list"
          aria-valuenow={Math.round(listWidth)}
          aria-valuemin={LIST_WIDTH_MIN}
          aria-valuemax={LIST_WIDTH_MAX}
          onPointerDown={handleResizePointerDown}
          onMouseEnter={() => setHandleHovered(true)}
          onMouseLeave={() => setHandleHovered(false)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') onResizeListCommit(Math.max(LIST_WIDTH_MIN, listWidth - 16));
            if (e.key === 'ArrowRight') onResizeListCommit(Math.min(LIST_WIDTH_MAX, listWidth + 16));
          }}
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            [isRight ? 'left' : 'right']: -7,
            width: 14,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'col-resize',
            zIndex: 5,
          }}
        >
          <div
            style={{
              width: 2,
              height: '100%',
              borderRadius: Radius.full,
              backgroundColor: resizing || handleHovered ? theme.accent : 'transparent',
            }}
          />
        </div>
      ) : null}
    </div>
  ) : null;

  const ribbonContent = (
    <div
      style={{
        width: 56,
        borderRight: `1px solid ${theme.border}`,
        backgroundColor: theme.surface,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: '8px 0',
        gap: 8,
        flexShrink: 0,
      }}
    >
      <button
        type="button"
        onClick={onNewTab}
        title="New note"
        style={{
          width: 40,
          height: 40,
          borderRadius: Radius.lg,
          backgroundColor: theme.accent,
          color: theme.accentText,
          border: 'none',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
        }}
      >
        <FileEdit size={18} />
      </button>
      <div style={{ width: 32, height: 1, backgroundColor: theme.border, margin: '4px 0' }} />
      <div
        ref={ribbonScrollRef}
        style={{
          flex: 1,
          width: '100%',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 6,
          padding: '0 4px',
        }}
      >
        {notes.map((n) => {
          const active = display?.id === n.id;
          const isDragging = draggedNoteId === n.id;
          const isDropBefore = dropTarget?.id === n.id && dropTarget.position === 'before' && draggedNoteId !== n.id;
          const isDropAfter = dropTarget?.id === n.id && dropTarget.position === 'after' && draggedNoteId !== n.id;
          const canReorder = !isArchiveView && Boolean(onReorderNote) && notes.length > 1;
          return (
            <div
              key={n.id}
              ref={(el) => {
                if (el) ribbonElementsRef.current.set(n.id, el);
                else ribbonElementsRef.current.delete(n.id);
              }}
              style={{ position: 'relative', display: 'flex', justifyContent: 'center' }}
            >
              {isDropBefore ? (
                <div
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    left: 4,
                    right: 4,
                    top: -4,
                    height: 2,
                    borderRadius: Radius.full,
                    backgroundColor: theme.accent,
                    pointerEvents: 'none',
                    zIndex: 4,
                  }}
                />
              ) : null}
              {isDropAfter ? (
                <div
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    left: 4,
                    right: 4,
                    bottom: -4,
                    height: 2,
                    borderRadius: Radius.full,
                    backgroundColor: theme.accent,
                    pointerEvents: 'none',
                    zIndex: 4,
                  }}
                />
              ) : null}
              <button
                type="button"
                title={canReorder ? `${n.title} (drag to reorder)` : n.title}
                onPointerDown={(e) => {
                  if (!canReorder || (e.button !== 0 && e.pointerType === 'mouse')) return;
                  beginPointerDrag('ribbon', n.id, e.clientX, e.clientY, e.pointerId, 5);
                }}
                onClick={() => {
                  if (suppressClickIdRef.current === n.id) {
                    suppressClickIdRef.current = null;
                    return;
                  }
                  onSelect(n);
                  onOpenEditor();
                }}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: Radius.md,
                  backgroundColor: isDragging || active ? theme.pillBg : 'transparent',
                  border: `1px solid ${isDragging || active ? theme.accent : 'transparent'}`,
                  color: active ? theme.text : theme.textMuted,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: canReorder ? (isDragging ? 'grabbing' : 'grab') : 'pointer',
                  opacity: isDragging ? 0.65 : 1,
                  transform: isDragging ? 'scale(1.06)' : 'scale(1)',
                  ...Typography.app.bodyStrong,
                  fontSize: 14,
                }}
              >
                {n.isPinned ? <Pin size={14} color={theme.accent} /> : (n.title.slice(0, 1).toUpperCase() || 'N')}
              </button>
            </div>
          );
        })}
      </div>
      {onOpenTemplates ? (
        <button
          type="button"
          onClick={() => onOpenTemplates({ initialView: 'browse' })}
          title="Templates"
          style={{
            width: 40,
            height: 40,
            borderRadius: Radius.md,
            backgroundColor: 'transparent',
            border: 'none',
            color: theme.textMuted,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <LayoutTemplate size={18} />
        </button>
      ) : null}
    </div>
  );

  const editorContent = showEditorPane ? (
    <div style={{ flex: 1, minWidth: 0, backgroundColor: theme.background, display: 'flex', flexDirection: 'column' }}>
      {!display ? (
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            gap: 12,
          }}
        >
          <FileEdit size={40} color={theme.textMuted} />
          <div style={{ ...Typography.app.body, color: theme.textMuted, textAlign: 'center' }}>
            Select a note or create a new one to start typing.
          </div>
          {onOpenTemplates ? (
            <button
              type="button"
              onClick={() => onOpenTemplates({ initialView: 'browse' })}
              style={{
                height: 36,
                padding: '0 14px',
                borderRadius: Radius.button,
                border: `1px solid ${theme.border}`,
                backgroundColor: theme.surface,
                color: theme.text,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                cursor: 'pointer',
                ...Typography.app.captionStrong,
              }}
            >
              <LayoutTemplate size={14} color={theme.accent} />
              <span>New from template…</span>
            </button>
          ) : null}
        </div>
      ) : (
        <Editor
          note={display}
          theme={theme}
          onContentChange={onContentChange}
          onDelete={onDelete}
          onTogglePin={onTogglePinNote ? () => onTogglePinNote(display.id) : undefined}
          onArchive={onArchiveNote && !display.isArchived ? () => onArchiveNote(display.id) : undefined}
          onRestore={onRestoreNote && display.isArchived ? () => onRestoreNote(display.id) : undefined}
          archiveFolderLabel={folders?.find((f) => f.id === display.folderId)?.label}
          saveStatus={saveStatus}
          lastSavedAt={lastSavedAt}
          onSaveNow={onSaveNow}
          onOpenSyncConflicts={onOpenSyncConflicts}
          templates={templates}
          onOpenTemplates={onOpenTemplates}
          onCreateNoteFromTemplate={onCreateNoteFromTemplate}
          insertRequest={insertRequest}
          onOpenShortcuts={onOpenShortcuts}
        />
      )}
    </div>
  ) : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <NoteTabs
        theme={theme}
        tabs={tabs}
        activeId={display?.id ?? null}
        onSelect={onSelectTab}
        onClose={onCloseTab}
        onNewTab={onNewTab}
        onStepBack={canStepBack ? () => onStepTab(-1) : undefined}
        onStepForward={canStepForward ? () => onStepTab(1) : undefined}
        onToggleSidebar={onToggleSidebar}
        onOpenSyncConflicts={onOpenSyncConflicts}
      />

      <div style={{ flex: 1, display: 'flex', flexDirection: 'row', minWidth: 0, minHeight: 0 }}>
        {isRibbon ? (
          <>
            {ribbonContent}
            {editorContent}
          </>
        ) : isRight ? (
          <>
            {editorContent}
            {listPaneContent}
          </>
        ) : (
          <>
            {listPaneContent}
            {editorContent}
          </>
        )}
      </div>

      <ContextMenu
        anchor={menuAnchor}
        actions={noteMenuActions}
        onDismiss={dismissMenu}
        theme={theme}
      />
    </div>
  );
}
