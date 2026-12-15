const STORAGE_KEY = "little-home-list-items";
const CATEGORY_STORAGE_KEY = "little-home-list-categories";
const INSTALL_GUIDE_STORAGE_KEY = "little-home-list-install-guide-seen";
const TABLE_NAME = "household_items";
const CATEGORY_TABLE_NAME = "household_categories";
const SUPABASE_SDK_URL = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
const defaultCategoryNames = [
    "Kitchen",
    "Bathroom",
    "Cleaning",
    "Laundry",
    "Bedroom",
    "Living room",
    "Outdoor",
    "Other"
];
const categories = defaultCategoryNames.map((name) => ({ name }));
const defaultCategoryNameSet = new Set(defaultCategoryNames.map((name) => name.toLocaleLowerCase()));
const starterItems = [
    { id: "starter-1", name: "Dish soap", category: "Kitchen", buy_quantity: 0 },
    { id: "starter-2", name: "Laundry detergent", category: "Laundry", buy_quantity: 0 },
    { id: "starter-3", name: "Paper towels", category: "Kitchen", buy_quantity: 0 },
    { id: "starter-4", name: "Light bulbs", category: "Other", buy_quantity: 0 },
    { id: "starter-5", name: "Batteries", category: "Other", buy_quantity: 0 }
];

const form = document.querySelector("#add-form");
const input = document.querySelector("#item-input");
const addButton = document.querySelector("#add-button");
const categoryForm = document.querySelector("#category-form");
const categoryInput = document.querySelector("#category-name");
const categorySaveButton = document.querySelector("#save-category-button");
const categoryToggle = document.querySelector("#category-toggle");
const categoryTools = document.querySelector("#category-tools");
const categoryGroups = document.querySelector("#category-groups");
const categoryDetail = document.querySelector("#category-detail");
const categoryBack = document.querySelector("#category-back");
const categoryItems = document.querySelector("#category-items");
const categoryPageTitle = document.querySelector("#category-page-title");
const categoryItemCount = document.querySelector("#category-item-count");
const categoryEmptyState = document.querySelector("#category-empty-state");
const shoppingDetail = document.querySelector("#shopping-detail");
const shoppingBack = document.querySelector("#shopping-back");
const shoppingItems = document.querySelector("#shopping-items");
const shoppingCount = document.querySelector("#shopping-count");
const shoppingItemCount = document.querySelector("#shopping-item-count");
const shoppingEmptyState = document.querySelector("#shopping-empty-state");
const clearShoppingListButton = document.querySelector("#clear-shopping-list");
const homeIntro = document.querySelector("#home-intro");
const listHeading = document.querySelector(".list-heading");
const listCard = document.querySelector("#list-card");
const count = document.querySelector("#item-count");
const emptyState = document.querySelector("#empty-state");
const notice = document.querySelector("#notice");
const syncState = document.querySelector("#sync-state");
const syncLabel = document.querySelector("#sync-label");
const installGuide = document.querySelector("#install-guide");
const installGuideDismiss = document.querySelector("#install-guide-dismiss");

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
let queuedCategoryChanges = [];
let addingItem = false;
let addingCategory = false;
let clearingShoppingList = false;
let updatingQuantityIds = new Set();
let initializingSync = false;
let retrySyncOnCompletion = false;
let currentPage = "categories";
let previousPage = null;

function showInstallGuideOnFirstVisit() {
    const isInstalledApp = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    if (isInstalledApp) {
        return;
    }

    try {
        if (localStorage.getItem(INSTALL_GUIDE_STORAGE_KEY) === "true") {
            return;
        }
    } catch (error) {
        console.error("Could not check whether the install guide was already shown.", error);
    }

    installGuide.showModal();
}

installGuideDismiss.addEventListener("click", () => {
    installGuide.close();
});

installGuide.addEventListener("close", () => {
    try {
        localStorage.setItem(INSTALL_GUIDE_STORAGE_KEY, "true");
    } catch (error) {
        console.error("Could not save that the install guide was dismissed.", error);
    }
});

function findCategory(name) {
    const normalizedName = name.toLocaleLowerCase();
    return categories.find((category) => category.name.toLocaleLowerCase() === normalizedName) || null;
}

