# Clark Family Library

## Connect Supabase

1. Create a Supabase project.
2. In the Supabase SQL Editor, run `supabase-setup.sql`. It creates the public books table, the cover bucket, and row-level security policies. It also seeds the existing Emma entry and uses `images/emma.png` as its cover.
3. In Supabase Authentication, create an email/password user for yourself. Disable public sign-ups.
4. Copy your user's UUID from Authentication > Users. In the SQL Editor, authorize your account:

   ```sql
   insert into public.catalog_admins (user_id)
   values ('YOUR_AUTH_USER_UUID');
   ```

5. In Project Settings > API, copy the Project URL and the publishable key into `supabase-config.js`. Never put a `service_role` or secret key in this website.
6. Publish the site on GitHub Pages over HTTPS.

The catalog pages are public and read books from Supabase. Only user IDs listed in `catalog_admins` can add books or upload covers through `addBook.html`. New covers go to the `book-covers` Storage bucket. It is public so catalog visitors can view the covers.

## Add a book

Open `addBook.html`, sign in with the account you authorized, and enter the cover, title, author, and owner. Catalogs sort books alphabetically by author last name. Enter authors as `First Last` or `Last, First`; common suffixes such as `Jr.` and `III` are ignored for sorting.

Use one of these exact owner names: `Mom`, `Dad`, `Cecelia`, `Lance`, `Mitchell`, or `Brookie`.

The existing `books.json` is retained as a backup of the original catalog data; the site reads from Supabase after it is configured.
