begin;

-- 1. Moderation replies to reporters on place_reports, comment_reports, photo_reports, and moderation_actions
alter table public.place_reports
  add column if not exists moderation_reply text
  check (moderation_reply is null or length(btrim(moderation_reply)) <= 500);

alter table public.comment_reports
  add column if not exists moderation_reply text
  check (moderation_reply is null or length(btrim(moderation_reply)) <= 500);

alter table public.photo_reports
  add column if not exists moderation_reply text
  check (moderation_reply is null or length(btrim(moderation_reply)) <= 500);

alter table public.moderation_actions
  add column if not exists moderation_reply text;

-- 2. Penalty appeals table (users can appeal negative penalty points; reviewers/devs/owner can reply & approve/reject)
create table if not exists public.point_appeals (
  id bigint generated always as identity primary key,
  point_entry_id bigint not null references public.user_points(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  reason text not null check (
    btrim(reason, E' \t\n\r') <> '' and length(btrim(reason)) <= 500
  ),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewer_reply text check (reviewer_reply is null or length(btrim(reviewer_reply)) <= 500),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_by_email text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (point_entry_id)
);

alter table public.point_appeals enable row level security;
revoke all on public.point_appeals from public, anon, authenticated;
grant select on public.point_appeals to authenticated;
grant all on public.point_appeals to service_role;

create policy point_appeals_read on public.point_appeals
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_moderator());

