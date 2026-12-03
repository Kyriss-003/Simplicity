-- ============================================================================
-- Full bidirectional sync schema for Simplicity (web + mobile compatible)
-- Syncs: notes, folders, events, prefs, note_templates, and tasks
-- ============================================================================

-- 1) Tables -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notes (
  id BIGSERIAL PRIMARY KEY,
  uuid TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  folder_id TEXT NOT NULL DEFAULT 'main',
  is_pinned INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  is_synced INTEGER NOT NULL DEFAULT 1
);

ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS is_pinned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS is_archived INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.folders (
  id TEXT NOT NULL,
  uuid TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  parent_id TEXT,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

ALTER TABLE public.folders ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE TABLE IF NOT EXISTS public.events (
  id BIGSERIAL PRIMARY KEY,
  uuid TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  starts_at TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 60,
  priority TEXT,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

ALTER TABLE public.events ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE TABLE IF NOT EXISTS public.prefs (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT ''
);

ALTER TABLE public.prefs ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.prefs ADD COLUMN IF NOT EXISTS updated_at TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS public.note_templates (
  id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Custom',
  description TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  is_built_in INTEGER NOT NULL DEFAULT 0,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.tasks (
  id BIGINT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  source_note TEXT NOT NULL DEFAULT '',
  done INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT '',
  is_deleted INTEGER NOT NULL DEFAULT 0
);

-- 2) Per-user uniqueness & query indexes -------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS uq_notes_user_uuid ON public.notes (user_id, uuid);
CREATE UNIQUE INDEX IF NOT EXISTS uq_folders_user_id ON public.folders (user_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_events_user_uuid ON public.events (user_id, uuid);
CREATE UNIQUE INDEX IF NOT EXISTS uq_prefs_user_key ON public.prefs (user_id, key);
CREATE UNIQUE INDEX IF NOT EXISTS uq_note_templates_user_id ON public.note_templates (user_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_tasks_user_id ON public.tasks (user_id, id);

CREATE INDEX IF NOT EXISTS idx_notes_user_folder ON public.notes (user_id, folder_id, is_deleted);
CREATE INDEX IF NOT EXISTS idx_folders_user ON public.folders (user_id, is_deleted);
CREATE INDEX IF NOT EXISTS idx_events_user_start ON public.events (user_id, starts_at, is_deleted);
CREATE INDEX IF NOT EXISTS idx_templates_user ON public.note_templates (user_id, is_deleted);
CREATE INDEX IF NOT EXISTS idx_tasks_user ON public.tasks (user_id, is_deleted);

-- 3) Auto-populate user_id from authenticated JWT -----------------------------
CREATE OR REPLACE FUNCTION public.set_workspace_user_id() RETURNS trigger AS $$
BEGIN
  IF NEW.user_id IS NULL THEN
    NEW.user_id := auth.uid();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_notes_user_id ON public.notes;
CREATE TRIGGER trg_notes_user_id BEFORE INSERT ON public.notes
  FOR EACH ROW EXECUTE FUNCTION public.set_workspace_user_id();

DROP TRIGGER IF EXISTS trg_folders_user_id ON public.folders;
CREATE TRIGGER trg_folders_user_id BEFORE INSERT ON public.folders
  FOR EACH ROW EXECUTE FUNCTION public.set_workspace_user_id();

DROP TRIGGER IF EXISTS trg_events_user_id ON public.events;
CREATE TRIGGER trg_events_user_id BEFORE INSERT ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.set_workspace_user_id();

DROP TRIGGER IF EXISTS trg_prefs_user_id ON public.prefs;
CREATE TRIGGER trg_prefs_user_id BEFORE INSERT ON public.prefs
  FOR EACH ROW EXECUTE FUNCTION public.set_workspace_user_id();

DROP TRIGGER IF EXISTS trg_note_templates_user_id ON public.note_templates;
CREATE TRIGGER trg_note_templates_user_id BEFORE INSERT ON public.note_templates
  FOR EACH ROW EXECUTE FUNCTION public.set_workspace_user_id();

DROP TRIGGER IF EXISTS trg_tasks_user_id ON public.tasks;
CREATE TRIGGER trg_tasks_user_id BEFORE INSERT ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.set_workspace_user_id();

-- 4) Enable RLS & owner-scoped policies (initplan optimized) ------------------
ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.note_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.notes, public.folders, public.events, public.prefs, public.note_templates, public.tasks FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notes, public.folders, public.events, public.prefs, public.note_templates, public.tasks TO authenticated;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['notes', 'folders', 'events', 'prefs', 'note_templates', 'tasks']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "%s_select_own" ON public.%I', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_insert_own" ON public.%I', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_update_own" ON public.%I', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_delete_own" ON public.%I', tbl, tbl);

    EXECUTE format('CREATE POLICY "%s_select_own" ON public.%I FOR SELECT TO authenticated USING (user_id = (select auth.uid()))', tbl, tbl);
    EXECUTE format('CREATE POLICY "%s_insert_own" ON public.%I FOR INSERT TO authenticated WITH CHECK (user_id = (select auth.uid()))', tbl, tbl);
    EXECUTE format('CREATE POLICY "%s_update_own" ON public.%I FOR UPDATE TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()))', tbl, tbl);
    EXECUTE format('CREATE POLICY "%s_delete_own" ON public.%I FOR DELETE TO authenticated USING (user_id = (select auth.uid()))', tbl, tbl);
  END LOOP;
END
$$;

-- 5) Enable Realtime notifications for live cross-device sync -----------------
DO $$
DECLARE
  tbl TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH tbl IN ARRAY ARRAY['notes', 'folders', 'events', 'prefs', 'note_templates', 'tasks']
    LOOP
      BEGIN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
      EXCEPTION WHEN duplicate_object THEN
        NULL;
      END;
    END LOOP;
  END IF;
END
$$;
