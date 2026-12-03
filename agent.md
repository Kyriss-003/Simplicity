# Simplicity — Agent & Architecture Guide

Simplicity is a calm, local-first workspace for Markdown notes, folders, tasks, scratch pad, and agenda/calendar scheduling. The repository contains two sibling apps sharing the same design language and Supabase backend schema:

1. **Root Web / Hybrid App (`/src`, `"simplicity-web"`)** — Vite 6 + React 19 + TypeScript 5.7 + Zustand 5 + Lucide React + `@supabase/supabase-js` v2.
2. **Expo Native / Mobile App (`/notes-app`)** — Expo SDK 57 + React Native 0.86.3 + TypeScript 6 + `expo-sqlite` + `react-native-reanimated` 4.5 + `@expensify/react-native-live-markdown` + Jest 29 (`notes-app/AGENTS.md`).

---

## 1. Commands & Environment

### Root Web / Hybrid App (`/`)
- `npm run dev` — Vite dev server on `0.0.0.0:3000` (with `/auth/callback` middleware serving `public/auth/callback/index.html`).
- `npm run lint` — `tsc --noEmit` (required before finishing changes).
- `npm run build` — `tsc --noEmit && vite build`.
- `npm run preview` — Vite preview server on port `3000`.
- **Optional Supabase env vars** (`.env.example`):
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_ANON_KEY`
  - When unset, the app runs purely in local browser storage with no network dependency.

### Native Mobile App (`/notes-app`)
- `npm run typecheck` — `tsc --noEmit`.
- `npm test` — Jest test suite.
- `npx expo start` — Expo Metro dev server.
- See `notes-app/AGENTS.md` for Expo-specific rules.

---

## 2. Cross-Platform Build Targets

Always design and verify features with all four target runtimes in mind:
- **Android builds** (Expo native `/notes-app`, or Capacitor / Cordova / Android WebView / installed mobile PWA wrapping `/src`).
- **Windows builds** (Electron / Tauri desktop wrapper or desktop browser).
- **Linux builds** (Electron / Tauri desktop wrapper or desktop browser).
- **Web builds** (standard desktop and mobile browser tabs).

### Runtime Platform Detection (`src/utils.ts`)
Use `getAppPlatform(): AppPlatformInfo` instead of ad-hoc viewport checks when gating native/installed-app behaviour:
- `target`: `'android' | 'windows' | 'linux' | 'web'`.
- `isMobileApp`: `true` **only** for native/installed mobile runtimes (Capacitor Android/iOS, `ReactNativeWebView`, Cordova, Android WebView `; wv)`, or standalone-display mobile PWAs). **False for mobile-sized web browser viewports.**
- `isDesktopApp`: `true` for Electron or Tauri wrappers (`window.electron`, `window.electronAPI`, `__TAURI__`, `__TAURI_INTERNALS__`, or Electron UA).
- `isWeb`: `true` for standard browser tabs (including narrow/mobile browser windows).
- `reloadApp()`: reloads the current window safely (`window.location.reload()`).

**Platform-specific rules**:
- Never rely on browser-only APIs (`window.alert`, `window.open` without popup/fallback handling, CSS hover-only interactions) without graceful touch/desktop fallbacks.
- Keep `html, body, #root` locked to `100vw` / `100dvh` (`src/index.css`) with internal scroll containers and `-webkit-overflow-scrolling: touch` so mobile WebViews and desktop wrappers do not exhibit rubber-band body scroll.
- Keep `user-select` / touch targets (`>= 32–44px`), keyboard shortcuts (`Ctrl/⌘`), and `prefers-reduced-motion` respected across Windows/Linux/Android/Web.

---

## 3. Authentication & Local-Only Mode

Implemented across `src/store/useAuthStore.ts`, `src/components/AuthGate.tsx`, `src/components/welcome/WelcomeScreen.tsx`, `src/screens/AuthScreen.tsx`, and `src/screens/SettingsScreen.tsx`:

- **Try-first / Local-Only Mode**:
  - `WelcomeScreen` offers **Continue with Email**, **Continue with Google**, and **Try without an account** (`continueLocally()`).
  - `AuthScreen` accepts `initialMode?: 'signin' | 'signup'` and `onContinueLocally?: () => void` ("Try locally without an account").
  - Local-only sessions use `LocalUser` with `provider: 'local'`, `id: 'local_workspace'`, `fullName: 'Local Workspace'`, persisted under `AUTH_KEY = 'simplicity_local_session_v1'`.
  - **Persistence invariant**: In `useAuthStore.initialize()`, `getSession()` and `onAuthStateChange()` preserve a stored `provider === 'local'` session across page reloads even when Supabase is configured (only clearing it on explicit `SIGNED_OUT` or once an authenticated Supabase user signs in).
  - When a real Supabase user signs in (`email` or `google`), `AUTH_KEY` is removed from `localStorage` and `startWorkspaceSync(mapped.id)` starts.
