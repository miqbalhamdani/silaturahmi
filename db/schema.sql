-- silaturahmi: the whole database, for Neon Postgres.
-- Family trees with owner accounts and unguessable public namespace URLs.
--
-- Safe to run again: `npm run db:migrate` applies this file in one transaction.
-- Owners are Google accounts; owner_id, created_by and actor_id hold the stable
-- Google "sub", so there is no users table.
--
-- Only the server connects to this database. Holding a family's slug grants view
-- and edit, and the owner checks live in lib/actions/family.ts.
--
-- Read docs/supabase-integration.md for the reasoning behind each decision.

set client_min_messages = warning;

-- ---------------------------------------------------------------------------
-- 1. families
-- ---------------------------------------------------------------------------

create table if not exists public.families (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  name        text not null check (length(trim(name)) between 1 and 120),
  description text check (length(description) <= 2000),
  cover_key   text,
  owner_id    text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint families_cover_key_in_family
    check (cover_key like 'families/' || id::text || '/cover/%'
           and cover_key not like '%..%')
);

create index if not exists families_owner_id_idx on public.families (owner_id);

comment on column public.families.slug is
  'Namespace URL segment. Holding it grants view AND edit. Rotate to revoke.';
comment on column public.families.cover_key is
  'Key of a cover image in public.photos, not a URL. Nothing writes it yet.';

-- ---------------------------------------------------------------------------
-- 2. people
-- ---------------------------------------------------------------------------
-- Mirrors the Person interface in lib/types.ts. birth_year / death_year are
-- years, not dates, because that is all the UI captures.

create table if not exists public.people (
  id              uuid primary key default gen_random_uuid(),
  family_id       uuid not null references public.families(id) on delete cascade,
  slug            text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name            text not null check (length(trim(name)) between 1 and 120),
  birth_year      smallint not null check (birth_year between 1200 and 2200),
  death_year      smallint check (death_year between 1200 and 2200),
  bio             text check (length(bio) <= 4000),
  gender          text check (gender in ('male', 'female')),
  photo_key       text,
  parent_union_id uuid,                      -- FK added in section 3
  sibling_order   int not null default 0,
  created_by      text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint people_slug_unique unique (family_id, slug),
  -- Target for the composite FKs that pin rows to a single family.
  constraint people_id_family_key unique (id, family_id),
  -- A key naming another family's photo would be a read (and a delete) of it.
  -- The app refuses such keys already (isMediaKey in lib/slug.ts).
  constraint people_photo_key_in_family
    check (photo_key like 'families/' || family_id::text || '/photos/%'
           and photo_key not like '%..%'),
  constraint people_death_after_birth
    check (death_year is null or death_year >= birth_year)
);

create index if not exists people_family_id_idx on public.people (family_id);
create index if not exists people_parent_union_idx on public.people (parent_union_id);

comment on column public.people.slug is
  'Name-derived, unique per family. Feeds the ?person= share link.';
comment on column public.people.death_year is 'NULL = living.';
comment on column public.people.gender is
  'NULL = unknown, matching `gender?: "male" | "female"` in lib/types.ts. A CHECK '
  'rather than an enum: widening a CHECK is a one-line alter, widening an enum is not.';
comment on column public.people.photo_key is
  'Key in public.photos, served at /f/<slug>/photo/<name>. NULL renders '
  'initials, per the existing onError fallback in DetailPanel.tsx.';
comment on column public.people.parent_union_id is
  'The union this person is a child of. NULL = no recorded parents.';
comment on column public.people.sibling_order is
  'Left-to-right render order among siblings.';
comment on column public.people.created_by is 'NULL = created anonymously via the slug.';

-- The "not in the future" rule cannot live in a CHECK constraint: those must be
-- IMMUTABLE and extract(year from now()) is only STABLE. It is enforced in
-- validate() in components/AddPersonPanel.tsx and re-checked server-side.

-- ---------------------------------------------------------------------------
-- 3. unions
-- ---------------------------------------------------------------------------
-- partner_a / partner_b are ordinal, not roles: they preserve the left/right
-- render order that Union.partners: [string, string] encodes today.

create table if not exists public.unions (
  id           uuid primary key default gen_random_uuid(),
  family_id    uuid not null references public.families(id) on delete cascade,
  partner_a    uuid not null,
  partner_b    uuid,                          -- nullable: single-parent lines
  married_year smallint check (married_year between 1200 and 2200),
  created_by   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint unions_id_family_key unique (id, family_id),
  constraint unions_distinct_partners
    check (partner_b is null or partner_a <> partner_b),
  -- Composite FKs: a partner must belong to the same family as the union.
  -- This makes cross-family contamination structurally impossible.
  constraint unions_partner_a_fk foreign key (partner_a, family_id)
    references public.people (id, family_id) on delete cascade,
  constraint unions_partner_b_fk foreign key (partner_b, family_id)
    references public.people (id, family_id) on delete cascade
);

