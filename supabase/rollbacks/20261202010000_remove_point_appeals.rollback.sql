begin;

-- 1. Restore point_appeals table, grants, and RLS policy
create table if not exists public.point_appeals (
  id bigint generated always as identity primary key,
  point_entry_id bigint references public.user_points(id) on delete set null,
  moderation_action_id bigint references public.moderation_actions(id) on delete set null,
  target_type text check (target_type is null or target_type in ('place', 'comment', 'photo')),
  target_id bigint,
  penalty_points integer,
  penalty_description text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  reason text not null check (
    btrim(reason, E' \t\n\r') <> '' and length(btrim(reason)) <= 500
  ),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'resolved')),
  reviewer_reply text check (reviewer_reply is null or length(btrim(reviewer_reply)) <= 500),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_by_email text,
  reviewed_at timestamptz,
  closed_at timestamptz,
  closed_by_email text,
  needs_moderator_attention boolean not null default true,
  created_at timestamptz not null default now(),
  unique (point_entry_id)
);

alter table public.point_appeals enable row level security;
revoke all on public.point_appeals from public, anon, authenticated;
grant select (
  id, point_entry_id, user_id, reason, status, reviewer_reply,
  reviewed_by, reviewed_at, created_at, closed_at, needs_moderator_attention
) on public.point_appeals to authenticated;
grant all on public.point_appeals to service_role;

create policy point_appeals_read on public.point_appeals
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_moderator());

-- 2. Restore appeal_messages table, index, grants, and RLS policy
create table if not exists public.appeal_messages (
  id bigint generated always as identity primary key,
  appeal_id bigint not null references public.point_appeals(id) on delete cascade,
  sender_user_id uuid references auth.users(id) on delete set null,
  sender_role text not null check (sender_role in ('user', 'reviewer', 'developer', 'owner')),
  sender_label text not null,
  body text not null check (
    btrim(body, E' \t\n\r') <> '' and length(btrim(body)) <= 500
  ),
  created_at timestamptz not null default now()
);

create index if not exists appeal_messages_appeal_id_idx
  on public.appeal_messages (appeal_id, created_at asc, id asc);

alter table public.appeal_messages enable row level security;
revoke all on public.appeal_messages from public, anon, authenticated;
grant select on public.appeal_messages to authenticated;
grant all on public.appeal_messages to service_role;

create policy appeal_messages_read on public.appeal_messages
  for select to authenticated
  using (
    public.is_moderator()
    or exists (
      select 1 from public.point_appeals pa
      where pa.id = public.appeal_messages.appeal_id
        and pa.user_id = (select auth.uid())
    )
  );

-- 3. Restore update_moderator_display_name including appeal_messages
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

  update public.appeal_messages
  set sender_label = v_clean
  where sender_user_id = v_uid
    and sender_role <> 'user';

  return v_clean;
end;
$$;

revoke all on function public.update_moderator_display_name(text) from public, anon;
grant execute on function public.update_moderator_display_name(text) to authenticated, service_role;

-- 4. Restore point appeal RPCs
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
  v_penalty_row public.user_points%rowtype;
  v_target_type text;
  v_target_id bigint;
  v_action_id bigint;
  v_appeal_id bigint;
  v_display text;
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

  select *
  into v_penalty_row
  from public.user_points up
  where up.id = p_point_entry_id;

  if not found or v_penalty_row.user_id is distinct from v_uid then
    raise exception 'Penalty entry not found.';
  end if;
  if v_penalty_row.points >= 0 then
    raise exception 'Only negative penalty entries can be appealed.';
  end if;

  v_target_type := case v_penalty_row.reference_type
    when 'place_penalty' then 'place'
    when 'comment_penalty' then 'comment'
    when 'photo_penalty' then 'photo'
    else null
  end;

  if v_target_type is not null and v_penalty_row.reference_id ~ '^action:[0-9]+$' then
    select ma.id, ma.target_id
    into v_action_id, v_target_id
    from public.moderation_actions ma
    where ma.id = substring(v_penalty_row.reference_id from 8)::bigint
      and ma.target_type = v_target_type
      and ma.target_owner_id = v_uid
      and ma.action_type = 'remove'
    limit 1;
  elsif v_target_type is not null and v_penalty_row.reference_id ~ '^[0-9]+$' then
    v_target_id := v_penalty_row.reference_id::bigint;
    select ma.id
    into v_action_id
    from public.moderation_actions ma
    where ma.target_type = v_target_type
      and ma.target_id = v_target_id
      and ma.target_owner_id = v_uid
      and ma.action_type = 'remove'
      and ma.undone_at is null
    order by ma.created_at desc, ma.id desc
    limit 1;
  end if;

  insert into public.point_appeals (
    point_entry_id, moderation_action_id, target_type, target_id,
    penalty_points, penalty_description, user_id, reason, needs_moderator_attention
  )
  values (
    p_point_entry_id, v_action_id, v_target_type, v_target_id,
    v_penalty_row.points, v_penalty_row.description, v_uid, v_reason, true
  )
  returning id into v_appeal_id;

  select coalesce(
    prof.display_name,
    'Slug ' || substring(replace(v_uid::text, '-', ''), 1, 4)
  )
  into v_display
  from (select 1) d
  left join public.user_profiles prof on prof.user_id = v_uid;

  insert into public.appeal_messages (appeal_id, sender_user_id, sender_role, sender_label, body)
  values (v_appeal_id, v_uid, 'user', v_display, v_reason);

  return v_appeal_id;
