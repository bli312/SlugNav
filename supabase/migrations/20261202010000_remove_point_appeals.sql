begin;

-- 1. Drop point appeal RPCs
drop function if exists public.get_appeal_history_for_moderation(text, integer);
drop function if exists public.reopen_point_appeal(bigint);
drop function if exists public.close_point_appeal(bigint);
drop function if exists public.review_point_appeal(bigint, text, text);
drop function if exists public.reply_to_point_appeal(bigint, text);
drop function if exists public.get_appeals_for_moderation();
drop function if exists public.get_my_point_appeals();
drop function if exists public.submit_point_appeal(bigint, text);

-- 2. Drop appeal thread and point appeal tables & policies
drop policy if exists appeal_messages_read on public.appeal_messages;
drop table if exists public.appeal_messages cascade;

drop policy if exists point_appeals_read on public.point_appeals;
drop table if exists public.point_appeals cascade;

-- 3. Update moderator display name helper to stop referencing appeal_messages
create or replace function public.update_moderator_display_name(
  new_name text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text := public.current_user_email();
  v_clean text := btrim(regexp_replace(coalesce(new_name, ''), '\s+', ' ', 'g'));
begin
  if not public.is_moderator() or v_uid is null or v_email is null then
    raise exception 'Only moderators can update their moderator display name.';
  end if;

  if char_length(v_clean) < 1 or char_length(v_clean) > 32 then
    raise exception 'Moderator display name must be between 1 and 32 characters.';
  end if;

  update public.moderators
  set display_name = v_clean
  where email = v_email;

  update public.report_messages
  set sender_label = v_clean
  where sender_user_id = v_uid
    and sender_role <> 'user';

  return v_clean;
end;
$$;

revoke all on function public.update_moderator_display_name(text) from public, anon;
grant execute on function public.update_moderator_display_name(text) to authenticated, service_role;

-- 4. Update undo_moderation_action to stop referencing point_appeals / appeal_messages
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
  v_penalty_ref_type text;
  v_penalty_ids bigint[];
begin
  if v_actor_role is null then
    raise exception 'Only moderators can undo moderation actions.';
  end if;

  select *
  into v_action
  from public.moderation_actions
  where id = p_action_id;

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
    set status = 'pending',
        reviewed_by = null,
        reviewed_by_email = null,
        reviewed_at = null,
        moderation_reply = null
    where id = any(v_action.report_ids);

    if v_action.action_type = 'remove' then
      update public.places
      set deleted_at = null,
          deleted_reason = null
      where id = v_action.target_id;
      v_penalty_ref_type := 'place_penalty';
    end if;
  elsif v_action.target_type = 'comment' then
    update public.comment_reports
    set status = 'pending',
        reviewed_by = null,
        reviewed_by_email = null,
        reviewed_at = null,
        moderation_reply = null
    where id = any(v_action.report_ids);

    if v_action.action_type = 'remove' then
      update public.place_comments
      set deleted_at = null,
          deleted_reason = null
      where id = v_action.target_id;
      v_penalty_ref_type := 'comment_penalty';
    end if;
  elsif v_action.target_type = 'photo' then
    update public.photo_reports
    set status = 'pending',
        reviewed_by = null,
        reviewed_by_email = null,
        reviewed_at = null,
        moderation_reply = null
    where id = any(v_action.report_ids);

    if v_action.action_type = 'remove' then
      update public.place_photos
      set deleted_at = null,
          deleted_reason = null
      where id = v_action.target_id;
      v_penalty_ref_type := 'photo_penalty';
    end if;
  end if;

  if v_action.action_type = 'remove' and v_action.target_owner_id is not null and v_penalty_ref_type is not null then
    select coalesce(array_agg(id), '{}')
    into v_penalty_ids
    from public.user_points
    where user_id = v_action.target_owner_id
      and reference_type = v_penalty_ref_type
      and (
        reference_id = 'action:' || p_action_id::text
        or reference_id = v_action.target_id::text
      );

    if coalesce(array_length(v_penalty_ids, 1), 0) > 0 then
      delete from public.user_points
      where id = any(v_penalty_ids);
    end if;

    if v_action.original_points_category is not null then
      insert into public.user_points (
        user_id, points, category, description, reference_type, reference_id, created_at
      )
      values (
        v_action.target_owner_id,
        v_action.original_points,
        v_action.original_points_category,
        v_action.original_points_description,
        v_action.target_type,
        v_action.target_id::text,
        coalesce(v_action.original_points_created_at, v_action.created_at, now())
      )
      on conflict (user_id, reference_type, reference_id) do nothing;
    end if;
  end if;

  update public.moderation_actions
  set undone_at = now(),
      undone_by_email = v_actor_email
  where id = p_action_id;
end;
$$;

revoke all on function public.undo_moderation_action(bigint) from public, anon;
grant execute on function public.undo_moderation_action(bigint) to authenticated, service_role;

commit;
