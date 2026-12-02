begin;

-- 1. Allow 0-point audit entries (cap / min-length) and negative penalty entries in user_points
alter table public.user_points
  drop constraint if exists user_points_points_check;

create index if not exists user_points_user_category_date_idx
  on public.user_points (user_id, category, created_at desc);

-- Ensure place vote validator exists idempotently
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
  where id = p_place_id;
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

revoke all on function public.is_valid_place_vote(bigint, text, text) from public, anon;
grant execute on function public.is_valid_place_vote(bigint, text, text) to authenticated, service_role;

create or replace function public.validate_place_vote()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_valid_place_vote(new.place_id, new.option_key, new.choice) then
    raise exception 'Invalid vote option "%" or choice "%" for place', new.option_key, new.choice;
  end if;
  return new;
end;
$$;

revoke all on function public.validate_place_vote() from public, anon, authenticated;
grant execute on function public.validate_place_vote() to service_role;

drop trigger if exists trg_validate_place_vote on public.place_votes;
create trigger trg_validate_place_vote
before insert or update on public.place_votes
for each row
execute function public.validate_place_vote();

-- Internal helper: serialize concurrent daily cap checks per user + category
create or replace function public.lock_daily_points(
  p_user_id uuid,
  p_category text
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'daily_points:' || p_user_id::text || ':' || p_category,
      0
    )
  );
end;
$$;

revoke all on function public.lock_daily_points(uuid, text) from public, anon, authenticated;
grant execute on function public.lock_daily_points(uuid, text) to service_role;

-- Internal helper: total positive points earned today (UCSC Pacific Time) for a category
create or replace function public.daily_category_points(
  p_user_id uuid,
  p_category text
)
returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  select coalesce(sum(up.points), 0)::integer
  from public.user_points up
  where up.user_id = p_user_id
    and up.category = p_category
    and up.points > 0
    and (up.created_at at time zone 'America/Los_Angeles')::date
      = (now() at time zone 'America/Los_Angeles')::date;
$$;

revoke all on function public.daily_category_points(uuid, text) from public, anon, authenticated;
grant execute on function public.daily_category_points(uuid, text) to service_role;

-- 2. Point award triggers with daily caps, comment min length, and trusted server now() timestamps

-- Places: +50 pts, max 3/day (150 pts/day)
create or replace function public.on_place_created_award_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_daily integer;
begin
  if new.created_by is not null then
    perform public.lock_daily_points(new.created_by, 'add_place');
    v_daily := public.daily_category_points(new.created_by, 'add_place');
    if v_daily + 50 <= 150 then
      insert into public.user_points (
        user_id, points, category, description, reference_type, reference_id, created_at
      )
      values (
        new.created_by, 50, 'add_place', 'Added campus place: ' || new.name,
        'place', new.id::text, now()
      )
      on conflict (user_id, reference_type, reference_id) do nothing;
    else
      insert into public.user_points (
        user_id, points, category, description, reference_type, reference_id, created_at
      )
      values (
        new.created_by, 0, 'add_place',
        'Daily place points limit reached (3/day): ' || new.name,
        'place', new.id::text, now()
      )
      on conflict (user_id, reference_type, reference_id) do nothing;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.on_place_created_award_points() from public, anon, authenticated;
grant execute on function public.on_place_created_award_points() to service_role;

-- Photos: +20 pts, max 3/day (60 pts/day)
create or replace function public.on_photo_created_award_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_daily integer;
begin
  perform public.lock_daily_points(new.user_id, 'add_photo');
  v_daily := public.daily_category_points(new.user_id, 'add_photo');
  if v_daily + 20 <= 60 then
    insert into public.user_points (
      user_id, points, category, description, reference_type, reference_id, created_at
    )
    values (
      new.user_id, 20, 'add_photo', 'Uploaded place photo',
      'photo', new.id::text, now()
    )
    on conflict (user_id, reference_type, reference_id) do nothing;
  else
    insert into public.user_points (
      user_id, points, category, description, reference_type, reference_id, created_at
    )
    values (
      new.user_id, 0, 'add_photo',
      'Daily photo points limit reached (3/day)',
      'photo', new.id::text, now()
    )
    on conflict (user_id, reference_type, reference_id) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function public.on_photo_created_award_points() from public, anon, authenticated;
