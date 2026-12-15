const STORAGE_KEY = "little-home-list-items";
const TABLE_NAME = "household_items";
const SUPABASE_SDK_URL = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
const starterItems = [
    { id: "starter-1", name: "Dish soap" },
    { id: "starter-2", name: "Laundry detergent" },
    { id: "starter-3", name: "Paper towels" },
    { id: "starter-4", name: "Light bulbs" },
    { id: "starter-5", name: "Batteries" }
];

const form = document.querySelector("#add-form");
const input = document.querySelector("#item-input");
const addButton = document.querySelector("#add-button");
const list = document.querySelector("#items-list");
const count = document.querySelector("#item-count");
const emptyState = document.querySelector("#empty-state");
const notice = document.querySelector("#notice");
const syncState = document.querySelector("#sync-state");
const syncLabel = document.querySelector("#sync-label");

const config = window.HOUSEHOLD_SUPABASE_CONFIG || {};
const supabaseUrl = typeof config.url === "string" ? config.url.trim() : "";
const supabaseKey = typeof config.anonKey === "string" ? config.anonKey.trim() : "";
const hasAnyConfig = Boolean(supabaseUrl || supabaseKey);
const cloudConfigured = Boolean(supabaseUrl && supabaseKey);
let supabaseClient = null;
let syncReady = false;
let refreshing = false;
let refreshAgain = false;
let hasLoadedSharedItems = false;
let refreshFailed = false;
let applyingSnapshot = false;
let queuedChanges = [];
let addingItem = false;
let initializingSync = false;
let retrySyncOnCompletion = false;

function loadItems() {
    try {
        const savedItems = localStorage.getItem(STORAGE_KEY);
        if (savedItems === null) {
            return starterItems.map((item) => ({ ...item }));
        }

        const parsedItems = JSON.parse(savedItems);
        if (Array.isArray(parsedItems) && parsedItems.every((item) =>
            item && typeof item.id === "string" && typeof item.name === "string"
        )) {
            return parsedItems;
        }
    } catch (error) {
        console.error("Could not read the saved household list.", error);
        notice.textContent = "The saved list could not be read. Showing the starter list.";
    }

    return starterItems.map((item) => ({ ...item }));
}

let items = loadItems();

function setSyncStatus(state, label) {
    syncState.dataset.state = state;
    syncLabel.textContent = label;
}

function setNotice(message) {
    notice.textContent = message;
}

function loadSupabaseSdk() {
    if (window.supabase && typeof window.supabase.createClient === "function") {
        return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
        const script = document.createElement("script");
        const timeoutId = window.setTimeout(() => {
            reject(new Error("Timed out while loading the Supabase client."));
        }, 12000);

        script.src = SUPABASE_SDK_URL;
        script.crossOrigin = "anonymous";
        script.onload = () => {
            window.clearTimeout(timeoutId);
            if (window.supabase && typeof window.supabase.createClient === "function") {
                resolve();
            } else {
                reject(new Error("The Supabase client script loaded without its API."));
            }
        };
        script.onerror = () => {
            window.clearTimeout(timeoutId);
            reject(new Error("Could not load the Supabase client script."));
        };
        document.head.append(script);
    });
}

function persistItems() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch (error) {
        console.error("Could not save the household list on this device.", error);
        setNotice("The list could not be saved for offline viewing on this device.");
    }
}

function canEdit() {
    return !hasAnyConfig || syncReady;
}

function updateControls() {
    const disabled = !canEdit();
    input.disabled = disabled;
    addButton.disabled = disabled || addingItem;
    list.querySelectorAll(".remove-button").forEach((button) => {
        button.disabled = disabled;
    });
}

function sortItems() {
    items.sort((first, second) => {
        const firstDate = first.created_at ? Date.parse(first.created_at) : null;
        const secondDate = second.created_at ? Date.parse(second.created_at) : null;
        if (Number.isFinite(firstDate) && Number.isFinite(secondDate)) {
            return firstDate - secondDate || first.id.localeCompare(second.id);
        }
        return 0;
    });
}

