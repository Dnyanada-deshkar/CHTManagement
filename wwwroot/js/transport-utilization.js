"use strict";

const TRANSPORT_UTILIZATION_API = "/api/transport-utilization";
const token = sessionStorage.getItem("token");
const username = sessionStorage.getItem("username") || "User";
const role = sessionStorage.getItem("role") || "-";

const tableBody = document.getElementById("tableBody");
const recordSummary = document.getElementById("recordSummary");
const searchInput = document.getElementById("searchInput");
const statusFilter = document.getElementById("statusFilter");
const pageMessage = document.getElementById("pageMessage");
const modal = document.getElementById("utilizationModal");
const modalMessage = document.getElementById("modalMessage");
const form = document.getElementById("utilizationForm");
const saveButton = document.getElementById("saveButton");
const sidebar = document.querySelector(".sidebar");

let rows = [];
let selectedRow = null;
let saving = false;

if (!token) {
    window.location.replace("/pages/login.html");
} else {
    document.getElementById("headerUsername").textContent = username;
    document.getElementById("headerRole").textContent = role;
    document.getElementById("userInitial").textContent = username.charAt(0).toUpperCase();
    document.getElementById("menuButton").addEventListener("click", () => sidebar?.classList.toggle("open"));
    document.getElementById("refreshButton").addEventListener("click", loadRecords);
    document.getElementById("closeModalButton").addEventListener("click", closeModal);
    document.getElementById("cancelButton").addEventListener("click", closeModal);
    modal.addEventListener("click", event => {
        const attachmentButton = event.target.closest("[data-attachment]");
        if (attachmentButton) {
            event.preventDefault();
            downloadAttachment(attachmentButton.dataset.attachment);
            return;
        }
        if (event.target === modal) closeModal();
    });
    form.addEventListener("submit", saveRecord);
    searchInput.addEventListener("input", renderTable);
    statusFilter.addEventListener("change", renderTable);
    tableBody.addEventListener("click", handleTableAction);
    loadRecords();
}

async function apiRequest(url, options = {}) {
    const headers = { ...(options.headers || {}), Authorization: `Bearer ${token}` };
    // Let the browser set the multipart boundary for FormData uploads.
    if (options.body && !(options.body instanceof FormData) && !headers["Content-Type"]) {
        headers["Content-Type"] = "application/json";
    }
    const response = await fetch(url, { ...options, headers });
    if (response.status === 401) {
        sessionStorage.clear();
        window.location.replace("/pages/login.html");
        return null;
    }
    return response;
}

async function loadRecords() {
    renderLoading();
    clearPageMessage();
    try {
        const response = await apiRequest(TRANSPORT_UTILIZATION_API);
        if (!response) return;
        if (!response.ok) throw new Error(await getErrorMessage(response));
        rows = await response.json();
        if (!Array.isArray(rows)) rows = [];
        document.getElementById("awaitingCount").textContent = rows.filter(x => !x.hasTransportUtilization).length;
        document.getElementById("completedCount").textContent = rows.filter(x => x.hasTransportUtilization).length;
        document.getElementById("totalCount").textContent = rows.length;
        renderTable();
    } catch (error) {
        rows = [];
        tableBody.innerHTML = `<tr><td colspan="9" class="table-state">${escapeHtml(error.message || "Unable to load vehicle confirmations.")}</td></tr>`;
        recordSummary.textContent = "Unable to load records";
        showPageMessage(error.message || "Unable to load Transport Utilization records.", "error");
    }
}

function renderLoading() {
    tableBody.innerHTML = '<tr><td colspan="9" class="table-state">Loading vehicle confirmations...</td></tr>';
    recordSummary.textContent = "Loading...";
}