grant execute on function public.on_photo_created_award_points() to service_role;

-- Comments: +10 pts if trimmed >= 5 chars and daily < 30 pts/day (3/day)
create or replace function public.on_comment_created_award_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_daily integer;
begin
  if char_length(btrim(new.content, E' \t\n\r')) < 5 then
    insert into public.user_points (
      user_id, points, category, description, reference_type, reference_id, created_at
    )
    values (
      new.user_id, 0, 'add_comment',
      'Comment under 5 characters (0 pts)',
      'comment', new.id::text, now()
    )
    on conflict (user_id, reference_type, reference_id) do nothing;
    return new;
  end if;

  perform public.lock_daily_points(new.user_id, 'add_comment');
  v_daily := public.daily_category_points(new.user_id, 'add_comment');
  if v_daily + 10 <= 30 then
    insert into public.user_points (
      user_id, points, category, description, reference_type, reference_id, created_at
    )
    values (
      new.user_id, 10, 'add_comment', 'Added place comment',
      'comment', new.id::text, now()
    )
    on conflict (user_id, reference_type, reference_id) do nothing;
  else
    insert into public.user_points (
      user_id, points, category, description, reference_type, reference_id, created_at
    )
    values (
      new.user_id, 0, 'add_comment',
      'Daily comment points limit reached (30 pts/day)',
      'comment', new.id::text, now()
    )
    on conflict (user_id, reference_type, reference_id) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function public.on_comment_created_award_points() from public, anon, authenticated;
grant execute on function public.on_comment_created_award_points() to service_role;

-- Votes & Likes: +5 pts, max 5/day (25 pts/day)
create or replace function public.on_vote_created_award_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_daily integer;
begin
  if not public.is_valid_place_vote(new.place_id, new.option_key, new.choice) then
    raise exception 'Invalid vote option "%" or choice "%" for place', new.option_key, new.choice;
  end if;

  perform public.lock_daily_points(new.user_id, 'add_vote');
  v_daily := public.daily_category_points(new.user_id, 'add_vote');
  if v_daily + 5 <= 25 then
    insert into public.user_points (
      user_id, points, category, description, reference_type, reference_id, created_at
    )
    values (
      new.user_id, 5, 'add_vote', 'Voted on place feature: ' || new.option_key,
      'vote', new.place_id::text || ':' || new.option_key, now()
    )
    on conflict (user_id, reference_type, reference_id) do nothing;
  else
    insert into public.user_points (
      user_id, points, category, description, reference_type, reference_id, created_at
    )
    values (
      new.user_id, 0, 'add_vote',
      'Daily vote points limit reached (25 pts/day)',
      'vote', new.place_id::text || ':' || new.option_key, now()
    )
    on conflict (user_id, reference_type, reference_id) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function public.on_vote_created_award_points() from public, anon, authenticated;
grant execute on function public.on_vote_created_award_points() to service_role;

-- 3. Leaderboard floor at 0 and accurate positive contribution counts
create or replace view public.leaderboard_view as
with user_totals as (
  select
    up.user_id,
    greatest(coalesce(sum(up.points), 0), 0)::bigint as total_points,
    count(*) filter (where up.points > 0)::bigint as contributions_count
  from public.user_points up
  group by up.user_id
)
select
  dense_rank() over (order by ut.total_points desc, ut.contributions_count desc, ut.user_id asc)::bigint as rank,
  ut.user_id,
  coalesce(
    prof.display_name,
    'Slug ' || substring(replace(ut.user_id::text, '-', ''), 1, 4)
  ) as display_name,
  ut.total_points,
  ut.contributions_count
