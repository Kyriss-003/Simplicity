import { create } from 'zustand';
import { folderRepository, noteRepository, prefsRepository, ROOT_FOLDER_ID } from '../db/storage';
import type { Folder, NewNoteInput, Note, NoteUpdateInput } from '../types';
import { collectSubtreeIds } from '../utils';

export const ARCHIVE_FOLDER_ID = '__archive__';
const NOTE_ORDER_PREF_KEY = 'note_order';

function readSyncNoteOrder(): string[] {
  const raw = prefsRepository.getPrefSync(NOTE_ORDER_PREF_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of parsed) {
      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (trimmed && !seen.has(trimmed)) {
          seen.add(trimmed);
          out.push(trimmed);
        }
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function sortNotesWithOrder(list: Note[], noteOrder: string[]): Note[] {
  const orderIndex = new Map<string, number>();
  for (let i = 0; i < noteOrder.length; i += 1) {
    orderIndex.set(noteOrder[i]!, i);
  }
  return [...list].sort((a, b) => {
    const pinDiff = (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0);
    if (pinDiff !== 0) return pinDiff;

    if (orderIndex.size > 0) {
      const idxA = orderIndex.get(a.uuid);
      const idxB = orderIndex.get(b.uuid);
      if (idxA !== undefined && idxB !== undefined) return idxA - idxB;
      if (idxA !== undefined) return 1;
      if (idxB !== undefined) return -1;
    }

    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export interface NoteStoreState {
  notes: Note[];
  allNotes: Note[];
  archivedNotes: Note[];
  folders: Folder[];
  isLoading: boolean;
  error: string | null;
  selectedFolderId: string | null;
  noteCounts: Record<string, number>;
  noteOrder: string[];

  initialize: () => Promise<void>;
  getAllNotes: () => Promise<void>;
  getAllFolders: () => Promise<void>;
  createNote: (input: NewNoteInput) => Promise<Note | null>;
  updateNote: (id: number, input: NoteUpdateInput) => Promise<Note | null>;
  togglePinNote: (id: number) => Promise<Note | null>;
  archiveNote: (id: number) => Promise<Note | null>;
  restoreNote: (id: number) => Promise<Note | null>;
  importNotes: (
    items: Array<NewNoteInput & { createdAt?: string; updatedAt?: string }>
  ) => Promise<Note[]>;
  syncNoteInState: (updated: Note) => void;
  applyNoteOrder: (order: string[]) => void;
  reorderNotes: (fromId: number, toId: number, position: 'before' | 'after') => string[] | null;
  softDeleteNote: (id: number) => Promise<void>;
  duplicateNote: (id: number) => Promise<Note | null>;
  moveNote: (noteId: number, targetFolderId: string) => Promise<void>;
  setSelectedFolder: (id: string | null) => Promise<void>;
  refreshNoteCounts: () => Promise<void>;

  createFolder: (label: string, parentId: string) => Promise<Folder | null>;
  renameFolder: (id: string, label: string) => Promise<void>;
  moveFolder: (id: string, targetParentId: string) => Promise<void>;
  duplicateFolder: (id: string) => Promise<void>;
  deleteFolder: (id: string) => Promise<void>;
}

export const useNoteStore = create<NoteStoreState>((set, get) => ({
  notes: [],
  allNotes: [],
  archivedNotes: [],
  folders: [],
  isLoading: false,
  error: null,
  selectedFolderId: ROOT_FOLDER_ID,
  noteCounts: {},
  noteOrder: readSyncNoteOrder(),

  initialize: async () => {
    set({ noteOrder: readSyncNoteOrder() });
    await get().getAllFolders();
    await get().getAllNotes();
    await get().refreshNoteCounts();
  },

  getAllNotes: async () => {
    set({ isLoading: true, error: null });
    try {
      const { selectedFolderId, noteOrder } = get();
      const activeOrder = noteOrder.length > 0 ? noteOrder : readSyncNoteOrder();
      const isArchiveView = selectedFolderId === ARCHIVE_FOLDER_ID;
      const [folderNotes, allNotes, archivedNotes] = await Promise.all([
        isArchiveView
          ? Promise.resolve([] as Note[])
          : noteRepository.getAllNotes(selectedFolderId ?? undefined),
        noteRepository.getAllNotes(),
        noteRepository.getArchivedNotes(),
      ]);
      set({
        notes: isArchiveView ? archivedNotes : sortNotesWithOrder(folderNotes, activeOrder),
        allNotes: sortNotesWithOrder(allNotes, activeOrder),
        archivedNotes,
        noteOrder: activeOrder,
        isLoading: false,
      });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unknown error', isLoading: false });
    }
  },

  getAllFolders: async () => {
    set({ isLoading: true, error: null });
    try {
      const folders = await folderRepository.getAllFolders();
      set({ folders, isLoading: false });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unknown error', isLoading: false });
    }
  },

  createNote: async (input) => {
    set({ isLoading: true, error: null });
    try {
      const { selectedFolderId } = get();
      const fallbackFolder =
        selectedFolderId && selectedFolderId !== ARCHIVE_FOLDER_ID
          ? selectedFolderId
          : ROOT_FOLDER_ID;
      const folderId =
        input.folderId && input.folderId !== ARCHIVE_FOLDER_ID
          ? input.folderId
          : fallbackFolder;
      const created = await noteRepository.createNote({ ...input, folderId });
      set((state) => {
        const nextOrder =
          state.noteOrder.length > 0 ? [created.uuid, ...state.noteOrder] : state.noteOrder;
        return {
          noteOrder: nextOrder,
          notes:
            created.folderId === state.selectedFolderId && !created.isArchived
              ? sortNotesWithOrder([created, ...state.notes], nextOrder)
              : state.notes,
          allNotes: created.isArchived
            ? state.allNotes
            : sortNotesWithOrder([created, ...state.allNotes], nextOrder),
          archivedNotes: created.isArchived
            ? [created, ...state.archivedNotes]
            : state.archivedNotes,
          noteCounts: created.isArchived
            ? state.noteCounts
            : {
                ...state.noteCounts,
                [folderId]: (state.noteCounts[folderId] ?? 0) + 1,
              },
          isLoading: false,
        };
      });
      return created;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unknown error', isLoading: false });
      return null;
    }
  },

  updateNote: async (id, input) => {
    try {
      const updated = await noteRepository.updateNote(id, input);
      if (updated) {
        get().syncNoteInState(updated);
      }
      return updated;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unknown error' });
      return null;
    }
  },

  syncNoteInState: (updated) => {
    set((state) => {
      const nextAll = updated.isArchived
        ? state.allNotes.filter((n) => n.id !== updated.id)
        : sortNotesWithOrder(
            state.allNotes.some((n) => n.id === updated.id)
              ? state.allNotes.map((n) => (n.id === updated.id ? updated : n))
              : [updated, ...state.allNotes],
            state.noteOrder
          );

      const nextArchived = updated.isArchived
        ? (state.archivedNotes.some((n) => n.id === updated.id)
            ? state.archivedNotes.map((n) => (n.id === updated.id ? updated : n))
            : [updated, ...state.archivedNotes]
          ).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        : state.archivedNotes.filter((n) => n.id !== updated.id);

      let nextNotes: Note[];
      if (state.selectedFolderId === ARCHIVE_FOLDER_ID) {
        nextNotes = nextArchived;
      } else {
        const belongsHere =
          !updated.isArchived &&
          (!state.selectedFolderId || updated.folderId === state.selectedFolderId);
        if (belongsHere) {
          nextNotes = sortNotesWithOrder(
            state.notes.some((n) => n.id === updated.id)
              ? state.notes.map((n) => (n.id === updated.id ? updated : n))
              : [updated, ...state.notes],
            state.noteOrder
          );
        } else {
          nextNotes = state.notes.filter((n) => n.id !== updated.id);
        }
      }

      return {
        notes: nextNotes,
        allNotes: nextAll,
        archivedNotes: nextArchived,
      };
    });
  },

  applyNoteOrder: (order) => {
    set((state) => ({
      noteOrder: order,
      notes:
        state.selectedFolderId === ARCHIVE_FOLDER_ID
          ? state.notes
          : sortNotesWithOrder(state.notes, order),
      allNotes: sortNotesWithOrder(state.allNotes, order),
    }));
  },

  reorderNotes: (fromId, toId, position) => {
    if (fromId === toId) return null;
    const { notes, allNotes, noteOrder, selectedFolderId } = get();
    if (selectedFolderId === ARCHIVE_FOLDER_ID) return null;
    const visibleSorted = sortNotesWithOrder(notes, noteOrder);
    const fromNote = visibleSorted.find((n) => n.id === fromId);
    const toNote = visibleSorted.find((n) => n.id === toId);
    if (!fromNote || !toNote) return null;

    const remaining = visibleSorted.filter((n) => n.id !== fromId);
    const pinned = remaining.filter((n) => Boolean(n.isPinned));
    const unpinned = remaining.filter((n) => !n.isPinned);

    const targetGroup = fromNote.isPinned ? pinned : unpinned;
    if (Boolean(fromNote.isPinned) === Boolean(toNote.isPinned)) {
      const targetIdx = targetGroup.findIndex((n) => n.id === toId);
      if (targetIdx === -1) {
        targetGroup.push(fromNote);
      } else {
        targetGroup.splice(position === 'after' ? targetIdx + 1 : targetIdx, 0, fromNote);
      }
    } else if (fromNote.isPinned) {
      // Pinned note dragged onto unpinned region: move to end of pinned section
      pinned.push(fromNote);
    } else {
      // Unpinned note dragged onto pinned region: move to top of unpinned section
      unpinned.unshift(fromNote);
    }

    const nextVisible = [...pinned, ...unpinned];
    const visibleIds = new Set(visibleSorted.map((n) => n.id));
    const sortedAll = sortNotesWithOrder(allNotes.length > 0 ? allNotes : visibleSorted, noteOrder);
    let cursor = 0;
    const mergedAll = sortedAll.map((n) => {
      if (visibleIds.has(n.id) && cursor < nextVisible.length) {
        return nextVisible[cursor++]!;
      }
      return n;
    });
    while (cursor < nextVisible.length) {
      mergedAll.push(nextVisible[cursor++]!);
    }

    const nextOrder = mergedAll.map((n) => n.uuid);
    set({
      noteOrder: nextOrder,
      notes: nextVisible,
      allNotes: mergedAll,
    });
    return nextOrder;
  },

  togglePinNote: async (id) => {
    const { allNotes, notes, archivedNotes } = get();
    const target =
      allNotes.find((n) => n.id === id) ??
      notes.find((n) => n.id === id) ??
      archivedNotes.find((n) => n.id === id);
    if (!target) return null;
    return get().updateNote(id, { isPinned: !target.isPinned });
  },

  archiveNote: async (id) => {
    try {
      const updated = await noteRepository.updateNote(id, {
        isArchived: true,
        isPinned: false,
      });
      if (updated) {
        get().syncNoteInState(updated);
        await get().refreshNoteCounts();
      }
      return updated;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unknown error' });
      return null;
    }
  },

  restoreNote: async (id) => {
    try {
      const { archivedNotes, allNotes, notes, folders } = get();
      const target =
        archivedNotes.find((n) => n.id === id) ??
        notes.find((n) => n.id === id) ??
        allNotes.find((n) => n.id === id);
      if (!target) return null;
      const folderExists = folders.some((f) => f.id === target.folderId);
      const updated = await noteRepository.updateNote(id, {
        isArchived: false,
        ...(folderExists ? {} : { folderId: ROOT_FOLDER_ID }),
      });
      if (updated) {
        get().syncNoteInState(updated);
        await get().refreshNoteCounts();
      }
      return updated;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unknown error' });
      return null;
    }
  },

  importNotes: async (items) => {
    set({ isLoading: true, error: null });
    try {
      const created = await noteRepository.importNotes(items);
      await get().getAllNotes();
      await get().refreshNoteCounts();
      set({ isLoading: false });
      return created;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unknown error', isLoading: false });
      return [];
    }
  },

  softDeleteNote: async (id) => {
    set({ isLoading: true, error: null });
    try {
      const removed = await noteRepository.softDeleteNote(id);
      if (removed) {
        set((state) => {
          const note =
            state.allNotes.find((n) => n.id === id) ??
            state.archivedNotes.find((n) => n.id === id) ??
            state.notes.find((n) => n.id === id);
          const folderId = note && !note.isArchived ? note.folderId : undefined;
          return {
            notes: state.notes.filter((n) => n.id !== id),
            allNotes: state.allNotes.filter((n) => n.id !== id),
            archivedNotes: state.archivedNotes.filter((n) => n.id !== id),
            noteCounts: folderId
              ? {
                  ...state.noteCounts,
                  [folderId]: Math.max(0, (state.noteCounts[folderId] ?? 1) - 1),
                }
              : state.noteCounts,
            isLoading: false,
          };
        });
      } else {
        set({ isLoading: false });
      }
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unknown error', isLoading: false });
    }
  },

  duplicateNote: async (id) => {
    set({ isLoading: true, error: null });
    try {
      const { allNotes, notes, archivedNotes } = get();
      const source =
        allNotes.find((note) => note.id === id) ??
        notes.find((note) => note.id === id) ??
        archivedNotes.find((note) => note.id === id);
      if (!source) {
        set({ isLoading: false });
        return null;
      }
      const created = await noteRepository.createNote({
        title: `${source.title} copy`,
        content: source.content,
        tags: [...source.tags],
        folderId: source.folderId,
        isArchived: source.isArchived,
      });
      await get().refreshNoteCounts();
      set({ isLoading: false });
      return created;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unknown error', isLoading: false });
      return null;
    }
  },

  moveNote: async (noteId, targetFolderId) => {
    set({ isLoading: true, error: null });
    try {
      const updated = await noteRepository.updateNote(noteId, {
        folderId: targetFolderId,
        isArchived: false,
      });
      if (updated) {
        get().syncNoteInState(updated);
      }
      set({ isLoading: false });
      await get().refreshNoteCounts();
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unknown error', isLoading: false });
    }
  },

  setSelectedFolder: async (id) => {
    set({ selectedFolderId: id });
    await get().getAllNotes();
  },

  refreshNoteCounts: async () => {
    try {
      const [rawAllNotes, archivedNotes] = await Promise.all([
        noteRepository.getAllNotes(),
        noteRepository.getArchivedNotes(),
      ]);
      const { noteOrder, selectedFolderId } = get();
      const activeOrder = noteOrder.length > 0 ? noteOrder : readSyncNoteOrder();
      const allNotes = sortNotesWithOrder(rawAllNotes, activeOrder);
      const counts: Record<string, number> = {};
      allNotes.forEach((n) => {
        counts[n.folderId] = (counts[n.folderId] ?? 0) + 1;
      });
      set({
        allNotes,
        archivedNotes,
        ...(selectedFolderId === ARCHIVE_FOLDER_ID ? { notes: archivedNotes } : {}),
        noteCounts: counts,
      });
    } catch {
      // ignore
    }
  },

  createFolder: async (label, parentId) => {
    set({ isLoading: true, error: null });
    try {
      const created = await folderRepository.createFolder(label, parentId);
      set((state) => ({ folders: [...state.folders, created], isLoading: false }));
      return created;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unknown error', isLoading: false });
      return null;
    }
  },

  renameFolder: async (id, label) => {
    set({ isLoading: true, error: null });
    try {
      const updated = await folderRepository.renameFolder(id, label);
      if (updated) {
        set((state) => ({
          folders: state.folders.map((folder) => (folder.id === id ? updated : folder)),
          isLoading: false,
        }));
      } else {
        set({ isLoading: false });
      }
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unknown error', isLoading: false });
    }
  },

  moveFolder: async (id, targetParentId) => {
    set({ isLoading: true, error: null });
    try {
      const moved = await folderRepository.moveFolder(id, targetParentId);
      if (moved) {
        await get().getAllFolders();
        await get().refreshNoteCounts();
      } else {
        set({ isLoading: false });
      }
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unknown error', isLoading: false });
    }
  },

  duplicateFolder: async (id) => {
    set({ isLoading: true, error: null });
    try {
      await folderRepository.duplicateFolder(id);
      await get().getAllFolders();
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unknown error', isLoading: false });
    }
  },

  deleteFolder: async (id) => {
    set({ isLoading: true, error: null });
    try {
      const removed = await folderRepository.softDeleteFolder(id);
      if (removed) {
        await noteRepository.softDeleteNotesInFolders(
          collectSubtreeIds(get().folders, id)
        );
        set((state) => {
          const doomed = collectSubtreeIds(state.folders, id);
          const folders = state.folders.filter((folder) => !doomed.includes(folder.id));
          const selectedFolderId = doomed.includes(state.selectedFolderId ?? '')
            ? ROOT_FOLDER_ID
            : state.selectedFolderId;
          return { folders, selectedFolderId, isLoading: false };
        });
        await get().getAllNotes();
        await get().refreshNoteCounts();
      } else {
        set({ isLoading: false });
      }
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Unknown error', isLoading: false });
    }
  },
}));
