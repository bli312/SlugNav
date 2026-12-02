begin;

-- Do not silently delete buildings and their photos, comments, or reports.
do $$
begin
  if exists (select 1 from public.places where type = 'building') then
    raise exception 'Remove or reclassify building places before rolling back class_places';
  end if;
end;
$$;

drop trigger classes_link_place on public.classes;
drop function public.link_class_place();
drop function public.import_class_places(jsonb);
drop function public.find_class_place(text);
alter table public.classes drop column place_id;
alter table public.places drop column pisa_names;
-- Retained places need their import keys so reapplying reuses their IDs.
do $$
begin
  if not exists (select 1 from public.places where import_key is not null) then
    alter table public.places drop column import_key;
  end if;
end;
$$;
alter table public.places drop constraint places_type_check;
alter table public.places add constraint places_type_check
  check (type in ('classroom', 'bathroom', 'water_fountain'));

alter policy places_create on public.places
  with check (created_by = (select auth.uid()));

commit;
