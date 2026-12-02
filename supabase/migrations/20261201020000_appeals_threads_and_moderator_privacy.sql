begin;

-- 1. Moderation replies, two-way thread state, and close tracking on reports
alter table public.place_reports
  add column if not exists moderation_reply text
    check (moderation_reply is null or length(btrim(moderation_reply)) <= 500),
  add column if not exists closed_at timestamptz,
  add column if not exists closed_by_email text,
  add column if not exists needs_moderator_attention boolean not null default false;

alter table public.place_reports
  drop constraint if exists place_reports_place_id_user_id_key;
create unique index if not exists place_reports_open_unique
  on public.place_reports (place_id, user_id)
  where closed_at is null;

alter table public.comment_reports
  add column if not exists moderation_reply text
    check (moderation_reply is null or length(btrim(moderation_reply)) <= 500),
  add column if not exists closed_at timestamptz,
  add column if not exists closed_by_email text,
  add column if not exists needs_moderator_attention boolean not null default false;

alter table public.comment_reports
  drop constraint if exists comment_reports_comment_id_user_id_key;
create unique index if not exists comment_reports_open_unique
  on public.comment_reports (comment_id, user_id)
  where closed_at is null;

alter table public.photo_reports
  add column if not exists moderation_reply text
    check (moderation_reply is null or length(btrim(moderation_reply)) <= 500),
  add column if not exists closed_at timestamptz,
  add column if not exists closed_by_email text,
  add column if not exists needs_moderator_attention boolean not null default false;

alter table public.photo_reports
  drop constraint if exists photo_reports_photo_id_user_id_key;
create unique index if not exists photo_reports_open_unique
  on public.photo_reports (photo_id, user_id)
  where closed_at is null;

alter table public.moderation_actions
  add column if not exists moderation_reply text;

-- Migrate existing PR #163 penalty entries from bare target IDs to explicit 'action:<id>' references
update public.user_points up
set reference_id = 'action:' || matched.id::text
from (
  select distinct on (u.id)
    u.id as point_id,
    ma.id
  from public.user_points u
  join public.moderation_actions ma
    on ma.target_owner_id = u.user_id
   and ma.action_type = 'remove'
   and ma.target_type = case u.reference_type
     when 'place_penalty' then 'place'
     when 'comment_penalty' then 'comment'
     when 'photo_penalty' then 'photo'
   end
   and ma.target_id::text = u.reference_id
  where u.reference_type in ('place_penalty', 'comment_penalty', 'photo_penalty')
    and u.reference_id ~ '^[0-9]+$'
  order by u.id, abs(extract(epoch from (u.created_at - ma.created_at))) asc, (ma.undone_at is null) desc, ma.id desc
) matched
where up.id = matched.point_id
  and not exists (
    select 1
    from public.user_points existing
    where existing.user_id = up.user_id
      and existing.reference_type = up.reference_type
      and existing.reference_id = 'action:' || matched.id::text
  );

-- 2. Separate moderator display name so moderator replies never expose emails
--    and remain independent from user_profiles.display_name (comments/leaderboard).
alter table public.moderators
  add column if not exists display_name text;

alter table public.moderators
  drop constraint if exists moderators_display_name_check;

alter table public.moderators
  add constraint moderators_display_name_check
  check (
    display_name is null
    or (
      btrim(display_name, E' \t\n\r') <> ''
      and char_length(btrim(display_name, E' \t\n\r')) <= 32
    )
  );

-- 3. Penalty appeals table (one active/original appeal per penalty entry; preserved if undone)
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

-- Re-apply least-privilege column grants excluding moderator email columns
revoke select on public.place_reports from authenticated;
grant select (
  id, place_id, user_id, reason, details, created_at,
  status, reviewed_by, reviewed_at, moderation_reply, closed_at, needs_moderator_attention
) on public.place_reports to authenticated;