-- 3. Appeal RPCs
create or replace function public.submit_point_appeal(
  p_point_entry_id bigint,
  p_reason text
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_reason text := btrim(coalesce(p_reason, ''), E' \t\n\r');
  v_points integer;
  v_owner uuid;
  v_appeal_id bigint;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  if v_reason = '' then
    raise exception 'Please explain why your contribution is valid.';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'Appeal explanation must be 500 characters or fewer.';
  end if;

  select up.user_id, up.points
  into v_owner, v_points
  from public.user_points up
  where up.id = p_point_entry_id;

  if not found or v_owner is distinct from v_uid then
    raise exception 'Penalty entry not found.';
  end if;

  if v_points >= 0 then
    raise exception 'Only negative penalty entries can be appealed.';
  end if;

  insert into public.point_appeals (point_entry_id, user_id, reason)
  values (p_point_entry_id, v_uid, v_reason)
  returning id into v_appeal_id;

  return v_appeal_id;
end;
$$;

revoke all on function public.submit_point_appeal(bigint, text) from public, anon;
grant execute on function public.submit_point_appeal(bigint, text) to authenticated;
grant execute on function public.submit_point_appeal(bigint, text) to service_role;

create or replace function public.get_my_point_appeals()
returns table (
  id bigint,
  point_entry_id bigint,
  reason text,
  status text,
  reviewer_reply text,
  reviewed_by_email text,
  reviewed_at timestamptz,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    pa.id,
    pa.point_entry_id,
    pa.reason,
    pa.status,
    pa.reviewer_reply,
    pa.reviewed_by_email,
    pa.reviewed_at,
    pa.created_at
  from public.point_appeals pa
  where pa.user_id = (select auth.uid())
  order by pa.created_at desc, pa.id desc;
$$;

revoke all on function public.get_my_point_appeals() from public, anon;
grant execute on function public.get_my_point_appeals() to authenticated;
grant execute on function public.get_my_point_appeals() to service_role;

create or replace function public.get_appeals_for_moderation()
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
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_moderator() then
    raise exception 'Only moderators can view point appeals.';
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
    pa.created_at
  from public.point_appeals pa
  join public.user_points up on up.id = pa.point_entry_id
  left join public.user_profiles prof on prof.user_id = pa.user_id
  where pa.status = 'pending'
  order by pa.created_at asc, pa.id asc;
end;
$$;

revoke all on function public.get_appeals_for_moderation() from public, anon;
grant execute on function public.get_appeals_for_moderation() to authenticated;
grant execute on function public.get_appeals_for_moderation() to service_role;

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

  select * into v_appeal
  from public.point_appeals
  where id = p_appeal_id;

  if not found then
    raise exception 'Appeal not found.';
  end if;

  if v_appeal.status <> 'pending' then
    raise exception 'Appeal has already been reviewed.';
  end if;

  update public.point_appeals
  set status = v_decision,
      reviewer_reply = v_reply,
      reviewed_by = v_actor_uid,
      reviewed_by_email = v_actor_email,
      reviewed_at = now()
  where id = p_appeal_id;

  if v_decision = 'approved' then
    select * into v_penalty_row
    from public.user_points
    where id = v_appeal.point_entry_id;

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

      -- Refund the penalty without deleting the penalty row (so appeal record & reply remain visible)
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
          update public.places
          set deleted_at = null, deleted_reason = null
          where id = v_target_id;
          update public.place_reports
          set status = 'dismissed',
              reviewed_by = v_actor_uid,
              reviewed_by_email = v_actor_email,
              reviewed_at = now(),
              moderation_reply = coalesce(v_reply, moderation_reply)
          where place_id = v_target_id and status = 'approved';
        elsif v_target_type = 'comment' then
          update public.place_comments
          set deleted_at = null, deleted_reason = null
          where id = v_target_id;
          update public.comment_reports
          set status = 'dismissed',
              reviewed_by = v_actor_uid,
              reviewed_by_email = v_actor_email,
              reviewed_at = now(),
              moderation_reply = coalesce(v_reply, moderation_reply)
          where comment_id = v_target_id and status = 'approved';
        elsif v_target_type = 'photo' then
          update public.place_photos
          set deleted_at = null, deleted_reason = null
          where id = v_target_id;
          update public.photo_reports
          set status = 'dismissed',
              reviewed_by = v_actor_uid,
              reviewed_by_email = v_actor_email,
              reviewed_at = now(),
              moderation_reply = coalesce(v_reply, moderation_reply)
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
          set undone_at = now(),
              undone_by_email = v_actor_email
          where id = v_action.id;
        end if;
      end if;
    end if;
  end if;
end;
$$;

revoke all on function public.review_point_appeal(bigint, text, text) from public, anon;
grant execute on function public.review_point_appeal(bigint, text, text) to authenticated;
grant execute on function public.review_point_appeal(bigint, text, text) to service_role;

-- 4. Update moderation RPCs to accept optional p_reply text default null for reporters
drop function if exists public.moderate_remove_place(bigint);
create or replace function public.moderate_remove_place(
  p_place_id bigint,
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
  v_reply text := nullif(btrim(coalesce(p_reply, ''), E' \t\n\r'), '');
  v_name text;
  v_created_by uuid;
  v_orig_points integer := 0;
  v_orig_cat text;
  v_orig_desc text;
  v_report_ids bigint[];
begin
  if v_actor_role is null then
    raise exception 'Only moderators can remove reported places.';
  end if;

  if v_reply is not null and char_length(v_reply) > 500 then
    raise exception 'Reply must be 500 characters or fewer.';
  end if;

  select name, created_by
  into v_name, v_created_by
  from public.places
  where id = p_place_id
    and deleted_at is null;

  if not found then
    raise exception 'Place not found or already removed.';
  end if;

  if v_created_by is not null then
    select points, category, description
    into v_orig_points, v_orig_cat, v_orig_desc
    from public.user_points
    where user_id = v_created_by
      and reference_type = 'place'
      and reference_id = p_place_id::text
    limit 1;

    delete from public.user_points
    where user_id = v_created_by
      and reference_type = 'place'
      and reference_id = p_place_id::text;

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

  update public.places
  set deleted_at = now(),
      deleted_reason = 'moderated'
  where id = p_place_id;

  select coalesce(array_agg(id), '{}')
  into v_report_ids
  from public.place_reports
  where place_id = p_place_id
    and status = 'pending';

  update public.place_reports
  set status = 'approved',
      reviewed_by = v_actor_uid,
      reviewed_by_email = v_actor_email,
      reviewed_at = now(),
      moderation_reply = v_reply
  where id = any(v_report_ids);

  insert into public.moderation_actions (
    target_type, target_id, target_label, action_type,
    actor_user_id, actor_email, actor_role,
    original_points, original_points_category, original_points_description,
    penalty_points, target_owner_id, report_ids, moderation_reply
  )
  values (
    'place', p_place_id, v_name, 'remove',
    v_actor_uid, coalesce(v_actor_email, 'unknown'), v_actor_role,
    coalesce(v_orig_points, 0), v_orig_cat, v_orig_desc,
    case when v_created_by is not null then -25 else 0 end,
    v_created_by, v_report_ids, v_reply
  );
end;
$$;

revoke all on function public.moderate_remove_place(bigint, text) from public, anon;
grant execute on function public.moderate_remove_place(bigint, text) to authenticated;
grant execute on function public.moderate_remove_place(bigint, text) to service_role;

drop function if exists public.moderate_dismiss_place_reports(bigint);
create or replace function public.moderate_dismiss_place_reports(
  p_place_id bigint,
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
  v_reply text := nullif(btrim(coalesce(p_reply, ''), E' \t\n\r'), '');
  v_name text;
  v_report_ids bigint[];
begin
  if v_actor_role is null then
    raise exception 'Only moderators can dismiss reports.';
  end if;

  if v_reply is not null and char_length(v_reply) > 500 then
    raise exception 'Reply must be 500 characters or fewer.';
  end if;

  select name into v_name from public.places where id = p_place_id;

  select coalesce(array_agg(id), '{}')
  into v_report_ids
  from public.place_reports
  where place_id = p_place_id
    and status = 'pending';

  if coalesce(array_length(v_report_ids, 1), 0) = 0 then
    return;
  end if;

  update public.place_reports
  set status = 'dismissed',
      reviewed_by = v_actor_uid,
      reviewed_by_email = v_actor_email,
      reviewed_at = now(),
      moderation_reply = v_reply
  where id = any(v_report_ids);

  insert into public.moderation_actions (
    target_type, target_id, target_label, action_type,
    actor_user_id, actor_email, actor_role, report_ids, moderation_reply
  )
  values (
    'place', p_place_id, coalesce(v_name, 'Place #' || p_place_id::text), 'dismiss',
    v_actor_uid, coalesce(v_actor_email, 'unknown'), v_actor_role, v_report_ids, v_reply
  );
end;
$$;

revoke all on function public.moderate_dismiss_place_reports(bigint, text) from public, anon;
grant execute on function public.moderate_dismiss_place_reports(bigint, text) to authenticated;
grant execute on function public.moderate_dismiss_place_reports(bigint, text) to service_role;

drop function if exists public.moderate_remove_comment(bigint);
create or replace function public.moderate_remove_comment(
  p_comment_id bigint,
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
  v_reply text := nullif(btrim(coalesce(p_reply, ''), E' \t\n\r'), '');
  v_user_id uuid;
  v_content text;
  v_orig_points integer := 0;
  v_orig_cat text;
  v_orig_desc text;
  v_report_ids bigint[];
begin
  if v_actor_role is null then
    raise exception 'Only moderators can remove reported comments.';
  end if;

  if v_reply is not null and char_length(v_reply) > 500 then
    raise exception 'Reply must be 500 characters or fewer.';
  end if;

  select user_id, content
  into v_user_id, v_content
  from public.place_comments
  where id = p_comment_id
    and deleted_at is null;

  if not found then
    raise exception 'Comment not found or already deleted.';
  end if;

  select points, category, description
  into v_orig_points, v_orig_cat, v_orig_desc
  from public.user_points
  where user_id = v_user_id
    and reference_type = 'comment'
    and reference_id = p_comment_id::text
  limit 1;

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

  select coalesce(array_agg(id), '{}')
  into v_report_ids
  from public.comment_reports
  where comment_id = p_comment_id
    and status = 'pending';

  update public.comment_reports
  set status = 'approved',
      reviewed_by = v_actor_uid,
      reviewed_by_email = v_actor_email,
      reviewed_at = now(),
      moderation_reply = v_reply
  where id = any(v_report_ids);

  insert into public.moderation_actions (
    target_type, target_id, target_label, action_type,
    actor_user_id, actor_email, actor_role,
    original_points, original_points_category, original_points_description,
    penalty_points, target_owner_id, report_ids, moderation_reply
  )
  values (
    'comment', p_comment_id, left(v_content, 80), 'remove',
    v_actor_uid, coalesce(v_actor_email, 'unknown'), v_actor_role,
    coalesce(v_orig_points, 0), v_orig_cat, v_orig_desc,
    -5, v_user_id, v_report_ids, v_reply
  );
end;
$$;

revoke all on function public.moderate_remove_comment(bigint, text) from public, anon;
grant execute on function public.moderate_remove_comment(bigint, text) to authenticated;
grant execute on function public.moderate_remove_comment(bigint, text) to service_role;

drop function if exists public.moderate_dismiss_comment_reports(bigint);
create or replace function public.moderate_dismiss_comment_reports(
  p_comment_id bigint,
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
  v_reply text := nullif(btrim(coalesce(p_reply, ''), E' \t\n\r'), '');
  v_content text;
  v_report_ids bigint[];
begin
  if v_actor_role is null then
    raise exception 'Only moderators can dismiss reports.';
  end if;

  if v_reply is not null and char_length(v_reply) > 500 then
    raise exception 'Reply must be 500 characters or fewer.';
  end if;

  select content into v_content from public.place_comments where id = p_comment_id;

  select coalesce(array_agg(id), '{}')
  into v_report_ids
  from public.comment_reports
  where comment_id = p_comment_id
    and status = 'pending';

  if coalesce(array_length(v_report_ids, 1), 0) = 0 then
    return;
  end if;

  update public.comment_reports
  set status = 'dismissed',
      reviewed_by = v_actor_uid,
      reviewed_by_email = v_actor_email,
      reviewed_at = now(),
      moderation_reply = v_reply
  where id = any(v_report_ids);

  insert into public.moderation_actions (
    target_type, target_id, target_label, action_type,
    actor_user_id, actor_email, actor_role, report_ids, moderation_reply
  )
  values (
    'comment', p_comment_id, coalesce(left(v_content, 80), 'Comment #' || p_comment_id::text), 'dismiss',
    v_actor_uid, coalesce(v_actor_email, 'unknown'), v_actor_role, v_report_ids, v_reply
  );
end;
$$;

revoke all on function public.moderate_dismiss_comment_reports(bigint, text) from public, anon;
grant execute on function public.moderate_dismiss_comment_reports(bigint, text) to authenticated;
grant execute on function public.moderate_dismiss_comment_reports(bigint, text) to service_role;

drop function if exists public.moderate_remove_photo(bigint);
create or replace function public.moderate_remove_photo(
  p_photo_id bigint,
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
  v_reply text := nullif(btrim(coalesce(p_reply, ''), E' \t\n\r'), '');
  v_user_id uuid;
  v_place_name text;
  v_orig_points integer := 0;
  v_orig_cat text;
  v_orig_desc text;
  v_report_ids bigint[];
begin
  if v_actor_role is null then
    raise exception 'Only moderators can remove reported photos.';
  end if;

  if v_reply is not null and char_length(v_reply) > 500 then
    raise exception 'Reply must be 500 characters or fewer.';
  end if;

  select pp.user_id, p.name
  into v_user_id, v_place_name
  from public.place_photos pp
  join public.places p on p.id = pp.place_id
  where pp.id = p_photo_id
    and pp.deleted_at is null;

  if not found then
    raise exception 'Photo not found or already deleted.';
  end if;

  select points, category, description
  into v_orig_points, v_orig_cat, v_orig_desc
  from public.user_points
  where user_id = v_user_id
    and reference_type = 'photo'
    and reference_id = p_photo_id::text
  limit 1;

  update public.place_photos
  set deleted_at = now(),
      deleted_reason = 'moderated'
  where id = p_photo_id;

  delete from public.user_points
  where user_id = v_user_id
    and reference_type = 'photo'
    and reference_id = p_photo_id::text;

  insert into public.user_points (
    user_id, points, category, description, reference_type, reference_id
  )
  values (
    v_user_id, -10, 'moderation_penalty',
    'Removed reported photo on ' || v_place_name || ' (-50% penalty)',
    'photo_penalty', p_photo_id::text
  )
  on conflict (user_id, reference_type, reference_id) do nothing;

  select coalesce(array_agg(id), '{}')
  into v_report_ids
  from public.photo_reports
  where photo_id = p_photo_id
    and status = 'pending';

  update public.photo_reports
  set status = 'approved',
      reviewed_by = v_actor_uid,
      reviewed_by_email = v_actor_email,
      reviewed_at = now(),
      moderation_reply = v_reply
  where id = any(v_report_ids);

  insert into public.moderation_actions (
    target_type, target_id, target_label, action_type,
    actor_user_id, actor_email, actor_role,
    original_points, original_points_category, original_points_description,
    penalty_points, target_owner_id, report_ids, moderation_reply
  )
  values (
    'photo', p_photo_id, 'Photo on ' || v_place_name, 'remove',
    v_actor_uid, coalesce(v_actor_email, 'unknown'), v_actor_role,
    coalesce(v_orig_points, 0), v_orig_cat, v_orig_desc,
    -10, v_user_id, v_report_ids, v_reply
  );
end;
$$;

revoke all on function public.moderate_remove_photo(bigint, text) from public, anon;
grant execute on function public.moderate_remove_photo(bigint, text) to authenticated;
grant execute on function public.moderate_remove_photo(bigint, text) to service_role;

drop function if exists public.moderate_dismiss_photo_reports(bigint);
create or replace function public.moderate_dismiss_photo_reports(
  p_photo_id bigint,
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
  v_reply text := nullif(btrim(coalesce(p_reply, ''), E' \t\n\r'), '');
  v_place_name text;
  v_report_ids bigint[];
begin
  if v_actor_role is null then
    raise exception 'Only moderators can dismiss reports.';
  end if;

  if v_reply is not null and char_length(v_reply) > 500 then
    raise exception 'Reply must be 500 characters or fewer.';
  end if;

  select p.name
  into v_place_name
  from public.place_photos pp
  join public.places p on p.id = pp.place_id
  where pp.id = p_photo_id;

  select coalesce(array_agg(id), '{}')
  into v_report_ids
  from public.photo_reports
  where photo_id = p_photo_id
    and status = 'pending';

  if coalesce(array_length(v_report_ids, 1), 0) = 0 then
    return;
  end if;

  update public.photo_reports
  set status = 'dismissed',
      reviewed_by = v_actor_uid,
      reviewed_by_email = v_actor_email,
      reviewed_at = now(),
      moderation_reply = v_reply
  where id = any(v_report_ids);

  insert into public.moderation_actions (
    target_type, target_id, target_label, action_type,
    actor_user_id, actor_email, actor_role, report_ids, moderation_reply
  )
  values (
    'photo', p_photo_id, 'Photo on ' || coalesce(v_place_name, 'Place'), 'dismiss',
    v_actor_uid, coalesce(v_actor_email, 'unknown'), v_actor_role, v_report_ids, v_reply
  );
end;
$$;

revoke all on function public.moderate_dismiss_photo_reports(bigint, text) from public, anon;
grant execute on function public.moderate_dismiss_photo_reports(bigint, text) to authenticated;
grant execute on function public.moderate_dismiss_photo_reports(bigint, text) to service_role;

-- Update undo_moderation_action to clear moderation_reply when reverting reports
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

      if v_action.target_owner_id is not null then
        delete from public.user_points
        where user_id = v_action.target_owner_id
          and reference_type = 'place_penalty'
          and reference_id = v_action.target_id::text;

        if v_action.original_points_category is not null then
          insert into public.user_points (
            user_id, points, category, description, reference_type, reference_id
          )
          values (
            v_action.target_owner_id,
            v_action.original_points,
            v_action.original_points_category,
            v_action.original_points_description,
            'place',
            v_action.target_id::text
          )
          on conflict (user_id, reference_type, reference_id) do nothing;
        end if;
      end if;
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

      if v_action.target_owner_id is not null then
        delete from public.user_points
        where user_id = v_action.target_owner_id
          and reference_type = 'comment_penalty'
          and reference_id = v_action.target_id::text;

        if v_action.original_points_category is not null then
          insert into public.user_points (
            user_id, points, category, description, reference_type, reference_id
          )
          values (
            v_action.target_owner_id,
            v_action.original_points,
            v_action.original_points_category,
            v_action.original_points_description,
            'comment',
            v_action.target_id::text
          )
          on conflict (user_id, reference_type, reference_id) do nothing;
        end if;
      end if;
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

      if v_action.target_owner_id is not null then
        delete from public.user_points
        where user_id = v_action.target_owner_id
          and reference_type = 'photo_penalty'
          and reference_id = v_action.target_id::text;

        if v_action.original_points_category is not null then
          insert into public.user_points (
            user_id, points, category, description, reference_type, reference_id
          )
          values (
            v_action.target_owner_id,
            v_action.original_points,
            v_action.original_points_category,
            v_action.original_points_description,
            'photo',
            v_action.target_id::text
          )
          on conflict (user_id, reference_type, reference_id) do nothing;
        end if;
      end if;
    end if;
  end if;

  update public.moderation_actions
  set undone_at = now(),
      undone_by_email = v_actor_email
  where id = p_action_id;
end;
$$;

commit;
