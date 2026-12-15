import { isSupabaseConfigured, supabase } from "./supabase-client.js";

const configMessage = document.querySelector("#supabase-config-message");
const signInPanel = document.querySelector("#sign-in-panel");
const signInForm = document.querySelector("#sign-in-form");
const authStatus = document.querySelector("#auth-status");
const bookEntryPanel = document.querySelector("#book-entry-panel");
const signedInUser = document.querySelector("#signed-in-user");
const signOutButton = document.querySelector("#sign-out-button");
const bookForm = document.querySelector("#book-form");
const bookFormStatus = document.querySelector("#book-form-status");

function setMessage(element, message, isError) {
    element.textContent = message;
    element.classList.toggle("library-error", isError);
}

function updateAuthPanels(session) {
    const isSignedIn = Boolean(session);
    signInPanel.hidden = isSignedIn;
    bookEntryPanel.hidden = !isSignedIn;
    if (session) {
        signedInUser.textContent = `Signed in as ${session.user.email}`;
    }
}

if (!isSupabaseConfigured) {
    configMessage.hidden = false;
    configMessage.textContent = "Set the Supabase project URL and publishable key in supabase-config.js to enable this page.";
    signInForm.querySelector('button[type="submit"]').disabled = true;
} else {
    supabase.auth.onAuthStateChange((_event, session) => {
        updateAuthPanels(session);
    });

    supabase.auth.getSession().then(({ data, error }) => {
        if (error) {
            setMessage(authStatus, `Could not check the sign-in status: ${error.message}`, true);
            return;
        }
        updateAuthPanels(data.session);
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
            setMessage(authStatus, `Could not sign out: ${error.message}`, true);
        } finally {
            signOutButton.disabled = false;
        }
    });

    bookForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const submitButton = bookForm.querySelector('button[type="submit"]');
        const formData = new FormData(bookForm);
        const coverFile = formData.get("cover");
        let coverPath = null;

        if (coverFile && coverFile.size > 0 && !coverFile.type.startsWith("image/")) {
            setMessage(bookFormStatus, "Choose an image file for the cover.", true);
            return;
        }

        submitButton.disabled = true;
        setMessage(bookFormStatus, "Saving book...", false);

        try {
            const { data: userData, error: userError } = await supabase.auth.getUser();
            if (userError) {
                throw userError;
            }
            if (!userData.user) {
                throw new Error("Sign in before adding a book.");
            }

            if (coverFile && coverFile.size > 0) {
                const safeFilename = coverFile.name.replace(/[^a-zA-Z0-9._-]/g, "-") || "cover";
                const uniqueId = crypto.randomUUID
                    ? crypto.randomUUID()
                    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
                coverPath = `${userData.user.id}/${uniqueId}-${safeFilename}`;

                const { error: uploadError } = await supabase.storage
                    .from("book-covers")
                    .upload(coverPath, coverFile, {
                        cacheControl: "3600",
                        contentType: coverFile.type,
                        upsert: false
                    });
                if (uploadError) {
                    throw uploadError;
                }
            }

            const { error: insertError } = await supabase.from("books").insert({
                title: formData.get("title").trim(),
                author: formData.get("author").trim(),
                book_owner: formData.get("owner"),
                cover_path: coverPath
            });
            if (insertError) {
                if (coverPath) {
                    const { error: cleanupError } = await supabase.storage
                        .from("book-covers")
                        .remove([coverPath]);
                    if (cleanupError) {
                        throw new Error(`${insertError.message} The uploaded cover could not be removed: ${cleanupError.message}`);
                    }
                }
                throw insertError;
            }

            bookForm.reset();
            setMessage(bookFormStatus, "Book added to the shared catalog.", false);
        } catch (error) {
            console.error("Could not add the book:", error);
            setMessage(bookFormStatus, `Could not add the book: ${error.message}`, true);
        } finally {
            submitButton.disabled = false;
        }
    });
}