from user_totals ut
left join public.user_profiles prof on prof.user_id = ut.user_id;

create or replace function public.get_leaderboard(limit_count integer default 50)
returns table (
  rank bigint,
  user_id uuid,
  display_name text,
  total_points bigint,
  contributions_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  with user_totals as (
    select
      up.user_id,
      greatest(coalesce(sum(up.points), 0), 0)::bigint as total_points,
      count(*) filter (where up.points > 0)::bigint as contributions_count
    from public.user_points up
    group by up.user_id
  ),
  ranked as (
    select
      dense_rank() over (order by ut.total_points desc, ut.contributions_count desc, ut.user_id asc)::bigint as rank,
      ut.user_id,
      coalesce(
        prof.display_name,
        'Slug ' || substring(replace(ut.user_id::text, '-', ''), 1, 4)
      ) as display_name,
      ut.total_points,
      ut.contributions_count
    from user_totals ut
    left join public.user_profiles prof on prof.user_id = ut.user_id
  )
  select r.rank, r.user_id, r.display_name, r.total_points, r.contributions_count
  from ranked r
  order by r.rank asc, r.total_points desc, r.user_id asc
  limit greatest(1, coalesce(limit_count, 50));
$$;

create or replace function public.get_user_rank(target_user_id uuid default auth.uid())
returns table (
  rank bigint,
  user_id uuid,
  display_name text,
  total_points bigint,
  contributions_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  with user_totals as (
    select
      up.user_id,
      greatest(coalesce(sum(up.points), 0), 0)::bigint as total_points,
      count(*) filter (where up.points > 0)::bigint as contributions_count
    from public.user_points up
    group by up.user_id
  ),
  ranked as (
    select
      dense_rank() over (order by ut.total_points desc, ut.contributions_count desc, ut.user_id asc)::bigint as rank,
      ut.user_id,
      coalesce(
        prof.display_name,
        'Slug ' || substring(replace(ut.user_id::text, '-', ''), 1, 4)
      ) as display_name,
      ut.total_points,
      ut.contributions_count
    from user_totals ut
    left join public.user_profiles prof on prof.user_id = ut.user_id
  )
  select r.rank, r.user_id, r.display_name, r.total_points, r.contributions_count
  from ranked r
  where r.user_id = target_user_id
  union all
  select
    null::bigint as rank,
    target_user_id as user_id,
    coalesce(
      (select prof.display_name from public.user_profiles prof where prof.user_id = target_user_id),
      'Slug ' || substring(replace(target_user_id::text, '-', ''), 1, 4)
    ) as display_name,
    0::bigint as total_points,
    0::bigint as contributions_count
  where not exists (select 1 from user_totals where user_id = target_user_id)
  limit 1;
$$;

-- RPC to inspect the points awarded (or 0 + reason) for a newly created contribution
create or replace function public.get_contribution_point_status(
  p_reference_type text,
  p_reference_id text
)
returns table (
  points_awarded integer,
  description text
)
language sql
stable
security definer
set search_path = ''
as $$
  select up.points as points_awarded, up.description
  from public.user_points up
  where up.user_id = (select auth.uid())
    and up.reference_type = p_reference_type
    and up.reference_id = p_reference_id
  limit 1;
$$;

revoke all on function public.get_contribution_point_status(text, text) from public, anon;
grant execute on function public.get_contribution_point_status(text, text) to authenticated, service_role;

-- RPC to fetch the signed-in user's recent points history
create or replace function public.get_user_points_history(limit_count integer default 20)
returns table (
  id bigint,
  points integer,
  category text,
  description text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select up.id, up.points, up.category, up.description, up.created_at
  from public.user_points up
  where up.user_id = (select auth.uid())
  order by up.created_at desc, up.id desc
  limit greatest(1, least(coalesce(limit_count, 20), 100));
$$;

revoke all on function public.get_user_points_history(integer) from public, anon;
grant execute on function public.get_user_points_history(integer) to authenticated, service_role;

-- 4. Soft-delete, threading, database visibility enforcement, and comment reporting
alter table public.place_comments
  add column if not exists parent_id bigint references public.place_comments(id) on delete cascade,
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_reason text check (
    deleted_reason is null or deleted_reason in ('author_deleted', 'moderated')
  );

create index if not exists place_comments_parent_id_idx
  on public.place_comments(parent_id);

-- Soft-delete own comment: preserves child replies while reversing original points (no penalty)
create or replace function public.delete_own_comment(p_comment_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  update public.place_comments
  set deleted_at = now(),
      deleted_reason = 'author_deleted'
  where id = p_comment_id
    and user_id = v_uid
    and deleted_at is null;

  if not found then
    raise exception 'Comment not found or not owned by user';
  end if;

  delete from public.user_points
  where user_id = v_uid
    and reference_type = 'comment'
    and reference_id = p_comment_id::text;
end;
$$;

revoke all on function public.delete_own_comment(bigint) from public, anon;
grant execute on function public.delete_own_comment(bigint) to authenticated, service_role;

-- Database-level comment visibility enforcement
create or replace function public.has_deleted_root_comment(p_comment_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with recursive ancestors as (
    select id, parent_id, deleted_at, array[id] as path
    from public.place_comments
    where id = p_comment_id
    union all
    select c.id, c.parent_id, c.deleted_at, a.path || c.id
    from public.place_comments c
    join ancestors a on c.id = a.parent_id
    where not (c.id = any(a.path))
  )
  select coalesce(bool_or(deleted_at is not null and parent_id is null), false)
  from ancestors;
$$;

revoke all on function public.has_deleted_root_comment(bigint) from public, anon;
grant execute on function public.has_deleted_root_comment(bigint) to authenticated, service_role;

drop policy if exists place_comments_read on public.place_comments;
create policy place_comments_read on public.place_comments
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (
      deleted_at is null
      and not public.has_deleted_root_comment(id)
    )
  );

create or replace function public.get_visible_place_comments(p_place_id bigint)
returns table (
  id bigint,
  place_id bigint,
  user_id uuid,
  content text,
  created_at timestamptz,
  parent_id bigint,
  parent_deleted boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required.';
  end if;

  return query
  select
    c.id,
    c.place_id,
    c.user_id,
    c.content,
    c.created_at,
    c.parent_id,
    coalesce(
      (
        select p.deleted_at is not null
        from public.place_comments p
        where p.id = c.parent_id
      ),
      false
    ) as parent_deleted
  from public.place_comments c
  where c.place_id = p_place_id
    and c.deleted_at is null
    and not public.has_deleted_root_comment(c.id)
  order by c.created_at desc, c.id desc;
end;
$$;

revoke all on function public.get_visible_place_comments(bigint) from public, anon;
grant execute on function public.get_visible_place_comments(bigint) to authenticated, service_role;

-- Comment reports table
create table if not exists public.comment_reports (
  id bigint generated always as identity primary key,
  comment_id bigint not null references public.place_comments(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  reason text not null check (reason in ('spam', 'inappropriate', 'harassment', 'misleading', 'other')),
  details text check (details is null or length(btrim(details)) <= 500),
  created_at timestamptz not null default now(),
  unique (comment_id, user_id)
);

alter table public.comment_reports enable row level security;
revoke all on public.comment_reports from public, anon, authenticated;
grant select, insert on public.comment_reports to authenticated;
grant all on public.comment_reports to service_role;

create policy comment_reports_read on public.comment_reports
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy comment_reports_insert on public.comment_reports
  for insert to authenticated
  with check (user_id = (select auth.uid()));

commit;
