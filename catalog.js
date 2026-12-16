import { isSupabaseConfigured, supabase } from "./supabase-client.js";

const owners = ["Mom", "Dad", "Cecelia", "Lance", "Mitchell", "Brookie"];
let catalogLoadVersion = 0;

function setGridStatus(grid, message, isError) {
    let status = grid.parentElement.querySelector(".book-grid-status");
    if (!status) {
        status = document.createElement("p");
        status.className = "library-message book-grid-status";
        grid.before(status);
    }

    status.textContent = message;
    status.classList.toggle("library-error", isError);
}

function validateBooks(books) {
    if (!Array.isArray(books)) {
        throw new Error("The Supabase books table did not return a list.");
    }

    books.forEach((book, index) => {
        if (
            !book ||
            typeof book.id !== "string" ||
            typeof book.title !== "string" ||
            typeof book.author !== "string" ||
            !owners.includes(book.book_owner) ||
            (book.cover_path != null && typeof book.cover_path !== "string")
        ) {
            throw new Error(`Book entry ${index + 1} needs an ID, title, author, valid owner, and optional cover path.`);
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

function isStorageCover(coverPath) {
    return Boolean(coverPath) &&
        !coverPath.startsWith("images/") &&
        !/^https?:\/\//i.test(coverPath);
}

function editBook(book) {
    const returnPage = window.location.pathname.split("/").pop() || "index.html";
    const query = new URLSearchParams({ edit: book.id, return: returnPage });
    window.location.href = `addBook.html?${query}`;
}

async function removeBook(book, card, grid) {
    if (!window.confirm(`Remove "${book.title}" from the catalog?`)) {
        return;
    }

    setGridStatus(grid, `Removing "${book.title}"...`, false);
    try {
        const { data, error } = await supabase
            .from("books")
            .delete()
            .eq("id", book.id)
            .select("id")
            .maybeSingle();
        if (error) {
            throw error;
        }
        if (!data) {
            throw new Error("The book was not found or you do not have permission to remove it.");
        }

        card.remove();
        if (isStorageCover(book.cover_path)) {
            const { error: coverError } = await supabase
                .storage
                .from("book-covers")
                .remove([book.cover_path]);
            if (coverError) {
                console.error("The book was removed, but its cover could not be deleted:", coverError);
                setGridStatus(grid, `Book removed, but its cover could not be deleted: ${coverError.message}`, true);
                return;
            }
        }

        setGridStatus(grid, `"${book.title}" was removed.`, false);
    } catch (error) {
        console.error("Could not remove the book:", error);
        setGridStatus(grid, `Could not remove the book: ${error.message}`, true);
    }
}

function createBookCard(book, canManage, grid) {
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

    if (canManage) {
        const actions = document.createElement("div");
        actions.className = "book-actions";

        const toggle = document.createElement("button");
        toggle.className = "book-actions-toggle";
        toggle.type = "button";
        toggle.textContent = "...";
        toggle.setAttribute("aria-label", `Options for ${book.title}`);
        toggle.setAttribute("aria-haspopup", "true");
        toggle.setAttribute("aria-expanded", "false");

        const menu = document.createElement("div");
        menu.className = "book-actions-menu";

        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.textContent = "Edit book";
        editButton.addEventListener("click", () => editBook(book));

        const removeButton = document.createElement("button");
        removeButton.type = "button";
        removeButton.textContent = "Remove book";
        removeButton.addEventListener("click", () => removeBook(book, card, grid));

        toggle.addEventListener("click", () => {
            const isOpen = actions.classList.toggle("is-open");
            toggle.setAttribute("aria-expanded", String(isOpen));
        });

        menu.append(editButton, removeButton);
        actions.append(toggle, menu);
        card.append(actions);
    }

    return card;
}

async function isCurrentUserCatalogAdmin() {
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) {
        throw sessionError;
    }
    if (!sessionData.session) {
        return false;
    }

    const { data, error } = await supabase
        .from("catalog_admins")
        .select("user_id")
        .eq("user_id", sessionData.session.user.id)
        .maybeSingle();
    if (error) {
        throw error;
    }

    return Boolean(data);
}

async function loadCatalog() {
    const grids = document.querySelectorAll("[data-book-grid]");
    if (grids.length === 0) {
        return;
    }
    const loadVersion = ++catalogLoadVersion;
    grids.forEach((grid) => {
        grid.replaceChildren();
        const status = grid.parentElement.querySelector(".book-grid-status");
        if (status) {
            status.remove();
        }
    });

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
        if (loadVersion !== catalogLoadVersion) {
            return;
        }
        let canManage = false;
        let permissionError = null;
        try {
            canManage = await isCurrentUserCatalogAdmin();
        } catch (error) {
            permissionError = error;
            console.error("Could not check catalog editing permissions:", error);
        }
        if (loadVersion !== catalogLoadVersion) {
            return;
        }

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
            } else {
                const cards = document.createDocumentFragment();
                visibleBooks.forEach((book) => cards.append(createBookCard(book, canManage, grid)));
                grid.append(cards);
            }

            if (permissionError) {
                setGridStatus(grid, `Editing controls are unavailable: ${permissionError.message}`, true);
            }
        });
    } catch (error) {
        grids.forEach((grid) => setGridStatus(grid, `Could not load the book catalog: ${error.message}`, true));
        console.error("Could not load the book catalog:", error);
    }
}

if (isSupabaseConfigured) {
    supabase.auth.onAuthStateChange(() => {
        setTimeout(loadCatalog, 0);
    });
}

loadCatalog();
