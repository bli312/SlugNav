begin;

drop function if exists public.undo_moderation_action(bigint);
drop function if exists public.get_moderation_history(text, integer);
drop function if exists public.moderate_dismiss_photo_reports(bigint);
drop function if exists public.moderate_remove_photo(bigint);
drop function if exists public.get_reported_photos_for_moderation();
drop table if exists public.moderation_actions cascade;

drop policy if exists place_photos_read on public.place_photos;
create policy place_photos_read on public.place_photos
  for select to authenticated using (true);

drop policy if exists places_read on public.places;
create policy places_read on public.places
  for select to authenticated using (true);

drop policy if exists photo_reports_insert on public.photo_reports;
drop policy if exists photo_reports_read on public.photo_reports;
drop table if exists public.photo_reports cascade;

alter table public.comment_reports
  drop column if exists reviewed_at,
  drop column if exists reviewed_by_email,
  drop column if exists reviewed_by,
  drop column if exists status;

alter table public.place_reports
  drop column if exists reviewed_at,
  drop column if exists reviewed_by_email,
  drop column if exists reviewed_by,
  drop column if exists status;

alter table public.place_photos
  drop column if exists deleted_reason,
  drop column if exists deleted_at;

alter table public.places
  drop column if exists deleted_reason,
  drop column if exists deleted_at;

drop function if exists public.remove_moderator(text);
drop function if exists public.update_moderator_role(text, text);
drop function if exists public.add_moderator(text, text);
drop function if exists public.list_moderators();
drop function if exists public.get_my_moderator_profile();
drop function if exists public.current_moderator_role();

alter table public.moderators
  drop column if exists role;

-- Restore functions from 20261201000000_improve_points_and_moderation.sql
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

commit;
