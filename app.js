import Tesseract from "tesseract.js";
import {
  DEFAULT_CATEGORIES,
  localDateString,
  materializeDueOccurrences,
  parseDocumentText,
  validateBackup,
} from "./finance.js";
import {
  blobToDataUrl,
  dataUrlToBlob,
  deleteAttachment,
  getAllAttachments,
  getAttachment,
  keepAttachments,
  saveAttachment,
} from "./attachments.js";

const STORAGE_KEY = "ngern-dee-data-v1";
const OCR_WORKER_OPTIONS = {
  workerPath: new URL("./vendor/tesseract.js/worker.min.js", import.meta.url).href,
  corePath: new URL("./vendor/tesseract.js-core", import.meta.url).href,
  langPath: new URL("./vendor/tessdata", import.meta.url).href,
  gzip: true,
};
const elements = {
  appMessage: document.querySelector("#appMessage"),
  monthPicker: document.querySelector("#monthPicker"),
  incomeTotal: document.querySelector("#incomeTotal"),
  expenseTotal: document.querySelector("#expenseTotal"),
  balanceTotal: document.querySelector("#balanceTotal"),
  transactionForm: document.querySelector("#transactionForm"),
  recurringForm: document.querySelector("#recurringForm"),
  transactionList: document.querySelector("#transactionList"),
  recurringList: document.querySelector("#recurringList"),
  newCategoryName: document.querySelector("#newCategoryName"),
  addCategoryButton: document.querySelector("#addCategoryButton"),
  cancelEditButton: document.querySelector("#cancelEditButton"),
  documentKind: document.querySelector("#documentKind"),
  cameraButton: document.querySelector("#cameraButton"),
  cameraDialog: document.querySelector("#cameraDialog"),
  cameraVideo: document.querySelector("#cameraVideo"),
  cameraStatus: document.querySelector("#cameraStatus"),
  cancelCameraButton: document.querySelector("#cancelCameraButton"),
  capturePhotoButton: document.querySelector("#capturePhotoButton"),
  documentFile: document.querySelector("#documentFile"),
  ocrStatus: document.querySelector("#ocrStatus"),
  documentPreview: document.querySelector("#documentPreview"),
  documentImage: document.querySelector("#documentImage"),
  removeDocumentButton: document.querySelector("#removeDocumentButton"),
  exportButton: document.querySelector("#exportButton"),
  importButton: document.querySelector("#importButton"),
  importFile: document.querySelector("#importFile"),
  installButton: document.querySelector("#installButton"),
};

let state;
let editingTransactionId = null;
let messageTimer;
let installPrompt;
let ocrWorkerPromise;
let selectedDocument = null;
let previewUrl = null;
let documentRemoved = false;
let cameraStream = null;

function createId() {
  return crypto.randomUUID();
}

function emptyState() {
  return {
    version: 2,
    transactions: [],
    recurringRules: [],
    categories: structuredClone(DEFAULT_CATEGORIES),
    documents: [],
  };
}

function readState() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) return emptyState();
  try {
    const stored = validateBackup(JSON.parse(saved));
    return {
      ...stored,
      documents: stored.documents.map(({ imageDataUrl, ...document }) => document),
    };
  } catch (error) {
    throw new Error(`อ่านข้อมูลที่บันทึกไว้ไม่ได้: ${error.message}`);
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    throw new Error(`บันทึกข้อมูลไม่สำเร็จ: ${error.message}`);
  }
}

function showMessage(text, isError = false) {
  clearTimeout(messageTimer);
  elements.appMessage.textContent = text;
  elements.appMessage.classList.toggle("error", isError);
  elements.appMessage.hidden = false;
  messageTimer = setTimeout(() => { elements.appMessage.hidden = true; }, 5000);
}

function setDocumentPreview(blob) {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = blob ? URL.createObjectURL(blob) : null;
  if (previewUrl) elements.documentImage.src = previewUrl;
  else elements.documentImage.removeAttribute("src");
  elements.documentPreview.hidden = !blob;
}

function clearSelectedDocument() {
  selectedDocument = null;
  documentRemoved = false;
  elements.documentKind.value = "receipt";
  setDocumentPreview(null);
  elements.ocrStatus.textContent = "";
}

