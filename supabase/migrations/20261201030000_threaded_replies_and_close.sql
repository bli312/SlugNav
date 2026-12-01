begin;

-- 1. Partial unique indexes on reports so users cannot duplicate an open report,
--    but CAN submit a new report after a moderator closes the previous thread.
alter table public.place_reports
  add column if not exists closed_at timestamptz,
  add column if not exists closed_by_email text,
  add column if not exists needs_moderator_attention boolean not null default false;

alter table public.place_reports
  drop constraint if exists place_reports_place_id_user_id_key;
create unique index if not exists place_reports_open_unique
  on public.place_reports (place_id, user_id)
  where closed_at is null;

alter table public.comment_reports
  add column if not exists closed_at timestamptz,
  add column if not exists closed_by_email text,
  add column if not exists needs_moderator_attention boolean not null default false;

alter table public.comment_reports
  drop constraint if exists comment_reports_comment_id_user_id_key;
create unique index if not exists comment_reports_open_unique
  on public.comment_reports (comment_id, user_id)
  where closed_at is null;

alter table public.photo_reports
  add column if not exists closed_at timestamptz,
  add column if not exists closed_by_email text,
  add column if not exists needs_moderator_attention boolean not null default false;

alter table public.photo_reports
  drop constraint if exists photo_reports_photo_id_user_id_key;
create unique index if not exists photo_reports_open_unique
  on public.photo_reports (photo_id, user_id)
  where closed_at is null;

-- 2. Close & attention tracking on point_appeals (unique per point_entry_id remains: 1 appeal per penalty)
alter table public.point_appeals
  add column if not exists closed_at timestamptz,
  add column if not exists closed_by_email text,
  add column if not exists needs_moderator_attention boolean not null default true;

-- 3. Conversation thread tables for appeals and reports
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
      where pa.id = appeal_id and pa.user_id = (select auth.uid())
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
    or (report_type = 'place' and exists (
      select 1 from public.place_reports pr where pr.id = report_id and pr.user_id = (select auth.uid())
    ))
    or (report_type = 'comment' and exists (
      select 1 from public.comment_reports cr where cr.id = report_id and cr.user_id = (select auth.uid())
    ))
    or (report_type = 'photo' and exists (
      select 1 from public.photo_reports phr where phr.id = report_id and phr.user_id = (select auth.uid())
    ))
  );

-- Backfill existing appeal reasons/replies & report moderation_replies into message tables
insert into public.appeal_messages (appeal_id, sender_user_id, sender_role, sender_label, body, created_at)
select
  pa.id,
  pa.user_id,
  'user',
  coalesce(prof.display_name, 'Slug ' || substring(replace(pa.user_id::text, '-', ''), 1, 4)),
  pa.reason,
  pa.created_at
from public.point_appeals pa
left join public.user_profiles prof on prof.user_id = pa.user_id
where not exists (
  select 1 from public.appeal_messages am where am.appeal_id = pa.id
);

insert into public.appeal_messages (appeal_id, sender_user_id, sender_role, sender_label, body, created_at)
select
  pa.id,
  pa.reviewed_by,
  coalesce((select m.role from public.moderators m where m.email = pa.reviewed_by_email), 'reviewer'),
  coalesce(pa.reviewed_by_email, 'Moderator'),
  pa.reviewer_reply,
  coalesce(pa.reviewed_at, pa.created_at)
from public.point_appeals pa
where pa.reviewer_reply is not null
  and btrim(pa.reviewer_reply) <> ''
  and not exists (
    select 1 from public.appeal_messages am
    where am.appeal_id = pa.id and am.sender_role <> 'user'
  );

insert into public.report_messages (report_type, report_id, sender_user_id, sender_role, sender_label, body, created_at)
select
  'place',
  pr.id,
  pr.reviewed_by,
  coalesce((select m.role from public.moderators m where m.email = pr.reviewed_by_email), 'reviewer'),
  coalesce(pr.reviewed_by_email, 'Moderator'),
  pr.moderation_reply,
  coalesce(pr.reviewed_at, pr.created_at)
