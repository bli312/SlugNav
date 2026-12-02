begin;

drop function if exists public.undo_moderation_action(bigint);
drop function if exists public.get_moderation_history(text, integer);
drop function if exists public.moderate_dismiss_photo_reports(bigint);
drop function if exists public.moderate_remove_photo(bigint);
drop function if exists public.moderate_dismiss_comment_reports(bigint);
drop function if exists public.moderate_remove_comment(bigint);
drop function if exists public.moderate_dismiss_place_reports(bigint);
drop function if exists public.moderate_remove_place(bigint);
drop function if exists public.get_reported_photos_for_moderation();
drop function if exists public.get_reported_comments_for_moderation();
drop function if exists public.get_reported_places_for_moderation();
drop function if exists public.get_place_report_summaries();
drop table if exists public.moderation_actions cascade;

drop policy if exists place_comments_read on public.place_comments;
create policy place_comments_read on public.place_comments
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (
      deleted_at is null
      and not public.has_deleted_root_comment(id)
    )
  );

drop policy if exists place_photo_files_read on storage.objects;
create policy place_photo_files_read on storage.objects
  for select to authenticated using (bucket_id = 'place-photos');

-- Permanently remove soft-deleted photos and places before restoring unfiltered read policies.
delete from public.place_photos where deleted_at is not null;
delete from public.places where deleted_at is not null;

drop policy if exists place_photos_read on public.place_photos;
create policy place_photos_read on public.place_photos
  for select to authenticated using (true);

drop policy if exists places_read on public.places;
create policy places_read on public.places
  for select to authenticated using (true);

grant select, insert on public.place_reports to authenticated;
grant select, insert on public.comment_reports to authenticated;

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

create or replace function public.is_valid_place_vote(
  p_place_id bigint,
  p_option_key text,
  p_choice text
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_place_type text;
begin
  if p_place_id is null or p_option_key is null or p_choice is null then
    return false;
  end if;

  select type into v_place_type
  from public.places
  where id = p_place_id;
  if v_place_type is null then
    return false;
  end if;

  if p_option_key = 'like' and p_choice = 'liked' then
    return true;
  end if;

  if v_place_type = 'classroom' then
    return (p_option_key = 'outlets' and p_choice in ('none', 'few', 'many'))
        or (p_option_key = 'projector' and p_choice in ('yes', 'no'))
        or (p_option_key = 'wheelchair' and p_choice in ('yes', 'no'));
  elsif v_place_type = 'bathroom' then
    return (p_option_key = 'gender' and p_choice in ('all_gender', 'single_gender', 'single_stall'))
        or (p_option_key = 'feminine_products' and p_choice in ('yes', 'no'))
        or (p_option_key = 'cleanliness' and p_choice in ('clean', 'average', 'needs_cleaning'));
  elsif v_place_type = 'water_fountain' then
    return (p_option_key = 'bottle_filler' and p_choice in ('yes', 'no'))
        or (p_option_key = 'temperature' and p_choice in ('cold', 'room_temp'));
  end if;

  return false;
end;
$$;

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
drop function if exists public.is_moderator();
drop function if exists public.current_moderator_role();
drop function if exists public.current_user_email();
drop table if exists public.moderators cascade;

commit;