function getOcrWorker() {
  if (!ocrWorkerPromise) {
    ocrWorkerPromise = Tesseract.createWorker("tha+eng", 1, {
      ...OCR_WORKER_OPTIONS,
      logger: ({ status, progress }) => {
        if (status === "loading language traineddata") {
          elements.ocrStatus.textContent = "กำลังเตรียมชุดภาษาไทยและอังกฤษบนอุปกรณ์ (ครั้งแรกอาจใช้เวลาสักครู่)";
        } else if (status === "recognizing text") {
          elements.ocrStatus.textContent = `กำลังอ่านข้อความ ${Math.round((progress || 0) * 100)}%`;
        }
      },
    }).catch((error) => {
      ocrWorkerPromise = null;
      throw error;
    });
  }
  return ocrWorkerPromise;
}

function applyDocumentText(text, kind) {
  const parsed = parseDocumentText(text, kind);
  if (parsed.amount !== null) elements.transactionForm.elements.amount.value = parsed.amount;
  if (parsed.date) elements.transactionForm.elements.date.value = parsed.date;
  if (parsed.time) elements.transactionForm.elements.time.value = parsed.time;
  if (parsed.description) elements.transactionForm.elements.description.value = parsed.description;
  if (parsed.note) elements.transactionForm.elements.note.value = parsed.note;
  if (parsed.merchantTaxId) elements.transactionForm.elements.merchantTaxId.value = parsed.merchantTaxId;
  if (parsed.merchantBranch) elements.transactionForm.elements.merchantBranch.value = parsed.merchantBranch;
  if (parsed.documentNumber) elements.transactionForm.elements.documentNumber.value = parsed.documentNumber;
  if (parsed.subtotal !== null) elements.transactionForm.elements.subtotal.value = parsed.subtotal;
  if (parsed.vat !== null) elements.transactionForm.elements.vat.value = parsed.vat;
  elements.transactionForm.querySelector(`input[name="type"][value="${parsed.type}"]`).checked = true;
  elements.transactionForm.elements.evidenceType.value = parsed.evidenceType;
  refreshCategoryOptions(elements.transactionForm);
  if (kind === "transfer-slip" && state.categories[parsed.type].includes("อื่น ๆ")) {
    elements.transactionForm.elements.category.value = "อื่น ๆ";
  }
  const missing = [
    parsed.amount === null ? "ยอดเงิน" : null,
    parsed.date === null ? "วันที่" : null,
    parsed.description === "" ? "ชื่อร้าน/รายการ" : null,
    kind === "transfer-slip" ? "ประเภทรายรับ/รายจ่าย" : null,
  ].filter(Boolean);
  elements.ocrStatus.textContent = missing.length
    ? `อ่านรูปบนอุปกรณ์แล้ว โปรดกรอกหรือตรวจสอบ${missing.join(" และ ")}ก่อนบันทึก`
    : "อ่านรูปบนอุปกรณ์แล้ว โปรดตรวจสอบข้อมูลก่อนบันทึก";
}

function cameraErrorMessage(error) {
  if (error?.name === "NotAllowedError" || error?.name === "SecurityError") {
    return "ไม่ได้รับอนุญาตให้ใช้กล้อง โปรดอนุญาตสิทธิ์กล้องในการตั้งค่าเบราว์เซอร์ หรือเลือกรูปจากเครื่อง";
  }
  if (error?.name === "NotFoundError" || error?.name === "OverconstrainedError") {
    return "ไม่พบกล้องที่ใช้งานได้ กรุณาเลือกรูปจากเครื่อง";
  }
  if (error?.name === "NotReadableError") {
    return "เปิดกล้องไม่ได้ อาจมีแอปอื่นกำลังใช้งานกล้องอยู่ กรุณาลองอีกครั้งหรือเลือกรูปจากเครื่อง";
  }
  return "เปิดกล้องไม่สำเร็จ กรุณาตรวจสอบสิทธิ์กล้องหรือลองเลือกรูปจากเครื่อง";
}

function stopCamera() {
  cameraStream?.getTracks().forEach((track) => track.stop());
  cameraStream = null;
  elements.cameraVideo.srcObject = null;
  elements.capturePhotoButton.disabled = true;
}

