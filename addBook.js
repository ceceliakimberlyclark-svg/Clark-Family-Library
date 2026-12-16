import { isSupabaseConfigured, supabase } from "./supabase-client.js";

const configMessage = document.querySelector("#supabase-config-message");
const pageStatus = document.querySelector("#page-status");
const signInPanel = document.querySelector("#sign-in-panel");
const signInHeading = document.querySelector("#sign-in-heading");
const signInForm = document.querySelector("#sign-in-form");
const authStatus = document.querySelector("#auth-status");
const sessionToolbar = document.querySelector("#session-toolbar");
const signedInUser = document.querySelector("#signed-in-user");
const signOutButton = document.querySelector("#sign-out-button");
const accessDeniedPanel = document.querySelector("#access-denied-panel");
const accessDeniedStatus = document.querySelector("#access-denied-status");
const bookEntryPanel = document.querySelector("#book-entry-panel");
const bookForm = document.querySelector("#book-form");
const bookFormHeading = document.querySelector("#book-form-heading");
const bookFormStatus = document.querySelector("#book-form-status");
const bookSubmitButton = document.querySelector("#book-submit-button");
const coverLabel = document.querySelector("#cover-label");
const currentCoverContainer = document.querySelector("#current-cover-container");
const currentCover = document.querySelector("#current-cover");
const cancelEditLink = document.querySelector("#cancel-edit-link");
const searchParams = new URLSearchParams(window.location.search);
const editBookId = searchParams.get("edit");
const validReturnPages = [
    "index.html",
    "momBooks.html",
    "dadBooks.html",
    "ceceliaBooks.html",
    "lanceBooks.html",
    "mitchellBooks.html",
    "brookieBooks.html"
];
const requestedReturnPage = searchParams.get("return");
const returnPage = validReturnPages.includes(requestedReturnPage) ? requestedReturnPage : "index.html";

let editingBook = null;
let authCheckVersion = 0;

if (editBookId) {
    signInHeading.textContent = "Sign in to edit a book";
}

