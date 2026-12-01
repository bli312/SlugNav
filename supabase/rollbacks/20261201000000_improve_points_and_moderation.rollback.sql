begin;

drop function if exists public.moderate_dismiss_comment_reports(bigint);
drop function if exists public.moderate_remove_comment(bigint);
drop function if exists public.moderate_dismiss_place_reports(bigint);
drop function if exists public.moderate_remove_place(bigint);
drop function if exists public.get_reported_comments_for_moderation();
drop function if exists public.get_reported_places_for_moderation();
drop function if exists public.add_moderator(text);
drop function if exists public.list_moderators();
drop function if exists public.is_moderator();
drop function if exists public.current_user_email();
drop table if exists public.moderators cascade;

drop function if exists public.get_place_report_summaries();

drop policy if exists comment_reports_insert on public.comment_reports;
drop policy if exists comment_reports_read on public.comment_reports;
drop table if exists public.comment_reports cascade;

drop function if exists public.delete_own_comment(bigint);
drop index if exists public.place_comments_parent_id_idx;
alter table public.place_comments
  drop column if exists deleted_reason,
  drop column if exists deleted_at,
  drop column if exists parent_id;

drop function if exists public.get_user_points_history(integer);
drop function if exists public.get_contribution_point_status(text, text);
drop function if exists public.daily_category_points(uuid, text);
drop index if exists public.user_points_user_category_date_idx;

-- Restore original triggers from 20261117000000_leaderboard.sql
create or replace function public.on_place_created_award_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.created_by is not null then
    insert into public.user_points (user_id, points, category, description, reference_type, reference_id, created_at)
    values (new.created_by, 50, 'add_place', 'Added campus place: ' || new.name, 'place', new.id::text, new.created_at)
    on conflict (user_id, reference_type, reference_id) do nothing;
  end if;
  return new;
end;
$$;

create or replace function public.on_photo_created_award_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_points (user_id, points, category, description, reference_type, reference_id, created_at)
  values (new.user_id, 20, 'add_photo', 'Uploaded place photo', 'photo', new.id::text, new.created_at)
  on conflict (user_id, reference_type, reference_id) do nothing;
  return new;
end;
$$;

create or replace function public.on_comment_created_award_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_points (user_id, points, category, description, reference_type, reference_id, created_at)
  values (new.user_id, 10, 'add_comment', 'Added place comment', 'comment', new.id::text, new.created_at)
  on conflict (user_id, reference_type, reference_id) do nothing;
  return new;
end;
$$;

create or replace function public.on_vote_created_award_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_valid_place_vote(new.place_id, new.option_key, new.choice) then
    raise exception 'Invalid vote option "%" or choice "%" for place', new.option_key, new.choice;
  end if;

  insert into public.user_points (user_id, points, category, description, reference_type, reference_id, created_at)
  values (new.user_id, 5, 'add_vote', 'Voted on place feature: ' || new.option_key, 'vote', new.place_id::text || ':' || new.option_key, new.updated_at)
  on conflict (user_id, reference_type, reference_id) do nothing;
  return new;
end;
$$;

-- Restore leaderboard view & RPCs from 20261117000000_leaderboard.sql
create or replace view public.leaderboard_view as
with user_totals as (
  select
    up.user_id,
    coalesce(sum(up.points), 0)::bigint as total_points,
    count(up.id)::bigint as contributions_count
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
      coalesce(sum(up.points), 0)::bigint as total_points,
      count(up.id)::bigint as contributions_count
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
      coalesce(sum(up.points), 0)::bigint as total_points,
      count(up.id)::bigint as contributions_count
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

delete from public.user_points where points <= 0;
alter table public.user_points
  add constraint user_points_points_check check (points > 0);

commit;
