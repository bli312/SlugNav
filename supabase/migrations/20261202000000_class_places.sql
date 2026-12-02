begin;

alter table public.places drop constraint places_type_check;
alter table public.places add constraint places_type_check
  check (type in ('classroom', 'building', 'bathroom', 'water_fountain'));

alter policy places_create on public.places
  with check (
    created_by = (select auth.uid())
    and type in ('classroom', 'bathroom', 'water_fountain')
  );

-- Import metadata keeps repeated imports stable and preserves PISA's room aliases.
-- Existing column grants prevent students from supplying this metadata.
alter table public.places
  add column if not exists import_key text unique,
  add column pisa_names text[] not null default '{}';
alter table public.classes
  add column place_id bigint references public.places(id) on delete set null;
create index classes_place_id_idx on public.classes(place_id);

create function public.find_class_place(p_location text)
returns bigint
language sql stable security invoker
set search_path = ''
as $$
  select case when count(*) = 1 then min(id) end
  from public.places
  where type in ('classroom', 'building')
    and lower(btrim(regexp_replace(
      regexp_replace(coalesce(p_location, ''),
        '^[[:space:]]*(LEC|DIS|LAB|SEM|IND|FLD|STU|PRAC)[[:space:]]*:[[:space:]]*', '', 'i'),
      '[[:space:]]+', ' ', 'g'
    ))) = any(pisa_names);
$$;

create function public.link_class_place()
returns trigger
language plpgsql security invoker
set search_path = ''
as $$
begin
  if new.owner_id is null then
    new.place_id := public.find_class_place(new.location);
  end if;
  return new;
end;
$$;

create trigger classes_link_place
  before insert or update of location on public.classes
  for each row execute function public.link_class_place();

create function public.import_class_places(p_places jsonb)
returns jsonb
language plpgsql security invoker
set search_path = ''
as $$
begin
  if jsonb_typeof(p_places) is distinct from 'array' then
    raise exception 'Expected an array of classroom and building places';
  end if;
  if jsonb_array_length(p_places) = 0 or exists (
    select 1 from jsonb_to_recordset(p_places)
      as p(import_key text, type text)
    where nullif(btrim(p.import_key), '') is null
      or p.import_key not like 'pisa:%'
      or p.type is null or p.type not in ('classroom', 'building')
  ) then
    raise exception 'Each imported place needs a key and classroom or building type';
  end if;

  -- A concurrent catalog insert must either be included in the backfill or
  -- run its linking trigger after the new places have committed.
  lock table public.classes in share row exclusive mode;
  -- A room gaining its own coordinates must stop matching its old building.
  update public.places set pisa_names = '{}' where import_key like 'pisa:%';

  insert into public.places
    (import_key, pisa_names, name, type, latitude, longitude, created_by)
  select p.import_key, p.pisa_names, p.name, p.type, p.latitude, p.longitude, null
  from jsonb_to_recordset(p_places) as p(
    import_key text, pisa_names text[], name text, type text,
    latitude double precision, longitude double precision
  )
  on conflict (import_key) do update set
    pisa_names = excluded.pisa_names,
    name = excluded.name,
    type = excluded.type,
    latitude = excluded.latitude,
    longitude = excluded.longitude;

  update public.classes
  set place_id = public.find_class_place(location)
  where owner_id is null;

  return (select jsonb_build_object(
    'imported_places', jsonb_array_length(p_places),
    'linked_classes', count(place_id),
    'unmapped_classes', count(*) - count(place_id)
  ) from public.classes where owner_id is null);
end;
$$;

revoke all on function public.find_class_place(text), public.link_class_place(),
  public.import_class_places(jsonb) from public, anon, authenticated;
grant execute on function public.find_class_place(text), public.link_class_place(),
  public.import_class_places(jsonb) to service_role;

commit;
