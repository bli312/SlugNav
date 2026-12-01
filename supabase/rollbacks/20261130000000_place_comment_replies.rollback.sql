begin;

-- Delete replies first. Without parent_id they would show up as normal.
-- comments with no context. The leaderboard trigger takes back their points.
delete from public.place_comments where parent_id is not null;

drop trigger if exists trg_check_comment_reply on public.place_comments;
drop function if exists public.check_comment_reply();

drop index if exists public.place_comments_parent_id_idx;
alter table public.place_comments drop column if exists parent_id;

commit;