create index if not exists unions_family_id_idx on public.unions (family_id);
create index if not exists unions_partner_a_idx on public.unions (partner_a);
create index if not exists unions_partner_b_idx on public.unions (partner_b);

-- One union per unordered pair.
create unique index if not exists unions_pair_uniq on public.unions (
  family_id,
  least(partner_a, coalesce(partner_b, partner_a)),
  greatest(partner_a, coalesce(partner_b, partner_a))
);

-- Close the people -> unions cycle, same-family enforced. Only parent_union_id
-- is cleared: a bare "set null" would clear family_id too, which is NOT NULL,
-- and deleting anyone who has a spouse and children would fail.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'people_parent_union_fk') then
    alter table public.people
      add constraint people_parent_union_fk
      foreign key (parent_union_id, family_id)
      references public.unions (id, family_id) on delete set null (parent_union_id);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. person_edits — audit log
-- ---------------------------------------------------------------------------

create table if not exists public.person_edits (
  id          bigint generated always as identity primary key,
  -- No FK on family_id, deliberately. A family delete cascades the parent row
  -- away before its children delete, so an FK here would make the audit insert
  -- fired by those child deletes fail and block deletion outright. The log is
  -- meant to outlive its subject; delete it explicitly when purging a family.
  family_id   uuid not null,
  entity      text not null check (entity in ('person', 'union', 'family')),
  entity_id   uuid,                    -- likewise no FK: survives deletion
  action      text not null check (action in ('insert', 'update', 'delete', 'revert')),
  before      jsonb,                   -- NULL on insert
  after       jsonb,                   -- NULL on delete
  actor_id    text,
  actor_hash  text,
  reverted_at timestamptz,
  created_at  timestamptz not null default now()
);

create index if not exists person_edits_family_created_idx
  on public.person_edits (family_id, created_at desc);
create index if not exists person_edits_throttle_idx
  on public.person_edits (family_id, actor_hash, created_at desc);

comment on column public.person_edits.actor_id is 'NULL = anonymous slug holder.';
comment on column public.person_edits.actor_hash is
  'sha256(ip || user_agent || EDIT_ACTOR_SALT). Attribution and rate limiting '
  'without storing a raw IP.';

-- ---------------------------------------------------------------------------
-- 5. photos
-- ---------------------------------------------------------------------------
-- The browser crops every photo to a 512 px JPEG (about 100 KB) before upload,
-- so the bytes live here instead of in a separate object store.
--
-- ponytail: 1 GB of Neon free storage is about 10,000 photos. Move the bytes to
-- a private R2 bucket if that ever gets close; the key column stays the same.

create table if not exists public.photos (
  key        text primary key,
  family_id  uuid not null references public.families(id) on delete cascade,
  mime       text not null check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  bytes      bytea not null check (octet_length(bytes) between 1 and 1048576),
  created_at timestamptz not null default now(),
  constraint photos_key_in_family
    check (key like 'families/' || family_id::text || '/%' and key not like '%..%')
);

create index if not exists photos_family_id_idx on public.photos (family_id);

-- ---------------------------------------------------------------------------
-- 6. Triggers
-- ---------------------------------------------------------------------------

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace trigger families_touch before update on public.families
  for each row execute function public.touch_updated_at();
create or replace trigger people_touch before update on public.people
  for each row execute function public.touch_updated_at();
create or replace trigger unions_touch before update on public.unions
  for each row execute function public.touch_updated_at();

-- Cycle guard -----------------------------------------------------------------
-- Without this, a public editor can make someone their own ancestor, which
-- sends layoutTree()'s recursion in lib/layout.ts into a loop and 500s the
-- whole family page.
--
-- ponytail: walks partner_a's line only, depth-capped at 200. Upgrade to a
-- recursive CTE over both partners if a missed cycle is ever reported.

create or replace function public.assert_no_ancestor_cycle()
returns trigger
language plpgsql
as $$
declare
  cur   uuid;
  depth int := 0;
begin
  if new.parent_union_id is null then
    return new;
  end if;

  cur := new.parent_union_id;

  while cur is not null and depth < 200 loop
    if exists (
      select 1 from public.unions u
       where u.id = cur
         and new.id in (u.partner_a, u.partner_b)
    ) then
      raise exception 'ancestor cycle: person % would be their own ancestor', new.id
        using errcode = 'check_violation';
    end if;

    select p.parent_union_id
      into cur
      from public.unions u
      join public.people p on p.id = u.partner_a
     where u.id = cur;

    depth := depth + 1;
  end loop;

  return new;
