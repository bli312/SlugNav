begin;

drop function if exists public.review_point_appeal(bigint, text, text);
drop function if exists public.get_appeals_for_moderation();
drop function if exists public.get_my_point_appeals();
drop function if exists public.submit_point_appeal(bigint, text);

drop policy if exists point_appeals_read on public.point_appeals;
drop table if exists public.point_appeals cascade;

drop function if exists public.moderate_dismiss_photo_reports(bigint, text);
drop function if exists public.moderate_remove_photo(bigint, text);
drop function if exists public.moderate_dismiss_comment_reports(bigint, text);
drop function if exists public.moderate_remove_comment(bigint, text);
drop function if exists public.moderate_dismiss_place_reports(bigint, text);
drop function if exists public.moderate_remove_place(bigint, text);

alter table public.moderation_actions drop column if exists moderation_reply;
alter table public.photo_reports drop column if exists moderation_reply;
alter table public.comment_reports drop column if exists moderation_reply;
alter table public.place_reports drop column if exists moderation_reply;

commit;
