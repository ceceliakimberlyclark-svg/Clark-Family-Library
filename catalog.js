import { isSupabaseConfigured, supabase } from "./supabase-client.js";

const owners = ["Mom", "Dad", "Cecelia", "Lance", "Mitchell", "Brookie"];
const ownerPages = {
    Mom: "momBooks.html",
    Dad: "dadBooks.html",
    Cecelia: "ceceliaBooks.html",
    Lance: "lanceBooks.html",
    Mitchell: "mitchellBooks.html",
    Brookie: "brookieBooks.html"
};
let catalogLoadVersion = 0;
let renderedCatalogs = [];
let resizeTimer = null;
const catalogStates = new WeakMap();

function addPersonalPageMenu() {
    const grid = document.querySelector("[data-book-grid][data-book-owner]");
    const homeLink = document.querySelector(".header-home");
    if (!grid || !homeLink) {
        return;
    }
    const header = homeLink.parentElement;
    homeLink.remove();

    const menu = document.createElement("nav");
    menu.className = "personal-page-menu";
    menu.setAttribute("aria-label", "Other personal pages");

    const toggle = document.createElement("button");
    toggle.className = "personal-page-menu-toggle";
    toggle.type = "button";
    toggle.setAttribute("aria-label", "Browse other personal pages");
    toggle.setAttribute("aria-expanded", "false");

    for (let index = 0; index < 3; index += 1) {
        const line = document.createElement("span");
        line.setAttribute("aria-hidden", "true");
        toggle.append(line);
    }

    const links = document.createElement("div");
    links.className = "personal-page-menu-links";
    const homePageLink = document.createElement("a");
    homePageLink.href = "index.html";
    homePageLink.textContent = "Home";
    links.append(homePageLink);

    owners
        .filter((owner) => owner !== grid.dataset.bookOwner)
        .forEach((owner) => {
            const link = document.createElement("a");
            link.href = ownerPages[owner];
            link.textContent = `${owner}'s Books`;
            links.append(link);
        });

    menu.append(toggle, links);
    header.append(menu);
    toggle.addEventListener("click", () => {
        const isOpen = menu.classList.toggle("is-open");
        toggle.setAttribute("aria-expanded", String(isOpen));
    });
    menu.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            menu.classList.remove("is-open");
            toggle.setAttribute("aria-expanded", "false");
            toggle.focus();
        }
    });
    document.addEventListener("click", (event) => {
        if (!menu.contains(event.target)) {
            menu.classList.remove("is-open");
            toggle.setAttribute("aria-expanded", "false");
        }
    });
}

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