function renderTable() {
    const q = searchInput.value.trim().toLowerCase();
    const filter = statusFilter.value;
    const filtered = rows.filter(row => {
        const complete = Boolean(row.hasTransportUtilization);
        if (filter === "pending" && complete) return false;
        if (filter === "completed" && !complete) return false;
        const haystack = [row.logReference, row.indentNumber, row.unitName, row.typeOfLoad,
            row.vehicleRegistrationNumber, row.driverName, row.assignedVendorName,
            row.fromLocation, row.destination].join(" ").toLowerCase();
        return haystack.includes(q);
    });

    if (!filtered.length) {
        tableBody.innerHTML = '<tr><td colspan="9" class="table-state">No matching confirmed vehicles found.</td></tr>';
        recordSummary.textContent = "Showing 0 records";
        return;
    }

    tableBody.innerHTML = filtered.map(row => {
        const journey = row.utilization
            ? `${escapeHtml(row.utilization.journeyFrom)} → ${escapeHtml(row.utilization.journeyTo)}`
            : `${escapeHtml(row.fromLocation || "—")} → ${escapeHtml(row.destination || "—")}`;
        const complete = Boolean(row.hasTransportUtilization);
        return `
            <tr>
                <td class="code-cell">${escapeHtml(row.logReference)}</td>
                <td>${escapeHtml(row.indentNumber || "—")}</td>
                <td>${escapeHtml(row.unitName || "—")}</td>
                <td>${escapeHtml(row.typeOfLoad || "—")}</td>
                <td class="code-cell">${escapeHtml(row.vehicleRegistrationNumber || "—")}</td>
                <td>${escapeHtml(row.driverName || "—")}</td>
                <td>${journey}</td>
                <td><span class="tu-status ${complete ? "complete" : "pending"}">${complete ? "Utilization recorded" : "Awaiting utilization"}</span></td>
                <td>
                    ${complete ? `
                        <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap">
                            <button type="button" class="tu-action-button" data-action="edit" data-id="${row.vehicleDemandConfirmationId}">View / Edit</button>
                            <button type="button" class="tu-action-button primary" data-action="print" data-id="${row.vehicleDemandConfirmationId}">Print Form</button>
                        </div>` : `
                        <button type="button" class="tu-action-button primary" data-action="add" data-id="${row.vehicleDemandConfirmationId}">Complete Part II</button>`}
                </td>
            </tr>`;
    }).join("");

    recordSummary.textContent = `Showing ${filtered.length} record${filtered.length === 1 ? "" : "s"}`;
}

function handleTableAction(event) {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const id = Number(button.dataset.id);
    const row = rows.find(x => Number(x.vehicleDemandConfirmationId) === id);
    if (!row) return;

    if (button.dataset.action === "print") {
        if (!row.hasTransportUtilization || !row.utilization) {
            showPageMessage("Complete and save Transport Utilization Part II before printing.", "warning");
            return;
        }
        printTransportUtilization(row);
        return;
    }

    openModal(row);
}

