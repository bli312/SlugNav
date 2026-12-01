begin;

-- 1. Allow 0-point audit entries (cap / min-length) and negative penalty entries in user_points
alter table public.user_points
  drop constraint if exists user_points_points_check;

create index if not exists user_points_user_category_date_idx
  on public.user_points (user_id, category, created_at desc);

-- Helper: total positive points earned today (UCSC Pacific Time) for a category
create or replace function public.daily_category_points(
  p_user_id uuid,
  p_category text
)
returns integer
language sql
stable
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

-- 2. Updated point award triggers with daily caps and comment quality check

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
    v_daily := public.daily_category_points(new.created_by, 'add_place');
    if v_daily < 150 then
      insert into public.user_points (
        user_id, points, category, description, reference_type, reference_id, created_at
      )
      values (
        new.created_by, 50, 'add_place', 'Added campus place: ' || new.name,
        'place', new.id::text, new.created_at
      )
      on conflict (user_id, reference_type, reference_id) do nothing;
    else
      insert into public.user_points (
        user_id, points, category, description, reference_type, reference_id, created_at
      )
      values (
        new.created_by, 0, 'add_place',
        'Daily place points limit reached (3/day): ' || new.name,
        'place', new.id::text, new.created_at
      )
      on conflict (user_id, reference_type, reference_id) do nothing;
    end if;
  end if;
  return new;
end;
$$;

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
  v_daily := public.daily_category_points(new.user_id, 'add_photo');
  if v_daily < 60 then
    insert into public.user_points (
      user_id, points, category, description, reference_type, reference_id, created_at
    )
    values (
      new.user_id, 20, 'add_photo', 'Uploaded place photo',
      'photo', new.id::text, new.created_at
    )
    on conflict (user_id, reference_type, reference_id) do nothing;
  else
    insert into public.user_points (
      user_id, points, category, description, reference_type, reference_id, created_at
    )
    values (
      new.user_id, 0, 'add_photo',
      'Daily photo points limit reached (3/day)',
      'photo', new.id::text, new.created_at
    )
    on conflict (user_id, reference_type, reference_id) do nothing;
  end if;
  return new;
end;
$$;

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
      'comment', new.id::text, new.created_at
    )
    on conflict (user_id, reference_type, reference_id) do nothing;
    return new;
  end if;

  v_daily := public.daily_category_points(new.user_id, 'add_comment');
  if v_daily < 30 then
    insert into public.user_points (
      user_id, points, category, description, reference_type, reference_id, created_at
    )
    values (
      new.user_id, 10, 'add_comment', 'Added place comment',
      'comment', new.id::text, new.created_at
    )
    on conflict (user_id, reference_type, reference_id) do nothing;
  else
    insert into public.user_points (
      user_id, points, category, description, reference_type, reference_id, created_at
    )
    values (
      new.user_id, 0, 'add_comment',
      'Daily comment points limit reached (30 pts/day)',
      'comment', new.id::text, new.created_at
    )
    on conflict (user_id, reference_type, reference_id) do nothing;
  end if;
  return new;
end;
$$;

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

  v_daily := public.daily_category_points(new.user_id, 'add_vote');
  if v_daily < 25 then
    insert into public.user_points (
      user_id, points, category, description, reference_type, reference_id, created_at
    )
    values (
      new.user_id, 5, 'add_vote', 'Voted on place feature: ' || new.option_key,
      'vote', new.place_id::text || ':' || new.option_key, new.updated_at
    )
    on conflict (user_id, reference_type, reference_id) do nothing;
  else
    insert into public.user_points (
      user_id, points, category, description, reference_type, reference_id, created_at
    )
    values (
      new.user_id, 0, 'add_vote',
      'Daily vote points limit reached (25 pts/day)',
      'vote', new.place_id::text || ':' || new.option_key, new.updated_at
    )
    on conflict (user_id, reference_type, reference_id) do nothing;
  end if;
  return new;