function setMessage(element, message, isError) {
    element.textContent = message;
    element.classList.toggle("library-error", isError);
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

async function loadBookForEditing(checkVersion) {
    if (!editBookId) {
        return;
    }
    bookSubmitButton.disabled = true;
    bookFormHeading.textContent = "Edit book";
    coverLabel.textContent = "Replace cover image (optional)";
    setMessage(pageStatus, "Loading book details...", false);
    pageStatus.hidden = false;

    try {
        const { data, error } = await supabase
            .from("books")
            .select("id, title, author, book_owner, cover_path")
            .eq("id", editBookId)
            .maybeSingle();
        if (error) {
            throw error;
        }
        if (checkVersion !== authCheckVersion) {
            return;
        }
        if (!data) {
            throw new Error("This book could not be found.");
        }

        editingBook = data;
        bookSubmitButton.textContent = "Save changes";
        bookForm.elements.title.value = data.title;
        bookForm.elements.author.value = data.author;
        bookForm.elements.owner.value = data.book_owner;
        cancelEditLink.href = returnPage;
        cancelEditLink.hidden = false;

        const coverUrl = getCoverUrl(data.cover_path);
        if (coverUrl) {
            currentCover.src = coverUrl;
            currentCover.alt = `Current cover of ${data.title}`;
            currentCoverContainer.hidden = false;
        }
        setMessage(bookFormStatus, "", false);
        bookSubmitButton.disabled = false;
        pageStatus.hidden = true;
        bookEntryPanel.hidden = false;
    } catch (error) {
        if (checkVersion !== authCheckVersion) {
            return;
        }
        console.error("Could not load book for editing:", error);
        setMessage(pageStatus, `Could not load book details: ${error.message}`, true);
        pageStatus.hidden = false;
        bookSubmitButton.disabled = false;
    }
}

async function updateAuthPanels(session) {
    const checkVersion = ++authCheckVersion;
    const isSignedIn = Boolean(session);
    signInPanel.hidden = isSignedIn;
    sessionToolbar.hidden = !isSignedIn;
    bookEntryPanel.hidden = true;
    accessDeniedPanel.hidden = true;
    pageStatus.hidden = !isSignedIn;

    if (!session) {
        return;
    }

    signedInUser.textContent = `Signed in as ${session.user.email}`;
    setMessage(pageStatus, "Checking catalog access...", false);
    setMessage(accessDeniedStatus, "Checking catalog access...", false);

    try {
        const { data, error } = await supabase
            .from("catalog_admins")
            .select("user_id")
            .eq("user_id", session.user.id)
            .maybeSingle();
        if (error) {
            throw error;
        }
        if (checkVersion !== authCheckVersion) {
            return;
        }

        if (!data) {
            setMessage(accessDeniedStatus, "This account is not authorized to manage the catalog.", true);
            accessDeniedPanel.hidden = false;
            pageStatus.hidden = true;
            return;
        }

        accessDeniedPanel.hidden = true;
        if (editBookId) {
            await loadBookForEditing(checkVersion);
        } else {
            pageStatus.hidden = true;
            bookEntryPanel.hidden = false;
        }
    } catch (error) {
        if (checkVersion !== authCheckVersion) {
            return;
        }
        console.error("Could not check catalog access:", error);
        setMessage(accessDeniedStatus, `Could not check catalog access: ${error.message}`, true);
        accessDeniedPanel.hidden = false;
        pageStatus.hidden = true;
    }
}

async function removeUploadedCover(coverPath) {
    const { error } = await supabase.storage.from("book-covers").remove([coverPath]);
    return error;
}

async function saveBook(event) {
    event.preventDefault();
    const formData = new FormData(bookForm);
    const coverFile = formData.get("cover");
    let uploadedCoverPath = null;

    if (coverFile && coverFile.size > 0 && !coverFile.type.startsWith("image/")) {
        setMessage(bookFormStatus, "Choose an image file for the cover.", true);
        return;
    }

    const title = formData.get("title").trim();
    const author = formData.get("author").trim();
    if (!title || !author) {
        setMessage(bookFormStatus, "Enter both a title and an author.", true);
        return;
    }

    bookSubmitButton.disabled = true;
    setMessage(bookFormStatus, "Saving book...", false);

    try {
        const { data: userData, error: userError } = await supabase.auth.getUser();
        if (userError) {
            throw userError;
        }
        if (!userData.user) {
            throw new Error("Sign in before saving a book.");
        }
        if (editBookId && !editingBook) {
            throw new Error("The book details have not loaded yet.");
        }

        let coverPath = editingBook ? editingBook.cover_path : null;
        if (coverFile && coverFile.size > 0) {
            const safeFilename = coverFile.name.replace(/[^a-zA-Z0-9._-]/g, "-") || "cover";
            const uniqueId = crypto.randomUUID
                ? crypto.randomUUID()
                : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
            uploadedCoverPath = `${userData.user.id}/${uniqueId}-${safeFilename}`;

            const { error: uploadError } = await supabase.storage
                .from("book-covers")
                .upload(uploadedCoverPath, coverFile, {
                    cacheControl: "3600",
                    contentType: coverFile.type,
                    upsert: false
                });
            if (uploadError) {
                throw uploadError;
            }
            coverPath = uploadedCoverPath;
        }

        const bookDetails = {
            title,
            author,
            book_owner: formData.get("owner"),
            cover_path: coverPath
        };

        if (editingBook) {
            const { data, error } = await supabase
                .from("books")
                .update(bookDetails)
                .eq("id", editingBook.id)
                .select("id")
                .maybeSingle();
            if (error || !data) {
                if (uploadedCoverPath) {
                    const cleanupError = await removeUploadedCover(uploadedCoverPath);
                    if (cleanupError) {
                        throw new Error(`${error ? error.message : "The book was not updated."} The replacement cover could not be removed: ${cleanupError.message}`);
                    }
                }
                if (error) {
                    throw error;
                }
                throw new Error("The book was not updated. Check your catalog permissions.");
            }

            const oldCoverPath = editingBook.cover_path;
            editingBook = { ...editingBook, ...bookDetails };
            const newCoverUrl = getCoverUrl(coverPath);
            if (newCoverUrl) {
                currentCover.src = newCoverUrl;
                currentCover.alt = `Current cover of ${title}`;
                currentCoverContainer.hidden = false;
            } else {
                currentCoverContainer.hidden = true;
            }

            if (uploadedCoverPath && isStorageCover(oldCoverPath) && oldCoverPath !== uploadedCoverPath) {
                const cleanupError = await removeUploadedCover(oldCoverPath);
                if (cleanupError) {
                    console.error("Book updated, but the previous cover could not be deleted:", cleanupError);
                    setMessage(bookFormStatus, `Book updated, but the previous cover could not be deleted: ${cleanupError.message}`, true);
                    return;
                }
            }

            setMessage(bookFormStatus, "Book updated in the shared catalog.", false);
        } else {
            const { error } = await supabase.from("books").insert(bookDetails);
            if (error) {
                if (uploadedCoverPath) {
                    const cleanupError = await removeUploadedCover(uploadedCoverPath);
                    if (cleanupError) {
                        throw new Error(`${error.message} The uploaded cover could not be removed: ${cleanupError.message}`);
                    }
                }
                throw error;
            }

            bookForm.reset();
            setMessage(bookFormStatus, "Book added to the shared catalog.", false);
        }
    } catch (error) {
        console.error("Could not save the book:", error);
        setMessage(bookFormStatus, `Could not save the book: ${error.message}`, true);
    } finally {
        bookSubmitButton.disabled = false;
    }
}

if (!isSupabaseConfigured) {
    configMessage.hidden = false;
    configMessage.textContent = "Set the Supabase project URL and publishable key in supabase-config.js to enable this page.";
    signInForm.querySelector('button[type="submit"]').disabled = true;
} else {
    supabase.auth.onAuthStateChange((_event, session) => {
        setTimeout(() => updateAuthPanels(session), 0);
    });

    supabase.auth.getSession().then(({ data, error }) => {
        if (error) {
            signInPanel.hidden = false;
            sessionToolbar.hidden = true;
            accessDeniedPanel.hidden = true;
            bookEntryPanel.hidden = true;
            pageStatus.hidden = false;
            setMessage(pageStatus, `Could not check the sign-in status: ${error.message}`, true);
            return;
        }
        updateAuthPanels(data.session);
    }).catch((error) => {
        console.error("Could not check the sign-in status:", error);
        signInPanel.hidden = false;
        sessionToolbar.hidden = true;
        accessDeniedPanel.hidden = true;
        bookEntryPanel.hidden = true;
        pageStatus.hidden = false;
        setMessage(pageStatus, `Could not check the sign-in status: ${error.message}`, true);
    });

    signInForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const submitButton = signInForm.querySelector('button[type="submit"]');
        submitButton.disabled = true;
        setMessage(authStatus, "Signing in...", false);

        try {
            const formData = new FormData(signInForm);
            const { error } = await supabase.auth.signInWithPassword({
                email: formData.get("email"),
                password: formData.get("password")
            });
            if (error) {
                throw error;
            }
            signInForm.reset();
            setMessage(authStatus, "Signed in.", false);
        } catch (error) {
            console.error("Could not sign in:", error);
            setMessage(authStatus, `Could not sign in: ${error.message}`, true);
        } finally {
            submitButton.disabled = false;
        }
    });

    signOutButton.addEventListener("click", async () => {
        signOutButton.disabled = true;
        try {
            const { error } = await supabase.auth.signOut();
            if (error) {
                throw error;
            }
            setMessage(authStatus, "Signed out.", false);
        } catch (error) {
            console.error("Could not sign out:", error);
            const status = bookEntryPanel.hidden ? accessDeniedStatus : bookFormStatus;
            setMessage(status, `Could not sign out: ${error.message}`, true);
        } finally {
            signOutButton.disabled = false;
        }
    });

    bookForm.addEventListener("submit", saveBook);
}