revoke select on public.comment_reports from authenticated;
grant select (
  id, comment_id, user_id, reason, details, created_at,
  status, reviewed_by, reviewed_at, moderation_reply, closed_at, needs_moderator_attention
) on public.comment_reports to authenticated;

revoke select on public.photo_reports from authenticated;
grant select (
  id, photo_id, user_id, reason, details, created_at,
  status, reviewed_by, reviewed_at, moderation_reply, closed_at, needs_moderator_attention
) on public.photo_reports to authenticated;

-- 4. Conversation thread tables for appeals and reports (outer column qualified in RLS)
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

create table if not exists public.report_messages (
  id bigint generated always as identity primary key,
  report_type text not null check (report_type in ('place', 'comment', 'photo')),
  report_id bigint not null,
  sender_user_id uuid references auth.users(id) on delete set null,
  sender_role text not null check (sender_role in ('user', 'reviewer', 'developer', 'owner')),
  sender_label text not null,
  body text not null check (
    btrim(body, E' \t\n\r') <> '' and length(btrim(body)) <= 500
  ),
  created_at timestamptz not null default now()
);

create index if not exists report_messages_target_idx
  on public.report_messages (report_type, report_id, created_at asc, id asc);

alter table public.report_messages enable row level security;
revoke all on public.report_messages from public, anon, authenticated;
grant select on public.report_messages to authenticated;
grant all on public.report_messages to service_role;

create policy report_messages_read on public.report_messages
  for select to authenticated
  using (
    public.is_moderator()
    or (public.report_messages.report_type = 'place' and exists (
      select 1 from public.place_reports pr
      where pr.id = public.report_messages.report_id
        and pr.user_id = (select auth.uid())
    ))
    or (public.report_messages.report_type = 'comment' and exists (
      select 1 from public.comment_reports cr
      where cr.id = public.report_messages.report_id
        and cr.user_id = (select auth.uid())
    ))
    or (public.report_messages.report_type = 'photo' and exists (
      select 1 from public.photo_reports phr
      where phr.id = public.report_messages.report_id
        and phr.user_id = (select auth.uid())
    ))
  );

-- 5. Moderator display name helpers & updated moderator profile/list RPCs
create or replace function public.current_moderator_display_name()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    nullif(btrim(m.display_name, E' \t\n\r'), ''),
    initcap(m.role),
    'Moderator'
  )
  from public.moderators m
  where m.email = public.current_user_email()
  limit 1;
$$;

revoke all on function public.current_moderator_display_name() from public, anon;
grant execute on function public.current_moderator_display_name() to authenticated, service_role;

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

