"use strict";

const API_URL = "/api/Clerk";
const token = sessionStorage.getItem("token");
if (!token) window.location.replace("/pages/login.html");

const username = sessionStorage.getItem("username") || "User";
const role = sessionStorage.getItem("role") || "-";
document.getElementById("headerUsername").textContent = username;
document.getElementById("headerRole").textContent = role;
document.getElementById("userInitial").textContent = username.charAt(0).toUpperCase();

const tableBody = document.getElementById("tableBody");
const searchInput = document.getElementById("searchInput");
const statusFilter = document.getElementById("statusFilter");
const recordSummary = document.getElementById("recordSummary");
const pageMessage = document.getElementById("pageMessage");
const modal = document.getElementById("editModal");
const form = document.getElementById("editForm");
const modalTitle = document.getElementById("modalTitle");
const clerkCode = document.getElementById("clerkCode");
const clerkName = document.getElementById("clerkName");
const signature = document.getElementById("signature");
const contactNumber = document.getElementById("contactNumber");
const email = document.getElementById("email");
const signatureHelp = document.getElementById("signatureHelp");
const isActive = document.getElementById("isActive");
const statusText = document.getElementById("statusText");
const formMessage = document.getElementById("formMessage");
const saveButton = document.getElementById("saveButton");
let clerks = [];
let editingId = null;

async function apiRequest(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        headers: { ...(options.headers || {}), "Authorization": `Bearer ${token}` }
    });
    if (response.status === 401) {
        sessionStorage.clear();
        window.location.replace("/pages/login.html");
        return null;
    }
    return response;
}
async function responseMessage(response) {
    try {
        const data = await response.json();
        if (data?.message) return data.message;
        if (data?.errors) return Object.values(data.errors).flat().join(" ");
    } catch { /* use fallback below */ }
    return `Request failed (HTTP ${response.status}).`;
}
function showPageMessage(message, type = "success") { pageMessage.textContent = message; pageMessage.className = `rv-message ${type}`; }
function showFormMessage(message) { formMessage.textContent = message; }
function clearFormMessage() { formMessage.textContent = ""; }
function clearPageMessage() { pageMessage.textContent = ""; pageMessage.className = "rv-message"; }
function escapeHtml(value) { const element = document.createElement("span"); element.textContent = String(value ?? ""); return element.innerHTML; }

async function loadClerks() {
    tableBody.innerHTML = '<tr><td colspan="8" class="table-state">Loading clerks...</td></tr>';
    recordSummary.textContent = "Loading...";
    clearPageMessage();
    try {
        const response = await apiRequest(API_URL);
        if (!response) return;
        if (!response.ok) throw new Error(await responseMessage(response));
        clerks = await response.json();
        renderTable();
    } catch (error) {
        console.error(error);
        tableBody.innerHTML = `<tr><td colspan="8" class="table-state">${escapeHtml(error.message || "Unable to load clerks.")}</td></tr>`;
        recordSummary.textContent = "Unable to load records.";
        showPageMessage(error.message || "Unable to load clerks.", "error");
    }
}

function renderTable() {
    const term = searchInput.value.trim().toLowerCase();
    const status = statusFilter.value;
    const filtered = clerks.filter(item => {
        const haystack = [item.clerkCode, item.clerkName, item.contactNumber, item.email, item.isActive ? "active" : "inactive"].join(" ").toLowerCase();
        return (!term || haystack.includes(term)) && (!status || (status === "active" ? item.isActive : !item.isActive));
    });
    if (!filtered.length) {
        tableBody.innerHTML = '<tr><td colspan="8" class="table-state">No clerks found. Use Add Clerk to register a clerk for future assignments.</td></tr>';
    } else {
        tableBody.innerHTML = filtered.map((item, index) => `
            <tr>
                <td>${index + 1}</td>
                <td>${escapeHtml(item.clerkCode)}</td>
                <td>${escapeHtml(item.clerkName)}</td>
                <td>${escapeHtml(item.contactNumber || "—")}</td>
                <td>${escapeHtml(item.email || "—")}</td>
                <td><button type="button" class="rv-action-button" data-action="signature" data-id="${item.clerkId}">View</button></td>
                <td><span class="rv-badge ${item.isActive ? "active" : "inactive"}">${item.isActive ? "Active" : "Inactive"}</span></td>
                <td><button type="button" class="rv-action-button" data-action="edit" data-id="${item.clerkId}">Edit</button></td>
            </tr>`).join("");
    }
    recordSummary.textContent = `Showing ${filtered.length} of ${clerks.length} record${clerks.length === 1 ? "" : "s"}`;
}

