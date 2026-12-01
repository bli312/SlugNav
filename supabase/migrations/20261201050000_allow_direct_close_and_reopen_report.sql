begin;

-- Allow moderators to close report threads and appeals directly (matching Appeal History close/reopen flow)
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
begin
  if v_mod_role is null then
    raise exception 'Only moderators can close report threads.';
  end if;

  if p_report_type = 'place' then
    update public.place_reports
    set closed_at = now(), closed_by_email = v_mod_email, needs_moderator_attention = false
    where id = p_report_id and closed_at is null;
  elsif p_report_type = 'comment' then
    update public.comment_reports
    set closed_at = now(), closed_by_email = v_mod_email, needs_moderator_attention = false
    where id = p_report_id and closed_at is null;
  elsif p_report_type = 'photo' then
    update public.photo_reports
    set closed_at = now(), closed_by_email = v_mod_email, needs_moderator_attention = false
    where id = p_report_id and closed_at is null;
  else
    raise exception 'Invalid report type.';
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
begin
  if v_mod_role is null then
    raise exception 'Only moderators can close appeals.';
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

commit;
