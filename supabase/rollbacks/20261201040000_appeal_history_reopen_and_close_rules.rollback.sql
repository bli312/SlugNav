begin;

drop function if exists public.get_appeal_history_for_moderation(text, integer);
drop function if exists public.reopen_point_appeal(bigint);
drop function if exists public.reopen_report(text, bigint);

commit;