from public.place_reports pr
where pr.moderation_reply is not null
  and btrim(pr.moderation_reply) <> ''
  and not exists (
    select 1 from public.report_messages rm
    where rm.report_type = 'place' and rm.report_id = pr.id
  );

insert into public.report_messages (report_type, report_id, sender_user_id, sender_role, sender_label, body, created_at)
select
  'comment',
  cr.id,
  cr.reviewed_by,
  coalesce((select m.role from public.moderators m where m.email = cr.reviewed_by_email), 'reviewer'),
  coalesce(cr.reviewed_by_email, 'Moderator'),
  cr.moderation_reply,
  coalesce(cr.reviewed_at, cr.created_at)
from public.comment_reports cr
where cr.moderation_reply is not null
  and btrim(cr.moderation_reply) <> ''
  and not exists (
    select 1 from public.report_messages rm
    where rm.report_type = 'comment' and rm.report_id = cr.id
  );

insert into public.report_messages (report_type, report_id, sender_user_id, sender_role, sender_label, body, created_at)
select
  'photo',
  phr.id,
  phr.reviewed_by,
  coalesce((select m.role from public.moderators m where m.email = phr.reviewed_by_email), 'reviewer'),
  coalesce(phr.reviewed_by_email, 'Moderator'),
  phr.moderation_reply,
  coalesce(phr.reviewed_at, phr.created_at)
from public.photo_reports phr
where phr.moderation_reply is not null
  and btrim(phr.moderation_reply) <> ''
  and not exists (
    select 1 from public.report_messages rm
    where rm.report_type = 'photo' and rm.report_id = phr.id
  );

-- 4. Updated appeal RPCs (threaded replies + pop-up + close)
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

  insert into public.point_appeals (point_entry_id, user_id, reason, needs_moderator_attention)
  values (p_point_entry_id, v_uid, v_reason, true)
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

revoke all on function public.reply_to_point_appeal(bigint, text) from public, anon;
grant execute on function public.reply_to_point_appeal(bigint, text) to authenticated;
grant execute on function public.reply_to_point_appeal(bigint, text) to service_role;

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
grant execute on function public.close_point_appeal(bigint) to authenticated;
grant execute on function public.close_point_appeal(bigint) to service_role;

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

