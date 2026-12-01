begin;

create or replace function public.reply_to_point_appeal(
  p_appeal_id bigint,
  p_body text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_body text := btrim(coalesce(p_body, ''), E' \t\n\r');
  v_mod_role text := public.current_moderator_role();
  v_mod_email text := public.current_user_email();
  v_appeal public.point_appeals%rowtype;
  v_display text;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;
  if v_body = '' then
    raise exception 'Reply cannot be empty.';
  end if;
  if char_length(v_body) > 500 then
    raise exception 'Reply must be 500 characters or fewer.';
  end if;

  select * into v_appeal from public.point_appeals where id = p_appeal_id;
  if not found then
    raise exception 'Appeal not found.';
  end if;
  if v_appeal.closed_at is not null then
    raise exception 'This appeal has been closed.';
  end if;

  if v_mod_role is not null then
    insert into public.appeal_messages (appeal_id, sender_user_id, sender_role, sender_label, body)
    values (p_appeal_id, v_uid, v_mod_role, coalesce(v_mod_email, v_mod_role), v_body);

    update public.point_appeals
    set reviewer_reply = v_body,
        needs_moderator_attention = false
    where id = p_appeal_id;
  elsif v_appeal.user_id = v_uid then
    select coalesce(
      prof.display_name,
      'Slug ' || substring(replace(v_uid::text, '-', ''), 1, 4)
    )
    into v_display
    from (select 1) d
    left join public.user_profiles prof on prof.user_id = v_uid;

    insert into public.appeal_messages (appeal_id, sender_user_id, sender_role, sender_label, body)
    values (p_appeal_id, v_uid, 'user', v_display, v_body);

    update public.point_appeals
    set needs_moderator_attention = true
    where id = p_appeal_id;
  else
    raise exception 'Not authorized to reply to this appeal.';
  end if;
end;
$$;

create or replace function public.review_point_appeal(
  p_appeal_id bigint,
  p_decision text,
  p_reply text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text := public.current_moderator_role();
  v_actor_email text := public.current_user_email();
  v_actor_uid uuid := (select auth.uid());
  v_decision text := lower(btrim(coalesce(p_decision, '')));
  v_reply text := nullif(btrim(coalesce(p_reply, ''), E' \t\n\r'), '');
  v_appeal public.point_appeals%rowtype;
  v_penalty_row public.user_points%rowtype;
  v_target_type text;
  v_target_id bigint;
  v_action public.moderation_actions%rowtype;
begin
  if v_actor_role is null then
    raise exception 'Only moderators can review appeals.';
  end if;
  if v_decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected.';
  end if;
  if v_reply is not null and char_length(v_reply) > 500 then
    raise exception 'Reply must be 500 characters or fewer.';
  end if;

  select * into v_appeal from public.point_appeals where id = p_appeal_id;
  if not found then
    raise exception 'Appeal not found.';
  end if;
  if v_appeal.closed_at is not null then
    raise exception 'This appeal has been closed.';
  end if;

  update public.point_appeals
  set status = v_decision,
      reviewer_reply = coalesce(v_reply, reviewer_reply),
      reviewed_by = v_actor_uid,
      reviewed_by_email = v_actor_email,
      reviewed_at = now(),
      needs_moderator_attention = false
  where id = p_appeal_id;

  if v_reply is not null then
    insert into public.appeal_messages (appeal_id, sender_user_id, sender_role, sender_label, body)
    values (p_appeal_id, v_actor_uid, v_actor_role, coalesce(v_actor_email, v_actor_role), v_reply);
  end if;

  if v_decision = 'approved' then
    select * into v_penalty_row from public.user_points where id = v_appeal.point_entry_id;
    if found then
      v_target_type := case v_penalty_row.reference_type
        when 'place_penalty' then 'place'
        when 'comment_penalty' then 'comment'
        when 'photo_penalty' then 'photo'
        else null
      end;
      if v_penalty_row.reference_id ~ '^[0-9]+$' then
        v_target_id := v_penalty_row.reference_id::bigint;
      end if;

      insert into public.user_points (
        user_id, points, category, description, reference_type, reference_id
      )
      values (
        v_appeal.user_id,
        abs(v_penalty_row.points),
        'appeal_refund',
        'Appeal approved: penalty refunded',
        'appeal_refund',
        p_appeal_id::text
      )
      on conflict (user_id, reference_type, reference_id) do nothing;

      if v_target_type is not null and v_target_id is not null then
        select * into v_action
        from public.moderation_actions
        where target_type = v_target_type
          and target_id = v_target_id
          and action_type = 'remove'
          and undone_at is null
        order by created_at desc, id desc
        limit 1;

        if v_target_type = 'place' then
          update public.places set deleted_at = null, deleted_reason = null where id = v_target_id;
          update public.place_reports
          set status = 'dismissed', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email,
              reviewed_at = now(), moderation_reply = coalesce(v_reply, moderation_reply)
          where place_id = v_target_id and status = 'approved';
        elsif v_target_type = 'comment' then
          update public.place_comments set deleted_at = null, deleted_reason = null where id = v_target_id;
          update public.comment_reports
          set status = 'dismissed', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email,
              reviewed_at = now(), moderation_reply = coalesce(v_reply, moderation_reply)
          where comment_id = v_target_id and status = 'approved';
        elsif v_target_type = 'photo' then
          update public.place_photos set deleted_at = null, deleted_reason = null where id = v_target_id;
          update public.photo_reports
          set status = 'dismissed', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email,
              reviewed_at = now(), moderation_reply = coalesce(v_reply, moderation_reply)
          where photo_id = v_target_id and status = 'approved';
        end if;

        if v_action.id is not null then
          if v_action.original_points_category is not null and v_action.original_points > 0 then
            insert into public.user_points (
              user_id, points, category, description, reference_type, reference_id
            )
            values (
              v_appeal.user_id,
              v_action.original_points,
              v_action.original_points_category,
              v_action.original_points_description,
              v_target_type,
              v_target_id::text
            )
            on conflict (user_id, reference_type, reference_id) do nothing;
          end if;

          update public.moderation_actions
          set undone_at = now(), undone_by_email = v_actor_email
          where id = v_action.id;
        end if;
      end if;
    end if;
  end if;
end;
$$;

create or replace function public.reply_to_report(
  p_report_type text,
  p_report_id bigint,
  p_body text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_body text := btrim(coalesce(p_body, ''), E' \t\n\r');
  v_mod_role text := public.current_moderator_role();
  v_mod_email text := public.current_user_email();
  v_owner uuid;
  v_closed timestamptz;
  v_display text;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;
  if p_report_type not in ('place', 'comment', 'photo') then
    raise exception 'Invalid report type.';
  end if;
  if v_body = '' then
    raise exception 'Reply cannot be empty.';
  end if;
  if char_length(v_body) > 500 then
    raise exception 'Reply must be 500 characters or fewer.';
  end if;

  if p_report_type = 'place' then
    select user_id, closed_at into v_owner, v_closed from public.place_reports where id = p_report_id;
  elsif p_report_type = 'comment' then
    select user_id, closed_at into v_owner, v_closed from public.comment_reports where id = p_report_id;
  else
    select user_id, closed_at into v_owner, v_closed from public.photo_reports where id = p_report_id;
  end if;

  if v_owner is null then
    raise exception 'Report not found.';
  end if;
  if v_closed is not null then
    raise exception 'This report thread has been closed. Submit a new report if needed.';
  end if;

  if v_mod_role is not null then
    insert into public.report_messages (report_type, report_id, sender_user_id, sender_role, sender_label, body)
    values (p_report_type, p_report_id, v_uid, v_mod_role, coalesce(v_mod_email, v_mod_role), v_body);

    if p_report_type = 'place' then
      update public.place_reports set moderation_reply = v_body, needs_moderator_attention = false where id = p_report_id;
    elsif p_report_type = 'comment' then
      update public.comment_reports set moderation_reply = v_body, needs_moderator_attention = false where id = p_report_id;
    else
      update public.photo_reports set moderation_reply = v_body, needs_moderator_attention = false where id = p_report_id;
    end if;
  elsif v_owner = v_uid then
    select coalesce(
      prof.display_name,
      'Slug ' || substring(replace(v_uid::text, '-', ''), 1, 4)
    )
    into v_display
    from (select 1) d
    left join public.user_profiles prof on prof.user_id = v_uid;

    insert into public.report_messages (report_type, report_id, sender_user_id, sender_role, sender_label, body)
    values (p_report_type, p_report_id, v_uid, 'user', v_display, v_body);

    if p_report_type = 'place' then
      update public.place_reports set needs_moderator_attention = true where id = p_report_id;
    elsif p_report_type = 'comment' then
      update public.comment_reports set needs_moderator_attention = true where id = p_report_id;
    else
      update public.photo_reports set needs_moderator_attention = true where id = p_report_id;
    end if;
  else
    raise exception 'Not authorized to reply to this report.';
  end if;
end;
$$;

create or replace function public.record_moderator_reply_messages(
  p_report_type text,
  p_report_ids bigint[],
  p_actor_uid uuid,
  p_actor_role text,
  p_actor_email text,
  p_reply text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if p_reply is null or btrim(p_reply) = '' or p_report_ids is null then
    return;
  end if;
  foreach v_id in array p_report_ids loop
    insert into public.report_messages (
      report_type, report_id, sender_user_id, sender_role, sender_label, body
    )
    values (
      p_report_type, v_id, p_actor_uid, p_actor_role, coalesce(p_actor_email, p_actor_role), p_reply
    );
  end loop;
end;
$$;

drop function if exists public.list_moderators();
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
grant execute on function public.list_moderators() to authenticated;
grant execute on function public.list_moderators() to service_role;

drop function if exists public.get_my_moderator_profile();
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
grant execute on function public.get_my_moderator_profile() to authenticated;
grant execute on function public.get_my_moderator_profile() to service_role;

drop function if exists public.update_moderator_display_name(text);
drop function if exists public.current_moderator_display_name();

alter table public.moderators
  drop constraint if exists moderators_display_name_check;

alter table public.moderators
  drop column if exists display_name;

commit;
