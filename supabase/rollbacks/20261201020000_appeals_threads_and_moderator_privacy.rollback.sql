begin;

-- 1. Drop PR 3 appeal, thread, and display-name RPCs
drop function if exists public.get_appeal_history_for_moderation(text, integer);
drop function if exists public.reopen_point_appeal(bigint);
drop function if exists public.reopen_report(text, bigint);
drop function if exists public.get_report_followups_for_moderation();
drop function if exists public.close_report(text, bigint);
drop function if exists public.reply_to_report(text, bigint, text);
drop function if exists public.close_point_appeal(bigint);
drop function if exists public.review_point_appeal(bigint, text, text);
drop function if exists public.reply_to_point_appeal(bigint, text);
drop function if exists public.get_appeals_for_moderation();
drop function if exists public.get_my_point_appeals();
drop function if exists public.submit_point_appeal(bigint, text);
drop function if exists public.record_moderator_reply_messages(text, bigint[], uuid, text, text, text);
drop function if exists public.update_moderator_display_name(text);
drop function if exists public.current_moderator_display_name();

-- 2. Drop PR 3 tables and policies
drop policy if exists report_messages_read on public.report_messages;
drop table if exists public.report_messages cascade;

drop policy if exists appeal_messages_read on public.appeal_messages;
drop table if exists public.appeal_messages cascade;

drop policy if exists point_appeals_read on public.point_appeals;
drop table if exists public.point_appeals cascade;

-- Remap PR 3 explicit 'action:<id>' penalty references back to PR 2 target_id strings before restoring PR 2 Undo
update public.user_points up
set reference_id = mapped.target_id_text
from (
  select distinct on (u.user_id, u.reference_type, ma.target_id)
    u.id as point_id,
    ma.target_id::text as target_id_text
  from public.user_points u
  join public.moderation_actions ma
    on u.reference_id = 'action:' || ma.id::text
   and ma.target_type = case u.reference_type
     when 'place_penalty' then 'place'
     when 'comment_penalty' then 'comment'
     when 'photo_penalty' then 'photo'
   end
  where u.reference_type in ('place_penalty', 'comment_penalty', 'photo_penalty')
  order by u.user_id, u.reference_type, ma.target_id, (ma.undone_at is null) desc, ma.id desc
) mapped
where up.id = mapped.point_id
  and not exists (
    select 1
    from public.user_points existing
    where existing.user_id = up.user_id
      and existing.reference_type = up.reference_type
      and existing.reference_id = mapped.target_id_text
  );

-- 3. Drop 2-arg moderation RPCs and restore PR 2 signatures
drop function if exists public.moderate_dismiss_photo_reports(bigint, text);
drop function if exists public.moderate_remove_photo(bigint, text);
drop function if exists public.moderate_dismiss_comment_reports(bigint, text);
drop function if exists public.moderate_remove_comment(bigint, text);
drop function if exists public.moderate_dismiss_place_reports(bigint, text);
drop function if exists public.moderate_remove_place(bigint, text);
drop function if exists public.get_moderation_history(text, integer);
drop function if exists public.list_moderators();
drop function if exists public.get_my_moderator_profile();

-- 4. Restore report uniqueness constraints, PR 2 column grants, and drop PR 3 columns
drop index if exists public.photo_reports_open_unique;
delete from public.photo_reports a
using public.photo_reports b
where a.photo_id = b.photo_id
  and a.user_id = b.user_id
  and a.id > b.id;
alter table public.photo_reports
  drop constraint if exists photo_reports_photo_id_user_id_key,
  add constraint photo_reports_photo_id_user_id_key unique (photo_id, user_id);
revoke select on public.photo_reports from authenticated;
grant select (id, photo_id, user_id, reason, details, created_at, status, reviewed_by, reviewed_at)
  on public.photo_reports to authenticated;
alter table public.photo_reports
  drop column if exists needs_moderator_attention,
  drop column if exists closed_by_email,
  drop column if exists closed_at,
  drop column if exists moderation_reply;

drop index if exists public.comment_reports_open_unique;
delete from public.comment_reports a
using public.comment_reports b
where a.comment_id = b.comment_id
  and a.user_id = b.user_id
  and a.id > b.id;
alter table public.comment_reports
  drop constraint if exists comment_reports_comment_id_user_id_key,
  add constraint comment_reports_comment_id_user_id_key unique (comment_id, user_id);
revoke select on public.comment_reports from authenticated;
grant select (id, comment_id, user_id, reason, details, created_at, status, reviewed_by, reviewed_at)
  on public.comment_reports to authenticated;
alter table public.comment_reports
  drop column if exists needs_moderator_attention,
  drop column if exists closed_by_email,
  drop column if exists closed_at,
  drop column if exists moderation_reply;

drop index if exists public.place_reports_open_unique;
delete from public.place_reports a
using public.place_reports b
where a.place_id = b.place_id
  and a.user_id = b.user_id
  and a.id > b.id;
alter table public.place_reports
  drop constraint if exists place_reports_place_id_user_id_key,
  add constraint place_reports_place_id_user_id_key unique (place_id, user_id);
revoke select on public.place_reports from authenticated;
grant select (id, place_id, user_id, reason, details, created_at, status, reviewed_by, reviewed_at)
  on public.place_reports to authenticated;
alter table public.place_reports
  drop column if exists needs_moderator_attention,
  drop column if exists closed_by_email,
  drop column if exists closed_at,
  drop column if exists moderation_reply;

alter table public.moderation_actions drop column if exists moderation_reply;
alter table public.moderators drop constraint if exists moderators_display_name_check;
alter table public.moderators drop column if exists display_name;

-- 5. Restore PR 2 versions of moderator profile/list, moderation actions, history, and undo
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
    original_points, original_points_category, original_points_description,
    original_points_created_at,
    penalty_points, target_owner_id, report_ids
  )
  values (
    'place', p_place_id, v_name, 'remove',
    v_actor_uid, coalesce(v_actor_email, 'unknown'), v_actor_role,
    coalesce(v_orig_points, 0), v_orig_cat, v_orig_desc,
    v_orig_created_at,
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
    original_points, original_points_category, original_points_description,
    original_points_created_at,
    penalty_points, target_owner_id, report_ids
  )
  values (
    'comment', p_comment_id, left(v_content, 80), 'remove',
    v_actor_uid, coalesce(v_actor_email, 'unknown'), v_actor_role,
    coalesce(v_orig_points, 0), v_orig_cat, v_orig_desc,
    v_orig_created_at,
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
    original_points, original_points_category, original_points_description,
    original_points_created_at,
    penalty_points, target_owner_id, report_ids
  )
  values (
    'photo', p_photo_id, 'Photo on ' || v_place_name, 'remove',
    v_actor_uid, coalesce(v_actor_email, 'unknown'), v_actor_role,
    coalesce(v_orig_points, 0), v_orig_cat, v_orig_desc,
    v_orig_created_at,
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

commit;