end;
$$;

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
grant execute on function public.get_contribution_point_status(text, text) to authenticated;
grant execute on function public.get_contribution_point_status(text, text) to service_role;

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
grant execute on function public.get_user_points_history(integer) to authenticated;
grant execute on function public.get_user_points_history(integer) to service_role;

-- 4. Soft-delete and reply support on place_comments + comment_reports table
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
grant execute on function public.delete_own_comment(bigint) to authenticated;
grant execute on function public.delete_own_comment(bigint) to service_role;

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

-- 5. Aggregated place report summaries (privacy-preserving: counts per reason only)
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
  with totals as (
    select pr.place_id, count(*)::bigint as total_reports
    from public.place_reports pr
    group by pr.place_id
  ),
  by_reason as (
    select pr.place_id, pr.reason, count(*)::bigint as reason_count
    from public.place_reports pr
    group by pr.place_id, pr.reason
  )
  select br.place_id, t.total_reports, br.reason, br.reason_count
  from by_reason br
  join totals t on t.place_id = br.place_id
  order by br.place_id asc, br.reason_count desc, br.reason asc;
$$;

revoke all on function public.get_place_report_summaries() from public, anon;
grant execute on function public.get_place_report_summaries() to authenticated;
grant execute on function public.get_place_report_summaries() to service_role;

-- 6. Moderators table & database-enforced moderation RPCs
create table if not exists public.moderators (
  email text primary key check (
    lower(btrim(email)) ~ '^[^[:space:]@]+@ucsc\.edu$'
    and email = lower(btrim(email))
  ),
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.moderators enable row level security;
revoke all on public.moderators from public, anon, authenticated;
grant all on public.moderators to service_role;

insert into public.moderators (email)
values ('bli312@ucsc.edu'), ('dpham26@ucsc.edu')
on conflict (email) do nothing;

create or replace function public.current_user_email()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_claims text;
begin
  v_email := nullif(btrim(current_setting('request.jwt.claim.email', true)), '');
  if v_email is not null then
    return lower(v_email);
  end if;

  v_claims := nullif(btrim(current_setting('request.jwt.claims', true)), '');
  if v_claims is not null then
    v_email := nullif(btrim(v_claims::jsonb ->> 'email'), '');
    if v_email is not null then
      return lower(v_email);
    end if;
  end if;

  return null;
end;
$$;

create or replace function public.is_moderator()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.moderators m
    where m.email = public.current_user_email()
  );
$$;

revoke all on function public.is_moderator() from public, anon;
grant execute on function public.is_moderator() to authenticated;
grant execute on function public.is_moderator() to service_role;