function ensureCategory(name) {
    const cleanedName = typeof name === "string" ? name.trim() : "";
    if (!cleanedName) {
        return null;
    }

    const existingCategory = findCategory(cleanedName);
    if (existingCategory) {
        return existingCategory;
    }

    const category = { name: cleanedName };
    categories.push(category);
    return category;
}

function persistCategories() {
    try {
        const customCategories = categories
            .filter((category) => !defaultCategoryNameSet.has(category.name.toLocaleLowerCase()))
            .map((category) => category.name);
        localStorage.setItem(CATEGORY_STORAGE_KEY, JSON.stringify(customCategories));
    } catch (error) {
        console.error("Could not save household categories on this device.", error);
        setNotice("The category list could not be saved on this device.");
    }
}

function loadSavedCategories() {
    try {
        const savedCategories = localStorage.getItem(CATEGORY_STORAGE_KEY);
        if (savedCategories === null) {
            return;
        }

        const parsedCategories = JSON.parse(savedCategories);
        if (Array.isArray(parsedCategories) && parsedCategories.every((name) => typeof name === "string")) {
            parsedCategories.forEach(ensureCategory);
        }
    } catch (error) {
        console.error("Could not read saved household categories.", error);
        setNotice("Saved categories could not be read.");
    }
}

loadSavedCategories();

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
            return parsedItems.map(normalizeItem);
        }
    } catch (error) {
        console.error("Could not read the saved household list.", error);
        notice.textContent = "The saved list could not be read. Showing the starter list.";
    }

    return starterItems.map((item) => ({ ...item }));
}

let items = loadItems();
persistCategories();
currentPage = getCurrentPage();

function normalizeItem(item) {
    const category = ensureCategory(item.category) || findCategory("Other");
    let buyQuantity = item.needs_to_buy === true ? 1 : 0;
    if (Number.isInteger(item.buy_quantity) && item.buy_quantity >= 0 && item.buy_quantity <= 2147483647) {
        buyQuantity = item.buy_quantity;
    }
    const normalizedItem = { ...item };
    delete normalizedItem.subcategory;
    delete normalizedItem.needs_to_buy;
    return {
        ...normalizedItem,
        category: category.name,
        buy_quantity: buyQuantity
    };
}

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
    const categoryDisabled = hasAnyConfig && !syncReady;
    categoryToggle.disabled = categoryDisabled || addingCategory;
    categoryInput.disabled = categoryDisabled || addingCategory;
    categorySaveButton.disabled = categoryDisabled || addingCategory;
    listCard.querySelectorAll(".remove-button, .quantity-button").forEach((button) => {
        const itemId = button.dataset.itemId;
        const item = items.find((entry) => entry.id === itemId);
        const atMinimum = button.dataset.action === "decrease" && item && item.buy_quantity === 0;
        const atMaximum = button.dataset.action === "increase" && item && item.buy_quantity === 2147483647;
        button.disabled = disabled || updatingQuantityIds.has(itemId) || atMinimum || atMaximum;
    });
    clearShoppingListButton.disabled = disabled || clearingShoppingList || !items.some((item) => item.buy_quantity > 0);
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

function createItemRow(item) {
    const row = document.createElement("li");
    row.className = "item-row";

    const name = document.createElement("span");
    name.className = "item-name";
    name.textContent = item.name;

    const removeButton = document.createElement("button");
    removeButton.className = "remove-button";
    removeButton.type = "button";
    removeButton.textContent = "×";
    removeButton.dataset.itemId = item.id;
    removeButton.setAttribute("aria-label", `Remove ${item.name}`);
    removeButton.disabled = !canEdit();
    removeButton.addEventListener("click", () => removeItem(item.id));

    const quantityControl = document.createElement("div");
    quantityControl.className = "quantity-control";

    const minusButton = document.createElement("button");
    minusButton.className = "quantity-button";
    minusButton.type = "button";
    minusButton.textContent = "−";
    minusButton.dataset.itemId = item.id;
    minusButton.dataset.action = "decrease";
    minusButton.setAttribute("aria-label", `Decrease ${item.name} quantity`);
    minusButton.disabled = !canEdit() || item.buy_quantity === 0;
    minusButton.addEventListener("click", () => {
        void setBuyQuantity(item.id, item.buy_quantity - 1);
    });

    const quantity = document.createElement("span");
    quantity.className = "quantity-value";
    quantity.textContent = String(item.buy_quantity);
    quantity.setAttribute("aria-label", `${item.buy_quantity} to buy`);
    quantity.setAttribute("aria-live", "polite");

    const plusButton = document.createElement("button");
    plusButton.className = "quantity-button";
    plusButton.type = "button";
    plusButton.textContent = "+";
    plusButton.dataset.itemId = item.id;
    plusButton.dataset.action = "increase";
    plusButton.setAttribute("aria-label", `Increase ${item.name} quantity`);
    plusButton.disabled = !canEdit() || item.buy_quantity === 2147483647;
    plusButton.addEventListener("click", () => {
        void setBuyQuantity(item.id, item.buy_quantity + 1);
    });

    quantityControl.append(minusButton, quantity, plusButton);
    row.append(name, quantityControl, removeButton);
    return row;
}

