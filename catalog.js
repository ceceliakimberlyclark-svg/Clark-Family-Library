import { isSupabaseConfigured, supabase } from "./supabase-client.js";

const owners = ["Mom", "Dad", "Cecelia", "Lance", "Mitchell", "Brookie"];

function showCatalogError(grid, error) {
    console.error("Could not load the book catalog:", error);
    const message = document.createElement("p");
    message.className = "library-message library-error";
    message.textContent = `Could not load the book catalog: ${error.message}`;
    grid.append(message);
}

function validateBooks(books) {
    if (!Array.isArray(books)) {
        throw new Error("The Supabase books table did not return a list.");
    }

    books.forEach((book, index) => {
        if (
            !book ||
            typeof book.title !== "string" ||
            typeof book.author !== "string" ||
            !owners.includes(book.book_owner) ||
            (book.cover_path != null && typeof book.cover_path !== "string")
        ) {
            throw new Error(`Book entry ${index + 1} needs a title, author, valid owner, and optional cover path.`);
        }
    });

    return books;
}

function getAuthorLastName(author) {
    const name = author.trim().replace(/\s+/g, " ");
    const commaIndex = name.indexOf(",");
    if (commaIndex !== -1) {
        return name.slice(0, commaIndex).trim();
    }

    const nameParts = name.split(" ");
    const suffixes = ["jr", "jr.", "sr", "sr.", "ii", "iii", "iv", "v"];
    const lastPart = nameParts[nameParts.length - 1].toLowerCase();
    const lastNameIndex = suffixes.includes(lastPart) ? nameParts.length - 2 : nameParts.length - 1;
    return nameParts[lastNameIndex] || name;
}

function getCoverUrl(coverPath) {
    if (!coverPath) {
        return null;
    }
    if (coverPath.startsWith("images/") || /^https?:\/\//i.test(coverPath)) {
        return coverPath;
    }

    return supabase.storage.from("book-covers").getPublicUrl(coverPath).data.publicUrl;
}

function createBookCard(book) {
    const card = document.createElement("article");
    card.className = "book-item";

    const cover = document.createElement("div");
    cover.className = "book-cover";
    const coverUrl = getCoverUrl(book.cover_path);
    if (coverUrl) {
        const image = document.createElement("img");
        image.src = coverUrl;
        image.alt = `Cover of ${book.title}`;
        image.loading = "lazy";
        cover.append(image);
    } else {
        cover.classList.add("book-cover-empty");
        cover.setAttribute("aria-label", "No cover image");
    }

    const title = document.createElement("h3");
    title.textContent = book.title;

    const author = document.createElement("p");
    author.textContent = book.author;

    card.append(cover, title, author);
    return card;
}

async function loadCatalog() {
    const grids = document.querySelectorAll("[data-book-grid]");
    if (grids.length === 0) {
        return;
    }

    try {
        if (!isSupabaseConfigured) {
            throw new Error("Set the Supabase project URL and publishable key in supabase-config.js.");
        }

        const { data, error } = await supabase
            .from("books")
            .select("id, title, author, book_owner, cover_path, created_at");
        if (error) {
            throw error;
        }

        const books = validateBooks(data);
        grids.forEach((grid) => {
            const owner = grid.dataset.bookOwner;
            const visibleBooks = books
                .filter((book) => !owner || book.book_owner === owner)
                .sort((first, second) => {
                    const lastNameOrder = getAuthorLastName(first.author).localeCompare(
                        getAuthorLastName(second.author),
                        undefined,
                        { sensitivity: "base" }
                    );
                    if (lastNameOrder !== 0) {
                        return lastNameOrder;
                    }

                    const authorOrder = first.author.localeCompare(second.author, undefined, { sensitivity: "base" });
                    return authorOrder || first.title.localeCompare(second.title, undefined, { sensitivity: "base" });
                });

            if (visibleBooks.length === 0) {
                const message = document.createElement("p");
                message.className = "library-message";
                message.textContent = grid.dataset.emptyMessage || "No books have been added yet.";
                grid.append(message);
                return;
            }

            const cards = document.createDocumentFragment();
            visibleBooks.forEach((book) => cards.append(createBookCard(book)));
            grid.append(cards);
        });
    } catch (error) {
        grids.forEach((grid) => showCatalogError(grid, error));
    }
}

loadCatalog();