create or replace function public.list_moderators()
returns table (
  email text,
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
  select m.email, m.created_at
  from public.moderators m
  order by m.created_at asc, m.email asc;
end;
$$;

revoke all on function public.list_moderators() from public, anon;
grant execute on function public.list_moderators() to authenticated;
grant execute on function public.list_moderators() to service_role;

create or replace function public.add_moderator(new_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  if not public.is_moderator() then
    raise exception 'Only moderators can add moderators.';
  end if;

  v_email := lower(btrim(coalesce(new_email, '')));
  if v_email !~ '^[^[:space:]@]+@ucsc\.edu$' then
    raise exception 'Moderator email must be a valid @ucsc.edu address.';
  end if;

  insert into public.moderators (email, added_by)
  values (v_email, (select auth.uid()))
  on conflict (email) do nothing;

  return v_email;
end;
$$;

revoke all on function public.add_moderator(text) from public, anon;
grant execute on function public.add_moderator(text) to authenticated;
grant execute on function public.add_moderator(text) to service_role;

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
    select
      pr.place_id,
      pr.reason,
      count(*)::bigint as cnt,
      max(pr.created_at) as max_created
    from public.place_reports pr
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
  select
    p.id as place_id,
    p.name as place_name,
    p.type as place_type,
    a.report_count,
    a.reasons_summary,
    a.latest_reported_at
  from aggregated a
  join public.places p on p.id = a.place_id
  order by a.report_count desc, a.latest_reported_at desc;
end;
$$;

revoke all on function public.get_reported_places_for_moderation() from public, anon;
grant execute on function public.get_reported_places_for_moderation() to authenticated;
grant execute on function public.get_reported_places_for_moderation() to service_role;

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
    select
      cr.comment_id,
      cr.reason,
      count(*)::bigint as cnt,
      max(cr.created_at) as max_created
    from public.comment_reports cr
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
    coalesce(
      prof.display_name,
      'Slug ' || substring(replace(pc.user_id::text, '-', ''), 1, 4)
    ) as author_name,
    a.report_count,
    a.reasons_summary,
    a.latest_reported_at
  from aggregated a
  join public.place_comments pc on pc.id = a.comment_id
  join public.places p on p.id = pc.place_id
  left join public.user_profiles prof on prof.user_id = pc.user_id
  where pc.deleted_at is null
  order by a.report_count desc, a.latest_reported_at desc;
end;
$$;

revoke all on function public.get_reported_comments_for_moderation() from public, anon;
grant execute on function public.get_reported_comments_for_moderation() to authenticated;
grant execute on function public.get_reported_comments_for_moderation() to service_role;

-- Moderate remove place: deletes place (revokes +50) and applies -25 (-50%) penalty
create or replace function public.moderate_remove_place(p_place_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_created_by uuid;
begin
  if not public.is_moderator() then
    raise exception 'Only moderators can remove reported places.';
  end if;

  select name, created_by
  into v_name, v_created_by
  from public.places
  where id = p_place_id;

  if not found then
    raise exception 'Place not found.';
  end if;

  delete from public.places where id = p_place_id;

  if v_created_by is not null then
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
end;
$$;

revoke all on function public.moderate_remove_place(bigint) from public, anon;
grant execute on function public.moderate_remove_place(bigint) to authenticated;
grant execute on function public.moderate_remove_place(bigint) to service_role;

create or replace function public.moderate_dismiss_place_reports(p_place_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_moderator() then
    raise exception 'Only moderators can dismiss reports.';
  end if;

  delete from public.place_reports where place_id = p_place_id;
end;
$$;

revoke all on function public.moderate_dismiss_place_reports(bigint) from public, anon;
grant execute on function public.moderate_dismiss_place_reports(bigint) to authenticated;
grant execute on function public.moderate_dismiss_place_reports(bigint) to service_role;

-- Moderate remove comment: soft-deletes comment (revokes +10) and applies -5 (-50%) penalty
create or replace function public.moderate_remove_comment(p_comment_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if not public.is_moderator() then
    raise exception 'Only moderators can remove reported comments.';
  end if;

  select user_id
  into v_user_id
  from public.place_comments
  where id = p_comment_id
    and deleted_at is null;

  if not found then
    raise exception 'Comment not found or already deleted.';
  end if;

  update public.place_comments
  set deleted_at = now(),
      deleted_reason = 'moderated'
  where id = p_comment_id;

  delete from public.user_points
  where user_id = v_user_id
    and reference_type = 'comment'
    and reference_id = p_comment_id::text;

  insert into public.user_points (
    user_id, points, category, description, reference_type, reference_id
  )
  values (
    v_user_id, -5, 'moderation_penalty',
    'Removed reported comment (-50% penalty)',
    'comment_penalty', p_comment_id::text
  )
  on conflict (user_id, reference_type, reference_id) do nothing;

  delete from public.comment_reports where comment_id = p_comment_id;
end;
$$;

revoke all on function public.moderate_remove_comment(bigint) from public, anon;
grant execute on function public.moderate_remove_comment(bigint) to authenticated;
grant execute on function public.moderate_remove_comment(bigint) to service_role;

create or replace function public.moderate_dismiss_comment_reports(p_comment_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_moderator() then
    raise exception 'Only moderators can dismiss reports.';
  end if;

  delete from public.comment_reports where comment_id = p_comment_id;
end;
$$;

revoke all on function public.moderate_dismiss_comment_reports(bigint) from public, anon;
grant execute on function public.moderate_dismiss_comment_reports(bigint) to authenticated;
grant execute on function public.moderate_dismiss_comment_reports(bigint) to service_role;

commit;