function createItemsList(categoryItems) {
    const itemList = document.createElement("ul");
    itemList.className = "items-list";
    for (const item of categoryItems) {
        itemList.append(createItemRow(item));
    }
    return itemList;
}

function getCurrentCategory() {
    const route = "#category/";
    if (!window.location.hash.startsWith(route)) {
        return null;
    }

    try {
        const categoryName = decodeURIComponent(window.location.hash.slice(route.length));
        return categories.find((category) => category.name === categoryName) || null;
    } catch (error) {
        return null;
    }
}

function getCurrentPage() {
    if (window.location.hash === "#shopping-list") {
        return "shopping";
    }
    return getCurrentCategory() ? "category" : "categories";
}

function renderCategoryOverview() {
    categoryGroups.replaceChildren();

    for (const category of categories) {
        const section = document.createElement("section");
        section.className = "category-section";
        const heading = document.createElement("h2");
        heading.className = "category-title";
        const link = document.createElement("a");
        link.className = "category-link";
        link.href = `#category/${encodeURIComponent(category.name)}`;
        link.textContent = category.name;

        const arrow = document.createElement("span");
        arrow.className = "category-arrow";
        arrow.setAttribute("aria-hidden", "true");
        arrow.textContent = "›";
        link.append(arrow);
        heading.append(link);
        section.append(heading);

        categoryGroups.append(section);
    }
}

function replaceCategoriesFromRemote(remoteCategories, remoteItems) {
    const savedCustomNames = categories
        .filter((category) => !defaultCategoryNameSet.has(category.name.toLocaleLowerCase()))
        .map((category) => category.name);
    categories.splice(0, categories.length, ...defaultCategoryNames.map((name) => ({ name })));

    for (const name of savedCustomNames) {
        ensureCategory(name);
    }
    for (const category of remoteCategories) {
        ensureCategory(category.name);
    }
    for (const item of remoteItems) {
        ensureCategory(item.category);
    }

    persistCategories();
}

function applyRemoteCategoryChange(payload, shouldRender = true) {
    if (payload.eventType === "DELETE") {
        return;
    }

    const name = payload.new && payload.new.name;
    if (typeof name !== "string" || !name.trim()) {
        return;
    }

    ensureCategory(name);
    persistCategories();
    if (shouldRender) {
        renderItems();
    }
}

function handleRemoteCategoryChange(payload) {
    if (applyingSnapshot) {
        queuedCategoryChanges.push(payload);
        return;
    }
    applyRemoteCategoryChange(payload);
}

function renderCategoryDetail(category) {
    const matchingItems = items.filter((item) => item.category === category.name);
    categoryPageTitle.textContent = category.name;
    categoryItemCount.textContent = `${matchingItems.length} ${matchingItems.length === 1 ? "item" : "items"}`;
    categoryItems.replaceChildren();
    categoryItems.append(createItemsList(matchingItems));
    categoryEmptyState.hidden = matchingItems.length !== 0;
}

function renderShoppingList() {
    const buyItems = items.filter((item) => item.buy_quantity > 0);
    const buyTotal = buyItems.reduce((total, item) => total + item.buy_quantity, 0);
    shoppingCount.textContent = String(buyTotal);
    shoppingItemCount.textContent = `${buyTotal} ${buyTotal === 1 ? "item" : "items"}`;
    shoppingItems.replaceChildren(createItemsList(buyItems));
    shoppingEmptyState.hidden = buyItems.length !== 0;
    updateControls();
}

