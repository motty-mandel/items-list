create table if not exists public.household_items (
    id text primary key,
    name text not null check (char_length(btrim(name)) between 1 and 60),
    category text not null default 'Other',
    needs_to_buy boolean not null default false,
    buy_quantity integer not null default 0 check (buy_quantity >= 0),
    created_at timestamptz not null default now()
);

create table if not exists public.household_categories (
    name text primary key check (char_length(btrim(name)) between 1 and 60),
    is_deleted boolean not null default false,
    created_at timestamptz not null default now()
);

create unique index if not exists household_categories_lower_name_key
    on public.household_categories (lower(name));

alter table public.household_categories
    add column if not exists is_deleted boolean not null default false;

insert into public.household_categories (name)
values
    ('Kitchen'),
    ('Bathroom'),
    ('Cleaning'),
    ('Laundry'),
    ('Bedroom'),
    ('Living room'),
    ('Outdoor'),
    ('Other')
on conflict do nothing;

alter table public.household_items
    add column if not exists category text not null default 'Other',
    add column if not exists needs_to_buy boolean not null default false,
    add column if not exists buy_quantity integer not null default 0 check (buy_quantity >= 0);

update public.household_items
set buy_quantity = 1, needs_to_buy = false
where needs_to_buy = true and buy_quantity = 0;

alter table public.household_items enable row level security;
alter table public.household_categories enable row level security;

grant select, insert, delete on table public.household_items to anon, authenticated;
grant select, insert, update on table public.household_categories to anon, authenticated;
revoke delete on table public.household_categories from anon, authenticated;
revoke update (needs_to_buy) on table public.household_items from anon, authenticated;
grant update (buy_quantity) on table public.household_items to anon, authenticated;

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

drop policy if exists "Anyone can mark household items to buy" on public.household_items;
drop policy if exists "Anyone can update household item quantities" on public.household_items;
create policy "Anyone can update household item quantities"
    on public.household_items for update
    to anon, authenticated
    using (true)
    with check (true);

drop policy if exists "Anyone can read household categories" on public.household_categories;
create policy "Anyone can read household categories"
    on public.household_categories for select
    to anon, authenticated
    using (true);

drop policy if exists "Anyone can add household categories" on public.household_categories;
create policy "Anyone can add household categories"
    on public.household_categories for insert
    to anon, authenticated
    with check (is_deleted = false);

drop policy if exists "Anyone can delete empty household categories" on public.household_categories;
drop policy if exists "Anyone can archive empty household categories" on public.household_categories;
create policy "Anyone can archive empty household categories"
    on public.household_categories for update
    to anon, authenticated
    using (
        is_deleted = false
        and
        not exists (
            select 1
            from public.household_items
            where public.household_items.category = public.household_categories.name
        )
    )
    with check (
        is_deleted = true
        and
        not exists (
            select 1
            from public.household_items
            where public.household_items.category = public.household_categories.name
        )
    );

drop policy if exists "Anyone can restore deleted household categories" on public.household_categories;
create policy "Anyone can restore deleted household categories"
    on public.household_categories for update
    to anon, authenticated
    using (is_deleted = true)
    with check (
        is_deleted = false
        and
        not exists (
            select 1
            from public.household_items
            where public.household_items.category = public.household_categories.name
        )
    );

insert into public.household_items (id, name, category)
values
    ('starter-1', 'Dish soap', 'Kitchen'),
    ('starter-2', 'Laundry detergent', 'Laundry'),
    ('starter-3', 'Paper towels', 'Kitchen'),
    ('starter-4', 'Light bulbs', 'Other'),
    ('starter-5', 'Batteries', 'Other')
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

    if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = 'household_categories'
    ) then
        execute 'alter publication supabase_realtime add table public.household_categories';
    end if;
end
$$;
