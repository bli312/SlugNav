begin;

-- 1. Moderators table & role hierarchy (owner -> developer -> reviewer)
create table if not exists public.moderators (
  email text primary key check (
    lower(btrim(email)) ~ '^[^[:space:]@]+@ucsc\.edu$'
    and email = lower(btrim(email))
  ),
  role text not null default 'reviewer' check (role in ('owner', 'developer', 'reviewer')),
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.moderators enable row level security;
revoke all on public.moderators from public, anon, authenticated;
grant all on public.moderators to service_role;

insert into public.moderators (email, role)
values ('bli312@ucsc.edu', 'owner'), ('dpham26@ucsc.edu', 'developer')
on conflict (email) do nothing;

create or replace function public.current_user_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(lower(btrim((select auth.jwt()) ->> 'email')), '');
$$;

revoke all on function public.current_user_email() from public, anon;
grant execute on function public.current_user_email() to authenticated, service_role;

create or replace function public.current_moderator_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from public.moderators m
  where m.email = public.current_user_email()
  limit 1;
$$;

revoke all on function public.current_moderator_role() from public, anon;
grant execute on function public.current_moderator_role() to authenticated, service_role;

create or replace function public.is_moderator()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
     and public.current_moderator_role() is not null;
$$;

revoke all on function public.is_moderator() from public, anon;
grant execute on function public.is_moderator() to authenticated, service_role;

create or replace function public.get_my_moderator_profile()
returns table (
  is_mod boolean,
  role text,
  email text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (m.email is not null) as is_mod,
    m.role,
    public.current_user_email() as email
  from (select 1) as dummy
  left join public.moderators m
    on m.email = public.current_user_email();
$$;

revoke all on function public.get_my_moderator_profile() from public, anon;
grant execute on function public.get_my_moderator_profile() to authenticated, service_role;

create or replace function public.list_moderators()
returns table (
  email text,
  role text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_moderator() then
    raise exception 'Only moderators can view moderators.';
  end if;

  return query
  select m.email, m.role, m.created_at
  from public.moderators m
  order by
    case m.role
      when 'owner' then 1
      when 'developer' then 2
      else 3
    end asc,
    m.created_at asc,
    m.email asc;
end;
$$;

revoke all on function public.list_moderators() from public, anon;
grant execute on function public.list_moderators() to authenticated, service_role;

create or replace function public.add_moderator(
  new_email text,
  new_role text default 'reviewer'
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text := public.current_moderator_role();
  v_email text;
  v_role text := lower(btrim(coalesce(new_role, 'reviewer')));
  v_existing_role text;
begin
  if v_actor_role is null then
    raise exception 'Only moderators can add moderators.';
  end if;
  if v_actor_role = 'reviewer' then
    raise exception 'Reviewers cannot manage moderator access.';
  end if;
  if v_role not in ('developer', 'reviewer') then
    raise exception 'Role must be developer or reviewer.';
  end if;
  if v_actor_role = 'developer' and v_role <> 'reviewer' then
    raise exception 'Developers can only add reviewers.';
  end if;

  v_email := lower(btrim(coalesce(new_email, '')));
  if v_email !~ '^[^[:space:]@]+@ucsc\.edu$' then
    raise exception 'Moderator email must be a valid @ucsc.edu address.';
  end if;

  select m.role into v_existing_role
  from public.moderators m
  where m.email = v_email;

  if v_existing_role = 'owner' then
    raise exception 'Owner role cannot be modified.';
  end if;

  if v_existing_role is not null then
    if v_actor_role = 'developer' then
      raise exception 'Developers can only manage reviewers.';
    end if;
    update public.moderators set role = v_role where email = v_email;
  else
    insert into public.moderators (email, role, added_by)
    values (v_email, v_role, (select auth.uid()));
  end if;

  return v_email;
end;
$$;

revoke all on function public.add_moderator(text, text) from public, anon;
grant execute on function public.add_moderator(text, text) to authenticated, service_role;

create or replace function public.update_moderator_role(
  target_email text,
  new_role text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text := public.current_moderator_role();
  v_email text := lower(btrim(coalesce(target_email, '')));
  v_role text := lower(btrim(coalesce(new_role, '')));
  v_target_role text;
begin
  if v_actor_role is distinct from 'owner' then
    raise exception 'Only the owner can modify developer or reviewer roles.';
  end if;
  if v_role not in ('developer', 'reviewer') then
    raise exception 'Role must be developer or reviewer.';
  end if;

  select m.role into v_target_role from public.moderators m where m.email = v_email;
  if not found then
    raise exception 'Moderator not found.';
  end if;
  if v_target_role = 'owner' then
    raise exception 'Owner role cannot be modified.';
  end if;

  update public.moderators set role = v_role where email = v_email;
end;
$$;

revoke all on function public.update_moderator_role(text, text) from public, anon;
grant execute on function public.update_moderator_role(text, text) to authenticated, service_role;

create or replace function public.remove_moderator(target_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text := public.current_moderator_role();
  v_email text := lower(btrim(coalesce(target_email, '')));
  v_target_role text;
begin
  if v_actor_role is null or v_actor_role = 'reviewer' then
    raise exception 'Only owner or developers can remove moderators.';
  end if;

  select m.role into v_target_role from public.moderators m where m.email = v_email;
  if not found then
    raise exception 'Moderator not found.';
  end if;
  if v_target_role = 'owner' then
    raise exception 'Owner cannot be removed.';
  end if;
  if v_actor_role = 'developer' and v_target_role <> 'reviewer' then
    raise exception 'Developers can only remove reviewers.';
  end if;

  delete from public.moderators where email = v_email;
end;
$$;

revoke all on function public.remove_moderator(text) from public, anon;
grant execute on function public.remove_moderator(text) to authenticated, service_role;

-- 2. Soft-delete on places and place_photos + skip voting on deleted places
alter table public.places
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_reason text check (
    deleted_reason is null or deleted_reason in ('author_deleted', 'moderated')
  );

alter table public.place_photos
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_reason text check (
    deleted_reason is null or deleted_reason in ('author_deleted', 'moderated')
  );

create or replace function public.is_valid_place_vote(
  p_place_id bigint,
  p_option_key text,
  p_choice text
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_place_type text;
begin
  if p_place_id is null or p_option_key is null or p_choice is null then
    return false;
  end if;

  select type into v_place_type
  from public.places
  where id = p_place_id
    and deleted_at is null;
  if v_place_type is null then
    return false;
  end if;

  if p_option_key = 'like' and p_choice = 'liked' then
    return true;
  end if;

  if v_place_type = 'classroom' then
    return (p_option_key = 'outlets' and p_choice in ('none', 'few', 'many'))
        or (p_option_key = 'projector' and p_choice in ('yes', 'no'))
        or (p_option_key = 'wheelchair' and p_choice in ('yes', 'no'));
  elsif v_place_type = 'bathroom' then
    return (p_option_key = 'gender' and p_choice in ('all_gender', 'single_gender', 'single_stall'))
        or (p_option_key = 'feminine_products' and p_choice in ('yes', 'no'))
        or (p_option_key = 'cleanliness' and p_choice in ('clean', 'average', 'needs_cleaning'));
  elsif v_place_type = 'water_fountain' then
    return (p_option_key = 'bottle_filler' and p_choice in ('yes', 'no'))
        or (p_option_key = 'temperature' and p_choice in ('cold', 'room_temp'));
  end if;

  return false;
end;
$$;

-- 3. Report status metadata + column-level email protection + photo_reports table
alter table public.place_reports
  add column if not exists status text not null default 'pending'
    check (status in ('pending', 'approved', 'dismissed')),
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_by_email text,
  add column if not exists reviewed_at timestamptz;

alter table public.comment_reports
  add column if not exists status text not null default 'pending'
    check (status in ('pending', 'approved', 'dismissed')),
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_by_email text,
  add column if not exists reviewed_at timestamptz;

create table if not exists public.photo_reports (
  id bigint generated always as identity primary key,
  photo_id bigint not null references public.place_photos(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  reason text not null check (reason in ('inappropriate', 'inaccurate', 'blurry', 'duplicate', 'other')),
  details text check (details is null or length(btrim(details)) <= 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'dismissed')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_by_email text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (photo_id, user_id)
);

alter table public.photo_reports enable row level security;
revoke all on public.photo_reports from public, anon, authenticated;
grant insert (photo_id, user_id, reason, details) on public.photo_reports to authenticated;
grant select (id, photo_id, user_id, reason, details, created_at, status, reviewed_by, reviewed_at)
  on public.photo_reports to authenticated;
grant all on public.photo_reports to service_role;

create policy photo_reports_read on public.photo_reports
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy photo_reports_insert on public.photo_reports
  for insert to authenticated
  with check (user_id = (select auth.uid()));

-- Restrict report column permissions on place_reports & comment_reports (hide reviewer emails and prevent forging moderation fields on insert)
revoke select, insert on public.place_reports from authenticated;
grant insert (place_id, user_id, reason, details) on public.place_reports to authenticated;
grant select (id, place_id, user_id, reason, details, created_at, status, reviewed_by, reviewed_at)
  on public.place_reports to authenticated;

revoke select, insert on public.comment_reports from authenticated;
grant insert (comment_id, user_id, reason, details) on public.comment_reports to authenticated;
grant select (id, comment_id, user_id, reason, details, created_at, status, reviewed_by, reviewed_at)
  on public.comment_reports to authenticated;

-- 4. RLS policies with qualified outer-table IDs for places, photos, and comments
drop policy if exists places_read on public.places;
create policy places_read on public.places
  for select to authenticated
  using (
    deleted_at is null
    or created_by = (select auth.uid())
    or public.is_moderator()
    or exists (
      select 1 from public.place_reports pr
      where pr.place_id = public.places.id
        and pr.user_id = (select auth.uid())
    )
  );

drop policy if exists place_photos_read on public.place_photos;
create policy place_photos_read on public.place_photos
  for select to authenticated
  using (
    deleted_at is null
    or user_id = (select auth.uid())
    or public.is_moderator()
    or exists (
      select 1 from public.photo_reports pr
      where pr.photo_id = public.place_photos.id
        and pr.user_id = (select auth.uid())
    )
  );

drop policy if exists place_comments_read on public.place_comments;
create policy place_comments_read on public.place_comments
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_moderator()
    or (
      deleted_at is null
      and not public.has_deleted_root_comment(id)
    )
  );

drop policy if exists place_photo_files_read on storage.objects;
create policy place_photo_files_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'place-photos'
    and (
      public.is_moderator()
      or exists (
        select 1
        from public.place_photos pp
        where pp.storage_path = storage.objects.name
          and pp.deleted_at is null
      )
      or (
        (storage.foldername(name))[1] = (select auth.uid())::text
        and not exists (
          select 1
          from public.place_photos pp
          where pp.storage_path = storage.objects.name
            and pp.deleted_at is not null
        )
      )
    )
  );

-- 5. Moderation actions accountability ledger
create table if not exists public.moderation_actions (
  id bigint generated always as identity primary key,
  target_type text not null check (target_type in ('place', 'comment', 'photo')),
  target_id bigint not null,
  target_label text not null,
  action_type text not null check (action_type in ('remove', 'dismiss')),
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_email text not null,
  actor_role text not null check (actor_role in ('owner', 'developer', 'reviewer')),
  original_points integer not null default 0,
  original_points_category text,
  original_points_description text,
  original_points_created_at timestamptz,
  penalty_points integer not null default 0,
  target_owner_id uuid references auth.users(id) on delete set null,
  report_ids bigint[] not null default '{}',
  undone_at timestamptz,
  undone_by_email text,
  created_at timestamptz not null default now()
);

alter table public.moderation_actions enable row level security;
revoke all on public.moderation_actions from public, anon, authenticated;
grant all on public.moderation_actions to service_role;

-- 6. Place report summaries (pending reports on active places only) & moderation queue RPCs
create or replace function public.get_place_report_summaries()
returns table (
  place_id bigint,
  total_reports bigint,
  reason text,
  reason_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  with pending as (
    select pr.place_id, pr.reason
    from public.place_reports pr
    join public.places p on p.id = pr.place_id
    where pr.status = 'pending'
      and p.deleted_at is null
  ),
  totals as (
    select p.place_id, count(*)::bigint as total_reports
    from pending p
    group by p.place_id
  ),
  by_reason as (
    select p.place_id, p.reason, count(*)::bigint as reason_count
    from pending p
    group by p.place_id, p.reason
  )
  select br.place_id, t.total_reports, br.reason, br.reason_count
  from by_reason br
  join totals t on t.place_id = br.place_id
  order by br.place_id asc, br.reason_count desc, br.reason asc;
$$;

revoke all on function public.get_place_report_summaries() from public, anon;
grant execute on function public.get_place_report_summaries() to authenticated, service_role;

create or replace function public.get_reported_places_for_moderation()
returns table (
  place_id bigint,
  place_name text,
  place_type text,
  report_count bigint,
  reasons_summary text,
  latest_reported_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_moderator() then
    raise exception 'Only moderators can view the moderation queue.';
  end if;

  return query
  with reason_counts as (
    select pr.place_id, pr.reason, count(*)::bigint as cnt, max(pr.created_at) as max_created
    from public.place_reports pr
    where pr.status = 'pending'
    group by pr.place_id, pr.reason
  ),
  aggregated as (
    select
      rc.place_id,
      sum(rc.cnt)::bigint as report_count,
      string_agg(rc.reason || ' (' || rc.cnt || ')', ', ' order by rc.cnt desc, rc.reason asc) as reasons_summary,
      max(rc.max_created) as latest_reported_at
    from reason_counts rc
    group by rc.place_id
  )
  select p.id as place_id, p.name as place_name, p.type as place_type,
         a.report_count, a.reasons_summary, a.latest_reported_at
  from aggregated a
  join public.places p on p.id = a.place_id
  where p.deleted_at is null
  order by a.report_count desc, a.latest_reported_at desc;
end;
$$;

revoke all on function public.get_reported_places_for_moderation() from public, anon;
grant execute on function public.get_reported_places_for_moderation() to authenticated, service_role;

create or replace function public.get_reported_comments_for_moderation()
returns table (
  comment_id bigint,
  place_id bigint,
  place_name text,
  content text,
  author_name text,
  report_count bigint,
  reasons_summary text,
  latest_reported_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_moderator() then
    raise exception 'Only moderators can view the moderation queue.';
  end if;

  return query
  with reason_counts as (
    select cr.comment_id, cr.reason, count(*)::bigint as cnt, max(cr.created_at) as max_created
    from public.comment_reports cr
    where cr.status = 'pending'
    group by cr.comment_id, cr.reason
  ),
  aggregated as (
    select
      rc.comment_id,
      sum(rc.cnt)::bigint as report_count,
      string_agg(rc.reason || ' (' || rc.cnt || ')', ', ' order by rc.cnt desc, rc.reason asc) as reasons_summary,
      max(rc.max_created) as latest_reported_at
    from reason_counts rc
    group by rc.comment_id
  )
  select
    pc.id as comment_id,
    pc.place_id,
    p.name as place_name,
    pc.content,
    coalesce(prof.display_name, 'Slug ' || substring(replace(pc.user_id::text, '-', ''), 1, 4)) as author_name,
    a.report_count,
    a.reasons_summary,
    a.latest_reported_at
  from aggregated a
  join public.place_comments pc on pc.id = a.comment_id
  join public.places p on p.id = pc.place_id
  left join public.user_profiles prof on prof.user_id = pc.user_id
  where pc.deleted_at is null
    and p.deleted_at is null
  order by a.report_count desc, a.latest_reported_at desc;
end;
$$;

revoke all on function public.get_reported_comments_for_moderation() from public, anon;
grant execute on function public.get_reported_comments_for_moderation() to authenticated, service_role;

create or replace function public.get_reported_photos_for_moderation()
returns table (
  photo_id bigint,
  place_id bigint,
  place_name text,
  storage_path text,
  author_name text,
  report_count bigint,
  reasons_summary text,
  latest_reported_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_moderator() then
    raise exception 'Only moderators can view the moderation queue.';
  end if;

  return query
  with reason_counts as (
    select phr.photo_id, phr.reason, count(*)::bigint as cnt, max(phr.created_at) as max_created
    from public.photo_reports phr
    where phr.status = 'pending'
    group by phr.photo_id, phr.reason
  ),
  aggregated as (
    select
      rc.photo_id,
      sum(rc.cnt)::bigint as report_count,
      string_agg(rc.reason || ' (' || rc.cnt || ')', ', ' order by rc.cnt desc, rc.reason asc) as reasons_summary,
      max(rc.max_created) as latest_reported_at
    from reason_counts rc
    group by rc.photo_id
  )
  select
    pp.id as photo_id,
    pp.place_id,
    p.name as place_name,
    pp.storage_path,
    coalesce(prof.display_name, 'Slug ' || substring(replace(pp.user_id::text, '-', ''), 1, 4)) as author_name,
    a.report_count,
    a.reasons_summary,
    a.latest_reported_at
  from aggregated a
  join public.place_photos pp on pp.id = a.photo_id
  join public.places p on p.id = pp.place_id
  left join public.user_profiles prof on prof.user_id = pp.user_id
  where pp.deleted_at is null
    and p.deleted_at is null
  order by a.report_count desc, a.latest_reported_at desc;
end;
$$;

revoke all on function public.get_reported_photos_for_moderation() from public, anon;
grant execute on function public.get_reported_photos_for_moderation() to authenticated, service_role;

-- 7. Moderation remove/dismiss RPCs with 50% penalties and accountability ledger
create or replace function public.moderate_remove_place(p_place_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text := public.current_moderator_role();
  v_actor_email text := public.current_user_email();
  v_actor_uid uuid := (select auth.uid());
  v_name text;
  v_created_by uuid;
  v_orig_points integer := 0;
  v_orig_cat text;
  v_orig_desc text;
  v_orig_created_at timestamptz;
  v_report_ids bigint[];
begin
  if v_actor_role is null then
    raise exception 'Only moderators can remove reported places.';
  end if;

  select name, created_by into v_name, v_created_by
  from public.places where id = p_place_id and deleted_at is null;
  if not found then
    raise exception 'Place not found or already removed.';
  end if;

  if v_created_by is not null then
    select points, category, description, created_at
    into v_orig_points, v_orig_cat, v_orig_desc, v_orig_created_at
    from public.user_points
    where user_id = v_created_by and reference_type = 'place' and reference_id = p_place_id::text
    limit 1;

    delete from public.user_points
    where user_id = v_created_by and reference_type = 'place' and reference_id = p_place_id::text;

    insert into public.user_points (
      user_id, points, category, description, reference_type, reference_id
    )
    values (
      v_created_by, -25, 'moderation_penalty',
      'Removed reported place: ' || v_name || ' (-50% penalty)',
      'place_penalty', p_place_id::text
    )
    on conflict (user_id, reference_type, reference_id) do nothing;
  end if;

  update public.places set deleted_at = now(), deleted_reason = 'moderated' where id = p_place_id;

  select coalesce(array_agg(id), '{}') into v_report_ids
  from public.place_reports where place_id = p_place_id and status = 'pending';

  update public.place_reports
  set status = 'approved', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email, reviewed_at = now()
  where id = any(v_report_ids);

  insert into public.moderation_actions (
    target_type, target_id, target_label, action_type,
    actor_user_id, actor_email, actor_role,
    original_points, original_points_category, original_points_description, original_points_created_at,
    penalty_points, target_owner_id, report_ids
  )
  values (
    'place', p_place_id, v_name, 'remove',
    v_actor_uid, coalesce(v_actor_email, 'unknown'), v_actor_role,
    coalesce(v_orig_points, 0), v_orig_cat, v_orig_desc, v_orig_created_at,
    case when v_created_by is not null then -25 else 0 end,
    v_created_by, v_report_ids
  );
end;
$$;

revoke all on function public.moderate_remove_place(bigint) from public, anon;
grant execute on function public.moderate_remove_place(bigint) to authenticated, service_role;

create or replace function public.moderate_dismiss_place_reports(p_place_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text := public.current_moderator_role();
  v_actor_email text := public.current_user_email();
  v_actor_uid uuid := (select auth.uid());
  v_name text;
  v_report_ids bigint[];
begin
  if v_actor_role is null then
    raise exception 'Only moderators can dismiss reports.';
  end if;

  select name into v_name from public.places where id = p_place_id;

  select coalesce(array_agg(id), '{}') into v_report_ids
  from public.place_reports where place_id = p_place_id and status = 'pending';

  if coalesce(array_length(v_report_ids, 1), 0) = 0 then
    return;
  end if;

  update public.place_reports
  set status = 'dismissed', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email, reviewed_at = now()
  where id = any(v_report_ids);

  insert into public.moderation_actions (
    target_type, target_id, target_label, action_type,
    actor_user_id, actor_email, actor_role, report_ids
  )
  values (
    'place', p_place_id, coalesce(v_name, 'Place #' || p_place_id::text), 'dismiss',
    v_actor_uid, coalesce(v_actor_email, 'unknown'), v_actor_role, v_report_ids
  );
end;
$$;

revoke all on function public.moderate_dismiss_place_reports(bigint) from public, anon;
grant execute on function public.moderate_dismiss_place_reports(bigint) to authenticated, service_role;

create or replace function public.moderate_remove_comment(p_comment_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text := public.current_moderator_role();
  v_actor_email text := public.current_user_email();
  v_actor_uid uuid := (select auth.uid());
  v_user_id uuid;
  v_content text;
  v_orig_points integer := 0;
  v_orig_cat text;
  v_orig_desc text;
  v_orig_created_at timestamptz;
  v_report_ids bigint[];
begin
  if v_actor_role is null then
    raise exception 'Only moderators can remove reported comments.';
  end if;

  select user_id, content into v_user_id, v_content
  from public.place_comments where id = p_comment_id and deleted_at is null;
  if not found then
    raise exception 'Comment not found or already deleted.';
  end if;

  select points, category, description, created_at
  into v_orig_points, v_orig_cat, v_orig_desc, v_orig_created_at
  from public.user_points
  where user_id = v_user_id and reference_type = 'comment' and reference_id = p_comment_id::text
  limit 1;

  update public.place_comments set deleted_at = now(), deleted_reason = 'moderated' where id = p_comment_id;

  delete from public.user_points
  where user_id = v_user_id and reference_type = 'comment' and reference_id = p_comment_id::text;

  insert into public.user_points (
    user_id, points, category, description, reference_type, reference_id
  )
  values (
    v_user_id, -5, 'moderation_penalty',
    'Removed reported comment (-50% penalty)',
    'comment_penalty', p_comment_id::text
  )
  on conflict (user_id, reference_type, reference_id) do nothing;

  select coalesce(array_agg(id), '{}') into v_report_ids
  from public.comment_reports where comment_id = p_comment_id and status = 'pending';

  update public.comment_reports
  set status = 'approved', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email, reviewed_at = now()
  where id = any(v_report_ids);

  insert into public.moderation_actions (
    target_type, target_id, target_label, action_type,
    actor_user_id, actor_email, actor_role,
    original_points, original_points_category, original_points_description, original_points_created_at,
    penalty_points, target_owner_id, report_ids
  )
  values (
    'comment', p_comment_id, left(v_content, 80), 'remove',
    v_actor_uid, coalesce(v_actor_email, 'unknown'), v_actor_role,
    coalesce(v_orig_points, 0), v_orig_cat, v_orig_desc, v_orig_created_at,
    -5, v_user_id, v_report_ids
  );
end;
$$;

revoke all on function public.moderate_remove_comment(bigint) from public, anon;
grant execute on function public.moderate_remove_comment(bigint) to authenticated, service_role;

create or replace function public.moderate_dismiss_comment_reports(p_comment_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text := public.current_moderator_role();
  v_actor_email text := public.current_user_email();
  v_actor_uid uuid := (select auth.uid());
  v_content text;
  v_report_ids bigint[];
begin
  if v_actor_role is null then
    raise exception 'Only moderators can dismiss reports.';
  end if;

  select content into v_content from public.place_comments where id = p_comment_id;

  select coalesce(array_agg(id), '{}') into v_report_ids
  from public.comment_reports where comment_id = p_comment_id and status = 'pending';

  if coalesce(array_length(v_report_ids, 1), 0) = 0 then
    return;
  end if;

  update public.comment_reports
  set status = 'dismissed', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email, reviewed_at = now()
  where id = any(v_report_ids);

  insert into public.moderation_actions (
    target_type, target_id, target_label, action_type,
    actor_user_id, actor_email, actor_role, report_ids
  )
  values (
    'comment', p_comment_id, coalesce(left(v_content, 80), 'Comment #' || p_comment_id::text), 'dismiss',
    v_actor_uid, coalesce(v_actor_email, 'unknown'), v_actor_role, v_report_ids
  );
end;
$$;

revoke all on function public.moderate_dismiss_comment_reports(bigint) from public, anon;
grant execute on function public.moderate_dismiss_comment_reports(bigint) to authenticated, service_role;

create or replace function public.moderate_remove_photo(p_photo_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text := public.current_moderator_role();
  v_actor_email text := public.current_user_email();
  v_actor_uid uuid := (select auth.uid());
  v_user_id uuid;
  v_place_name text;
  v_orig_points integer := 0;
  v_orig_cat text;
  v_orig_desc text;
  v_orig_created_at timestamptz;
  v_report_ids bigint[];
begin
  if v_actor_role is null then
    raise exception 'Only moderators can remove reported photos.';
  end if;

  select pp.user_id, p.name into v_user_id, v_place_name
  from public.place_photos pp join public.places p on p.id = pp.place_id
  where pp.id = p_photo_id and pp.deleted_at is null;
  if not found then
    raise exception 'Photo not found or already deleted.';
  end if;

  select points, category, description, created_at
  into v_orig_points, v_orig_cat, v_orig_desc, v_orig_created_at
  from public.user_points
  where user_id = v_user_id and reference_type = 'photo' and reference_id = p_photo_id::text
  limit 1;

  update public.place_photos set deleted_at = now(), deleted_reason = 'moderated' where id = p_photo_id;

  delete from public.user_points
  where user_id = v_user_id and reference_type = 'photo' and reference_id = p_photo_id::text;

  insert into public.user_points (
    user_id, points, category, description, reference_type, reference_id
  )
  values (
    v_user_id, -10, 'moderation_penalty',
    'Removed reported photo on ' || v_place_name || ' (-50% penalty)',
    'photo_penalty', p_photo_id::text
  )
  on conflict (user_id, reference_type, reference_id) do nothing;

  select coalesce(array_agg(id), '{}') into v_report_ids
  from public.photo_reports where photo_id = p_photo_id and status = 'pending';

  update public.photo_reports
  set status = 'approved', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email, reviewed_at = now()
  where id = any(v_report_ids);

  insert into public.moderation_actions (
    target_type, target_id, target_label, action_type,
    actor_user_id, actor_email, actor_role,
    original_points, original_points_category, original_points_description, original_points_created_at,
    penalty_points, target_owner_id, report_ids
  )
  values (
    'photo', p_photo_id, 'Photo on ' || v_place_name, 'remove',
    v_actor_uid, coalesce(v_actor_email, 'unknown'), v_actor_role,
    coalesce(v_orig_points, 0), v_orig_cat, v_orig_desc, v_orig_created_at,
    -10, v_user_id, v_report_ids
  );
end;
$$;

revoke all on function public.moderate_remove_photo(bigint) from public, anon;
grant execute on function public.moderate_remove_photo(bigint) to authenticated, service_role;

create or replace function public.moderate_dismiss_photo_reports(p_photo_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text := public.current_moderator_role();
  v_actor_email text := public.current_user_email();
  v_actor_uid uuid := (select auth.uid());
  v_place_name text;
  v_report_ids bigint[];
begin
  if v_actor_role is null then
    raise exception 'Only moderators can dismiss reports.';
  end if;

  select p.name into v_place_name
  from public.place_photos pp join public.places p on p.id = pp.place_id
  where pp.id = p_photo_id;

  select coalesce(array_agg(id), '{}') into v_report_ids
  from public.photo_reports where photo_id = p_photo_id and status = 'pending';

  if coalesce(array_length(v_report_ids, 1), 0) = 0 then
    return;
  end if;

  update public.photo_reports
  set status = 'dismissed', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email, reviewed_at = now()
  where id = any(v_report_ids);

  insert into public.moderation_actions (
    target_type, target_id, target_label, action_type,
    actor_user_id, actor_email, actor_role, report_ids
  )
  values (
    'photo', p_photo_id, 'Photo on ' || coalesce(v_place_name, 'Place'), 'dismiss',
    v_actor_uid, coalesce(v_actor_email, 'unknown'), v_actor_role, v_report_ids
  );
end;
$$;

revoke all on function public.moderate_dismiss_photo_reports(bigint) from public, anon;
grant execute on function public.moderate_dismiss_photo_reports(bigint) to authenticated, service_role;

-- 8. Deduplicated moderation history (active undone_at is null entries only) and role-enforced Undo
create or replace function public.get_moderation_history(
  filter_scope text default 'all',
  limit_count integer default 50
)
returns table (
  id bigint,
  target_type text,
  target_id bigint,
  target_label text,
  action_type text,
  actor_email text,
  actor_role text,
  penalty_points integer,
  undone_at timestamptz,
  undone_by_email text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor_email text := public.current_user_email();
begin
  if not public.is_moderator() then
    raise exception 'Only moderators can view moderation history.';
  end if;

  return query
  with latest as (
    select distinct on (ma.target_type, ma.target_id)
      ma.id, ma.target_type, ma.target_id, ma.target_label, ma.action_type,
      ma.actor_email, ma.actor_role, ma.penalty_points, ma.undone_at, ma.undone_by_email, ma.created_at
    from public.moderation_actions ma
    where ma.undone_at is null
      and (
        filter_scope <> 'my'
        or ma.actor_email = v_actor_email
        or ma.actor_user_id = (select auth.uid())
      )
    order by ma.target_type, ma.target_id, ma.created_at desc, ma.id desc
  )
  select
    l.id, l.target_type, l.target_id, l.target_label, l.action_type,
    l.actor_email, l.actor_role, l.penalty_points, l.undone_at, l.undone_by_email, l.created_at
  from latest l
  order by l.created_at desc, l.id desc
  limit greatest(1, least(coalesce(limit_count, 50), 100));
end;
$$;

revoke all on function public.get_moderation_history(text, integer) from public, anon;
grant execute on function public.get_moderation_history(text, integer) to authenticated, service_role;

create or replace function public.undo_moderation_action(p_action_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text := public.current_moderator_role();
  v_actor_email text := public.current_user_email();
  v_actor_uid uuid := (select auth.uid());
  v_action public.moderation_actions%rowtype;
begin
  if v_actor_role is null then
    raise exception 'Only moderators can undo moderation actions.';
  end if;

  select * into v_action from public.moderation_actions where id = p_action_id;
  if not found then
    raise exception 'Moderation action not found.';
  end if;
  if v_action.undone_at is not null then
    raise exception 'Moderation action was already undone.';
  end if;
  if v_actor_role = 'reviewer'
     and v_action.actor_user_id is distinct from v_actor_uid
     and v_action.actor_email is distinct from v_actor_email then
    raise exception 'Reviewers can only undo their own moderation actions.';
  end if;

  if v_action.target_type = 'place' then
    update public.place_reports
    set status = 'pending', reviewed_by = null, reviewed_by_email = null, reviewed_at = null
    where id = any(v_action.report_ids);

    if v_action.action_type = 'remove' then
      update public.places set deleted_at = null, deleted_reason = null where id = v_action.target_id;
      if v_action.target_owner_id is not null then
        delete from public.user_points
        where user_id = v_action.target_owner_id and reference_type = 'place_penalty' and reference_id = v_action.target_id::text;
        if v_action.original_points_category is not null then
          insert into public.user_points (
            user_id, points, category, description, reference_type, reference_id, created_at
          )
          values (
            v_action.target_owner_id, v_action.original_points, v_action.original_points_category,
            v_action.original_points_description, 'place', v_action.target_id::text,
            coalesce(v_action.original_points_created_at, v_action.created_at, now())
          )
          on conflict (user_id, reference_type, reference_id) do nothing;
        end if;
      end if;
    end if;
  elsif v_action.target_type = 'comment' then
    update public.comment_reports
    set status = 'pending', reviewed_by = null, reviewed_by_email = null, reviewed_at = null
    where id = any(v_action.report_ids);

    if v_action.action_type = 'remove' then
      update public.place_comments set deleted_at = null, deleted_reason = null where id = v_action.target_id;
      if v_action.target_owner_id is not null then
        delete from public.user_points
        where user_id = v_action.target_owner_id and reference_type = 'comment_penalty' and reference_id = v_action.target_id::text;
        if v_action.original_points_category is not null then
          insert into public.user_points (
            user_id, points, category, description, reference_type, reference_id, created_at
          )
          values (
            v_action.target_owner_id, v_action.original_points, v_action.original_points_category,
            v_action.original_points_description, 'comment', v_action.target_id::text,
            coalesce(v_action.original_points_created_at, v_action.created_at, now())
          )
          on conflict (user_id, reference_type, reference_id) do nothing;
        end if;
      end if;
    end if;
  elsif v_action.target_type = 'photo' then
    update public.photo_reports
    set status = 'pending', reviewed_by = null, reviewed_by_email = null, reviewed_at = null
    where id = any(v_action.report_ids);

    if v_action.action_type = 'remove' then
      update public.place_photos set deleted_at = null, deleted_reason = null where id = v_action.target_id;
      if v_action.target_owner_id is not null then
        delete from public.user_points
        where user_id = v_action.target_owner_id and reference_type = 'photo_penalty' and reference_id = v_action.target_id::text;
        if v_action.original_points_category is not null then
          insert into public.user_points (
            user_id, points, category, description, reference_type, reference_id, created_at
          )
          values (
            v_action.target_owner_id, v_action.original_points, v_action.original_points_category,
            v_action.original_points_description, 'photo', v_action.target_id::text,
            coalesce(v_action.original_points_created_at, v_action.created_at, now())
          )
          on conflict (user_id, reference_type, reference_id) do nothing;
        end if;
      end if;
    end if;
  end if;

  update public.moderation_actions
  set undone_at = now(), undone_by_email = v_actor_email
  where id = p_action_id;
end;
$$;

revoke all on function public.undo_moderation_action(bigint) from public, anon;
grant execute on function public.undo_moderation_action(bigint) to authenticated, service_role;

commit;