- **Upgrading from Local-Only to an Account**:
  - Clicking the below-header **`Local`** button calls `useAuthStore.openAccountCreation()`, which stops sync, clears `AUTH_KEY`, sets `user: null`, `authView: 'signup'`, and `returnToLocalOnBack: true`.
  - Pressing **Back** on the signup screen calls `cancelAccountCreation()`, which restores local-only mode if `returnToLocalOnBack` is true (`AuthGate` hides the redundant "Try locally without an account" link while `returnToLocalOnBack` is true).
  - In `SettingsScreen` → **Accounts**, local-only users see local-storage copy and an accented **Sign in to sync** action instead of a destructive red **Sign out** button.
  - **Data preservation invariant**: `supabaseSync.ts` tracks `LAST_SYNC_USER_KEY` (`simplicity_last_sync_user_v1`) and only calls `clearWorkspaceLocalStorage()` when `prevUser && prevUser !== userId` (switching between two different authenticated Supabase accounts). Upgrading from `local` (`prevUser` unset) merges existing local notes/folders/events/prefs/templates/tasks into the newly created Supabase account instead of wiping them.
- **Google OAuth in Embedded Iframes (`useAuthStore.ts` + `public/auth/callback/index.html` + `vite.config.ts`)**:
  - When running top-level (`!isEmbeddedIframe()`), uses standard `supabase.auth.signInWithOAuth`.
  - Inside an embedded iframe (e.g., AI Studio preview), opens a popup (`skipBrowserRedirect: true`, `redirectTo: ${origin}/auth/callback`). `public/auth/callback/index.html` posts `SIMPLICITY_OAUTH_CALLBACK` (with `code` or `accessToken`/`refreshToken`) back via `window.opener.postMessage`, and `useAuthStore` exchanges the code via `exchangeCodeForSession` or `setSession`, validated by `isTrustedCallbackOrigin()`.

---

## 4. Header, Navigation & Mobile App Reload

### `TopHeader` (`src/components/TopHeader.tsx` & `notes-app/src/components/TopHeader.tsx`)
- **Greeting & Name Priority**:
  - In `HomeScreen.tsx`, `isGenericUserPlaceholder` ignores generic names (`/^(workspace|local workspace|user|guest)$/i`) so the header greets cleanly until the user sets `displayName` or signs in with a personal name.
  - Clicking the greeting opens inline display-name editing (`onUpdateUserName`), with `overflowWrap: 'break-word'` and `-webkit-line-clamp: 2` so long names wrap cleanly without clipping.
- **Compact Action Cluster**:
  - Right-side icon actions (**Search**, **Refresh**, **Toggle Note List**, **MoreVertical** three-dot menu) sit in an inline cluster (`gap: isMobile ? 1 : 2`, button `32x36px` mobile / `36x36px` desktop, icons `18px`/`19px`, subtle `ink.pillBg` hover) with tighter header padding (`0 10px 0 8px` on mobile) and smaller sidebar toggle (`36px` mobile) so the greeting + user's name keep maximum horizontal space.
  - `notes-app/src/components/TopHeader.tsx` mirrors this tightened mobile padding/gaps and compact action buttons (`34x36px`, `18px` icons).
- **Below-Header `Local` Indicator**:
  - `SyncStatusIndicator` (`src/components/shared/SyncStatusIndicator.tsx`) returns `null` when `user?.provider === 'local'` so it never occupies `<header>` width or truncates the greeting.
  - Instead, `TopHeader` renders an unobtrusive `● Local` button **directly below `</header>`** (`height: 22`, `marginTop: -6`, aligned under the greeting/wordmark), clicking which calls `openAccountCreation()` to jump straight to account creation (`signup`).

### Swipe-Down-and-Hold Auto-Reload (`OverviewScreen.tsx`)
- **Web / Hybrid (`src/screens/OverviewScreen.tsx`)**:
  - Strictly gated on `getAppPlatform().isMobileApp` (disabled on regular mobile-sized web browsers, desktop browsers, and desktop wrappers).
  - When scrolled to top (`scrollTop <= 0`), pulling down past `PULL_RELOAD_THRESHOLD_PX` (`54px` damped) starts a `450ms` hold timer (`PULL_RELOAD_HOLD_MS`) with a circular SVG progress indicator (`Swipe down to reload` → `Hold to reload…` → `Reloading app…`).
  - Completing the hold flushes pending note saves and sync (`onReloadApp`: `flushPendingSave()` + `flushPendingSync()`) and triggers `reloadApp()`.
