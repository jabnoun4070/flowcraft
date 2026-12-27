-- ============================================================
-- FlowCraft Pro — COMPLETE database setup
--
-- This ONE file replaces every earlier SQL file:
--   01-supabase-schema.sql, the Step 2 hardening file,
--   flowcraft-supabase-setup.sql, -phase2.sql, -phase3.sql.
-- Do not run those. Run only this.
--
-- HOW: Supabase → SQL Editor → new query → paste all of this → Run.
-- Idempotent: safe to run again at any time.
--
-- Sections:
--   1  projects table + indexes (incl. soft-delete and tags columns)
--   2  size / validity guard
--   3  quota guard
--   4  updated_at ownership (the conflict-detection fix)
--   5  membership (multiplayer) + access helpers
--   6  RLS policies for projects
--   7  version history
--   8  comments
--   9  invite + listing RPCs
--  10  grants + realtime
--  11  scheduled cleanup (pg_cron)
--  12  image storage
--  13  verification
-- ============================================================


-- ============================================================
-- 1. Projects
-- ============================================================
create table if not exists public.projects (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null references auth.users (id) on delete cascade,
  tool        text not null,                  -- 'pro'|'proto'|'poster'|'schema'|'data'
  title       text not null default 'Untitled',
  data        jsonb not null default '{}',    -- the tool's document object
  is_public   boolean not null default false, -- true = readable via share link
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Backfill for installs that predate a column.
alter table public.projects add column if not exists updated_at timestamptz not null default now();
alter table public.projects add column if not exists is_public  boolean     not null default false;
alter table public.projects add column if not exists deleted_at timestamptz;
alter table public.projects add column if not exists tags       text[]      not null default '{}';

create index if not exists projects_owner_tool_idx
  on public.projects (owner, tool, updated_at desc);
create index if not exists projects_owner_updated_idx
  on public.projects (owner, updated_at desc);
create index if not exists projects_live_idx
  on public.projects (owner, updated_at desc) where deleted_at is null;
create index if not exists projects_tags_idx
  on public.projects using gin (tags);


-- ============================================================
-- 2. Size + validity guard
--    2 MB matches FCSize.LIMIT in flowcraft-extras.js, so the friendly
--    in-app warning fires before Postgres refuses the write.
-- ============================================================
create or replace function public.guard_project_row()
returns trigger language plpgsql as $$
begin
  if pg_column_size(new.data) > 2 * 1024 * 1024 then
    raise exception 'document too large (max 2MB)';
  end if;
  if length(coalesce(new.title,'')) > 200 then
    new.title := left(new.title, 200);
  end if;
  if new.tool not in ('pro','proto','poster','schema','data') then
    raise exception 'invalid tool';
  end if;
  return new;
end $$;

drop trigger if exists projects_guard on public.projects;
create trigger projects_guard
  before insert or update on public.projects
  for each row execute function public.guard_project_row();


-- ============================================================
-- 3. Quota guard (insert only — updates are never capped)
-- ============================================================
create or replace function public.guard_project_quota()
returns trigger language plpgsql as $$
declare cnt int;
begin
  select count(*) into cnt
    from public.projects
   where owner = new.owner and tool = new.tool and deleted_at is null;
  if cnt >= 200 then
    raise exception 'project limit reached for this tool (max 200)';
  end if;
  return new;
end $$;

drop trigger if exists projects_quota on public.projects;
create trigger projects_quota
  before insert on public.projects
  for each row execute function public.guard_project_quota();


-- ============================================================
-- 4. updated_at ownership  ← IMPORTANT
--
-- The app uses updated_at as an optimistic-concurrency token: it saves
-- with `where updated_at = <what I loaded>`, and zero matched rows means
-- somebody else saved first. A trigger that rewrites updated_at would
-- take that token out of the client's hands and make conflict detection
-- unreliable, so any such trigger is removed here.
-- ============================================================
drop trigger  if exists projects_touch on public.projects;
drop function if exists public.touch_updated_at();

-- ALTERNATIVE (only if you want the DATABASE to own the stamp):
-- uncomment below, and in flowcraft-cloud.js change
--   .update({ data: doc, title, updated_at: new Date().toISOString() })
-- to
--   .update({ data: doc, title })
-- Use one approach or the other, never both.
--
-- create or replace function public.touch_updated_at()
-- returns trigger language plpgsql as $$
-- begin new.updated_at = now(); return new; end $$;
-- create trigger projects_touch before update on public.projects
--   for each row execute function public.touch_updated_at();


-- ============================================================
-- 5. Membership + access helpers
--
-- The helpers are SECURITY DEFINER so they bypass RLS. That is what
-- breaks the classic recursion: a projects policy that queries members,
-- whose policy queries projects, forever.
-- ============================================================
create table if not exists public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id    uuid not null references auth.users (id)      on delete cascade,
  role       text not null default 'editor',   -- 'editor' | 'viewer'
  invited_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

create index if not exists project_members_user_idx on public.project_members (user_id);

alter table public.project_members enable row level security;

create or replace function public.can_access_project(pid uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select exists (select 1 from public.projects p
                  where p.id = pid and p.owner = auth.uid())
      or exists (select 1 from public.project_members m
                  where m.project_id = pid and m.user_id = auth.uid());
$$;

create or replace function public.can_edit_project(pid uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select exists (select 1 from public.projects p
                  where p.id = pid and p.owner = auth.uid())
      or exists (select 1 from public.project_members m
                  where m.project_id = pid and m.user_id = auth.uid() and m.role = 'editor');
$$;

drop policy if exists "members_read" on public.project_members;
create policy "members_read" on public.project_members
  for select using (public.can_access_project(project_id));

drop policy if exists "members_owner_write" on public.project_members;
create policy "members_owner_write" on public.project_members
  for all
  using       (exists (select 1 from public.projects p where p.id = project_id and p.owner = auth.uid()))
  with check  (exists (select 1 from public.projects p where p.id = project_id and p.owner = auth.uid()));

drop policy if exists "members_self_leave" on public.project_members;
create policy "members_self_leave" on public.project_members
  for delete using (user_id = auth.uid());


-- ============================================================
-- 6. RLS on projects
-- ============================================================
alter table public.projects enable row level security;

-- Drop every historical policy name so re-runs stay clean.
drop policy if exists "owner_full_access"  on public.projects;
drop policy if exists "public_read_shared" on public.projects;
drop policy if exists "project_read"       on public.projects;
drop policy if exists "project_update"     on public.projects;
drop policy if exists "project_insert"     on public.projects;
drop policy if exists "project_delete"     on public.projects;

-- READ: owner, invited member, or anyone when the row is link-shared.
create policy "project_read" on public.projects
  for select using (
    owner = auth.uid() or is_public = true or public.can_access_project(id)
  );

-- UPDATE: owner or an 'editor' member.
create policy "project_update" on public.projects
  for update using (public.can_edit_project(id))
          with check (public.can_edit_project(id));

-- INSERT: you may only create rows you own.
create policy "project_insert" on public.projects
  for insert with check (owner = auth.uid());

-- DELETE: owner only. Members leave; they don't delete.
create policy "project_delete" on public.projects
  for delete using (owner = auth.uid());


-- ============================================================
-- 7. Version history
-- ============================================================
create table if not exists public.project_versions (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  data       jsonb not null,
  title      text,
  author     uuid references auth.users (id),
  label      text,
  created_at timestamptz not null default now()
);

create index if not exists project_versions_idx
  on public.project_versions (project_id, created_at desc);

alter table public.project_versions enable row level security;

drop policy if exists "versions_read" on public.project_versions;
create policy "versions_read" on public.project_versions
  for select using (public.can_access_project(project_id));

drop policy if exists "versions_write" on public.project_versions;
create policy "versions_write" on public.project_versions
  for insert with check (public.can_edit_project(project_id));

drop policy if exists "versions_prune" on public.project_versions;
create policy "versions_prune" on public.project_versions
  for delete using (public.can_edit_project(project_id));

-- Keep only the newest 30 snapshots per project.
create or replace function public.prune_project_versions()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.project_versions
   where id in (
     select id from public.project_versions
      where project_id = new.project_id
      order by created_at desc
      offset 30
   );
  return new;
end $$;

drop trigger if exists versions_prune_trg on public.project_versions;
create trigger versions_prune_trg
  after insert on public.project_versions
  for each row execute function public.prune_project_versions();


-- ============================================================
-- 8. Comments (work on share links too)
-- ============================================================
create table if not exists public.project_comments (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  author      uuid references auth.users (id) on delete set null,
  author_name text,                 -- for share-link viewers
  body        text not null,
  anchor      jsonb,                -- {x,y} or {elementId,ox,oy,x,y}
  resolved    boolean not null default false,
  created_at  timestamptz not null default now()
);

create index if not exists project_comments_idx
  on public.project_comments (project_id, created_at desc);

alter table public.project_comments enable row level security;

drop policy if exists "comments_read" on public.project_comments;
create policy "comments_read" on public.project_comments
  for select using (
    public.can_access_project(project_id)
    or exists (select 1 from public.projects p where p.id = project_id and p.is_public = true)
  );

drop policy if exists "comments_write" on public.project_comments;
create policy "comments_write" on public.project_comments
  for insert with check (
    auth.uid() is not null and (
      public.can_access_project(project_id)
      or exists (select 1 from public.projects p where p.id = project_id and p.is_public = true)
    )
  );

drop policy if exists "comments_modify" on public.project_comments;
create policy "comments_modify" on public.project_comments
  for update using (
    author = auth.uid()
    or exists (select 1 from public.projects p where p.id = project_id and p.owner = auth.uid())
  );

drop policy if exists "comments_delete" on public.project_comments;
create policy "comments_delete" on public.project_comments
  for delete using (
    author = auth.uid()
    or exists (select 1 from public.projects p where p.id = project_id and p.owner = auth.uid())
  );

create or replace function public.guard_comment()
returns trigger language plpgsql as $$
begin
  if length(coalesce(new.body,'')) = 0 then
    raise exception 'comment cannot be empty';
  end if;
  if length(new.body) > 4000 then
    raise exception 'comment too long (max 4000 characters)';
  end if;
  return new;
end $$;

drop trigger if exists comments_guard on public.project_comments;
create trigger comments_guard
  before insert or update on public.project_comments
  for each row execute function public.guard_comment();


-- ============================================================
-- 9. RPCs
-- ============================================================

-- Invite by email. Clients cannot read auth.users, so this runs as
-- SECURITY DEFINER. It only ever reveals whether the invite succeeded.
create or replace function public.invite_to_project(
  pid uuid, invitee_email text, member_role text default 'editor'
)
returns json language plpgsql security definer set search_path = public as $$
declare
  target uuid;
  is_owner boolean;
begin
  if member_role not in ('editor','viewer') then
    raise exception 'invalid role';
  end if;

  select exists(select 1 from public.projects where id = pid and owner = auth.uid())
    into is_owner;
  if not is_owner then
    raise exception 'only the project owner can invite people';
  end if;

  select id into target from auth.users where lower(email) = lower(invitee_email) limit 1;
  if target is null then
    raise exception 'no user found with that email';
  end if;
  if target = auth.uid() then
    raise exception 'you already own this project';
  end if;

  insert into public.project_members (project_id, user_id, role, invited_by)
  values (pid, target, member_role, auth.uid())
  on conflict (project_id, user_id) do update set role = excluded.role;

  return json_build_object('ok', true, 'user_id', target);
end $$;

revoke all on function public.invite_to_project(uuid, text, text) from public, anon;
grant execute on function public.invite_to_project(uuid, text, text) to authenticated;

-- Owned + shared-with-me in one round trip (powers the hub).
create or replace function public.my_projects(limit_n int default 50)
returns table (
  id uuid, title text, tool text, updated_at timestamptz,
  is_public boolean, owner uuid, role text, tags text[]
)
language sql security definer set search_path = public stable as $$
  select p.id, p.title, p.tool, p.updated_at, p.is_public, p.owner,
         case when p.owner = auth.uid() then 'owner'
              else coalesce(m.role,'viewer') end as role,
         p.tags
    from public.projects p
    left join public.project_members m
      on m.project_id = p.id and m.user_id = auth.uid()
   where p.deleted_at is null
     and (p.owner = auth.uid() or m.user_id = auth.uid())
   order by p.updated_at desc
   limit limit_n;
$$;

grant execute on function public.my_projects(int) to authenticated;


-- ============================================================
-- 10. Grants + realtime
-- ============================================================
revoke all on public.projects from anon;
grant select on public.projects to anon;   -- read-only; RLS gates to is_public
grant select, insert, update, delete on public.projects         to authenticated;
grant select, insert, update, delete on public.project_members  to authenticated;
grant select, insert,         delete on public.project_versions to authenticated;
grant select, insert, update, delete on public.project_comments to authenticated;
grant select on public.project_comments to anon;   -- share-link viewers read

-- Presence/broadcast channels need the table in the realtime publication.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public' and tablename = 'projects'
  ) then
    alter publication supabase_realtime add table public.projects;
  end if;
exception when others then
  raise notice 'Could not add projects to supabase_realtime (%). Add it under Database → Replication.', sqlerrm;
end $$;


-- ============================================================
-- 11. Scheduled cleanup
-- ============================================================
create or replace function public.flowcraft_nightly_cleanup()
returns void language plpgsql security definer set search_path = public as $$
declare
  purged_projects int;
  purged_versions int;
begin
  with gone as (
    delete from public.projects
     where deleted_at is not null and deleted_at < now() - interval '30 days'
    returning 1
  ) select count(*) into purged_projects from gone;

  with gone2 as (
    delete from public.project_versions v
     where not exists (select 1 from public.projects p where p.id = v.project_id)
    returning 1
  ) select count(*) into purged_versions from gone2;

  raise notice 'flowcraft cleanup: % projects, % versions', purged_projects, purged_versions;
end $$;

revoke all on function public.flowcraft_nightly_cleanup() from public, anon;

-- pg_cron is optional. If unavailable the function still exists and can be
-- called manually or from a scheduled Edge Function.
do $$
begin
  create extension if not exists pg_cron with schema extensions;

  perform cron.unschedule('flowcraft-nightly-cleanup')
    where exists (select 1 from cron.job where jobname = 'flowcraft-nightly-cleanup');

  perform cron.schedule(
    'flowcraft-nightly-cleanup',
    '15 3 * * *',
    $inner$ select public.flowcraft_nightly_cleanup(); $inner$
  );
exception when others then
  raise notice 'pg_cron unavailable (%). Run select public.flowcraft_nightly_cleanup(); manually or on a timer.', sqlerrm;
end $$;


-- ============================================================
-- 12. Image storage
--
-- Documents used to embed images as base64, which counted against the
-- 2 MB row guard above — three photos in a poster and the save failed.
-- Artwork now lives here and the document keeps only a URL.
-- ============================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-assets', 'project-assets', true, 15728640,
        array['image/png','image/jpeg','image/gif','image/webp','image/svg+xml'])
on conflict (id) do update
  set public = true,
      file_size_limit = 15728640,
      allowed_mime_types = array['image/png','image/jpeg','image/gif','image/webp','image/svg+xml'];

-- Files are namespaced by user id: <uid>/<project>/<file>. Writes are
-- restricted to your own folder; reads are public so share links and
-- embeds render for people who aren't signed in.
drop policy if exists "assets_read"   on storage.objects;
create policy "assets_read" on storage.objects
  for select using (bucket_id = 'project-assets');

drop policy if exists "assets_insert" on storage.objects;
create policy "assets_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'project-assets'
              and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "assets_update" on storage.objects;
create policy "assets_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'project-assets'
         and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "assets_delete" on storage.objects;
create policy "assets_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'project-assets'
         and (storage.foldername(name))[1] = auth.uid()::text);


-- ============================================================
-- 13. Verification
--
-- Expect:
--   triggers  : comments_guard, projects_guard, projects_quota,
--               versions_prune_trg   (and NO projects_touch)
--   policies  : 4 on projects, 3 on project_members,
--               3 on project_versions, 4 on project_comments
-- ============================================================
select c.relname as table_name, t.tgname as trigger_name
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
 where not t.tgisinternal
   and c.relname in ('projects','project_versions','project_comments')
 order by c.relname, t.tgname;

select tablename, policyname, cmd
  from pg_policies
 where schemaname = 'public'
   and tablename in ('projects','project_members','project_versions','project_comments')
 order by tablename, policyname;