drop function if exists public.get_my_moderator_profile();
create or replace function public.get_my_moderator_profile()
returns table (
  is_mod boolean,
  role text,
  email text,
  display_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (m.email is not null) as is_mod,
    m.role,
    public.current_user_email() as email,
    m.display_name
  from (select 1) as dummy
  left join public.moderators m
    on m.email = public.current_user_email();
$$;

revoke all on function public.get_my_moderator_profile() from public, anon;
grant execute on function public.get_my_moderator_profile() to authenticated, service_role;

drop function if exists public.list_moderators();
create or replace function public.list_moderators()
returns table (
  email text,
  role text,
  display_name text,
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
  select m.email, m.role, m.display_name, m.created_at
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

-- 6. Appeal RPCs (submit, two-way thread replies, review, close, reopen, history)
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

  -- Accept a decision atomically only while the appeal is still open and pending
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

drop function if exists public.get_my_point_appeals();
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

-- 7. Report thread RPCs, locked-down internal message helper, and updated moderation actions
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
  v_caller_uid uuid := (select auth.uid());
  v_caller_role text := public.current_moderator_role();
  v_sender_label text;
  v_id bigint;
begin
  if v_caller_role is null or v_caller_uid is null then
    raise exception 'Only moderators can record moderator replies.';
  end if;

  if p_reply is null or btrim(p_reply) = '' or p_report_ids is null then
    return;
  end if;

  v_sender_label := coalesce(
    public.current_moderator_display_name(),
    initcap(v_caller_role),
    'Moderator'
  );

  foreach v_id in array p_report_ids loop
    insert into public.report_messages (
      report_type, report_id, sender_user_id, sender_role, sender_label, body
    )
    values (
      p_report_type, v_id, v_caller_uid, v_caller_role, v_sender_label, p_reply
    );
  end loop;
end;
$$;

revoke all on function public.record_moderator_reply_messages(text, bigint[], uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.record_moderator_reply_messages(text, bigint[], uuid, text, text, text) to service_role;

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
  v_mod_label text := coalesce(public.current_moderator_display_name(), initcap(v_mod_role), 'Moderator');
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
    values (p_report_type, p_report_id, v_uid, v_mod_role, v_mod_label, v_body);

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

revoke all on function public.reply_to_report(text, bigint, text) from public, anon;
grant execute on function public.reply_to_report(text, bigint, text) to authenticated, service_role;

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

revoke all on function public.close_report(text, bigint) from public, anon;
grant execute on function public.close_report(text, bigint) to authenticated, service_role;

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
grant execute on function public.reopen_report(text, bigint) to authenticated, service_role;

create or replace function public.get_report_followups_for_moderation()
returns table (
  report_type text,
  report_id bigint,
  target_id bigint,
  target_label text,
  reporter_name text,
  status text,
  reason text,
  closed_at timestamptz,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_moderator() then
    raise exception 'Only moderators can view report follow-ups.';
  end if;

  return query
  select
    'place'::text,
    pr.id,
    pr.place_id,
    coalesce(p.name, 'Place #' || pr.place_id::text),
    coalesce(prof.display_name, 'Slug ' || substring(replace(pr.user_id::text, '-', ''), 1, 4)),
    pr.status,
    pr.reason,
    pr.closed_at,
    pr.created_at
  from public.place_reports pr
  left join public.places p on p.id = pr.place_id
  left join public.user_profiles prof on prof.user_id = pr.user_id
  where pr.closed_at is null and pr.needs_moderator_attention = true
  union all
  select
    'comment'::text,
    cr.id,
    cr.comment_id,
    coalesce(left(pc.content, 80), 'Comment #' || cr.comment_id::text),
    coalesce(prof.display_name, 'Slug ' || substring(replace(cr.user_id::text, '-', ''), 1, 4)),
    cr.status,
    cr.reason,
    cr.closed_at,
    cr.created_at
  from public.comment_reports cr
  left join public.place_comments pc on pc.id = cr.comment_id
  left join public.user_profiles prof on prof.user_id = cr.user_id
  where cr.closed_at is null and cr.needs_moderator_attention = true
  union all
  select
    'photo'::text,
    phr.id,
    phr.photo_id,
    coalesce('Photo on ' || p.name, 'Photo #' || phr.photo_id::text),
    coalesce(prof.display_name, 'Slug ' || substring(replace(phr.user_id::text, '-', ''), 1, 4)),
    phr.status,
    phr.reason,
    phr.closed_at,
    phr.created_at
  from public.photo_reports phr
  left join public.place_photos pp on pp.id = phr.photo_id
  left join public.places p on p.id = pp.place_id
  left join public.user_profiles prof on prof.user_id = phr.user_id
  where phr.closed_at is null and phr.needs_moderator_attention = true
  order by created_at desc;
end;
$$;

revoke all on function public.get_report_followups_for_moderation() from public, anon;
grant execute on function public.get_report_followups_for_moderation() to authenticated, service_role;

-- Replace 1-argument moderation action RPCs with reply-aware versions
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
  v_orig_created_at timestamptz;
  v_report_ids bigint[];
  v_action_id bigint;
begin
  if v_actor_role is null then
    raise exception 'Only moderators can remove reported places.';
  end if;
  if v_reply is not null and char_length(v_reply) > 500 then
    raise exception 'Reply must be 500 characters or fewer.';
  end if;

  select name, created_by into v_name, v_created_by
  from public.places where id = p_place_id and deleted_at is null
  for update;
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
  end if;

  update public.places set deleted_at = now(), deleted_reason = 'moderated' where id = p_place_id;

  select coalesce(array_agg(id), '{}') into v_report_ids
  from public.place_reports where place_id = p_place_id and status = 'pending' and closed_at is null;

  update public.place_reports
  set status = 'approved', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email,
      reviewed_at = now(), moderation_reply = coalesce(v_reply, moderation_reply),
      needs_moderator_attention = false
  where id = any(v_report_ids);

  perform public.record_moderator_reply_messages('place', v_report_ids, v_actor_uid, v_actor_role, v_actor_email, v_reply);

  insert into public.moderation_actions (
    target_type, target_id, target_label, action_type,
    actor_user_id, actor_email, actor_role,
    original_points, original_points_category, original_points_description,
    original_points_created_at,
    penalty_points, target_owner_id, report_ids, moderation_reply
  )
  values (
    'place', p_place_id, v_name, 'remove',
    v_actor_uid, coalesce(v_actor_email, 'unknown'), v_actor_role,
    coalesce(v_orig_points, 0), v_orig_cat, v_orig_desc,
    v_orig_created_at,
    case when v_created_by is not null then -25 else 0 end,
    v_created_by, v_report_ids, v_reply
  )
  returning id into v_action_id;

  if v_created_by is not null then
    insert into public.user_points (
      user_id, points, category, description, reference_type, reference_id
    )
    values (
      v_created_by, -25, 'moderation_penalty',
      'Removed reported place: ' || v_name || ' (-50% penalty)',
      'place_penalty', 'action:' || v_action_id::text
    )
    on conflict (user_id, reference_type, reference_id) do nothing;
  end if;
end;
$$;

revoke all on function public.moderate_remove_place(bigint, text) from public, anon;
grant execute on function public.moderate_remove_place(bigint, text) to authenticated, service_role;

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
  select coalesce(array_agg(id), '{}') into v_report_ids
  from public.place_reports where place_id = p_place_id and status = 'pending' and closed_at is null;
  if coalesce(array_length(v_report_ids, 1), 0) = 0 then return; end if;

  update public.place_reports
  set status = 'dismissed', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email,
      reviewed_at = now(), moderation_reply = coalesce(v_reply, moderation_reply),
      needs_moderator_attention = false
  where id = any(v_report_ids);

  perform public.record_moderator_reply_messages('place', v_report_ids, v_actor_uid, v_actor_role, v_actor_email, v_reply);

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
grant execute on function public.moderate_dismiss_place_reports(bigint, text) to authenticated, service_role;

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
  v_orig_created_at timestamptz;
  v_report_ids bigint[];
  v_action_id bigint;
begin
  if v_actor_role is null then
    raise exception 'Only moderators can remove reported comments.';
  end if;
  if v_reply is not null and char_length(v_reply) > 500 then
    raise exception 'Reply must be 500 characters or fewer.';
  end if;

  select user_id, content into v_user_id, v_content
  from public.place_comments where id = p_comment_id and deleted_at is null
  for update;
  if not found then
    raise exception 'Comment not found or already deleted.';
  end if;

  select points, category, description, created_at
  into v_orig_points, v_orig_cat, v_orig_desc, v_orig_created_at
  from public.user_points
  where user_id = v_user_id and reference_type = 'comment' and reference_id = p_comment_id::text
  limit 1;

  update public.place_comments set deleted_at = now(), deleted_reason = 'moderated' where id = p_comment_id;
  delete from public.user_points where user_id = v_user_id and reference_type = 'comment' and reference_id = p_comment_id::text;

  select coalesce(array_agg(id), '{}') into v_report_ids
  from public.comment_reports where comment_id = p_comment_id and status = 'pending' and closed_at is null;

  update public.comment_reports
  set status = 'approved', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email,
      reviewed_at = now(), moderation_reply = coalesce(v_reply, moderation_reply),
      needs_moderator_attention = false
  where id = any(v_report_ids);

  perform public.record_moderator_reply_messages('comment', v_report_ids, v_actor_uid, v_actor_role, v_actor_email, v_reply);

  insert into public.moderation_actions (
    target_type, target_id, target_label, action_type,
    actor_user_id, actor_email, actor_role,
    original_points, original_points_category, original_points_description,
    original_points_created_at,
    penalty_points, target_owner_id, report_ids, moderation_reply
  )
  values (
    'comment', p_comment_id, left(v_content, 80), 'remove',
    v_actor_uid, coalesce(v_actor_email, 'unknown'), v_actor_role,
    coalesce(v_orig_points, 0), v_orig_cat, v_orig_desc,
    v_orig_created_at,
    -5, v_user_id, v_report_ids, v_reply
  )
  returning id into v_action_id;

  insert into public.user_points (
    user_id, points, category, description, reference_type, reference_id
  )
  values (
    v_user_id, -5, 'moderation_penalty', 'Removed reported comment (-50% penalty)',
    'comment_penalty', 'action:' || v_action_id::text
  )
  on conflict (user_id, reference_type, reference_id) do nothing;
end;
$$;

revoke all on function public.moderate_remove_comment(bigint, text) from public, anon;
grant execute on function public.moderate_remove_comment(bigint, text) to authenticated, service_role;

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
  select coalesce(array_agg(id), '{}') into v_report_ids
  from public.comment_reports where comment_id = p_comment_id and status = 'pending' and closed_at is null;
  if coalesce(array_length(v_report_ids, 1), 0) = 0 then return; end if;

  update public.comment_reports
  set status = 'dismissed', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email,
      reviewed_at = now(), moderation_reply = coalesce(v_reply, moderation_reply),
      needs_moderator_attention = false
  where id = any(v_report_ids);

  perform public.record_moderator_reply_messages('comment', v_report_ids, v_actor_uid, v_actor_role, v_actor_email, v_reply);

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
grant execute on function public.moderate_dismiss_comment_reports(bigint, text) to authenticated, service_role;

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
  v_orig_created_at timestamptz;
  v_report_ids bigint[];
  v_action_id bigint;
begin
  if v_actor_role is null then
    raise exception 'Only moderators can remove reported photos.';
  end if;
  if v_reply is not null and char_length(v_reply) > 500 then
    raise exception 'Reply must be 500 characters or fewer.';
  end if;

  select pp.user_id, p.name into v_user_id, v_place_name
  from public.place_photos pp
  join public.places p on p.id = pp.place_id
  where pp.id = p_photo_id and pp.deleted_at is null
  for update of pp;
  if not found then
    raise exception 'Photo not found or already deleted.';
  end if;

  select points, category, description, created_at
  into v_orig_points, v_orig_cat, v_orig_desc, v_orig_created_at
  from public.user_points
  where user_id = v_user_id and reference_type = 'photo' and reference_id = p_photo_id::text
  limit 1;

  update public.place_photos set deleted_at = now(), deleted_reason = 'moderated' where id = p_photo_id;
  delete from public.user_points where user_id = v_user_id and reference_type = 'photo' and reference_id = p_photo_id::text;

  select coalesce(array_agg(id), '{}') into v_report_ids
  from public.photo_reports where photo_id = p_photo_id and status = 'pending' and closed_at is null;

  update public.photo_reports
  set status = 'approved', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email,
      reviewed_at = now(), moderation_reply = coalesce(v_reply, moderation_reply),
      needs_moderator_attention = false
  where id = any(v_report_ids);

  perform public.record_moderator_reply_messages('photo', v_report_ids, v_actor_uid, v_actor_role, v_actor_email, v_reply);

  insert into public.moderation_actions (
    target_type, target_id, target_label, action_type,
    actor_user_id, actor_email, actor_role,
    original_points, original_points_category, original_points_description,
    original_points_created_at,
    penalty_points, target_owner_id, report_ids, moderation_reply
  )
  values (
    'photo', p_photo_id, 'Photo on ' || v_place_name, 'remove',
    v_actor_uid, coalesce(v_actor_email, 'unknown'), v_actor_role,
    coalesce(v_orig_points, 0), v_orig_cat, v_orig_desc,
    v_orig_created_at,
    -10, v_user_id, v_report_ids, v_reply
  )
  returning id into v_action_id;

  insert into public.user_points (
    user_id, points, category, description, reference_type, reference_id
  )
  values (
    v_user_id, -10, 'moderation_penalty',
    'Removed reported photo on ' || v_place_name || ' (-50% penalty)',
    'photo_penalty', 'action:' || v_action_id::text
  )
  on conflict (user_id, reference_type, reference_id) do nothing;
end;
$$;

revoke all on function public.moderate_remove_photo(bigint, text) from public, anon;
grant execute on function public.moderate_remove_photo(bigint, text) to authenticated, service_role;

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

  select p.name into v_place_name
  from public.place_photos pp join public.places p on p.id = pp.place_id
  where pp.id = p_photo_id;

  select coalesce(array_agg(id), '{}') into v_report_ids
  from public.photo_reports where photo_id = p_photo_id and status = 'pending' and closed_at is null;
  if coalesce(array_length(v_report_ids, 1), 0) = 0 then return; end if;

  update public.photo_reports
  set status = 'dismissed', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email,
      reviewed_at = now(), moderation_reply = coalesce(v_reply, moderation_reply),
      needs_moderator_attention = false
  where id = any(v_report_ids);

  perform public.record_moderator_reply_messages('photo', v_report_ids, v_actor_uid, v_actor_role, v_actor_email, v_reply);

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
grant execute on function public.moderate_dismiss_photo_reports(bigint, text) to authenticated, service_role;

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

    -- Preserve any appeal and conversation thread tied to this penalty and mark it resolved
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
  report_threads jsonb,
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
      when l.target_type = 'place' then coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'report_id', pr.id,
            'reporter_name', coalesce(prof.display_name, 'Slug ' || substring(replace(pr.user_id::text, '-', ''), 1, 4)),
            'reason', pr.reason,
            'closed_at', pr.closed_at
          )
          order by pr.created_at asc, pr.id asc
        )
        from public.place_reports pr
        left join public.user_profiles prof on prof.user_id = pr.user_id
        where pr.id = any(l.report_ids)
      ), '[]'::jsonb)
      when l.target_type = 'comment' then coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'report_id', cr.id,
            'reporter_name', coalesce(prof.display_name, 'Slug ' || substring(replace(cr.user_id::text, '-', ''), 1, 4)),
            'reason', cr.reason,
            'closed_at', cr.closed_at
          )
          order by cr.created_at asc, cr.id asc
        )
        from public.comment_reports cr
        left join public.user_profiles prof on prof.user_id = cr.user_id
        where cr.id = any(l.report_ids)
      ), '[]'::jsonb)
      when l.target_type = 'photo' then coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'report_id', phr.id,
            'reporter_name', coalesce(prof.display_name, 'Slug ' || substring(replace(phr.user_id::text, '-', ''), 1, 4)),
            'reason', phr.reason,
            'closed_at', phr.closed_at
          )
          order by phr.created_at asc, phr.id asc
        )
        from public.photo_reports phr
        left join public.user_profiles prof on prof.user_id = phr.user_id
        where phr.id = any(l.report_ids)
      ), '[]'::jsonb)
      else '[]'::jsonb
    end as report_threads,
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
grant execute on function public.get_moderation_history(text, integer) to authenticated, service_role;

-- 8. Exclude closed reports from map flag counts and moderation pending queues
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
      and pr.closed_at is null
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
      and pr.closed_at is null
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
      and cr.closed_at is null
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
      and phr.closed_at is null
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