end;
$$;

revoke all on function public.submit_point_appeal(bigint, text) from public, anon;
grant execute on function public.submit_point_appeal(bigint, text) to authenticated, service_role;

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
  v_mod_label text := coalesce(public.current_moderator_display_name(), initcap(v_mod_role), 'Moderator');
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
    values (p_appeal_id, v_uid, v_mod_role, v_mod_label, v_body);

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

revoke all on function public.reply_to_point_appeal(bigint, text) from public, anon;
grant execute on function public.reply_to_point_appeal(bigint, text) to authenticated, service_role;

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
  v_actor_label text := coalesce(public.current_moderator_display_name(), initcap(v_actor_role), 'Moderator');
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

  update public.point_appeals
  set status = v_decision,
      reviewer_reply = coalesce(v_reply, reviewer_reply),
      reviewed_by = v_actor_uid,
      reviewed_by_email = v_actor_email,
      reviewed_at = now(),
      needs_moderator_attention = false
  where id = p_appeal_id
    and closed_at is null
    and status = 'pending'
  returning * into v_appeal;

  if not found then
    select * into v_appeal from public.point_appeals where id = p_appeal_id;
    if not found then
      raise exception 'Appeal not found.';
    elsif v_appeal.closed_at is not null then
      raise exception 'This appeal has been closed.';
    else
      raise exception 'This appeal has already been reviewed (%).', v_appeal.status;
    end if;
  end if;

  if v_reply is not null then
    insert into public.appeal_messages (appeal_id, sender_user_id, sender_role, sender_label, body)
    values (p_appeal_id, v_actor_uid, v_actor_role, v_actor_label, v_reply);
  end if;

  if v_decision = 'approved' then
    if v_appeal.point_entry_id is not null then
      select * into v_penalty_row from public.user_points where id = v_appeal.point_entry_id;
    end if;

    v_target_type := coalesce(
      v_appeal.target_type,
      case v_penalty_row.reference_type
        when 'place_penalty' then 'place'
        when 'comment_penalty' then 'comment'
        when 'photo_penalty' then 'photo'
        else null
      end
    );

    if v_appeal.moderation_action_id is not null then
      select * into v_action
      from public.moderation_actions
      where id = v_appeal.moderation_action_id;
    elsif v_target_type is not null and v_penalty_row.reference_id ~ '^action:[0-9]+$' then
      select * into v_action
      from public.moderation_actions
      where id = substring(v_penalty_row.reference_id from 8)::bigint
        and target_type = v_target_type
        and target_owner_id = v_appeal.user_id
        and action_type = 'remove'
      limit 1;
    elsif v_target_type is not null and v_penalty_row.reference_id ~ '^[0-9]+$' then
      select * into v_action
      from public.moderation_actions
      where target_type = v_target_type
        and target_id = v_penalty_row.reference_id::bigint
        and target_owner_id = v_appeal.user_id
        and action_type = 'remove'
        and undone_at is null
      order by created_at desc, id desc
      limit 1;
    end if;

    v_target_id := coalesce(
      v_action.target_id,
      v_appeal.target_id,
      case
        when v_penalty_row.reference_id ~ '^[0-9]+$' then v_penalty_row.reference_id::bigint
        else null
      end
    );

    if coalesce(v_penalty_row.points, v_appeal.penalty_points, 0) < 0 then
      insert into public.user_points (
        user_id, points, category, description, reference_type, reference_id
      )
      values (
        v_appeal.user_id,
        abs(coalesce(v_penalty_row.points, v_appeal.penalty_points)),
        'appeal_refund',
        'Appeal approved: penalty refunded',
        'appeal_refund',
        p_appeal_id::text
      )
      on conflict (user_id, reference_type, reference_id) do nothing;
    end if;

    if v_target_type is not null and v_target_id is not null and (v_action.id is null or v_action.undone_at is null) then
      if v_target_type = 'place' then
        update public.places set deleted_at = null, deleted_reason = null where id = v_target_id;
        update public.place_reports
        set status = 'dismissed', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email,
            reviewed_at = now()
        where place_id = v_target_id and status = 'approved';
      elsif v_target_type = 'comment' then
        update public.place_comments set deleted_at = null, deleted_reason = null where id = v_target_id;
        update public.comment_reports
        set status = 'dismissed', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email,
            reviewed_at = now()
        where comment_id = v_target_id and status = 'approved';
      elsif v_target_type = 'photo' then
        update public.place_photos set deleted_at = null, deleted_reason = null where id = v_target_id;
        update public.photo_reports
        set status = 'dismissed', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email,
            reviewed_at = now()
        where photo_id = v_target_id and status = 'approved';
      end if;

      if v_action.id is not null then
        if v_action.original_points_category is not null and v_action.original_points > 0 then
          insert into public.user_points (
            user_id, points, category, description, reference_type, reference_id, created_at
          )
          values (
            v_appeal.user_id,
            v_action.original_points,
            v_action.original_points_category,
            v_action.original_points_description,
            v_target_type,
            v_target_id::text,
            coalesce(v_action.original_points_created_at, v_action.created_at, now())
          )
          on conflict (user_id, reference_type, reference_id) do nothing;
        end if;

        update public.moderation_actions
        set undone_at = now(), undone_by_email = v_actor_email
        where id = v_action.id;
      end if;
    end if;
  end if;
