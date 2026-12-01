begin;

drop function if exists public.get_report_followups_for_moderation();
drop function if exists public.close_report(text, bigint);
drop function if exists public.reply_to_report(text, bigint, text);
drop function if exists public.close_point_appeal(bigint);
drop function if exists public.reply_to_point_appeal(bigint, text);
drop function if exists public.record_moderator_reply_messages(text, bigint[], uuid, text, text, text);

drop policy if exists report_messages_read on public.report_messages;
drop table if exists public.report_messages cascade;

drop policy if exists appeal_messages_read on public.appeal_messages;
drop table if exists public.appeal_messages cascade;

alter table public.point_appeals
  drop column if exists needs_moderator_attention,
  drop column if exists closed_by_email,
  drop column if exists closed_at;

drop index if exists public.photo_reports_open_unique;
alter table public.photo_reports
  drop column if exists needs_moderator_attention,
  drop column if exists closed_by_email,
  drop column if exists closed_at;

drop index if exists public.comment_reports_open_unique;
alter table public.comment_reports
  drop column if exists needs_moderator_attention,
  drop column if exists closed_by_email,
  drop column if exists closed_at;

drop index if exists public.place_reports_open_unique;
alter table public.place_reports
  drop column if exists needs_moderator_attention,
  drop column if exists closed_by_email,
  drop column if exists closed_at;

commit;