function printTransportUtilization(row) {
    const record = row.utilization;
    const printWindow = window.open("", "_blank");

    if (!printWindow) {
        showPageMessage("The print window was blocked. Allow pop-ups for localhost and select Print Form again.", "warning");
        return;
    }

    const fieldRow = (label, value) => `
        <tr>
            <th>${escapeHtml(label)}</th>
            <td>${escapeHtml(value === null || value === undefined || value === "" ? "—" : value)}</td>
        </tr>`;

    const formatPrintDateTime = value => {
        if (!value) return "—";
        const date = new Date(value);
        return Number.isNaN(date.getTime())
            ? String(value)
            : date.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
    };

    const attachmentValue = (hasFile, legacyReference) => {
        if (hasFile) return "Uploaded (supporting document on record)";
        if (legacyReference) return legacyReference;
        return "Not provided";
    };

    const driverAndRegistration = [row.driverName, row.driverRegistrationNumber]
        .filter(Boolean).join(" — ") || "—";

    const formHtml = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Transport Utilization — Part II — ${escapeHtml(row.indentNumber || row.logReference)}</title>
    <style>
        @page { size: A4; margin: 16mm; }
        * { box-sizing: border-box; }
        body { margin: 0; color: #202820; font-family: Arial, Helvetica, sans-serif; font-size: 11pt; }
        .document { width: 100%; max-width: 190mm; margin: 0 auto; }
        h1 { margin: 0 0 5px; text-align: center; font-size: 17pt; letter-spacing: .2px; }
        .subtitle { margin: 0 0 18px; text-align: center; font-size: 10pt; color: #4f5d50; }
        .reference { display: flex; justify-content: space-between; gap: 12px; margin: 0 0 14px; padding: 9px 11px; background: #f2f5f0; border: 1px solid #d6dfd4; font-size: 9.5pt; }
        table { width: 100%; border-collapse: collapse; table-layout: fixed; }
        th, td { border: 1px solid #7c887d; padding: 9px 10px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
        th { width: 37%; background: #f2f5f0; font-weight: 700; }
        td { white-space: pre-wrap; }
        .section { margin: 16px 0 7px; font-size: 10pt; font-weight: 700; text-transform: uppercase; letter-spacing: .5px; }
        .certification { margin-top: 18px; padding-top: 12px; border-top: 1px solid #7c887d; line-height: 1.6; }
        .signature-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 34px; margin-top: 34px; }
        .signature { padding-top: 7px; border-top: 1px solid #455047; text-align: center; font-size: 9pt; }
        .print-note { margin-top: 14px; font-size: 8.5pt; color: #5c665e; }
        @media print { body { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
    </style>
</head>
<body>
    <main class="document">
        <h1>FORM FOR HIRING OF CIVIL TRANSPORT</h1>
        <p class="subtitle">PART II — To be Completed by Depot Unit Utilizing Transport</p>
        <div class="reference">
            <span><strong>Log Reference:</strong> ${escapeHtml(row.logReference)}</span>
            <span><strong>Indent Number:</strong> ${escapeHtml(row.indentNumber || "—")}</span>
        </div>

        <div class="section">Vehicle and receipt details</div>
        <table>
            ${fieldRow("1. Registration No. of Vehicle", row.vehicleRegistrationNumber)}
            ${fieldRow("2. Driver’s Name & Registration No.", driverAndRegistration)}
            ${fieldRow("3. Time & Date Transport Received", formatPrintDateTime(record.transportReceivedDateTime))}
            ${fieldRow("Transport Received No.", record.transportReceivedNumber)}
            ${fieldRow("4. Details of Journey — From", record.journeyFrom)}
            ${fieldRow("Details of Journey — To", record.journeyTo)}
            ${fieldRow("5. Details of Stores/Personnel Loaded", record.storesPersonnelLoadedDetails)}
            ${fieldRow("6(a). Reference of Loaded Tally Sheet", attachmentValue(record.hasLoadedTallySheetFile, record.loadedTallySheetLegacyReference))}
            ${fieldRow("6(b). R&T Voucher", attachmentValue(record.hasRTVoucherFile, record.rtVoucherLegacyReference))}
            ${fieldRow("7. Time & Date Transport Left Depot", formatPrintDateTime(record.transportLeftDepotDateTime))}
        </table>

        <div class="section">Depot unit certification</div>
        <table>
            ${fieldRow("Station C/o 56 APO", record.utilizingUnitStation)}
            ${fieldRow("Rank, Name & Designation of Officer", record.utilizingOfficerRankNameDesignation)}
            ${fieldRow("Date", formatPrintDateTime(record.utilizingOfficerDate))}
            ${fieldRow("Certified that the vehicle has been loaded under the supervision of", record.loadingSupervisedBy)}
            ${fieldRow("Driver’s Signature on Source Form", record.driverSignatureObtained ? "Obtained on the source form" : "Not recorded")}
        </table>

        <div class="signature-grid">
            <div class="signature">Rank, Name & Designation of Officer</div>
            <div class="signature">Driver’s Signature</div>
        </div>
        <p class="print-note">This printout reproduces the saved Transport Utilization Part II details. Uploaded supporting documents are recorded as uploaded and remain available through the application’s View / Download controls.</p>
    </main>
    <script>
        window.addEventListener("load", function () {
            setTimeout(function () { window.print(); }, 250);
        });
    </script>
</body>
</html>`;

    printWindow.document.open();
    printWindow.document.write(formHtml);
    printWindow.document.close();
}

function openModal(row) {
    selectedRow = row;
    form.reset();
    clearModalMessage();
    const record = row.utilization || {};
    document.getElementById("vehicleDemandConfirmationId").value = row.vehicleDemandConfirmationId;
    document.getElementById("vehicleRegistrationNumber").value = row.vehicleRegistrationNumber || "";
    document.getElementById("driverName").value = row.driverName || "";
    document.getElementById("driverRegistrationNumber").value = row.driverRegistrationNumber || "";

    document.getElementById("transportReceivedDateTime").value = toDateTimeLocal(record.transportReceivedDateTime);
    document.getElementById("transportReceivedNumber").value = record.transportReceivedNumber || "";
    document.getElementById("journeyFrom").value = record.journeyFrom || row.fromLocation || "";
    document.getElementById("journeyTo").value = record.journeyTo || row.destination || "";
    document.getElementById("storesPersonnelLoadedDetails").value = record.storesPersonnelLoadedDetails || "";
    renderExistingAttachment(
        "loadedTallySheetCurrent",
        Boolean(record.hasLoadedTallySheetFile),
        record.loadedTallySheetLegacyReference,
        "loaded-tally-sheet",
        "Loaded Tally Sheet"
    );
    renderExistingAttachment(
        "rtVoucherCurrent",
        Boolean(record.hasRTVoucherFile),
        record.rtVoucherLegacyReference,
        "rt-voucher",
        "R&T Voucher"
    );
    document.getElementById("transportLeftDepotDateTime").value = toDateTimeLocal(record.transportLeftDepotDateTime);
    document.getElementById("utilizingUnitStation").value = record.utilizingUnitStation || "";
    document.getElementById("utilizingOfficerRankNameDesignation").value = record.utilizingOfficerRankNameDesignation || "";
    document.getElementById("utilizingOfficerDate").value = toDateInput(record.utilizingOfficerDate);
    document.getElementById("loadingSupervisedBy").value = record.loadingSupervisedBy || "";
    document.getElementById("driverSignatureObtained").checked = Boolean(record.driverSignatureObtained);

    document.getElementById("modalTitle").textContent = row.hasTransportUtilization ? "View / Edit Transport Utilization — Part II" : "Transport Utilization — Part II";
    saveButton.textContent = row.hasTransportUtilization ? "Update Transport Utilization" : "Save Transport Utilization";
    document.getElementById("sourceSummary").innerHTML = [
        ["Log / Indent", `${row.logReference} · ${row.indentNumber || "—"}`],
        ["Unit / Type of Load", `${row.unitName || "—"} · ${row.typeOfLoad || "—"}`],
        ["Vehicle / Type", `${row.vehicleRegistrationNumber || "—"} · ${row.vehicleType || "—"}`],
        ["Driver", row.driverName || "—"],
        ["Vendor", row.assignedVendorName || "—"],
        ["Demand confirmed", formatDate(row.confirmationDate)]
    ].map(([label, value]) => `<div class="tu-source-item"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join("");

    modal.hidden = false;
    document.body.style.overflow = "hidden";
    document.getElementById("transportReceivedDateTime").focus();
}

function closeModal(force = false) {
    if (saving && !force) return;
    modal.hidden = true;
    document.body.style.overflow = "";
    selectedRow = null;
    clearModalMessage();
}

async function saveRecord(event) {
    event.preventDefault();
    clearModalMessage();
    if (!selectedRow || saving) return;
    if (!form.reportValidity()) return;

    const received = document.getElementById("transportReceivedDateTime").value;
    const left = document.getElementById("transportLeftDepotDateTime").value;
    if (!received || !left) {
        showModalMessage("Enter both transport received and transport left depot date/time.", "error");
        return;
    }
    if (new Date(left) < new Date(received)) {
        showModalMessage("Transport Left Depot date/time cannot be earlier than Transport Received date/time.", "error");
        return;
    }
    if (!document.getElementById("driverSignatureObtained").checked) {
        showModalMessage("Confirm that the driver's signature has been obtained on the source form.", "error");
        return;
    }

    const tallySheetFile = document.getElementById("loadedTallySheetFile").files[0] || null;
    const rtVoucherFile = document.getElementById("rtVoucherFile").files[0] || null;
    for (const [file, label] of [[tallySheetFile, "Loaded Tally Sheet"], [rtVoucherFile, "R&T Voucher"]]) {
        if (file && file.size > 10 * 1024 * 1024) {
            showModalMessage(`${label} file must be 10 MB or smaller.`, "error");
            return;
        }
    }

    const payload = {
        transportReceivedDateTime: received,
        transportReceivedNumber: nullable("transportReceivedNumber"),
        journeyFrom: value("journeyFrom").trim(),
        journeyTo: value("journeyTo").trim(),
        storesPersonnelLoadedDetails: value("storesPersonnelLoadedDetails").trim(),
        transportLeftDepotDateTime: left,
        utilizingUnitStation: value("utilizingUnitStation").trim(),
        utilizingOfficerRankNameDesignation: value("utilizingOfficerRankNameDesignation").trim(),
        utilizingOfficerDate: value("utilizingOfficerDate"),
        loadingSupervisedBy: value("loadingSupervisedBy").trim(),
        driverSignatureObtained: true
    };

    // Multipart request: metadata plus optional tally-sheet and R&T voucher files.
    const formData = new FormData();
    for (const [key, item] of Object.entries(payload)) {
        if (item !== null && item !== undefined) {
            const formKey = key.charAt(0).toUpperCase() + key.slice(1);
            formData.append(formKey, String(item));
        }
    }
    if (tallySheetFile) formData.append("LoadedTallySheetFile", tallySheetFile);
    if (rtVoucherFile) formData.append("RTVoucherFile", rtVoucherFile);

    setSaving(true);
    try {
        const isUpdate = Boolean(selectedRow.hasTransportUtilization);
        const url = `${TRANSPORT_UTILIZATION_API}/${selectedRow.vehicleDemandConfirmationId}`;
        const response = await apiRequest(url, {
            method: isUpdate ? "PUT" : "POST",
            body: formData
        });
        if (!response) return;
        if (!response.ok) throw new Error(await getErrorMessage(response));
        const result = await response.json();
        closeModal(true);
        await loadRecords();
        showPageMessage(result.message || "Transport Utilization saved successfully.", "success");
        window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
        showModalMessage(error.message || "Unable to save Transport Utilization.", "error");
    } finally {
        setSaving(false);
    }
}


function renderExistingAttachment(containerId, hasFile, legacyReference, attachmentType, label) {
    const container = document.getElementById(containerId);
    if (hasFile) {
        container.innerHTML = `
            <span>${escapeHtml(label)} already uploaded.</span>
            <button type="button" class="tu-attachment-download" data-attachment="${attachmentType}">
                View / Download current file
            </button>
            <span>Choose a new file above to replace it.</span>`;
        return;
    }

    if (legacyReference) {
        container.innerHTML = `<span>Previous text reference retained: ${escapeHtml(legacyReference)}. Upload a file above to replace it.</span>`;
        return;
    }

    container.textContent = "No file uploaded yet. This upload is optional.";
}

async function downloadAttachment(attachmentType) {
    if (!selectedRow) return;
    clearModalMessage();
    try {
        const id = selectedRow.vehicleDemandConfirmationId;
        const response = await apiRequest(`${TRANSPORT_UTILIZATION_API}/${id}/attachment/${attachmentType}`);
        if (!response) return;
        if (!response.ok) throw new Error(await getErrorMessage(response));

        const blob = await response.blob();
        const extensionByType = {
            "application/pdf": ".pdf",
            "image/jpeg": ".jpg",
            "image/png": ".png",
            "image/webp": ".webp"
        };
        const extension = extensionByType[blob.type] || "";
        const prefix = attachmentType === "rt-voucher" ? "RT-Voucher" : "Loaded-Tally-Sheet";
        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = objectUrl;
        link.download = `${prefix}-${id}${extension}`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
    } catch (error) {
        showModalMessage(error.message || "Unable to download the attachment.", "error");
    }
}

function value(id) { return document.getElementById(id).value; }
function nullable(id) { const v = value(id).trim(); return v === "" ? null : v; }
function toDateTimeLocal(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function toDateInput(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function formatDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString();
}
function renderLoading() {
    tableBody.innerHTML = '<tr><td colspan="9" class="table-state">Loading vehicle confirmations...</td></tr>';
    recordSummary.textContent = "Loading...";
}
async function getErrorMessage(response) {
    let data;
    try { data = await response.json(); } catch { return `Request failed (${response.status}).`; }
    if (data?.message) return data.message;
    if (data?.title) return data.title;
    if (data?.errors) return Object.values(data.errors).flat().join(" ");
    return `Request failed (${response.status}).`;
}
function showPageMessage(message, type) {
    pageMessage.textContent = message;
    pageMessage.className = `page-message ${type}`;
    pageMessage.hidden = false;
}
function clearPageMessage() { pageMessage.textContent = ""; pageMessage.hidden = true; pageMessage.className = "page-message"; }
function showModalMessage(message, type) {
    modalMessage.textContent = message;
    modalMessage.className = `page-message ${type}`;
    modalMessage.hidden = false;
}
function clearModalMessage() { modalMessage.textContent = ""; modalMessage.hidden = true; modalMessage.className = "page-message"; }
function setSaving(value) {
    saving = value;
    saveButton.disabled = value;
    saveButton.textContent = value ? "Saving..." : (selectedRow?.hasTransportUtilization ? "Update Transport Utilization" : "Save Transport Utilization");
}
function escapeHtml(value) {
    const div = document.createElement("div");
    div.textContent = String(value ?? "");
    return div.innerHTML;
}