async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    showMessage("เบราว์เซอร์นี้เปิดกล้องในแอปไม่ได้ กรุณาเลือกรูปจากเครื่องแทน", true);
    return;
  }
  if (typeof elements.cameraDialog.showModal !== "function") {
    showMessage("เบราว์เซอร์นี้ไม่รองรับหน้าต่างกล้อง กรุณาเลือกรูปจากเครื่องแทน", true);
    return;
  }
  elements.cameraStatus.textContent = "กำลังเปิดกล้อง…";
  try {
    elements.cameraDialog.showModal();
    cameraStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: "environment" } },
    });
    if (!elements.cameraDialog.open) {
      stopCamera();
      return;
    }
    elements.cameraVideo.srcObject = cameraStream;
    await elements.cameraVideo.play();
    elements.cameraStatus.textContent = "จัดเอกสารให้อยู่ในกรอบ แล้วแตะถ่ายภาพ";
    elements.capturePhotoButton.disabled = false;
  } catch (error) {
    stopCamera();
    if (elements.cameraDialog.open) {
      elements.cameraStatus.textContent = cameraErrorMessage(error);
    } else {
      showMessage(cameraErrorMessage(error), true);
    }
  }
}

async function captureCameraPhoto() {
  const { videoWidth, videoHeight } = elements.cameraVideo;
  if (!videoWidth || !videoHeight) {
    elements.cameraStatus.textContent = "กล้องยังไม่พร้อม กรุณารอสักครู่";
    return;
  }
  elements.capturePhotoButton.disabled = true;
  const scale = Math.min(1, 2560 / Math.max(videoWidth, videoHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(videoWidth * scale);
  canvas.height = Math.round(videoHeight * scale);
  const context = canvas.getContext("2d");
  if (!context) {
    elements.cameraStatus.textContent = "เตรียมรูปไม่สำเร็จ กรุณาลองอีกครั้ง";
    elements.capturePhotoButton.disabled = false;
    return;
  }
  context.drawImage(elements.cameraVideo, 0, 0, canvas.width, canvas.height);
  const image = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  if (!image) {
    elements.cameraStatus.textContent = "สร้างไฟล์รูปไม่สำเร็จ กรุณาลองอีกครั้ง";
    elements.capturePhotoButton.disabled = false;
    return;
  }
  const file = new File([image], "camera-capture.jpg", { type: "image/jpeg", lastModified: Date.now() });
  elements.cameraDialog.close();
  await processDocumentFile(file);
}

async function handleDocumentSelection(event) {
  const input = event.currentTarget;
  const [file] = input.files;
  input.value = "";
  await processDocumentFile(file);
}

async function processDocumentFile(file) {
  if (!file) return;
  const supportedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
  if (!supportedTypes.has(file.type)) {
    showMessage("รองรับรูป JPG, PNG หรือ WebP กรุณาแปลงรูปก่อนแนบ", true);
    return;
  }
  if (file.size > 15 * 1024 * 1024) {
    showMessage("รูปมีขนาดใหญ่เกิน 15 MB กรุณาเลือกรูปที่เล็กลง", true);
    return;
  }
  const kind = elements.documentKind.value;
  const existingDocumentId = selectedDocument?.isNew ? selectedDocument.id : null;
  if (!editingTransactionId && elements.transactionForm.elements.date.value === localDateString()) {
    elements.transactionForm.elements.date.value = "";
  }
  selectedDocument = {
    id: createId(),
    kind,
    filename: file.name || `${kind}.jpg`,
    mimeType: file.type,
    createdAt: new Date().toISOString(),
    blob: file,
    isNew: true,
  };
  documentRemoved = false;
  setDocumentPreview(file);
  elements.transactionForm.elements.evidenceType.value = kind === "transfer-slip" ? "transfer-slip" : "receipt";
  elements.ocrStatus.textContent = "กำลังอ่านข้อความบนอุปกรณ์…";
  if (existingDocumentId) selectedDocument.replacedDocumentId = existingDocumentId;
  const submitButton = elements.transactionForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  elements.cameraButton.disabled = true;
  elements.documentFile.disabled = true;
  try {
    const worker = await getOcrWorker();
    const { data } = await worker.recognize(file);
    applyDocumentText(data.text, kind);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    elements.ocrStatus.textContent = `อ่านข้อความไม่สำเร็จ (${detail}) กรุณากรอกข้อมูลเองได้`;
  } finally {
    submitButton.disabled = false;
    elements.cameraButton.disabled = false;
    elements.documentFile.disabled = false;
  }
}

async function editTransaction(id) {
  const transaction = state.transactions.find((entry) => entry.id === id);
  if (!transaction) return;
  editingTransactionId = id;
  elements.transactionForm.querySelector(`input[name="type"][value="${transaction.type}"]`).checked = true;
  refreshCategoryOptions(elements.transactionForm);
  elements.transactionForm.elements.amount.value = transaction.amount;
  elements.transactionForm.elements.description.value = transaction.description;
  elements.transactionForm.elements.category.value = transaction.category;
  elements.transactionForm.elements.date.value = transaction.date;
  elements.transactionForm.elements.time.value = transaction.time || "";
  elements.transactionForm.elements.note.value = transaction.note || "";
  elements.transactionForm.elements.evidenceType.value = transaction.evidenceType || "receipt";
  elements.transactionForm.elements.merchantTaxId.value = transaction.merchantTaxId || "";
  elements.transactionForm.elements.merchantBranch.value = transaction.merchantBranch || "";
  elements.transactionForm.elements.documentNumber.value = transaction.documentNumber || "";
  elements.transactionForm.elements.subtotal.value = transaction.subtotal ?? "";
  elements.transactionForm.elements.vat.value = transaction.vat ?? "";
  elements.transactionForm.querySelector(".tax-details").open = Boolean(
    transaction.evidenceType && transaction.evidenceType !== "receipt"
    || transaction.merchantTaxId || transaction.merchantBranch || transaction.documentNumber
      || transaction.subtotal !== undefined || transaction.vat !== undefined,
  );
  const document = state.documents.find((entry) => entry.id === transaction.documentId);
  elements.documentKind.value = document?.kind || (transaction.evidenceType === "transfer-slip" ? "transfer-slip" : "receipt");
  selectedDocument = null;
  documentRemoved = false;
  elements.ocrStatus.textContent = "";
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  if (document) {
    try {
      const attachment = await getAttachment(document.id);
      if (attachment?.blob) {
        selectedDocument = { ...document, blob: attachment.blob, isNew: false };
        setDocumentPreview(attachment.blob);
      } else {
        setDocumentPreview(null);
        documentRemoved = true;
        elements.ocrStatus.textContent = "ไม่พบไฟล์รูปในอุปกรณ์นี้ แต่ข้อมูลรายการยังอยู่";
      }
    } catch (error) {
      setDocumentPreview(null);
      documentRemoved = true;
      showMessage(error.message, true);
    }
  } else {
    setDocumentPreview(null);
    if (transaction.documentId) documentRemoved = true;
    elements.ocrStatus.textContent = "";
  }
  setEditing(true);
  elements.transactionForm.scrollIntoView({ behavior: "smooth", block: "center" });
}

function formatCurrency(amount) {
  return new Intl.NumberFormat("th-TH", {
    style: "currency",
    currency: "THB",
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatDate(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "numeric" })
    .format(new Date(year, month - 1, day));
}

function selectedType(form) {
  return form === elements.transactionForm
    ? elements.transactionForm.elements.type.value
    : elements.recurringForm.elements.type.value;
}

function refreshCategoryOptions(form) {
  const type = selectedType(form);
  const select = form.elements.category;
  const previous = select.value;
  select.replaceChildren(...state.categories[type].map((category) => {
    const option = document.createElement("option");
    option.value = category;
    option.textContent = category;
    return option;
  }));
  if (state.categories[type].includes(previous)) select.value = previous;
}

function summarize() {
  const month = elements.monthPicker.value;
  const monthlyTransactions = state.transactions.filter((transaction) => transaction.date.startsWith(month));
  const income = monthlyTransactions
    .filter((transaction) => transaction.type === "income")
    .reduce((total, transaction) => total + transaction.amount, 0);
  const expense = monthlyTransactions
    .filter((transaction) => transaction.type === "expense")
    .reduce((total, transaction) => total + transaction.amount, 0);
  elements.incomeTotal.textContent = formatCurrency(income);
  elements.expenseTotal.textContent = formatCurrency(expense);
  elements.balanceTotal.textContent = formatCurrency(income - expense);

  const sorted = [...monthlyTransactions].sort((a, b) => b.date.localeCompare(a.date));
  elements.transactionList.replaceChildren();
  if (sorted.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "ยังไม่มีรายการในเดือนนี้ ลองบันทึกรายการแรกของคุณ";
    elements.transactionList.append(empty);
    return;
  }
  for (const transaction of sorted) {
    const row = document.createElement("article");
    row.className = "transaction-row";
    const icon = document.createElement("span");
    icon.className = `transaction-icon ${transaction.type}`;
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = transaction.type === "income" ? "↙" : "↗";
    const info = document.createElement("span");
    info.className = "transaction-info";
    const description = document.createElement("strong");
    description.textContent = transaction.description;
    const metadata = document.createElement("small");
    metadata.textContent = [
      transaction.category,
      formatDate(transaction.date),
      transaction.time || "",
      transaction.note,
      transaction.documentId ? "แนบหลักฐานแล้ว" : "",
    ].filter(Boolean).join(" · ");
    info.append(description, metadata);
    const amount = document.createElement("strong");
    amount.className = `transaction-amount ${transaction.type}`;
    amount.textContent = `${transaction.type === "income" ? "+" : "−"}${formatCurrency(transaction.amount)}`;
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "row-action";
    edit.setAttribute("aria-label", `แก้ไขรายการ ${transaction.description}`);
    edit.textContent = "แก้ไข";
    edit.addEventListener("click", () => editTransaction(transaction.id));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "row-action delete";
    remove.setAttribute("aria-label", `ลบรายการ ${transaction.description}`);
    remove.title = "ลบรายการ";
    remove.textContent = "×";
    remove.addEventListener("click", () => deleteTransaction(transaction.id));
    row.append(icon, info, amount, edit, remove);
    elements.transactionList.append(row);
  }
}

function renderRecurring() {
  elements.recurringList.replaceChildren();
  if (state.recurringRules.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-recurring";
    empty.textContent = "ยังไม่มีรายการประจำ เพิ่มเงินเดือนหรือบิลที่จ่ายเป็นประจำได้เลย";
    elements.recurringList.append(empty);
    return;
  }
  const frequencyLabels = { weekly: "ทุกสัปดาห์", monthly: "ทุกเดือน", yearly: "ทุกปี" };
  for (const rule of state.recurringRules) {
    const item = document.createElement("div");
    item.className = "recurring-item";
    const info = document.createElement("span");
    const title = document.createElement("strong");
    title.textContent = `${rule.description} · ${formatCurrency(rule.amount)}`;
    const meta = document.createElement("small");
    meta.textContent = `${rule.type === "income" ? "รายรับ" : "รายจ่าย"} · ${frequencyLabels[rule.frequency]} · รอบถัดไป ${formatDate(rule.nextDate)}`;
    info.append(title, meta);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "delete-button";
    remove.textContent = "ลบ";
    remove.setAttribute("aria-label", `ลบรายการประจำ ${rule.description}`);
    remove.addEventListener("click", () => deleteRecurringRule(rule.id));
    item.append(info, remove);
    elements.recurringList.append(item);
  }
}

function render() {
  refreshCategoryOptions(elements.transactionForm);
  refreshCategoryOptions(elements.recurringForm);
  summarize();
  renderRecurring();
}

function handleStorageError(error) {
  showMessage(error.message || "เกิดข้อผิดพลาดในการบันทึกข้อมูล", true);
}

async function addTransaction(event) {
  event.preventDefault();
  const form = elements.transactionForm;
  const submitButton = form.querySelector('button[type="submit"]');
  if (submitButton.disabled) return;
  const formData = new FormData(form);
  const amount = Number(formData.get("amount"));
  const description = String(formData.get("description")).trim();
  const date = String(formData.get("date"));
  if (!Number.isFinite(amount) || amount <= 0 || !description || !date) {
    showMessage("กรุณาตรวจสอบจำนวนเงิน รายการ และวันที่", true);
    return;
  }
  const existingIndex = editingTransactionId
    ? state.transactions.findIndex((entry) => entry.id === editingTransactionId)
    : -1;
  const previous = existingIndex >= 0 ? state.transactions[existingIndex] : null;
  const transaction = {
    ...(previous || {}),
    id: editingTransactionId || createId(),
    type: String(formData.get("type")),
    amount,
    description,
    category: String(formData.get("category")),
    date,
    time: String(formData.get("time") || "") || undefined,
    note: String(formData.get("note") || "").trim(),
    evidenceType: String(formData.get("evidenceType")),
    merchantTaxId: String(formData.get("merchantTaxId") || "").trim() || undefined,
    merchantBranch: String(formData.get("merchantBranch") || "").trim() || undefined,
    documentNumber: String(formData.get("documentNumber") || "").trim() || undefined,
    subtotal: formData.get("subtotal") === "" ? undefined : Number(formData.get("subtotal")),
    vat: formData.get("vat") === "" ? undefined : Number(formData.get("vat")),
  };
  const previousTransactions = [...state.transactions];
  const previousDocuments = [...state.documents];
  const oldDocumentId = previous?.documentId;
  let newAttachmentSaved = false;
  let replacedDocumentId = null;
  submitButton.disabled = true;
  try {
    if (selectedDocument?.isNew) {
      await saveAttachment({
        id: selectedDocument.id,
        blob: selectedDocument.blob,
        kind: selectedDocument.kind,
        filename: selectedDocument.filename,
        mimeType: selectedDocument.mimeType,
        createdAt: selectedDocument.createdAt,
      });
      newAttachmentSaved = true;
    }
    if (selectedDocument) {
      transaction.documentId = selectedDocument.id;
      if (oldDocumentId && oldDocumentId !== selectedDocument.id) {
        state.documents = state.documents.filter((document) => document.id !== oldDocumentId);
      }
      if (!state.documents.some((document) => document.id === selectedDocument.id)) {
        state.documents = [...state.documents, {
          id: selectedDocument.id,
          kind: selectedDocument.kind,
          filename: selectedDocument.filename,
          mimeType: selectedDocument.mimeType,
          createdAt: selectedDocument.createdAt,
        }];
      }
    } else if (documentRemoved) {
      delete transaction.documentId;
      state.documents = state.documents.filter((document) => document.id !== oldDocumentId);
    }
    if (existingIndex >= 0) state.transactions[existingIndex] = transaction;
    else state.transactions.push(transaction);
    saveState();
    if (oldDocumentId && oldDocumentId !== transaction.documentId) replacedDocumentId = oldDocumentId;
  } catch (error) {
    state.transactions = previousTransactions;
    state.documents = previousDocuments;
    if (newAttachmentSaved && selectedDocument) {
      try {
        await deleteAttachment(selectedDocument.id);
      } catch (cleanupError) {
        showMessage(`บันทึกรายการไม่สำเร็จ และลบรูปชั่วคราวไม่ได้: ${cleanupError.message}`, true);
        submitButton.disabled = false;
        return;
      }
    }
    handleStorageError(error);
    return;
  } finally {
    submitButton.disabled = false;
  }
  form.reset();
  form.elements.date.value = localDateString();
  elements.monthPicker.value = transaction.date.slice(0, 7);
  clearSelectedDocument();
  setEditing(false);
  render();
  if (replacedDocumentId) {
    try {
      await deleteAttachment(replacedDocumentId);
    } catch (error) {
      showMessage(`บันทึกรายการแล้ว แต่ลบรูปเดิมไม่สำเร็จ: ${error.message}`, true);
      return;
    }
  }
  showMessage(previous ? "แก้ไขรายการแล้ว" : "บันทึกรายการแล้ว");
}

function setEditing(isEditing) {
  editingTransactionId = isEditing ? editingTransactionId : null;
  elements.transactionForm.querySelector('button[type="submit"]').textContent = isEditing ? "บันทึกการแก้ไข" : "บันทึกรายการ";
  elements.cancelEditButton.hidden = !isEditing;
}

function cancelEdit() {
  elements.transactionForm.reset();
  elements.transactionForm.elements.date.value = localDateString();
  setEditing(false);
  clearSelectedDocument();
  refreshCategoryOptions(elements.transactionForm);
}

function removeSelectedDocument() {
  selectedDocument = null;
  documentRemoved = true;
  setDocumentPreview(null);
  elements.ocrStatus.textContent = "รูปจะถูกนำออกเมื่อบันทึกรายการ";
}

function addRecurringRule(event) {
  event.preventDefault();
  const form = elements.recurringForm;
  const formData = new FormData(form);
  const amount = Number(formData.get("amount"));
  const description = String(formData.get("description")).trim();
  const nextDate = String(formData.get("nextDate"));
  if (!Number.isFinite(amount) || amount <= 0 || !description || !nextDate) {
    showMessage("กรุณาตรวจสอบข้อมูลรายการประจำ", true);
    return;
  }
  const rule = {
    id: createId(),
    type: String(formData.get("type")),
    amount,
    description,
    category: String(formData.get("category")),
    frequency: String(formData.get("frequency")),
    nextDate,
    anchorDay: Number(nextDate.slice(-2)),
  };
  state.recurringRules.push(rule);
  try {
    saveState();
    form.reset();
    form.elements.nextDate.value = localDateString();
    render();
    showMessage("เพิ่มรายการประจำแล้ว");
  } catch (error) {
    state.recurringRules.pop();
    handleStorageError(error);
  }
}

async function deleteTransaction(id) {
  const index = state.transactions.findIndex((transaction) => transaction.id === id);
  if (index < 0) return;
  if (editingTransactionId === id) cancelEdit();
  const [removed] = state.transactions.splice(index, 1);
  const previousDocuments = state.documents;
  if (removed.documentId) state.documents = state.documents.filter((document) => document.id !== removed.documentId);
  try {
    saveState();
  } catch (error) {
    state.transactions.splice(index, 0, removed);
    state.documents = previousDocuments;
    handleStorageError(error);
    return;
  }
  render();
  if (removed.documentId) {
    try {
      await deleteAttachment(removed.documentId);
    } catch (error) {
      showMessage(`ลบรายการแล้ว แต่ลบรูปหลักฐานไม่สำเร็จ: ${error.message}`, true);
      return;
    }
  }
  showMessage("ลบรายการแล้ว");
}

function deleteRecurringRule(id) {
  const index = state.recurringRules.findIndex((rule) => rule.id === id);
  if (index < 0) return;
  const [removed] = state.recurringRules.splice(index, 1);
  try {
    saveState();
    render();
    showMessage("ลบรายการประจำแล้ว รายการเก่าที่ยังบันทึกไว้จะไม่ถูกลบ");
  } catch (error) {
    state.recurringRules.splice(index, 0, removed);
    handleStorageError(error);
  }
}

function addCategory() {
  const name = elements.newCategoryName.value.trim();
  const type = elements.transactionForm.elements.type.value;
  if (!name) {
    showMessage("กรุณากรอกชื่อหมวดหมู่", true);
    return;
  }
  if (state.categories[type].some((category) => category.toLocaleLowerCase() === name.toLocaleLowerCase())) {
    showMessage("มีหมวดหมู่นี้อยู่แล้ว", true);
    return;
  }
  state.categories[type].push(name);
  try {
    saveState();
    elements.newCategoryName.value = "";
    render();
    elements.transactionForm.elements.category.value = name;
    showMessage("เพิ่มหมวดหมู่แล้ว");
  } catch (error) {
    state.categories[type].pop();
    handleStorageError(error);
  }
}

async function exportBackup() {
  try {
    const documents = await Promise.all(state.documents.map(async (document) => {
      const attachment = await getAttachment(document.id);
      if (!attachment?.blob) throw new Error(`ไม่พบรูปหลักฐาน ${document.filename} ในอุปกรณ์`);
      return { ...document, imageDataUrl: await blobToDataUrl(attachment.blob) };
    }));
    const backup = new Blob([JSON.stringify({
      version: 2,
      transactions: state.transactions,
      recurringRules: state.recurringRules,
      categories: state.categories,
      documents,
    }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(backup);
    const link = document.createElement("a");
    link.href = url;
    link.download = `ngern-dee-backup-${localDateString()}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showMessage("ส่งออกข้อมูลและรูปหลักฐานแล้ว");
  } catch (error) {
    showMessage(`ส่งออกข้อมูลไม่สำเร็จ: ${error.message}`, true);
  }
}

async function importBackup(event) {
  const [file] = event.target.files;
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const imported = validateBackup(parsed);
    if (imported.documents.some((entry) => !entry.imageDataUrl)) {
      throw new Error("ไฟล์สำรองไม่มีข้อมูลรูปหลักฐานครบ");
    }
    if (!window.confirm(`นำเข้าข้อมูล ${imported.transactions.length} รายการและแทนที่ข้อมูลปัจจุบันทั้งหมดหรือไม่?`)) return;
    const oldState = state;
    const documentIdMap = new Map(imported.documents.map((entry) => [entry.id, createId()]));
    const preparedDocuments = imported.documents.map((entry) => {
      const { imageDataUrl, ...metadata } = entry;
      return {
        ...metadata,
        id: documentIdMap.get(entry.id),
        blob: dataUrlToBlob(imageDataUrl),
      };
    });
    const savedIds = [];
    try {
      for (const attachment of preparedDocuments) {
        await saveAttachment(attachment);
        savedIds.push(attachment.id);
      }
      state = {
        ...imported,
        transactions: imported.transactions.map((transaction) => ({
          ...transaction,
          ...(transaction.documentId ? { documentId: documentIdMap.get(transaction.documentId) } : {}),
        })),
        documents: preparedDocuments.map(({ blob, ...metadata }) => metadata),
      };
      saveState();
    } catch (error) {
      state = oldState;
      await Promise.all(savedIds.map((id) => deleteAttachment(id)));
      throw error;
    }
    elements.transactionForm.reset();
    elements.transactionForm.elements.date.value = localDateString();
    elements.monthPicker.value = localDateString().slice(0, 7);
    setEditing(false);
    clearSelectedDocument();
    refreshCategoryOptions(elements.transactionForm);
    render();
    try {
      await keepAttachments(state.documents.map((entry) => entry.id));
    } catch (error) {
      showMessage(`นำเข้าข้อมูลแล้ว แต่ลบรูปเก่าบางรูปไม่สำเร็จ: ${error.message}`, true);
      return;
    }
    showMessage("นำเข้าข้อมูลสำรองแล้ว");
  } catch (error) {
    showMessage(`นำเข้าข้อมูลไม่สำเร็จ: ${error.message}`, true);
  } finally {
    event.target.value = "";
  }
}

function processRecurringEntries() {
  const result = materializeDueOccurrences(state.recurringRules, state.transactions, localDateString(), createId);
  if (result.added.length === 0 && result.recurringRules.every((rule, index) => rule.nextDate === state.recurringRules[index].nextDate)) return;
  const previousRules = state.recurringRules;
  const previousTransactions = state.transactions;
  state.recurringRules = result.recurringRules;
  state.transactions = result.transactions;
  try {
    saveState();
    if (result.added.length > 0) showMessage(`เพิ่มรายการประจำที่ถึงกำหนด ${result.added.length} รายการแล้ว`);
  } catch (error) {
    state.recurringRules = previousRules;
    state.transactions = previousTransactions;
    throw error;
  }
}

function initialize() {
  try {
    state = readState();
    elements.monthPicker.value = localDateString().slice(0, 7);
    elements.transactionForm.elements.date.value = localDateString();
    elements.recurringForm.elements.nextDate.value = localDateString();
    processRecurringEntries();
    render();
    keepAttachments(state.documents.map((entry) => entry.id))
      .catch((error) => showMessage(error.message, true));
  } catch (error) {
    showMessage(error.message, true);
    for (const button of document.querySelectorAll("form button, .category-tools button, .backup-actions button")) {
      button.disabled = true;
    }
  }
}

elements.transactionForm.addEventListener("submit", addTransaction);
elements.recurringForm.addEventListener("submit", addRecurringRule);
elements.transactionForm.querySelectorAll('input[name="type"]').forEach((input) => {
  input.addEventListener("change", () => refreshCategoryOptions(elements.transactionForm));
});
elements.recurringForm.elements.type.addEventListener("change", () => refreshCategoryOptions(elements.recurringForm));
elements.monthPicker.addEventListener("change", summarize);
elements.addCategoryButton.addEventListener("click", addCategory);
elements.cancelEditButton.addEventListener("click", cancelEdit);
elements.cameraButton.addEventListener("click", openCamera);
elements.cancelCameraButton.addEventListener("click", () => elements.cameraDialog.close());
elements.capturePhotoButton.addEventListener("click", captureCameraPhoto);
elements.cameraDialog.addEventListener("close", stopCamera);
elements.documentFile.addEventListener("change", handleDocumentSelection);
elements.removeDocumentButton.addEventListener("click", removeSelectedDocument);
elements.exportButton.addEventListener("click", exportBackup);
elements.importButton.addEventListener("click", () => elements.importFile.click());
elements.importFile.addEventListener("change", importBackup);

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  elements.installButton.hidden = false;
});
elements.installButton.addEventListener("click", async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  elements.installButton.hidden = true;
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(new URL("./sw.js", import.meta.url)).catch((error) => {
      showMessage(`เปิดโหมดออฟไลน์ไม่สำเร็จ: ${error.message}`, true);
    });
  });
}

initialize();