drop function if exists public.get_my_point_appeals();
create or replace function public.get_my_point_appeals()
returns table (
  id bigint,
  point_entry_id bigint,
  reason text,
  status text,
  reviewer_reply text,
  reviewed_by_email text,
  reviewed_at timestamptz,
  closed_at timestamptz,
  closed_by_email text,
  needs_moderator_attention boolean,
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
    pa.closed_at,
    pa.closed_by_email,
    pa.needs_moderator_attention,
    pa.created_at
  from public.point_appeals pa
  where pa.user_id = (select auth.uid())
  order by pa.created_at desc, pa.id desc;
$$;

revoke all on function public.get_my_point_appeals() from public, anon;
grant execute on function public.get_my_point_appeals() to authenticated;
grant execute on function public.get_my_point_appeals() to service_role;

drop function if exists public.get_appeals_for_moderation();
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
    pa.needs_moderator_attention,
    pa.created_at
  from public.point_appeals pa
  join public.user_points up on up.id = pa.point_entry_id
  left join public.user_profiles prof on prof.user_id = pa.user_id
  where pa.closed_at is null
    and (pa.status = 'pending' or pa.needs_moderator_attention = true)
  order by pa.needs_moderator_attention desc, pa.created_at asc, pa.id asc;
end;
$$;

revoke all on function public.get_appeals_for_moderation() from public, anon;
grant execute on function public.get_appeals_for_moderation() to authenticated;
grant execute on function public.get_appeals_for_moderation() to service_role;

-- 5. Report thread RPCs (two-way replies + pop-up + close)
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

revoke all on function public.reply_to_report(text, bigint, text) from public, anon;
grant execute on function public.reply_to_report(text, bigint, text) to authenticated;
grant execute on function public.reply_to_report(text, bigint, text) to service_role;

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
grant execute on function public.close_report(text, bigint) to authenticated;
grant execute on function public.close_report(text, bigint) to service_role;

-- Helper: get reporter follow-up threads that need moderator reply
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
grant execute on function public.get_report_followups_for_moderation() to authenticated;
grant execute on function public.get_report_followups_for_moderation() to service_role;

-- 6. Ensure moderate_* actions also record initial reply in report_messages and clear needs_moderator_attention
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

  select name, created_by into v_name, v_created_by
  from public.places where id = p_place_id and deleted_at is null;
  if not found then
    raise exception 'Place not found or already removed.';
  end if;

  if v_created_by is not null then
    select points, category, description
    into v_orig_points, v_orig_cat, v_orig_desc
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
  set status = 'approved', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email,
      reviewed_at = now(), moderation_reply = coalesce(v_reply, moderation_reply),
      needs_moderator_attention = false
  where id = any(v_report_ids);

  perform public.record_moderator_reply_messages('place', v_report_ids, v_actor_uid, v_actor_role, v_actor_email, v_reply);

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
  from public.place_reports where place_id = p_place_id and status = 'pending';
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

  select user_id, content into v_user_id, v_content
  from public.place_comments where id = p_comment_id and deleted_at is null;
  if not found then
    raise exception 'Comment not found or already deleted.';
  end if;

  select points, category, description into v_orig_points, v_orig_cat, v_orig_desc
  from public.user_points
  where user_id = v_user_id and reference_type = 'comment' and reference_id = p_comment_id::text
  limit 1;

  update public.place_comments set deleted_at = now(), deleted_reason = 'moderated' where id = p_comment_id;
  delete from public.user_points where user_id = v_user_id and reference_type = 'comment' and reference_id = p_comment_id::text;

  insert into public.user_points (
    user_id, points, category, description, reference_type, reference_id
  )
  values (
    v_user_id, -5, 'moderation_penalty', 'Removed reported comment (-50% penalty)',
    'comment_penalty', p_comment_id::text
  )
  on conflict (user_id, reference_type, reference_id) do nothing;

  select coalesce(array_agg(id), '{}') into v_report_ids
  from public.comment_reports where comment_id = p_comment_id and status = 'pending';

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
  from public.comment_reports where comment_id = p_comment_id and status = 'pending';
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

  select pp.user_id, p.name into v_user_id, v_place_name
  from public.place_photos pp
  join public.places p on p.id = pp.place_id
  where pp.id = p_photo_id and pp.deleted_at is null;
  if not found then
    raise exception 'Photo not found or already deleted.';
  end if;

  select points, category, description into v_orig_points, v_orig_cat, v_orig_desc
  from public.user_points
  where user_id = v_user_id and reference_type = 'photo' and reference_id = p_photo_id::text
  limit 1;

  update public.place_photos set deleted_at = now(), deleted_reason = 'moderated' where id = p_photo_id;
  delete from public.user_points where user_id = v_user_id and reference_type = 'photo' and reference_id = p_photo_id::text;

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
  set status = 'approved', reviewed_by = v_actor_uid, reviewed_by_email = v_actor_email,
      reviewed_at = now(), moderation_reply = coalesce(v_reply, moderation_reply),
      needs_moderator_attention = false
  where id = any(v_report_ids);

  perform public.record_moderator_reply_messages('photo', v_report_ids, v_actor_uid, v_actor_role, v_actor_email, v_reply);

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
  from public.photo_reports where photo_id = p_photo_id and status = 'pending';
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

-- 7. Deduplicated Moderation History: one entry per reported item (latest state) + linked report_ids + closed status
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