function openAddModal() {
    editingId = null;
    form.reset();
    signature.required = true;
    signatureHelp.textContent = "Required for new clerks.";
    isActive.checked = true;
    statusText.textContent = "Active";
    modalTitle.textContent = "Add Clerk";
    saveButton.textContent = "Save Clerk";
    clearFormMessage();
    modal.hidden = false;
    clerkCode.focus();
}
function openEditModal(id) {
    const item = clerks.find(clerk => clerk.clerkId === id);
    if (!item) return;
    editingId = id;
    form.reset();
    clerkCode.value = item.clerkCode || "";
    clerkName.value = item.clerkName || "";
    contactNumber.value = item.contactNumber || "";
    email.value = item.email || "";
    signature.required = false;
    signatureHelp.textContent = "Leave blank to retain existing signature.";
    isActive.checked = Boolean(item.isActive);
    statusText.textContent = isActive.checked ? "Active" : "Inactive";
    modalTitle.textContent = "Edit Clerk";
    saveButton.textContent = "Update Clerk";
    clearFormMessage();
    modal.hidden = false;
}
function closeModal() { if (saveButton.disabled) return; modal.hidden = true; editingId = null; clearFormMessage(); }

async function saveClerk() {
    clearFormMessage();
    const code = clerkCode.value.trim();
    const name = clerkName.value.trim();
    const emailValue = email.value.trim();
    if (!code || !name) { showFormMessage("Clerk code and clerk name are required."); return; }
    if (!emailValue || !email.checkValidity()) { showFormMessage("Enter a valid email address."); email.focus(); return; }
    if (signature.files[0]?.size > 1048576) { showFormMessage("Signature must be up to 1 MB."); return; }
    const payload = new FormData();
    payload.append("ClerkCode", code);
    payload.append("ClerkName", name);
    payload.append("Email", emailValue);
    payload.append("ContactNumber", contactNumber.value.trim());
    payload.append("IsActive", String(isActive.checked));
    if (signature.files[0]) payload.append("Signature", signature.files[0]);
    saveButton.disabled = true;
    saveButton.textContent = "Saving...";
    try {
        const response = await apiRequest(editingId === null ? API_URL : `${API_URL}/${editingId}`, {
            method: editingId === null ? "POST" : "PUT",
            body: payload
        });
        if (!response) return;
        if (!response.ok) throw new Error(await responseMessage(response));
        const wasAdd = editingId === null;
        saveButton.disabled = false;
        closeModal();
        await loadClerks();
        showPageMessage(wasAdd ? "Clerk saved successfully." : "Clerk updated successfully.");
    } catch (error) {
        console.error(error);
        showFormMessage(error.message || "Unable to save clerk.");
    } finally {
        saveButton.disabled = false;
        saveButton.textContent = editingId === null ? "Save Clerk" : "Update Clerk";
    }
}

function logout() { sessionStorage.clear(); window.location.replace("/pages/login.html"); }
document.getElementById("addButton").addEventListener("click", openAddModal);
document.getElementById("closeModalButton").addEventListener("click", closeModal);
document.getElementById("cancelButton").addEventListener("click", closeModal);
modal.addEventListener("click", event => { if (event.target === modal) closeModal(); });
form.addEventListener("submit", event => { event.preventDefault(); saveClerk(); });
isActive.addEventListener("change", () => { statusText.textContent = isActive.checked ? "Active" : "Inactive"; });
searchInput.addEventListener("input", renderTable);
statusFilter.addEventListener("change", renderTable);
tableBody.addEventListener("click", async event => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    if (button.dataset.action === "edit") { openEditModal(Number(button.dataset.id)); return; }
    try {
        const response = await apiRequest(`${API_URL}/${Number(button.dataset.id)}/signature`);
        if (!response) return;
        if (!response.ok) throw new Error(await responseMessage(response));
        const url = URL.createObjectURL(await response.blob());
        const dialog = document.createElement("dialog");
        const image = document.createElement("img"); image.src = url; image.alt = "Clerk signature"; image.style.maxWidth = "75vw"; image.style.maxHeight = "65vh";
        const close = document.createElement("button"); close.textContent = "Close"; close.type = "button";
        close.onclick = () => dialog.close();
        dialog.append(image, close); document.body.append(dialog);
        dialog.addEventListener("close", () => { URL.revokeObjectURL(url); dialog.remove(); }, {once:true});
        dialog.showModal();
    } catch (error) { showPageMessage(error.message, "error"); }
});
document.getElementById("menuButton").addEventListener("click", () => document.querySelector(".sidebar").classList.toggle("open"));
document.getElementById("logoutButton").addEventListener("click", logout);
if (token && role === "CHT-CIO") loadClerks();
else if (token) window.location.replace("/pages/dashboard.html");