function renderItems() {
    list.replaceChildren();

    for (const item of items) {
        const row = document.createElement("li");
        row.className = "item-row";

        const name = document.createElement("span");
        name.className = "item-name";
        name.textContent = item.name;

        const removeButton = document.createElement("button");
        removeButton.className = "remove-button";
        removeButton.type = "button";
        removeButton.textContent = "×";
        removeButton.setAttribute("aria-label", `Remove ${item.name}`);
        removeButton.disabled = !canEdit();
        removeButton.addEventListener("click", () => removeItem(item.id));

        row.append(name, removeButton);
        list.append(row);
    }

    const itemTotal = items.length;
    count.textContent = `${itemTotal} ${itemTotal === 1 ? "item" : "items"}`;
    emptyState.hidden = itemTotal !== 0;
    updateControls();
}

function applyRemoteChange(payload, shouldRender = true) {
    if (payload.eventType === "DELETE") {
        const deletedId = payload.old && payload.old.id;
        if (typeof deletedId !== "string") {
            return;
        }
        items = items.filter((item) => item.id !== deletedId);
    } else {
        const row = payload.new;
        if (!row || typeof row.id !== "string" || typeof row.name !== "string") {
            return;
        }

        const remoteItem = {
            id: row.id,
            name: row.name,
            created_at: row.created_at || null
        };
        const existingIndex = items.findIndex((item) => item.id === remoteItem.id);
        if (existingIndex === -1) {
            items.push(remoteItem);
        } else {
            items[existingIndex] = remoteItem;
        }
    }

    sortItems();
    if (shouldRender) {
        persistItems();
        renderItems();
    }
}

function handleRemoteChange(payload) {
    if (applyingSnapshot) {
        queuedChanges.push(payload);
        return;
    }
    applyRemoteChange(payload);
}

async function refreshSharedItems() {
    if (refreshing) {
        refreshAgain = true;
        return;
    }

    refreshing = true;
    try {
        do {
            refreshAgain = false;
            applyingSnapshot = true;
            const { data, error } = await supabaseClient
                .from(TABLE_NAME)
                .select("id, name, created_at")
                .order("created_at", { ascending: true })
                .order("id", { ascending: true });

            if (error) {
                throw error;
            }

            items = data;
            for (const change of queuedChanges.splice(0)) {
                applyRemoteChange(change, false);
            }
            applyingSnapshot = false;
            syncReady = true;
            persistItems();
            renderItems();
            setSyncStatus("live", "Live");
            if (!hasLoadedSharedItems || refreshFailed) {
                setNotice("");
            }
            hasLoadedSharedItems = true;
            refreshFailed = false;
        } while (refreshAgain);
    } catch (error) {
        console.error("Could not refresh the shared household list.", error);
        applyingSnapshot = false;
        for (const change of queuedChanges.splice(0)) {
            applyRemoteChange(change, false);
        }
        syncReady = false;
        refreshFailed = true;
        persistItems();
        renderItems();
        setSyncStatus(navigator.onLine ? "error" : "offline", navigator.onLine ? "Sync issue" : "Offline");
        setNotice("Couldn't refresh the shared list. Check the connection and Supabase setup, then try again.");
    } finally {
        applyingSnapshot = false;
        refreshing = false;
        updateControls();
    }
}

async function addItem(name) {
    const cleanedName = name.trim();
    if (!cleanedName) {
        return false;
    }

    if (!hasAnyConfig) {
        items.push({ id: crypto.randomUUID(), name: cleanedName });
        persistItems();
        renderItems();
        return true;
    }

    if (!syncReady) {
        setNotice("Wait for the shared list to reconnect before making changes.");
        return false;
    }

    if (addingItem) {
        return false;
    }

    addingItem = true;
    updateControls();
    const item = { id: crypto.randomUUID(), name: cleanedName };
    try {
        const { data, error } = await supabaseClient
            .from(TABLE_NAME)
            .insert(item)
            .select("id, name, created_at")
            .single();
        if (error) {
            throw error;
        }
        applyRemoteChange({ eventType: "INSERT", new: data });
        setNotice("");
        return true;
    } catch (error) {
        console.error("Could not add an item to the shared list.", error);
        setNotice("Couldn't add that item to the shared list. Check the connection and try again.");
        return false;
    } finally {
        addingItem = false;
        updateControls();
    }
}