- **Native Expo (`notes-app/src/screens/OverviewScreen.tsx`)**:
  - Uses native `<RefreshControl>` gated on `Platform.OS === 'android' || Platform.OS === 'ios'` (excluded on React Native Web).

---

## 5. Architecture, Persistence & Full Supabase Sync

### Layer Structure (`/src`)
- `src/types.ts` — Domain types (`Note`, `NoteTemplate`, `Event`, `Folder`, `Task`, `ScreenKey`, `SettingsSection`, `LayoutPrefs`, `NotesLayout`, `DockPosition`, `DockVariant`, `FabVariant`).
- `src/theme.ts` — Design tokens (`Dark`, `OLED`, `Light`, `B&W` themes; `Claude`, `Lavender`, `Black`, `White` accents; `Typography.app`, `Layout`, `Radius`, `surfaceTheme()`).
- `src/db/storage.ts` — `localStorage`-backed repositories (`noteRepository`, `folderRepository`, `eventRepository`, `prefsRepository`), automatic first-run workspace seeding (`ensureSeeded`), local mutation notifications (`notifyLocalMutation()`), and `base_updated_at` tracking for conflict detection.
- `src/store/` — Separate Zustand stores:
  - `useAuthStore.ts` — Auth, local-only session, OAuth popup flow.
  - `useNoteStore.ts` — Notes, folders, pin sorting, custom UUID `noteOrder` drag-reordering (`sortNotesWithOrder`).
  - `useEventStore.ts` — Calendar/agenda events with priority (`urgent`, `high`, `medium`, `low`), pinning, duration clamping (`15–1440m`).
  - `usePrefsStore.ts` — Theme, accent, display name, overview layout/order, dock/FAB variants, `notesLayout` (`left` | `right` | `ribbon`), `noteOrder`, sidebar/list widths.
  - `useTemplateStore.ts` — Built-in and custom `NoteTemplate` CRUD + reset.

### Full Bidirectional Sync (`src/db/supabaseSync.ts` + `supabase/migrations/20261125_web_full_sync.sql`)
- Syncs **6 domains** scoped by `user_id` with RLS (`auth.uid()`) and Supabase Realtime subscriptions (`workspace-sync-${userId}`):
  1. `notes` (with `is_pinned` and `is_archived` fallbacks via `prefs` — `__simplicity_archived_note_uuids_v1__` — if columns are missing on legacy schemas)
  2. `folders`
  3. `events`
  4. `prefs` (with optional `updated_at` fallback)
  5. `note_templates` (with `__simplicity_templates_bundle_v1__` fallback in `prefs` if table missing)
  6. `tasks` (with `__simplicity_tasks_bundle_v1__` fallback in `prefs` if table missing) + Scratch Pad (`__simplicity_scratch_v1__` in `prefs`)
- **Offline & Lifecycle Resilience**:
  - Debounced push (`280ms`) on local mutations, debounced pull (`220ms`) on Realtime events, and automatic flush/sync on `online`, `offline`, `focus`, `visibilitychange`, and `pagehide`.
  - Pending change counter and status (`idle` | `syncing` | `synced` | `offline` | `error`) exposed to `SyncStatusIndicator` and Settings.
- **Note Conflict Detection & Resolution (`ConflictResolutionModal.tsx`)**:
  - Tracks `base_updated_at` and pending drafts (`simplicity_note_drafts_v1`).
  - Identical edits on both sides auto-reconcile without prompting.
  - Divergent edits raise a `NoteConflict` letting the user keep **local**, keep **remote**, or keep **both** (`(Conflict copy)`).

---

## 6. Editor, Templates, Portability, Tags, Search & Agenda

- **Live Markdown Editor (`src/components/notes/Editor.tsx`, `LiveMarkdownTextarea.tsx`, `MarkdownReadView.tsx`, `autoPairs.ts`, `markdownParser.ts`)**:
  - Transparent `<textarea>` layered over synchronized styled segments (`width-neutral` styles for 1:1 caret alignment).
  - Supports Write / Read modes, formatting toolbar (headings, bold, italic, strike, highlight, code, codeblock, lists, checklists, blockquote, link, table, divider), auto-pairing, list continuation on `Enter`, interactive checkboxes in Read mode, and word/char/read-time stats.
