export const DEFAULT_CATEGORIES = {
  income: ["เงินเดือน", "รายได้เสริม", "ของขวัญ", "อื่น ๆ"],
  expense: ["อาหาร", "เดินทาง", "ที่อยู่อาศัย", "บิล/ค่าสาธารณูปโภค", "สุขภาพ", "ช้อปปิ้ง", "อื่น ๆ"],
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const VALID_TYPES = new Set(["income", "expense"]);
const VALID_FREQUENCIES = new Set(["weekly", "monthly", "yearly"]);
const VALID_DOCUMENT_KINDS = new Set(["receipt", "transfer-slip"]);
const VALID_EVIDENCE_TYPES = new Set(["receipt", "full-tax-invoice", "e-tax-invoice", "transfer-slip", "other"]);

export function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isValidDate(value) {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function isValidTime(value) {
  if (typeof value !== "string" || !/^\d{2}:\d{2}$/.test(value)) return false;
  const [hours, minutes] = value.split(":").map(Number);
  return hours <= 23 && minutes <= 59;
}

export function advanceDate(dateString, frequency, anchorDay) {
  if (!isValidDate(dateString) || !VALID_FREQUENCIES.has(frequency)) {
    throw new Error("วันที่หรือความถี่ของรายการประจำไม่ถูกต้อง");
  }
  const [year, month, day] = dateString.split("-").map(Number);
  const current = new Date(Date.UTC(year, month - 1, day));
  if (frequency === "weekly") current.setUTCDate(current.getUTCDate() + 7);
  if (frequency === "monthly") {
    const intendedDay = anchorDay ?? day;
    const nextMonth = new Date(Date.UTC(year, month, 1));
    const lastDay = new Date(Date.UTC(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth() + 1, 0)).getUTCDate();
    nextMonth.setUTCDate(Math.min(intendedDay, lastDay));
    current.setTime(nextMonth.getTime());
  }
  if (frequency === "yearly") {
    const intendedDay = anchorDay ?? day;
    const lastDay = new Date(Date.UTC(year + 1, month, 0)).getUTCDate();
    current.setUTCFullYear(year + 1, month - 1, Math.min(intendedDay, lastDay));
  }
  return current.toISOString().slice(0, 10);
}

export function materializeDueOccurrences(recurringRules, transactions, today, makeId = () => crypto.randomUUID()) {
  if (!isValidDate(today)) throw new Error("วันที่ปัจจุบันไม่ถูกต้อง");
  const existing = new Set(
    transactions
      .filter((transaction) => transaction.recurringId && transaction.occurrenceDate)
      .map((transaction) => `${transaction.recurringId}:${transaction.occurrenceDate}`),
  );
  const added = [];
  const updatedRules = recurringRules.map((rule) => {
    let nextDate = rule.nextDate;
    const anchorDay = rule.anchorDay ?? Number(nextDate.slice(-2));
    let generated = 0;
    while (nextDate <= today) {
      const occurrenceKey = `${rule.id}:${nextDate}`;
      if (!existing.has(occurrenceKey)) {
        added.push({
          id: makeId(),
          type: rule.type,
          amount: rule.amount,
          description: rule.description,
          category: rule.category,
          date: nextDate,
          recurringId: rule.id,
          occurrenceDate: nextDate,
        });
        existing.add(occurrenceKey);
      }
      nextDate = advanceDate(nextDate, rule.frequency, anchorDay);
      generated += 1;
      if (generated > 10000) throw new Error("ช่วงวันที่ของรายการประจำยาวเกินไป");
    }
    return { ...rule, nextDate };
  });
  return { recurringRules: updatedRules, transactions: [...transactions, ...added], added };
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateTransaction(value) {
  return isRecord(value)
    && typeof value.id === "string"
    && VALID_TYPES.has(value.type)
    && Number.isFinite(value.amount)
    && value.amount > 0
    && typeof value.description === "string"
    && typeof value.category === "string"
    && isValidDate(value.date)
    && (value.time === undefined || isValidTime(value.time))
    && (value.note === undefined || typeof value.note === "string")
    && (value.evidenceType === undefined || VALID_EVIDENCE_TYPES.has(value.evidenceType))
    && (value.merchantTaxId === undefined || typeof value.merchantTaxId === "string")
    && (value.merchantBranch === undefined || typeof value.merchantBranch === "string")
    && (value.documentNumber === undefined || typeof value.documentNumber === "string")
    && (value.subtotal === undefined || (Number.isFinite(value.subtotal) && value.subtotal >= 0))
    && (value.vat === undefined || (Number.isFinite(value.vat) && value.vat >= 0))
    && (value.documentId === undefined || typeof value.documentId === "string")
    && (value.recurringId === undefined || typeof value.recurringId === "string")
    && (value.occurrenceDate === undefined || isValidDate(value.occurrenceDate));
}

function validateRule(value) {
  return isRecord(value)
    && typeof value.id === "string"
    && VALID_TYPES.has(value.type)
    && Number.isFinite(value.amount)
    && value.amount > 0
    && typeof value.description === "string"
    && typeof value.category === "string"
    && VALID_FREQUENCIES.has(value.frequency)
    && isValidDate(value.nextDate)
    && Number.isInteger(value.anchorDay)
    && value.anchorDay >= 1
    && value.anchorDay <= 31;
}

export function validateBackup(value) {
  if (!isRecord(value) || ![1, 2].includes(value.version) || !Array.isArray(value.transactions)
    || !Array.isArray(value.recurringRules) || !isRecord(value.categories)
    || (value.documents !== undefined && !Array.isArray(value.documents))) {
    throw new Error("ไฟล์สำรองไม่ถูกต้องหรือไม่รองรับ");
  }
  const documents = value.documents || [];
  if (!value.transactions.every(validateTransaction)
    || !value.recurringRules.every(validateRule)
    || !documents.every((document) => isRecord(document)
      && typeof document.id === "string"
      && VALID_DOCUMENT_KINDS.has(document.kind)
      && typeof document.filename === "string"
      && typeof document.mimeType === "string"
      && document.mimeType.startsWith("image/")
      && typeof document.createdAt === "string"
      && (document.imageDataUrl === undefined
        || (typeof document.imageDataUrl === "string"
          && document.imageDataUrl.length <= 22_000_000
          && document.imageDataUrl.startsWith(`data:${document.mimeType};base64,`)
          && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(document.imageDataUrl))))
    || !["income", "expense"].every((type) =>
      Array.isArray(value.categories[type])
      && value.categories[type].every((category) => typeof category === "string" && category.trim().length > 0))) {
    throw new Error("ข้อมูลในไฟล์สำรองไม่ครบหรือไม่ถูกต้อง");
  }
  const documentIds = new Set(documents.map((document) => document.id));
  if (documentIds.size !== documents.length
    || value.transactions.some((transaction) => transaction.documentId && !documentIds.has(transaction.documentId))) {
    throw new Error("ไฟล์สำรองมีเอกสารแนบซ้ำหรือไม่ครบ");
  }
  const occurrenceKeys = new Set();
  for (const transaction of value.transactions) {
    if (!transaction.recurringId || !transaction.occurrenceDate) continue;
    const key = `${transaction.recurringId}:${transaction.occurrenceDate}`;
    if (occurrenceKeys.has(key)) throw new Error("ไฟล์สำรองมีรายการประจำซ้ำ");
    occurrenceKeys.add(key);
  }
  return {
    version: 2,
    transactions: value.transactions,
    recurringRules: value.recurringRules,
    categories: { income: [...value.categories.income], expense: [...value.categories.expense] },
    documents,
  };
}

function parseAmount(value) {
  const amount = Number(value.replace(/,/g, ""));
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function amountCandidates(line) {
  return [...line.matchAll(/(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?/g)]
    .map((match) => parseAmount(match[0]))
    .filter((amount) => amount !== null && amount < 1_000_000_000);
}

function parseTransferAmount(lines) {
  const amountLabelPattern = /จำนวน(?:เงิน)?|ยอด(?:เงิน)?โอน|ยอดที่โอน|จำนวนที่โอน|transfer\s*amount|amount(?:\s*(?:sent|received|transferred))?/i;
  const excludedLinePattern = /ยอดเงินคงเหลือ|ยอดคงเหลือ|คงเหลือ|เงินในบัญชี|ยอดเงินในบัญชี|balance|ค่าธรรมเนียม|ค่าบริการ|\bfee\b/i;
  const labeledIndex = lines.findLastIndex((line) => amountLabelPattern.test(line) && !/ค่าธรรมเนียม|ค่าบริการ|\bfee\b/i.test(line));
  if (labeledIndex >= 0) {
    const labeledLine = lines[labeledIndex];
    const labelIndex = labeledLine.search(amountLabelPattern);
    const afterLabel = labeledLine.slice(labelIndex).split(excludedLinePattern, 1)[0];
    const labeledAmount = amountCandidates(afterLabel)[0];
    if (labeledAmount) return labeledAmount;
    for (const line of lines.slice(labeledIndex + 1, labeledIndex + 3)) {
      if (excludedLinePattern.test(line) || amountLabelPattern.test(line)) break;
      const amount = amountCandidates(line)[0];
      if (amount) return amount;
    }
  }
  const currencyLine = lines.find((line) => (
    !looksLikeDateLine(line)
    && !excludedLinePattern.test(line)
    && /บาท|THB|฿/i.test(line)
    && amountCandidates(line).length > 0
  ));
  return currencyLine ? amountCandidates(currencyLine).at(-1) : null;
}

function parseReceiptAmount(lines) {
  const excludedLinePattern = /ก่อนภาษี|ไม่รวมภาษี|subtotal|sub[\s-]*total|vat|ภาษีมูลค่าเพิ่ม|ภาษี\b|ส่วนลด|discount|ราคาต่อหน่วย|ราคาสินค้า|unit\s*price|จำนวนสินค้า|quantity|เงินทอน|change|ยอดเงินคงเหลือ|ยอดคงเหลือ|เงินในบัญชี|balance/i;
  const totalLabels = [
    /ยอด(?:เงิน)?(?:ที่)?(?:ต้อง)?ชำระ|ยอดสุทธิ|ยอดรวมทั้งสิ้น|จำนวนเงินรวมทั้งสิ้น|จำนวนเงินที่ชำระ|ชำระเงินแล้ว|grand\s*total|total\s*amount|amount\s*due|total\s*due|net\s*total|payment\s*amount/i,
    /รวมทั้งสิ้น|รวมทั้งหมด|รวมเป็นเงิน|รวมเงิน|ยอดรวม|total/i,
  ];
  for (const labels of totalLabels) {
    const index = lines.findLastIndex((line) => labels.test(line) && !excludedLinePattern.test(line));
    if (index < 0) continue;

    const line = lines[index];
    const labelIndex = line.search(labels);
    const afterLabel = line.slice(labelIndex).split(/ยอดเงินคงเหลือ|ยอดคงเหลือ|เงินในบัญชี|balance/i, 1)[0];
    const amount = amountCandidates(afterLabel).at(-1);
    if (amount) return amount;

    for (const nextLine of lines.slice(index + 1, index + 3)) {
      if (excludedLinePattern.test(nextLine) || totalLabels.some((pattern) => pattern.test(nextLine))) break;
      const nextAmount = amountCandidates(nextLine).at(-1);
      if (nextAmount) return nextAmount;
    }
  }

  return null;
}

function isTransferSlipText(text) {
  return /โอนเงินสำเร็จ|รายการโอนเงิน|สลิปโอนเงิน|รับโอน|เงินเข้าบัญชี|โอนเข้า|transfer\s*successful|transfer\s*slip|incoming\s*transfer/i.test(text);
}

function isFullTaxInvoiceText(text) {
  return /ใบกำกับภาษี|tax\s*invoice/i.test(text)
    && !/ใบกำกับภาษีอย่างย่อ|ใบกำกับภาษี\s*ย่อ|abbreviated\s*tax\s*invoice|simplified\s*tax\s*invoice/i.test(text);
}

function looksLikeDateLine(line) {
  return /\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}/.test(line)
    || /\d{1,2}\s*(?:ม\.ค\.|มกราคม|ก\.พ\.|กุมภาพันธ์|มี\.ค\.|มีนาคม|เม\.ย\.|เมษายน|พ\.ค\.|พฤษภาคม|มิ\.ย\.|มิถุนายน|ก\.ค\.|กรกฎาคม|ส\.ค\.|สิงหาคม|ก\.ย\.|กันยายน|ต\.ค\.|ตุลาคม|พ\.ย\.|พฤศจิกายน|ธ\.ค\.|ธันวาคม)\s*\d{2,4}/.test(line);
}

function normalizeOcrDigits(text) {
  const thaiDigits = "๐๑๒๓๔๕๖๗๘๙";
  return text.replace(/[๐-๙Oo]/g, (character) => {
    if (character === "O" || character === "o") return "0";
    return String(thaiDigits.indexOf(character));
  });
}

function parseDateFromText(text) {
  const normalizedText = normalizeOcrDigits(text);
  const lines = normalizedText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const successIndex = lines.findLastIndex((line) => /โอนเงินสำเร็จ|รายการโอนเงินสำเร็จ|transfer\s*successful|transaction\s*completed/i.test(line));
  const dateAfterSuccess = successIndex >= 0
    ? lines.slice(successIndex + 1, successIndex + 4).find(looksLikeDateLine)
    : undefined;
  const dateLine = dateAfterSuccess
    || lines.find((line) => /วันที่|date/i.test(line) && looksLikeDateLine(line))
    || lines.find(looksLikeDateLine);
  const numericDate = dateLine?.match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/)
    || normalizedText.match(/(?:^|\D)(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})(?!\d)/)
    || dateLine?.match(/(\d{1,2})\D{1,3}(\d{1,2})\D{1,3}(\d{2,4})/);
  if (numericDate) {
    let [, first, second, yearText] = numericDate;
    let day = Number(first);
    let month = Number(second);
    let year = Number(yearText);
    if (day > 31) {
      [year, month, day] = [day, Number(first), Number(second)];
    }
    if (year < 100) year += year >= 50 ? 2500 : 2000;
    if (year >= 2400) year -= 543;
    if (year < 1900 || year > 2200) return null;
    const isoDate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (isValidDate(isoDate)) return isoDate;
  }

  const thaiMonths = new Map([
    ["ม.ค.", 1], ["มกราคม", 1], ["ก.พ.", 2], ["กุมภาพันธ์", 2], ["มี.ค.", 3], ["มีนาคม", 3],
    ["เม.ย.", 4], ["เมษายน", 4], ["พ.ค.", 5], ["พฤษภาคม", 5], ["มิ.ย.", 6], ["มิถุนายน", 6],
    ["ก.ค.", 7], ["กรกฎาคม", 7], ["ส.ค.", 8], ["สิงหาคม", 8], ["ก.ย.", 9], ["กันยายน", 9],
    ["ต.ค.", 10], ["ตุลาคม", 10], ["พ.ย.", 11], ["พฤศจิกายน", 11], ["ธ.ค.", 12], ["ธันวาคม", 12],
  ]);
  for (const [monthText, month] of thaiMonths) {
    const match = normalizedText.match(new RegExp(`(\\d{1,2})\\s*${monthText.replaceAll(".", "\\.")}\\s*(\\d{2,4})`));
    if (!match) continue;
    let year = Number(match[2]);
    if (year < 100) year += 2500;
    if (year >= 2400) year -= 543;
    if (year < 1900 || year > 2200) return null;
    const isoDate = `${year}-${String(month).padStart(2, "0")}-${String(Number(match[1])).padStart(2, "0")}`;
    if (isValidDate(isoDate)) return isoDate;
  }
  return null;
}

function parseTimeFromText(text) {
  const normalizedText = normalizeOcrDigits(text);
  const lines = normalizedText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const successIndex = lines.findLastIndex((line) => /โอนเงินสำเร็จ|รายการโอนเงินสำเร็จ|transfer\s*successful|transaction\s*completed/i.test(line));
  const nearbyLines = successIndex >= 0 ? lines.slice(successIndex, successIndex + 3) : [];
  const candidates = [...nearbyLines, ...lines.filter((line) => !nearbyLines.includes(line))];
  for (const line of candidates) {
    const match = line.match(/(?:^|\D)([01]?\d|2[0-3])[:：.]([0-5]\d)(?:[:：.]([0-5]\d))?\s*(?:น\.?|นาฬิกา)?/i);
    if (match) return `${String(Number(match[1])).padStart(2, "0")}:${match[2]}`;
  }
  return null;
}

export function parseDocumentText(text, kind) {
  if (typeof text !== "string" || !VALID_DOCUMENT_KINDS.has(kind)) {
    throw new Error("อ่านข้อความหรือชนิดเอกสารไม่ถูกต้อง");
  }
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const transfer = kind === "transfer-slip" || isTransferSlipText(text);
  const amount = transfer
    ? parseTransferAmount(lines)
    : parseReceiptAmount(lines);
  const recipientLine = transfer
    ? lines.find((line) => /(?:ผู้รับ|ชื่อบัญชีปลายทาง|to\s*account)\s*[:：-]?\s*\S+/i.test(line))
    : undefined;
  const taxIdMatch = text.match(/(?:เลขประจำตัวผู้เสียภาษี(?:อากร)?|tax\s*id|taxpayer\s*id)?\s*[:#-]?\s*(\d(?:[\s-]?\d){12})(?!\d)/i);
  const branchMatch = text.match(/(?:สาขา|branch)\s*(?:ที่)?\s*[:#-]?\s*([0-9]{1,6})/i);
  const invoiceLine = lines.find((line) => /(?:เลขที่|invoice|receipt\s*(?:no|number))/i.test(line));
  const invoiceNumber = invoiceLine
    ?.match(/(?:เลขที่|invoice(?:\s*(?:no|number))?|receipt\s*(?:no|number))\s*[:#-]?\s*([A-Z0-9][A-Z0-9/-]{2,30})/i)?.[1]
    || lines
      .filter((line) => /ใบกำกับภาษี|ใบเสร็จรับเงิน|tax\s*invoice/i.test(line))
      .map((line) => line.match(/\b([A-Z]{1,5}\d[A-Z0-9/-]{2,30})\b/i)?.[1])
      .find(Boolean)
    || "";
  const findLabeledAmount = (pattern) => {
    const line = lines.findLast((candidate) => pattern.test(candidate) && amountCandidates(candidate).length > 0);
    return line ? amountCandidates(line).at(-1) : null;
  };
  const incoming = transfer && /ได้รับเงิน|รับโอน|เงินเข้าบัญชี|โอนเข้า|incoming\s*transfer|received/i.test(text);
  const descriptionLine = recipientLine?.replace(/.*?(?:ผู้รับ|ชื่อบัญชีปลายทาง|to\s*account)\s*[:：-]?\s*/i, "")
    || lines.find((line) => !looksLikeDateLine(line)
      && !/\d{8,}|(?:ยอด|รวม|total|amount|vat|tax|วันที่|เวลา|date|ref|เลขที่|รายการโอนเงินสำเร็จ|โอนเงินสำเร็จ|transfer\s*successful|transaction\s*completed)/i.test(line));
  return {
    type: incoming ? "income" : "expense",
    evidenceType: transfer ? "transfer-slip" : isFullTaxInvoiceText(text) ? "full-tax-invoice" : "receipt",
    amount,
    date: parseDateFromText(text),
    time: transfer ? parseTimeFromText(text) : null,
    description: descriptionLine?.slice(0, 100) || (transfer ? "โอนเงิน" : ""),
    note: transfer ? "สลิปโอนเงิน — โปรดตรวจสอบผู้รับและวัตถุประสงค์" : "",
    merchantTaxId: taxIdMatch?.[1].replace(/\D/g, "") || "",
    merchantBranch: branchMatch?.[1] || "",
    documentNumber: invoiceNumber,
    subtotal: findLabeledAmount(/(?:ก่อนภาษี|มูลค่าสินค้า|subtotal|net\s*amount)/i),
    vat: findLabeledAmount(/\bvat\b|ภาษีมูลค่าเพิ่ม/i),
  };
}