end;
$$;

create or replace trigger people_no_cycle
  before insert or update of parent_union_id on public.people
  for each row execute function public.assert_no_ancestor_cycle();

-- Audit -----------------------------------------------------------------------
-- Attached to the tables rather than called from the app, so no write path can
-- forget to log. Actor comes from transaction-local settings that the app_*
-- functions below populate; any other write is still logged, just with a NULL
-- actor.

create or replace function public.audit_row()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_before jsonb;
  v_after  jsonb;
  v_row    jsonb;
begin
  -- NEW is unassigned on DELETE and OLD is unassigned on INSERT: touching a
  -- field of either raises "record is not assigned yet". Branch, never coalesce.
  if tg_op = 'DELETE' then
    v_before := to_jsonb(old);
  elsif tg_op = 'INSERT' then
    v_after := to_jsonb(new);
  else
    v_before := to_jsonb(old);
    v_after  := to_jsonb(new);
  end if;

  v_row := coalesce(v_after, v_before);

  insert into public.person_edits (
    family_id, entity, entity_id, action, before, after, actor_id, actor_hash
  )
  values (
    (case tg_argv[0]
       when 'family' then v_row ->> 'id'
       else v_row ->> 'family_id'
     end)::uuid,
    tg_argv[0],
    (v_row ->> 'id')::uuid,
    lower(tg_op),
    v_before,
    v_after,
    nullif(current_setting('app.actor_id', true), ''),
    nullif(current_setting('app.actor_hash', true), '')
  );
  return null;
end;
$$;

create or replace trigger families_audit after insert or update or delete on public.families
  for each row execute function public.audit_row('family');
create or replace trigger people_audit after insert or update or delete on public.people
  for each row execute function public.audit_row('person');
create or replace trigger unions_audit after insert or update or delete on public.unions
  for each row execute function public.audit_row('union');

-- ---------------------------------------------------------------------------
-- 7. Write functions
-- ---------------------------------------------------------------------------
-- The actor setting lasts one transaction, so setting it and doing the write
-- happen in a single call. These also own the checks that
-- must not race under concurrent anonymous editors.

create or replace function public.app_set_actor(p_actor_id text, p_actor_hash text)
returns void
language sql
as $$
  select
    set_config('app.actor_id',   coalesce(p_actor_id, ''), true),
    set_config('app.actor_hash', coalesce(p_actor_hash,     ''), true);
  select null::void;
$$;

-- p_rel_kind: 'root'   -> no parents, no spouse (family wizard only)
--             'child'  -> p_rel_target is a union id
--             'spouse' -> p_rel_target is a person id; a new union is created
create or replace function public.app_add_person(
  p_family_id  uuid,
  p_slug       text,
  p_name       text,
  p_birth_year smallint,
  p_death_year smallint,
  p_bio        text,
  p_gender     text,
  p_photo_key  text,
  p_rel_kind   text,
  p_rel_target uuid,
  p_actor_id   text   default null,
  p_actor_hash text   default null
)
returns public.people
language plpgsql
set search_path = ''
as $$
declare
  v_person public.people;
  v_order  int := 0;
  v_parent uuid := null;
begin
  perform public.app_set_actor(p_actor_id, p_actor_hash);

  if p_rel_kind not in ('root', 'child', 'spouse') then
    raise exception 'unknown relation kind: %', p_rel_kind
      using errcode = 'invalid_parameter_value';
  end if;

  if p_rel_kind = 'child' then
    -- Lock the union so two concurrent adds cannot claim the same slot.
    perform 1 from public.unions
      where id = p_rel_target and family_id = p_family_id
      for update;
    if not found then
      raise exception 'union % not found in family %', p_rel_target, p_family_id
        using errcode = 'foreign_key_violation';
    end if;

    select coalesce(max(sibling_order) + 1, 0)
      into v_order
      from public.people
     where parent_union_id = p_rel_target;

    v_parent := p_rel_target;

  elsif p_rel_kind = 'spouse' then
    perform 1 from public.people
      where id = p_rel_target and family_id = p_family_id
      for update;
    if not found then
      raise exception 'person % not found in family %', p_rel_target, p_family_id
        using errcode = 'foreign_key_violation';
    end if;

    -- Layout invariant: lib/layout.ts cannot render a person in two unions.
    -- Checked here rather than in JS to close the TOCTOU window.
    if exists (
      select 1 from public.unions
       where p_rel_target in (partner_a, partner_b)
    ) then
      raise exception 'person % is already a partner in a union', p_rel_target
        using errcode = 'unique_violation';
    end if;
  end if;

  insert into public.people (
    family_id, slug, name, birth_year, death_year, bio, gender, photo_key,
    parent_union_id, sibling_order, created_by
  )
  values (
    p_family_id, p_slug, p_name, p_birth_year, p_death_year,
    nullif(btrim(p_bio), ''), nullif(p_gender, ''), p_photo_key,
    v_parent, v_order, p_actor_id
  )
  returning * into v_person;

  if p_rel_kind = 'spouse' then
    insert into public.unions (family_id, partner_a, partner_b, created_by)
    values (p_family_id, p_rel_target, v_person.id, p_actor_id);
  end if;

  return v_person;