- **Crash-Safe Auto-Save & Draft Recovery (`src/hooks/useNoteAutoSave.ts`)**:
  - Writes instant drafts to `simplicity_note_drafts_v1` on keystrokes, debounces persistence (`600ms`) with a `5000ms` interval safety net, and flushes synchronously on `visibilitychange`, `pagehide`, `beforeunload`, and unmount. `recoverPendingDrafts()` replays unpersisted drafts on startup.
- **Note Templates (`src/db/templates.ts`, `TemplatesModal.tsx`, `TemplatePreviewModal.tsx`)**:
  - 6 built-in starter templates (`Daily Note`, `Tomorrow Plan`, `Personal Diary`, `Meeting Notes`, `Project Brief`, `Weekly Review`) plus user-created templates and delete tombstones.
  - Supports `{{token}}` placeholders (`date`, `tomorrow`, `time`, `weekday`, `title`, plus custom prompt fields).
  - Type `/template` (or `/tpl` / `/t` prefix) inside the editor for inline quick picker (`Enter` to preview & insert, `Shift+Enter` to create a new note).
- **Portability / Import & Export (`src/db/portability.ts`, `ImportExportModal.tsx`)**:
  - Exports single notes, folders, or full workspaces as Markdown (with YAML frontmatter or `<!-- simplicity-note: ... -->` bundle markers) or `simplicity-notes` JSON v1.
  - Imports `.md` (single frontmatter or bundled) and `.json` files with optional folder-matching/auto-creation.
- **Tags & Filtering (`TagEditorModal.tsx`, `OverviewScreen.tsx`)**:
  - Assign/edit note tags with normalized labels (`#` stripped, 32-char cap); Overview displays tag filter chips with counts.
- **Global Quick Search & Keyboard Shortcuts (`SearchModal.tsx`, `KeyboardShortcutsModal.tsx`, `HomeScreen.tsx`)**:
  - `Ctrl/⌘ + K` (outside editor) or header Search icon searches note titles, content, tags, and folders with match highlighting.
  - `Ctrl/⌘ + /` or `?` (outside text inputs) toggles the global `KeyboardShortcutsModal` (also reachable subtly via Sidebar footer icon, Overview overflow menu, Editor toolbar/footer, and Settings → Shortcuts), alongside global bindings (`Alt + N` new note, `Ctrl/⌘ + S` save, `Ctrl/⌘ + \` toggle sidebar, `Alt + 1..4` screen navigation, `Esc` dismiss).
- **Note List Drag-and-Drop Reordering (`NotesView.tsx`, `useNoteStore.ts`, `usePrefsStore.ts`)**:
  - Root Web/Hybrid app uses unified Pointer Events (`beginPointerDrag` with `touchAction: 'none'` grip handles, mouse row drag with `6px` threshold, `rAF` edge auto-scroll, drop indicator line, ribbon layout drag, and `Alt + ↑/↓` keyboard reordering), persisted via `note_order` preference (`noteOrder` UUIDs); disabled inside the Archive view.
  - Native Expo (`/notes-app`) uses `DraggableList` (`PanResponder` + Reanimated springs + keyboard `↑/↓` reordering) wired through `useNoteStore.reorderNotes` and persisted via `usePrefsStore.noteOrder`.
- **Move to Archive (`storage.ts`, `useNoteStore.ts`, `Sidebar.tsx`, `NotesView.tsx`, `NotesCardRow.tsx`, `Editor.tsx`, `SearchModal.tsx`)**:
  - Soft-archiving (`isArchived: boolean`, SQLite/Supabase `is_archived` with `prefs` fallback) moves notes out of active folders, Overview cards, tag counts, and default quick search without deleting them.
  - Accessible via **Move to Archive** in note row menus, Overview note card menus, and the Editor 3-dot menu.
  - Dedicated **Archive** browser view (`ARCHIVE_FOLDER_ID = '__archive__'`) in the Sidebar and Notes list header supports **Restore from Archive** (returning to the note's original folder or `ROOT_FOLDER_ID` if deleted), **Move to folder** (restoring directly into a chosen folder), and **Delete**. Deleting a parent folder preserves archived notes inside it by reassigning them to `ROOT_FOLDER_ID`. `SearchModal` includes an opt-in **Archived** filter toggle.
- **Agenda & Time Scroll Wheel (`AgendaScreen.tsx`, `EventEditorDialog.tsx`, `TimeScrollWheel.tsx`, `WeekStrip.tsx`, `MonthPickerPopover.tsx`)**:
  - Momentum/spring-detent wheel picker for event times alongside week strip, month popover, priority tags, and pinned upcoming events.