async function removeItem(id) {
    if (!hasAnyConfig) {
        items = items.filter((item) => item.id !== id);
        persistItems();
        renderItems();
        return;
    }

    if (!syncReady) {
        setNotice("Wait for the shared list to reconnect before making changes.");
        return;
    }

    try {
        const { error } = await supabaseClient
            .from(TABLE_NAME)
            .delete()
            .eq("id", id);
        if (error) {
            throw error;
        }
        items = items.filter((item) => item.id !== id);
        persistItems();
        renderItems();
        setNotice("");
    } catch (error) {
        console.error("Could not remove an item from the shared list.", error);
        setNotice("Couldn't remove that item from the shared list. Check the connection and try again.");
    }
}

form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const added = await addItem(input.value);
    if (added) {
        input.value = "";
    }
    if (canEdit() && !addingItem) {
        input.focus();
    }
});

function initializeCloudSync() {
    if (!cloudConfigured || supabaseClient || initializingSync) {
        return;
    }

    if (!navigator.onLine) {
        setSyncStatus("offline", "Offline");
        return;
    }

    initializingSync = true;
    setSyncStatus("connecting", "Connecting…");
    void (async () => {
        try {
            await loadSupabaseSdk();
            supabaseClient = window.supabase.createClient(supabaseUrl, supabaseKey);
            supabaseClient
                .channel("household-items-live")
                .on("postgres_changes", {
                    event: "*",
                    schema: "public",
                    table: TABLE_NAME
                }, handleRemoteChange)
                .subscribe((status, error) => {
                    if (status === "SUBSCRIBED") {
                        setSyncStatus("connecting", "Syncing…");
                        void refreshSharedItems();
                    } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
                        syncReady = false;
                        updateControls();
                        setSyncStatus(navigator.onLine ? "error" : "offline", navigator.onLine ? "Reconnecting…" : "Offline");
                        if (error) {
                            console.error("Realtime connection issue.", error);
                        }
                    }
                });
        } catch (error) {
            console.error("Could not initialize Supabase.", error);
            setSyncStatus(navigator.onLine ? "error" : "offline", navigator.onLine ? "Sync unavailable" : "Offline");
            setNotice("Couldn't start shared sync. Check the connection, Supabase URL, and public key.");
        } finally {
            initializingSync = false;
            if (retrySyncOnCompletion && !supabaseClient) {
                retrySyncOnCompletion = false;
                initializeCloudSync();
            }
        }
    })();
}

renderItems();

if (!hasAnyConfig) {
    setSyncStatus("local", "Local only");
    setNotice("Shared sync isn't configured yet. Follow README.md to connect a Supabase project.");
} else if (!cloudConfigured) {
    setSyncStatus("error", "Setup needed");
    setNotice("Add both the Supabase project URL and public key in supabase-config.js.");
} else {
    initializeCloudSync();
}

window.addEventListener("offline", () => {
    if (hasAnyConfig) {
        syncReady = false;
        updateControls();
        setSyncStatus("offline", "Offline");
    }
});

window.addEventListener("online", () => {
    if (hasAnyConfig) {
        syncReady = false;
        updateControls();
        setSyncStatus("connecting", "Reconnecting…");
        if (cloudConfigured) {
            if (initializingSync) {
                retrySyncOnCompletion = true;
            } else if (!supabaseClient) {
                initializeCloudSync();
            }
        }
    }
});

if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch((error) => {
        console.error("The offline service worker could not be registered.", error);
    });
}