end;
$$;

revoke all on function public.review_point_appeal(bigint, text, text) from public, anon;
grant execute on function public.review_point_appeal(bigint, text, text) to authenticated, service_role;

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

revoke all on function public.close_point_appeal(bigint) from public, anon;
grant execute on function public.close_point_appeal(bigint) to authenticated, service_role;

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
    and closed_at is not null
    and status <> 'resolved';

  if not found then
    raise exception 'Closed appeal not found or already resolved by undo.';
  end if;
end;
$$;

revoke all on function public.reopen_point_appeal(bigint) from public, anon;
grant execute on function public.reopen_point_appeal(bigint) to authenticated, service_role;

create or replace function public.get_my_point_appeals()
returns table (
  id bigint,
  point_entry_id bigint,
  reason text,
  status text,
  reviewer_reply text,
  reviewed_by_name text,
  reviewed_at timestamptz,
  closed_at timestamptz,
  closed_by_name text,
  needs_moderator_attention boolean,
  created_at timestamptz,
  penalty_points integer,
  penalty_description text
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
    case
      when pa.reviewed_by_email is null and pa.reviewed_at is null then null
      else coalesce(
        nullif(btrim(rm.display_name, E' \t\n\r'), ''),
        initcap(rm.role),
        'Moderator'
      )
    end as reviewed_by_name,
    pa.reviewed_at,
    pa.closed_at,
    case
      when pa.closed_by_email is null and pa.closed_at is null then null
      else coalesce(
        nullif(btrim(cm.display_name, E' \t\n\r'), ''),
        initcap(cm.role),
        'Moderator'
      )
    end as closed_by_name,
    pa.needs_moderator_attention,
    pa.created_at,
    coalesce(up.points, pa.penalty_points) as penalty_points,
    coalesce(up.description, pa.penalty_description) as penalty_description
  from public.point_appeals pa
  left join public.user_points up on up.id = pa.point_entry_id
  left join public.moderators rm on lower(rm.email) = lower(coalesce(pa.reviewed_by_email, ''))
  left join public.moderators cm on lower(cm.email) = lower(coalesce(pa.closed_by_email, ''))
  where pa.user_id = (select auth.uid())
  order by pa.created_at desc, pa.id desc;
$$;

revoke all on function public.get_my_point_appeals() from public, anon;
grant execute on function public.get_my_point_appeals() to authenticated, service_role;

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
  closed_at timestamptz,
  needs_moderator_attention boolean,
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
    coalesce(up.points, pa.penalty_points, 0) as penalty_points,
    coalesce(up.description, pa.penalty_description, 'Moderation penalty') as penalty_description,
    coalesce(
      pa.target_type,
      ma.target_type,
      case up.reference_type
        when 'place_penalty' then 'place'
        when 'comment_penalty' then 'comment'
        when 'photo_penalty' then 'photo'
        else up.reference_type
      end
    ) as target_type,
    coalesce(
      pa.target_id,
      ma.target_id,
      case
        when up.reference_id ~ '^[0-9]+$' then up.reference_id::bigint
        else null::bigint
      end
    ) as target_id,
    pa.reason as appeal_reason,
    pa.status,
    pa.reviewer_reply,
    pa.reviewed_by_email,
    pa.closed_at,
    pa.needs_moderator_attention,
    pa.created_at
  from public.point_appeals pa
  left join public.user_points up on up.id = pa.point_entry_id
  left join public.moderation_actions ma
    on ma.id = coalesce(
      pa.moderation_action_id,
      case
        when up.reference_id ~ '^action:[0-9]+$' then substring(up.reference_id from 8)::bigint
        else null
      end
    )
  left join public.user_profiles prof on prof.user_id = pa.user_id
  where pa.closed_at is null
    and (pa.status = 'pending' or pa.needs_moderator_attention = true)
  order by pa.needs_moderator_attention desc, pa.created_at asc, pa.id asc;
end;
$$;

revoke all on function public.get_appeals_for_moderation() from public, anon;
grant execute on function public.get_appeals_for_moderation() to authenticated, service_role;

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
    coalesce(up.points, pa.penalty_points, 0) as penalty_points,
    coalesce(up.description, pa.penalty_description, 'Moderation penalty') as penalty_description,
    coalesce(
      pa.target_type,
      ma.target_type,
      case up.reference_type
        when 'place_penalty' then 'place'
        when 'comment_penalty' then 'comment'
        when 'photo_penalty' then 'photo'
        else up.reference_type
      end
    ) as target_type,
    coalesce(
      pa.target_id,
      ma.target_id,
      case
        when up.reference_id ~ '^[0-9]+$' then up.reference_id::bigint
        else null::bigint
      end
    ) as target_id,
    pa.reason as appeal_reason,
    pa.status,
    pa.reviewer_reply,
    pa.reviewed_by_email,
    pa.closed_at,
    pa.closed_by_email,
    pa.needs_moderator_attention,
    pa.created_at
  from public.point_appeals pa
  left join public.user_points up on up.id = pa.point_entry_id
  left join public.moderation_actions ma
    on ma.id = coalesce(
      pa.moderation_action_id,
      case
        when up.reference_id ~ '^action:[0-9]+$' then substring(up.reference_id from 8)::bigint
        else null
      end
    )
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
grant execute on function public.get_appeal_history_for_moderation(text, integer) to authenticated, service_role;

-- 5. Restore undo_moderation_action including appeal preservation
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
  v_actor_label text := coalesce(public.current_moderator_display_name(), initcap(v_actor_role), 'Moderator');
  v_action public.moderation_actions%rowtype;
  v_penalty_ref_type text;
  v_penalty_ids bigint[];
  v_appeal public.point_appeals%rowtype;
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

    for v_appeal in
      select *
      from public.point_appeals
      where moderation_action_id = p_action_id
         or point_entry_id = any(v_penalty_ids)
    loop
      if v_appeal.status = 'pending' or v_appeal.closed_at is null then
        insert into public.appeal_messages (
          appeal_id, sender_user_id, sender_role, sender_label, body
        )
        values (
          v_appeal.id,
          v_actor_uid,
          v_actor_role,
          v_actor_label,
          'Moderation action was undone; penalty removed and appeal resolved.'
        );
      end if;

      update public.point_appeals
      set status = case when status = 'pending' then 'resolved' else status end,
          reviewer_reply = coalesce(
            reviewer_reply,
            'Moderation action was undone; penalty removed and appeal resolved.'
          ),
          reviewed_by = coalesce(reviewed_by, v_actor_uid),
          reviewed_by_email = coalesce(reviewed_by_email, v_actor_email),
          reviewed_at = coalesce(reviewed_at, now()),
          closed_at = coalesce(closed_at, now()),
          closed_by_email = coalesce(closed_by_email, v_actor_email),
          needs_moderator_attention = false,
          point_entry_id = null
      where id = v_appeal.id;
    end loop;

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
