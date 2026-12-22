const DATABASE_NAME = "ngern-dee-attachments";
const STORE_NAME = "images";
let databasePromise;

function openDatabase() {
  if (!("indexedDB" in globalThis)) {
    return Promise.reject(new Error("เบราว์เซอร์นี้ไม่รองรับการเก็บรูปในเครื่อง"));
  }
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error(`เปิดคลังรูปไม่สำเร็จ: ${request.error?.message || "ไม่ทราบสาเหตุ"}`));
    });
  }
  return databasePromise;
}

async function runTransaction(mode, operation) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, mode);
    const store = transaction.objectStore(STORE_NAME);
    const request = operation(store);
    let result;
    request.onsuccess = () => { result = request.result; };
    request.onerror = () => reject(new Error(`จัดการรูปไม่สำเร็จ: ${request.error?.message || "ไม่ทราบสาเหตุ"}`));
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(new Error(`บันทึกรูปไม่สำเร็จ: ${transaction.error?.message || "ไม่ทราบสาเหตุ"}`));
    transaction.onabort = () => reject(new Error(`ยกเลิกการบันทึกรูป: ${transaction.error?.message || "ไม่ทราบสาเหตุ"}`));
  });
}

export function saveAttachment(attachment) {
  return runTransaction("readwrite", (store) => store.put(attachment));
}

export function getAttachment(id) {
  return runTransaction("readonly", (store) => store.get(id));
}

export function getAllAttachments() {
  return runTransaction("readonly", (store) => store.getAll());
}

export function deleteAttachment(id) {
  return runTransaction("readwrite", (store) => store.delete(id));
}

export async function keepAttachments(ids) {
  const keep = new Set(ids);
  const attachments = await getAllAttachments();
  const remove = attachments.filter((attachment) => !keep.has(attachment.id));
  if (remove.length === 0) return;
  await runTransaction("readwrite", (store) => {
    for (const attachment of remove) store.delete(attachment.id);
    return store.getAll();
  });
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("อ่านรูปเพื่อสำรองข้อมูลไม่สำเร็จ"));
    reader.readAsDataURL(blob);
  });
}

export function dataUrlToBlob(dataUrl) {
  const [header, encoded] = dataUrl.split(",", 2);
  const mimeType = header.match(/^data:(image\/(?:jpeg|png|webp));base64$/)?.[1];
  if (!mimeType || !encoded) throw new Error("ไฟล์สำรองมีรูปแบบรูปภาพไม่ถูกต้อง");
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: mimeType });
}