function renderCurrentPage() {
    const category = getCurrentCategory();
    const isCategoryPage = Boolean(category);
    const isShoppingPage = window.location.hash === "#shopping-list";
    const isDetailPage = isCategoryPage || isShoppingPage;

    homeIntro.hidden = isDetailPage;
    categoryTools.hidden = isDetailPage;
    form.hidden = !isCategoryPage;
    listHeading.hidden = isDetailPage;
    categoryGroups.hidden = isDetailPage;
    emptyState.hidden = isDetailPage || items.length !== 0;
    categoryDetail.hidden = !isCategoryPage;
    shoppingDetail.hidden = !isShoppingPage;
    listCard.setAttribute("aria-labelledby", isCategoryPage ? "category-page-title" : isShoppingPage ? "shopping-page-title" : "page-title");
    document.title = isCategoryPage ? `${category.name} | Household List` : isShoppingPage ? "Items to buy | Household List" : "Household List";

    if (isCategoryPage) {
        input.placeholder = `Add an item to ${category.name}...`;
        renderCategoryDetail(category);
    } else {
        input.placeholder = "Add an item...";
    }

    if (isShoppingPage) {
        renderShoppingList();
    }

    updateControls();
}

function renderItems() {
    renderCategoryOverview();
    const itemTotal = items.length;
    count.textContent = `${itemTotal} ${itemTotal === 1 ? "item" : "items"}`;
    emptyState.textContent = "Your list is empty. Choose a category above and add something you need at home.";
    shoppingCount.textContent = String(items.reduce((total, item) => total + item.buy_quantity, 0));
    renderCurrentPage();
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

        const remoteItem = normalizeItem({
            id: row.id,
            name: row.name,
            category: row.category,
            buy_quantity: row.buy_quantity,
            created_at: row.created_at || null
        });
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
                .select("id, name, category, buy_quantity, created_at")
                .order("created_at", { ascending: true })
                .order("id", { ascending: true });

            if (error) {
                throw error;
            }

            const { data: remoteCategories, error: categoriesError } = await supabaseClient
                .from(CATEGORY_TABLE_NAME)
                .select("name, created_at")
                .order("created_at", { ascending: true })
                .order("name", { ascending: true });
            if (categoriesError) {
                throw categoriesError;
            }

            replaceCategoriesFromRemote(remoteCategories, data);
            items = data.map(normalizeItem);
            for (const change of queuedChanges.splice(0)) {
                applyRemoteChange(change, false);
            }
            for (const change of queuedCategoryChanges.splice(0)) {
                applyRemoteCategoryChange(change, false);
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
        for (const change of queuedCategoryChanges.splice(0)) {
            applyRemoteCategoryChange(change, false);
        }
        syncReady = false;
        refreshFailed = true;
        persistItems();
        renderItems();
        setSyncStatus(navigator.onLine ? "error" : "offline", navigator.onLine ? "Sync issue" : "Offline");
        if (["42703", "42P01", "PGRST204", "PGRST205"].includes(error.code)) {
            setNotice("The shared list needs updated category, quantity, and category-table setup. Run the updated supabase-setup.sql in Supabase, then refresh.");
        } else {
            setNotice("Couldn't refresh the shared list. Check the connection and Supabase setup, then try again.");
        }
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
    const category = getCurrentCategory();
    if (!category) {
        setNotice("Open a category before adding an item.");
        return false;
    }

    if (!hasAnyConfig) {
        items.push({
            id: crypto.randomUUID(),
            name: cleanedName,
            category: category.name,
            buy_quantity: 0
        });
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
    const item = {
        id: crypto.randomUUID(),
        name: cleanedName,
        category: category.name,
        buy_quantity: 0
    };
    try {
        const { data, error } = await supabaseClient
            .from(TABLE_NAME)
            .insert(item)
            .select("id, name, category, buy_quantity, created_at")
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

async function addCategory(name) {
    const cleanedName = name.trim();
    if (!cleanedName) {
        return false;
    }

    if (findCategory(cleanedName)) {
        setNotice("A category with that name already exists.");
        return false;
    }

    if (hasAnyConfig && !syncReady) {
        setNotice("Wait for the shared list to reconnect before adding a category.");
        return false;
    }

    if (!hasAnyConfig) {
        ensureCategory(cleanedName);
        persistCategories();
        renderItems();
        setNotice("");
        return true;
    }

    if (addingCategory) {
        return false;
    }

    addingCategory = true;
    updateControls();
    try {
        const { data, error } = await supabaseClient
            .from(CATEGORY_TABLE_NAME)
            .insert({ name: cleanedName })
            .select("name, created_at")
            .single();
        if (error) {
            throw error;
        }

        applyRemoteCategoryChange({ eventType: "INSERT", new: data });
        setNotice("");
        return true;
    } catch (error) {
        console.error("Could not add a household category.", error);
        setNotice(error.code === "23505"
            ? "A category with that name already exists."
            : "Couldn't add that category. Check the connection and try again.");
        return false;
    } finally {
        addingCategory = false;
        updateControls();
    }
}

async function setBuyQuantity(id, quantity) {
    const item = items.find((entry) => entry.id === id);
    if (!item) {
        console.error("Could not find the household item to update.", id);
        return;
    }

    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 2147483647) {
        setNotice("That item quantity is outside the supported range.");
        return;
    }

    if (hasAnyConfig && !syncReady) {
        setNotice("Wait for the shared list to reconnect before changing item quantities.");
        return;
    }

    if (!hasAnyConfig) {
        item.buy_quantity = quantity;
        persistItems();
        renderItems();
        return;
    }

    if (updatingQuantityIds.has(id)) {
        return;
    }

    updatingQuantityIds.add(id);
    updateControls();
    try {
        const { error } = await supabaseClient
            .from(TABLE_NAME)
            .update({ buy_quantity: quantity })
            .eq("id", id);
        if (error) {
            throw error;
        }

        const updatedItem = items.find((entry) => entry.id === id);
        if (updatedItem) {
            updatedItem.buy_quantity = quantity;
        }
        persistItems();
        renderItems();
        setNotice("");
    } catch (error) {
        console.error("Could not update the item quantity.", error);
        setNotice("Couldn't update that item quantity. Check the connection and try again.");
    } finally {
        updatingQuantityIds.delete(id);
        updateControls();
    }
}

async function clearShoppingList() {
    if (clearingShoppingList || !items.some((item) => item.buy_quantity > 0)) {
        return;
    }

    if (hasAnyConfig && !syncReady) {
        setNotice("Wait for the shared list to reconnect before clearing items to buy.");
        return;
    }

    if (!hasAnyConfig) {
        items.forEach((item) => {
            item.buy_quantity = 0;
        });
        persistItems();
        renderItems();
        return;
    }

    clearingShoppingList = true;
    updateControls();
    try {
        const { error } = await supabaseClient
            .from(TABLE_NAME)
            .update({ buy_quantity: 0 })
            .gt("buy_quantity", 0);
        if (error) {
            throw error;
        }

        items.forEach((item) => {
            item.buy_quantity = 0;
        });
        persistItems();
        renderItems();
        setNotice("");
    } catch (error) {
        console.error("Could not clear the shopping list.", error);
        setNotice("Couldn't clear the shopping list. Check the connection and try again.");
    } finally {
        clearingShoppingList = false;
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

categoryToggle.addEventListener("click", () => {
    categoryForm.hidden = !categoryForm.hidden;
    categoryToggle.setAttribute("aria-expanded", String(!categoryForm.hidden));
    categoryToggle.textContent = categoryForm.hidden ? "+ Add category" : "Cancel";
    if (!categoryForm.hidden) {
        categoryInput.focus();
    }
});

categoryForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const added = await addCategory(categoryInput.value);
    if (added) {
        categoryForm.reset();
        categoryForm.hidden = true;
        categoryToggle.setAttribute("aria-expanded", "false");
        categoryToggle.textContent = "+ Add category";
        categoryToggle.focus();
    }
});

clearShoppingListButton.addEventListener("click", () => {
    void clearShoppingList();
});

categoryBack.addEventListener("click", () => {
    if (previousPage === "categories") {
        window.history.back();
    } else {
        window.location.replace("#categories");
    }
});
shoppingBack.addEventListener("click", () => {
    if (previousPage === "categories" || previousPage === "category") {
        window.history.back();
    } else {
        window.location.replace("#categories");
    }
});
window.addEventListener("hashchange", () => {
    previousPage = currentPage;
    currentPage = getCurrentPage();
    renderCurrentPage();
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
                .on("postgres_changes", {
                    event: "*",
                    schema: "public",
                    table: CATEGORY_TABLE_NAME
                }, handleRemoteCategoryChange)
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
showInstallGuideOnFirstVisit();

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