function sortBooks(books) {
    return books.sort((first, second) => {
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
}

function createSearchControls(grid) {
    let form = grid.parentElement.querySelector(".book-search");
    if (form) {
        return {
            form,
            input: form.querySelector('input[type="search"]'),
            status: form.querySelector(".book-search-status"),
            searchButton: form.querySelector('button[type="submit"]'),
            clearButton: form.querySelector(".book-search-clear")
        };
    }

    form = document.createElement("form");
    form.className = "book-search";
    form.setAttribute("role", "search");

    const label = document.createElement("label");
    label.htmlFor = `book-search-${grid.dataset.bookOwner || "all"}`;
    label.textContent = "Search titles and authors";

    const input = document.createElement("input");
    input.id = label.htmlFor;
    input.type = "search";
    input.name = "query";
    input.placeholder = "Enter a book title or author";
    input.autocomplete = "off";

    const searchButton = document.createElement("button");
    searchButton.type = "submit";
    searchButton.textContent = "Search";

    const clearButton = document.createElement("button");
    clearButton.className = "book-search-clear";
    clearButton.type = "button";
    clearButton.textContent = "Clear";

    const status = document.createElement("p");
    status.className = "book-search-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");

    form.append(label, input, searchButton, clearButton, status);
    grid.parentElement.querySelector(".book-library-title").after(form);

    form.addEventListener("submit", (event) => {
        event.preventDefault();
        searchCatalog(grid, input.value);
    });
    clearButton.addEventListener("click", () => {
        input.value = "";
        searchCatalog(grid, "");
    });

    return { form, input, status, searchButton, clearButton };
}

async function fetchMatchingBooks(query, owner) {
    const escapedQuery = query.replace(/[\\%_]/g, "\\$&");
    const pattern = `%${escapedQuery}%`;
    let titleRequest = supabase
        .from("books")
        .select("id, title, author, book_owner, cover_path, created_at")
        .ilike("title", pattern);
    let authorRequest = supabase
        .from("books")
        .select("id, title, author, book_owner, cover_path, created_at")
        .ilike("author", pattern);
    if (owner) {
        titleRequest = titleRequest.eq("book_owner", owner);
        authorRequest = authorRequest.eq("book_owner", owner);
    }

    const [titleResult, authorResult] = await Promise.all([titleRequest, authorRequest]);
    if (titleResult.error) {
        throw titleResult.error;
    }
    if (authorResult.error) {
        throw authorResult.error;
    }

    const matches = new Map();
    validateBooks(titleResult.data).forEach((book) => matches.set(book.id, book));
    validateBooks(authorResult.data).forEach((book) => matches.set(book.id, book));
    return sortBooks(Array.from(matches.values()));
}

async function searchCatalog(grid, query) {
    const state = catalogStates.get(grid);
    const controls = grid.parentElement.querySelector(".book-search");
    const status = controls.querySelector(".book-search-status");
    const searchButton = controls.querySelector('button[type="submit"]');
    const normalizedQuery = query.trim();

    if (!state) {
        status.textContent = "The catalog is still loading. Try your search again shortly.";
        return;
    }

    const requestVersion = (state.searchRequestVersion || 0) + 1;
    state.searchRequestVersion = requestVersion;
    searchButton.disabled = true;
    status.classList.remove("library-error");

    if (!normalizedQuery) {
        state.books = state.allBooks;
        state.activeSearch = "";
        state.currentPage = 0;
        renderBookPage(state);
        status.textContent = `Showing all ${state.books.length} books.`;
        searchButton.disabled = false;
        return;
    }

    status.textContent = "Searching the catalog...";
    try {
        const matches = await fetchMatchingBooks(normalizedQuery, grid.dataset.bookOwner);
        if (requestVersion !== state.searchRequestVersion) {
            return;
        }
        state.books = matches;
        state.activeSearch = normalizedQuery;
        state.currentPage = 0;
        renderBookPage(state);
        status.textContent = matches.length
            ? `Found ${matches.length} matching ${matches.length === 1 ? "book" : "books"}.`
            : "No books match that title or author.";
    } catch (error) {
        if (requestVersion !== state.searchRequestVersion) {
            return;
        }
        console.error("Could not search the book catalog:", error);
        status.textContent = `Could not search the catalog: ${error.message}`;
        status.classList.add("library-error");
    } finally {
        if (requestVersion === state.searchRequestVersion) {
            searchButton.disabled = false;
        }
    }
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

function getBooksPerPage(grid) {
    const columnCount = getComputedStyle(grid).gridTemplateColumns
        .split(/\s+/)
        .filter(Boolean)
        .length;
    return Math.max(1, columnCount) * 20;
}

function createPaginationControls(grid) {
    const navigation = document.createElement("nav");
    navigation.className = "book-pagination";
    navigation.setAttribute("aria-label", "Book pages");

    const previousButton = document.createElement("button");
    previousButton.type = "button";
    previousButton.textContent = "Previous";

    const pageStatus = document.createElement("span");
    pageStatus.setAttribute("aria-live", "polite");

    const nextButton = document.createElement("button");
    nextButton.type = "button";
    nextButton.textContent = "Next";

    navigation.append(previousButton, pageStatus, nextButton);
    grid.after(navigation);

    return { navigation, previousButton, pageStatus, nextButton };
}

function renderBookPage(state) {
    const { grid, books, canManage, pagination } = state;
    const booksPerPage = getBooksPerPage(grid);
    state.booksPerPage = booksPerPage;
    const pageCount = Math.ceil(books.length / booksPerPage);
    state.currentPage = Math.min(state.currentPage, Math.max(0, pageCount - 1));

    const startIndex = state.currentPage * booksPerPage;
    const visibleBooks = books.slice(startIndex, startIndex + booksPerPage);
    if (visibleBooks.length === 0) {
        const message = document.createElement("p");
        message.className = "library-message";
        message.textContent = state.activeSearch
            ? "No books match that title or author."
            : grid.dataset.emptyMessage || "No books have been added yet.";
        grid.replaceChildren(message);
    } else {
        const cards = document.createDocumentFragment();
        visibleBooks.forEach((book) => cards.append(createBookCard(book, canManage, state)));
        grid.replaceChildren(cards);
    }

    pagination.navigation.hidden = pageCount <= 1;
    pagination.previousButton.disabled = state.currentPage === 0;
    pagination.nextButton.disabled = state.currentPage >= pageCount - 1;
    pagination.pageStatus.textContent = pageCount > 1
        ? `Page ${state.currentPage + 1} of ${pageCount} (${startIndex + 1}–${Math.min(startIndex + booksPerPage, books.length)} of ${books.length} books)`
        : "";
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

async function removeBook(book, state) {
    if (!window.confirm(`Remove "${book.title}" from the catalog?`)) {
        return;
    }

    setGridStatus(state.grid, `Removing "${book.title}"...`, false);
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

        state.books = state.books.filter((entry) => entry.id !== book.id);
        state.allBooks = state.allBooks.filter((entry) => entry.id !== book.id);
        renderBookPage(state);
        if (isStorageCover(book.cover_path)) {
            const { error: coverError } = await supabase
                .storage
                .from("book-covers")
                .remove([book.cover_path]);
            if (coverError) {
                console.error("The book was removed, but its cover could not be deleted:", coverError);
                setGridStatus(state.grid, `Book removed, but its cover could not be deleted: ${coverError.message}`, true);
                return;
            }
        }

        setGridStatus(state.grid, `"${book.title}" was removed.`, false);
    } catch (error) {
        console.error("Could not remove the book:", error);
        setGridStatus(state.grid, `Could not remove the book: ${error.message}`, true);
    }
}

function createBookCard(book, canManage, state) {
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
        removeButton.addEventListener("click", () => removeBook(book, state));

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
    renderedCatalogs = [];
    grids.forEach((grid) => {
        createSearchControls(grid).status.textContent = "";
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

        renderedCatalogs = [];
        grids.forEach((grid) => {
            const previousNavigation = grid.nextElementSibling;
            if (previousNavigation && previousNavigation.classList.contains("book-pagination")) {
                previousNavigation.remove();
            }
            const owner = grid.dataset.bookOwner;
            const visibleBooks = sortBooks(books.filter((book) => !owner || book.book_owner === owner));

            const pagination = createPaginationControls(grid);
            const state = {
                grid,
                books: visibleBooks,
                allBooks: visibleBooks,
                activeSearch: "",
                canManage,
                currentPage: 0,
                pagination
            };
            catalogStates.set(grid, state);
            pagination.previousButton.addEventListener("click", () => {
                if (state.currentPage > 0) {
                    state.currentPage -= 1;
                    renderBookPage(state);
                    document.querySelector("#top")?.scrollIntoView();
                }
            });
            pagination.nextButton.addEventListener("click", () => {
                if (state.currentPage < Math.ceil(state.books.length / getBooksPerPage(grid)) - 1) {
                    state.currentPage += 1;
                    renderBookPage(state);
                    document.querySelector("#top")?.scrollIntoView();
                }
            });
            renderBookPage(state);
            renderedCatalogs.push(state);

            if (permissionError) {
                setGridStatus(grid, `Editing controls are unavailable: ${permissionError.message}`, true);
            }
        });
    } catch (error) {
        renderedCatalogs = [];
        grids.forEach((grid) => setGridStatus(grid, `Could not load the book catalog: ${error.message}`, true));
        console.error("Could not load the book catalog:", error);
    }
}

window.addEventListener("resize", () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
        renderedCatalogs.forEach((state) => {
            const previousStartIndex = state.currentPage * state.booksPerPage;
            const updatedPageSize = getBooksPerPage(state.grid);
            state.currentPage = Math.floor(previousStartIndex / updatedPageSize);
            renderBookPage(state);
        });
    }, 150);
});

if (isSupabaseConfigured) {
    supabase.auth.onAuthStateChange(() => {
        setTimeout(loadCatalog, 0);
    });
}

addPersonalPageMenu();
loadCatalog();
