-- Re-run this script to apply catalog management policies; existing books are preserved.
create table if not exists public.books (
    id uuid primary key default gen_random_uuid(),
    title text not null,
    author text not null,
    book_owner text not null check (book_owner in ('Mom', 'Dad', 'Cecelia', 'Lance', 'Mitchell', 'Brookie')),
    cover_path text,
    created_at timestamptz not null default now()
);

alter table public.books enable row level security;

create table if not exists public.catalog_admins (
    user_id uuid primary key references auth.users(id) on delete cascade
);

alter table public.catalog_admins enable row level security;
grant select on public.catalog_admins to authenticated;
grant select on public.books to anon, authenticated;
grant insert on public.books to authenticated;
grant update, delete on public.books to authenticated;

drop policy if exists "Users can check their own catalog access" on public.catalog_admins;
create policy "Users can check their own catalog access"
    on public.catalog_admins for select
    to authenticated
    using (user_id = (select auth.uid()));

drop policy if exists "Anyone can read books" on public.books;
create policy "Anyone can read books"
    on public.books for select
    to anon, authenticated
    using (true);

drop policy if exists "Signed-in users can add books" on public.books;
create policy "Signed-in users can add books"
    on public.books for insert
    to authenticated
    with check (
        book_owner in ('Mom', 'Dad', 'Cecelia', 'Lance', 'Mitchell', 'Brookie')
        and exists (
            select 1
            from public.catalog_admins
            where user_id = (select auth.uid())
        )
    );

drop policy if exists "Catalog admins can update books" on public.books;
create policy "Catalog admins can update books"
    on public.books for update
    to authenticated
    using (
        exists (
            select 1
            from public.catalog_admins
            where user_id = (select auth.uid())
        )
    )
    with check (
        book_owner in ('Mom', 'Dad', 'Cecelia', 'Lance', 'Mitchell', 'Brookie')
        and exists (
            select 1
            from public.catalog_admins
            where user_id = (select auth.uid())
        )
    );

drop policy if exists "Catalog admins can delete books" on public.books;
create policy "Catalog admins can delete books"
    on public.books for delete
    to authenticated
    using (
        exists (
            select 1
            from public.catalog_admins
            where user_id = (select auth.uid())
        )
    );

insert into public.books (title, author, book_owner, cover_path)
select 'Emma', 'Jane Austen', 'Cecelia', 'images/emma.png'
where not exists (
    select 1
    from public.books
    where title = 'Emma' and author = 'Jane Austen' and book_owner = 'Cecelia'
);

insert into storage.buckets (id, name, public)
values ('book-covers', 'book-covers', true)
on conflict (id) do update set public = true;

drop policy if exists "Anyone can read book covers" on storage.objects;
create policy "Anyone can read book covers"
    on storage.objects for select
    to anon, authenticated
    using (bucket_id = 'book-covers');

drop policy if exists "Signed-in users can upload book covers" on storage.objects;
create policy "Signed-in users can upload book covers"
    on storage.objects for insert
    to authenticated
    with check (
        bucket_id = 'book-covers'
        and (storage.foldername(name))[1] = (select auth.uid()::text)
        and exists (
            select 1
            from public.catalog_admins
            where user_id = (select auth.uid())
        )
    );

drop policy if exists "Users can remove their own unlinked covers" on storage.objects;
drop policy if exists "Catalog admins can remove book covers" on storage.objects;
create policy "Catalog admins can remove book covers"
    on storage.objects for delete
    to authenticated
    using (
        bucket_id = 'book-covers'
        and exists (
            select 1
            from public.catalog_admins
            where user_id = (select auth.uid())
        )
    );

-- After creating your Supabase Auth user, authorize it with:
-- insert into public.catalog_admins (user_id) values ('YOUR_AUTH_USER_UUID');
