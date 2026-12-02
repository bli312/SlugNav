begin;

-- A reply is a comment  with parent_id set to the comment it answers.
-- Top-level comments keep parent_id as null.
-- Deleting a comment also deletes its replies.
alter table public.place_comments
  add column parent_id bigint references public.place_comments(id) on delete cascade;

create index place_comments_parent_id_idx on public.place_comments (parent_id);

-- Replies must be on the same place as the comment they answer,
-- and you can't reply to a reply (only one level ).
create function public.check_comment_reply()
returns trigger
language plpgsql
as $$
declare
  parent_place_id bigint;
  parent_parent_id bigint;
begin
  if new.parent_id is null then
    return new;
  end if;

  select place_id, parent_id
  into parent_place_id, parent_parent_id
  from public.place_comments
  where id = new.parent_id;

  if not found then
    raise exception 'The comment you are replying to does not exist.';
  end if;

  if parent_place_id <> new.place_id then
    raise exception 'A reply must be on the same place as the comment.';
  end if;

  if parent_parent_id is not null then
    raise exception 'You cannot reply to a reply.';
  end if;

  return new;
end;
$$;

create trigger trg_check_comment_reply
before insert or update on public.place_comments
for each row
execute function public.check_comment_reply();

commit;
