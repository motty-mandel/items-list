create table if not exists public.household_items (
    id text primary key,
    name text not null check (char_length(btrim(name)) between 1 and 60),
    category text not null default 'Other',
    subcategory text,
    created_at timestamptz not null default now()
);

alter table public.household_items
    add column if not exists category text not null default 'Other',
    add column if not exists subcategory text;

alter table public.household_items enable row level security;

grant select, insert, delete on table public.household_items to anon, authenticated;

drop policy if exists "Anyone can read household items" on public.household_items;
create policy "Anyone can read household items"
    on public.household_items for select
    to anon, authenticated
    using (true);

drop policy if exists "Anyone can add household items" on public.household_items;
create policy "Anyone can add household items"
    on public.household_items for insert
    to anon, authenticated
    with check (true);

drop policy if exists "Anyone can remove household items" on public.household_items;
create policy "Anyone can remove household items"
    on public.household_items for delete
    to anon, authenticated
    using (true);

insert into public.household_items (id, name, category, subcategory)
values
    ('starter-1', 'Dish soap', 'Kitchen', 'Countertop'),
    ('starter-2', 'Laundry detergent', 'Laundry', null),
    ('starter-3', 'Paper towels', 'Kitchen', 'Pantry'),
    ('starter-4', 'Light bulbs', 'Other', null),
    ('starter-5', 'Batteries', 'Other', null)
on conflict (id) do nothing;

do $$
begin
    if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = 'household_items'
    ) then
        execute 'alter publication supabase_realtime add table public.household_items';
    end if;
end
$$;
