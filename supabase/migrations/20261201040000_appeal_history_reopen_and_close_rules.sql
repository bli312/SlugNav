begin;

-- 1. Enforce at least 1 message from the user before a thread can be closed
create or replace function public.close_report(
  p_report_type text,
  p_report_id bigint
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mod_role text := public.current_moderator_role();
  v_mod_email text := public.current_user_email();
  v_has_user_msg boolean;
begin
  if v_mod_role is null then
    raise exception 'Only moderators can close report threads.';
  end if;

  if p_report_type not in ('place', 'comment', 'photo') then
    raise exception 'Invalid report type.';
  end if;

  select exists (
    select 1
    from public.report_messages rm
    where rm.report_type = p_report_type
      and rm.report_id = p_report_id
      and rm.sender_role = 'user'
  ) into v_has_user_msg;

  if not v_has_user_msg then
    raise exception 'A thread can only be closed after receiving at least 1 message from the user.';
  end if;

  if p_report_type = 'place' then
    update public.place_reports
    set closed_at = now(), closed_by_email = v_mod_email, needs_moderator_attention = false
    where id = p_report_id and closed_at is null;
  elsif p_report_type = 'comment' then
    update public.comment_reports
    set closed_at = now(), closed_by_email = v_mod_email, needs_moderator_attention = false
    where id = p_report_id and closed_at is null;
  else
    update public.photo_reports
    set closed_at = now(), closed_by_email = v_mod_email, needs_moderator_attention = false
    where id = p_report_id and closed_at is null;
  end if;

  if not found then
    raise exception 'Report not found or already closed.';
  end if;
end;
$$;

create or replace function public.close_point_appeal(p_appeal_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mod_role text := public.current_moderator_role();
  v_mod_email text := public.current_user_email();
  v_has_user_msg boolean;
begin
  if v_mod_role is null then
    raise exception 'Only moderators can close appeals.';
  end if;

  select exists (
    select 1
    from public.appeal_messages am
    where am.appeal_id = p_appeal_id
      and am.sender_role = 'user'
  ) into v_has_user_msg;

  if not v_has_user_msg then
    raise exception 'An appeal can only be closed after receiving at least 1 message from the user.';
  end if;

  update public.point_appeals
  set closed_at = now(),
      closed_by_email = v_mod_email,
      needs_moderator_attention = false
  where id = p_appeal_id
    and closed_at is null;

  if not found then
    raise exception 'Appeal not found or already closed.';
  end if;
end;
$$;

-- 2. Reopen closed report threads & closed appeals (prevents accidental permanent closes)
create or replace function public.reopen_report(
  p_report_type text,
  p_report_id bigint
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_moderator() then
    raise exception 'Only moderators can reopen report threads.';
  end if;

  if p_report_type = 'place' then
    update public.place_reports
    set closed_at = null, closed_by_email = null
    where id = p_report_id and closed_at is not null;
  elsif p_report_type = 'comment' then
    update public.comment_reports
    set closed_at = null, closed_by_email = null
    where id = p_report_id and closed_at is not null;
  elsif p_report_type = 'photo' then
    update public.photo_reports
    set closed_at = null, closed_by_email = null
    where id = p_report_id and closed_at is not null;
  else
    raise exception 'Invalid report type.';
  end if;

  if not found then
    raise exception 'Closed report not found.';
  end if;
exception
  when unique_violation then
    raise exception 'Cannot reopen because the user already submitted a new open report.';
end;
$$;

revoke all on function public.reopen_report(text, bigint) from public, anon;
grant execute on function public.reopen_report(text, bigint) to authenticated;
grant execute on function public.reopen_report(text, bigint) to service_role;

create or replace function public.reopen_point_appeal(p_appeal_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_moderator() then
    raise exception 'Only moderators can reopen appeals.';
  end if;

  update public.point_appeals
  set closed_at = null,
      closed_by_email = null
  where id = p_appeal_id
    and closed_at is not null;

  if not found then
    raise exception 'Closed appeal not found.';
  end if;
end;
$$;

revoke all on function public.reopen_point_appeal(bigint) from public, anon;
grant execute on function public.reopen_point_appeal(bigint) to authenticated;
grant execute on function public.reopen_point_appeal(bigint) to service_role;

-- 3. Appeal History for Moderation (reviewed or closed appeals, All / My)
create or replace function public.get_appeal_history_for_moderation(
  filter_scope text default 'all',
  limit_count integer default 50
)
returns table (
  appeal_id bigint,
  point_entry_id bigint,
  appellant_name text,
  penalty_points integer,
  penalty_description text,
  target_type text,
  target_id bigint,
  appeal_reason text,
  status text,
  reviewer_reply text,
  reviewed_by_email text,
  closed_at timestamptz,
  closed_by_email text,
  needs_moderator_attention boolean,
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
    raise exception 'Only moderators can view appeal history.';
  end if;

  return query
  select
    pa.id as appeal_id,
    pa.point_entry_id,
    coalesce(
      prof.display_name,
      'Slug ' || substring(replace(pa.user_id::text, '-', ''), 1, 4)
    ) as appellant_name,
    up.points as penalty_points,
    up.description as penalty_description,
    case up.reference_type
      when 'place_penalty' then 'place'
      when 'comment_penalty' then 'comment'
      when 'photo_penalty' then 'photo'
      else up.reference_type
    end as target_type,
    case
      when up.reference_id ~ '^[0-9]+$' then up.reference_id::bigint
      else null::bigint
    end as target_id,
    pa.reason as appeal_reason,
    pa.status,
    pa.reviewer_reply,
    pa.reviewed_by_email,
    pa.closed_at,
    pa.closed_by_email,
    pa.needs_moderator_attention,
    pa.created_at
  from public.point_appeals pa
  join public.user_points up on up.id = pa.point_entry_id
  left join public.user_profiles prof on prof.user_id = pa.user_id
  where (pa.status <> 'pending' or pa.closed_at is not null)
    and (
      filter_scope <> 'my'
      or pa.reviewed_by_email = v_actor_email
      or pa.reviewed_by = (select auth.uid())
    )
  order by coalesce(pa.reviewed_at, pa.created_at) desc, pa.id desc
  limit greatest(1, least(coalesce(limit_count, 50), 100));
end;
$$;

revoke all on function public.get_appeal_history_for_moderation(text, integer) from public, anon;
grant execute on function public.get_appeal_history_for_moderation(text, integer) to authenticated;
grant execute on function public.get_appeal_history_for_moderation(text, integer) to service_role;

-- 4. Update get_moderation_history: hide undone actions (so Undo moves item right back to pending queue)
--    and expose has_user_message so UI enforces >= 1 user message before closing.
drop function if exists public.get_moderation_history(text, integer);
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
  report_ids bigint[],
  any_open_report boolean,
  has_user_message boolean,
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
  with latest_per_target as (
    select distinct on (ma.target_type, ma.target_id)
      ma.id,
      ma.target_type,
      ma.target_id,
      ma.target_label,
      ma.action_type,
      ma.actor_user_id,
      ma.actor_email,
      ma.actor_role,
      ma.penalty_points,
      ma.report_ids,
      ma.undone_at,
      ma.undone_by_email,
      ma.created_at
    from public.moderation_actions ma
    where ma.undone_at is null
    order by ma.target_type, ma.target_id, ma.created_at desc, ma.id desc
  )
  select
    l.id,
    l.target_type,
    l.target_id,
    l.target_label,
    l.action_type,
    l.actor_email,
    l.actor_role,
    l.penalty_points,
    l.report_ids,
    case
      when l.target_type = 'place' then exists (
        select 1 from public.place_reports pr where pr.id = any(l.report_ids) and pr.closed_at is null
      )
      when l.target_type = 'comment' then exists (
        select 1 from public.comment_reports cr where cr.id = any(l.report_ids) and cr.closed_at is null
      )
      when l.target_type = 'photo' then exists (
        select 1 from public.photo_reports phr where phr.id = any(l.report_ids) and phr.closed_at is null
      )
      else false
    end as any_open_report,
    exists (
      select 1
      from public.report_messages rm
      where rm.report_type = l.target_type
        and rm.report_id = any(l.report_ids)
        and rm.sender_role = 'user'
    ) as has_user_message,
    l.undone_at,
    l.undone_by_email,
    l.created_at
  from latest_per_target l
  where filter_scope <> 'my'
     or l.actor_email = v_actor_email
     or l.actor_user_id = (select auth.uid())
  order by l.created_at desc, l.id desc
  limit greatest(1, least(coalesce(limit_count, 50), 100));
end;
$$;

revoke all on function public.get_moderation_history(text, integer) from public, anon;
grant execute on function public.get_moderation_history(text, integer) to authenticated;
grant execute on function public.get_moderation_history(text, integer) to service_role;

commit;