end;
$$;

create or replace function public.app_update_person(
  p_person_id  uuid,
  p_name       text,
  p_birth_year smallint,
  p_death_year smallint,
  p_bio        text,
  p_gender     text,
  p_photo_key  text,
  p_actor_id   text default null,
  p_actor_hash text default null
)
returns public.people
language plpgsql
set search_path = ''
as $$
declare
  v_person public.people;
begin
  perform public.app_set_actor(p_actor_id, p_actor_hash);

  update public.people
     set name       = p_name,
         birth_year = p_birth_year,
         death_year = p_death_year,
         bio        = nullif(btrim(p_bio), ''),
         gender     = nullif(p_gender, ''),
         photo_key  = p_photo_key
   where id = p_person_id
  returning * into v_person;

  if not found then
    raise exception 'person % not found', p_person_id
      using errcode = 'no_data_found';
  end if;

  return v_person;
end;
$$;

-- Owner-only functions behind /f/[slug]/settings ------------------------------

create or replace function public.app_delete_person(
  p_person_id  uuid,
  p_actor_id   text default null,
  p_actor_hash text default null
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform public.app_set_actor(p_actor_id, p_actor_hash);

  -- Unions referencing this person cascade via unions_partner_*_fk, and any
  -- children of those unions have parent_union_id set to null rather than
  -- being deleted — losing a grandparent must not delete the grandchildren.
  delete from public.people where id = p_person_id;

  if not found then
    raise exception 'person % not found', p_person_id
      using errcode = 'no_data_found';
  end if;
end;
$$;

/*
 * Revert one audit entry by writing its `before` snapshot back over the row.
 *
 * Only people and unions are revertible: `families` rows carry the slug, and
 * silently restoring an old slug through the edit log would resurrect a URL the
 * owner deliberately rotated away.
 */
create or replace function public.app_revert_edit(
  p_edit_id    bigint,
  p_actor_id   text default null,
  p_actor_hash text default null
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_edit public.person_edits;
begin
  perform public.app_set_actor(p_actor_id, p_actor_hash);

  select * into v_edit from public.person_edits where id = p_edit_id for update;
  if not found then
    raise exception 'edit % not found', p_edit_id using errcode = 'no_data_found';
  end if;
  if v_edit.reverted_at is not null then
    raise exception 'edit % is already reverted', p_edit_id using errcode = 'invalid_parameter_value';
  end if;
  if v_edit.entity not in ('person', 'union') then
    raise exception 'only person and union edits can be reverted'
      using errcode = 'invalid_parameter_value';
  end if;

  if v_edit.action = 'insert' then
    -- undo a create by deleting the row it made
    if v_edit.entity = 'person' then
      delete from public.people where id = v_edit.entity_id;
    else
      delete from public.unions where id = v_edit.entity_id;
    end if;

  elsif v_edit.action = 'delete' then
    -- undo a delete by re-inserting the snapshot
    if v_edit.entity = 'person' then
      insert into public.people select * from jsonb_populate_record(null::public.people, v_edit.before);
    else
      insert into public.unions select * from jsonb_populate_record(null::public.unions, v_edit.before);
    end if;

  elsif v_edit.action = 'update' then
    if v_edit.entity = 'person' then
      update public.people p
         set name            = b.name,
             birth_year      = b.birth_year,
             death_year      = b.death_year,
             bio             = b.bio,
             gender          = b.gender,
             photo_key       = b.photo_key,
             parent_union_id = b.parent_union_id,
             sibling_order   = b.sibling_order
        from jsonb_populate_record(null::public.people, v_edit.before) b
       where p.id = v_edit.entity_id;
    else
      update public.unions u
         set partner_a    = b.partner_a,
             partner_b    = b.partner_b,
             married_year = b.married_year
        from jsonb_populate_record(null::public.unions, v_edit.before) b
       where u.id = v_edit.entity_id;
    end if;

  else
    raise exception 'cannot revert a % entry', v_edit.action
      using errcode = 'invalid_parameter_value';
  end if;

  -- History is append-only: mark the entry, never delete it. The write above
  -- fired the audit trigger, so the revert itself is recorded too.
  update public.person_edits set reverted_at = now() where id = p_edit_id;
end;
$$;
