import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceDate,
  isValidDate,
  materializeDueOccurrences,
  parseDocumentText,
  validateBackup,
} from "../finance.js";

test("validates calendar dates, including leap days", () => {
  assert.equal(isValidDate("2024-02-29"), true);
  assert.equal(isValidDate("2025-02-29"), false);
  assert.equal(isValidDate("2025-13-01"), false);
});

test("monthly schedules preserve their original day across short months", () => {
  assert.equal(advanceDate("2025-01-31", "monthly", 31), "2025-02-28");
  assert.equal(advanceDate("2025-02-28", "monthly", 31), "2025-03-31");
});

test("creates due recurring entries once and advances the next date", () => {
  const rule = {
    id: "rent",
    type: "expense",
    amount: 8000,
    description: "ค่าเช่า",
    category: "ที่อยู่อาศัย",
    frequency: "monthly",
    nextDate: "2025-01-31",
    anchorDay: 31,
  };
  let id = 0;
  const first = materializeDueOccurrences([rule], [], "2025-03-31", () => `generated-${++id}`);
  assert.deepEqual(first.added.map((entry) => entry.occurrenceDate), ["2025-01-31", "2025-02-28", "2025-03-31"]);
  assert.equal(first.recurringRules[0].nextDate, "2025-04-30");

  const second = materializeDueOccurrences(first.recurringRules, first.transactions, "2025-03-31", () => `generated-${++id}`);
  assert.equal(second.added.length, 0);
  assert.equal(second.transactions.length, 3);
});

test("rejects malformed or duplicate recurring occurrences in backups", () => {
  const duplicate = {
    version: 1,
    categories: { income: ["เงินเดือน"], expense: ["อาหาร"] },
    recurringRules: [],
    transactions: [
      { id: "one", type: "expense", amount: 20, description: "กาแฟ", category: "อาหาร", date: "2025-01-01", recurringId: "coffee", occurrenceDate: "2025-01-01" },
      { id: "two", type: "expense", amount: 20, description: "กาแฟ", category: "อาหาร", date: "2025-01-01", recurringId: "coffee", occurrenceDate: "2025-01-01" },
    ],
  };
  assert.throws(() => validateBackup(duplicate), /รายการประจำซ้ำ/);
  assert.throws(() => validateBackup({ version: 1 }), /ไม่ถูกต้องหรือไม่รองรับ/);
});

test("extracts totals, Thai dates, merchant tax IDs, and VAT from receipts", () => {
  const parsed = parseDocumentText(`ร้านบ้านข้าว
วันที่ 22/12/2569
เลขประจำตัวผู้เสียภาษี 0105559123456
ยอดก่อนภาษี 100.00
ภาษีมูลค่าเพิ่ม 7.00
ยอดรวมทั้งสิ้น 107.00`, "receipt");
  assert.equal(parsed.description, "ร้านบ้านข้าว");
  assert.equal(parsed.date, "2026-12-22");
  assert.equal(parsed.amount, 107);
  assert.equal(parsed.subtotal, 100);
  assert.equal(parsed.vat, 7);
  assert.equal(parsed.merchantTaxId, "0105559123456");
});

test("chooses the final payable total from a receipt with subtotal, discount, and VAT", () => {
  const parsed = parseDocumentText(`ใบกำกับภาษีอย่างย่อ/ใบเสร็จรับเงิน
บริษัท โฟลว์แอคเคาท์ ทดสอบ จำกัด
เลขผู้เสียภาษี 0105558096348
ใบกำกับภาษีอย่างย่อ/ใบเสร็จรับเงิน CA2025020012
วันที่ 27/02/2025
50 เมล็ดกาแฟคั่วเข้ม 11,875.00
จำนวนรวม 50
รวมเป็นเงิน 12,500.00
ส่วนลด 625.00
จำนวนเงินหลังหักส่วนลด 11,875.00
ราคาไม่รวมภาษีมูลค่าเพิ่ม 11,098.13
ภาษีมูลค่าเพิ่ม 7% 776.87
รวมทั้งสิ้น 11,875.00`, "receipt");
  assert.equal(parsed.amount, 11875);
  assert.equal(parsed.date, "2025-02-27");
  assert.equal(parsed.merchantTaxId, "0105558096348");
  assert.equal(parsed.documentNumber, "CA2025020012");
  assert.equal(parsed.evidenceType, "receipt");
});

test("does not mistake invoice template numbers for a payable amount", () => {
  const parsed = parseDocumentText(`บริษัท อาร์ เค ที เอ็นจิเนียริ่ง แอนด์ เซอร์วิส จำกัด
เลขประจำตัวผู้เสียภาษีอากร 0135550035587
ใบกำกับภาษี / ใบส่งสินค้า
TAX INVOICE ORIGINAL / DELIVERY ORDER
สำนักงาน 102/80 หมู่ 3 จังหวัดปทุมธานี 12160
โทรศัพท์ 0-2979-0114
วันที่
เลขที่
รายการ DESCRIPTION จำนวน QUANTITY UNIT PRICE AMOUNT
รวมเงิน SUB TOTAL
ภาษีมูลค่าเพิ่ม VAT
จำนวนเงินรวมทั้งสิ้น TOTAL AMOUNT`, "receipt");
  assert.equal(parsed.amount, null);
  assert.equal(parsed.evidenceType, "full-tax-invoice");
  assert.equal(parsed.merchantTaxId, "0135550035587");
});

test("extracts transfer amount and suggests income for incoming transfer slips", () => {
  const parsed = parseDocumentText(`รายการโอนเงินสำเร็จ
ได้รับเงิน
วันที่ 3 ก.พ. 2569
จำนวนเงิน 1,250.00 บาท`, "transfer-slip");
  assert.equal(parsed.type, "income");
  assert.equal(parsed.amount, 1250);
  assert.equal(parsed.date, "2026-02-03");
  assert.equal(parsed.evidenceType, "transfer-slip");
});

test("extracts Thai abbreviated transfer date and time beneath success text", () => {
  const parsed = parseDocumentText(`โอนเงินสำเร็จ
26 ม.ค. 65 05:10 น.
จำนวน:
888.00 บาท`, "transfer-slip");
  assert.equal(parsed.date, "2022-01-26");
  assert.equal(parsed.time, "05:10");
  assert.equal(parsed.amount, 888);
});

test("uses the transfer amount instead of the fee or remaining balance", () => {
  const parsed = parseDocumentText(`ทำรายการสำเร็จ
จำนวน:
888.00 บาท
ค่าธรรมเนียม:
0.00 บาท
ยอดเงินคงเหลือ: 83,888.00 บาท`, "transfer-slip");
  assert.equal(parsed.amount, 888);
});

test("recognizes transfer slips from their text and keeps a small transfer amount over a large balance", () => {
  const parsed = parseDocumentText(`โอนเงินสำเร็จ
จำนวนเงิน 50.00 บาท ยอดเงินคงเหลือหลังทำรายการ 16,000.00 บาท
ค่าธรรมเนียม 0.00 บาท`, "receipt");
  assert.equal(parsed.amount, 50);
  assert.equal(parsed.evidenceType, "transfer-slip");
  assert.equal(parsed.type, "expense");
});

test("does not mistake a balance line for a transfer amount when the label is on a separate line", () => {
  const parsed = parseDocumentText(`โอนเงินสำเร็จ
จำนวนเงิน
50.00 บาท
ยอดเงินในบัญชีหลังทำรายการ
16,000.00 บาท`, "transfer-slip");
  assert.equal(parsed.amount, 50);
});

test("accepts valid optional transaction times and rejects malformed backup times", () => {
  const transaction = {
    id: "timed-entry",
    type: "expense",
    amount: 10,
    description: "กาแฟ",
    category: "อาหาร",
    date: "2026-12-23",
    time: "05:10",
  };
  const backup = {
    version: 2,
    transactions: [transaction],
    recurringRules: [],
    categories: { income: ["เงินเดือน"], expense: ["อาหาร"] },
  };
  assert.equal(validateBackup(backup).transactions[0].time, "05:10");
  assert.throws(() => validateBackup({
    ...backup,
    transactions: [{ ...transaction, time: "25:61" }],
  }), /ข้อมูลในไฟล์สำรองไม่ครบหรือไม่ถูกต้อง/);
});

test("normalizes Thai and OCR-confused digits in dates and reads branch numbers", () => {
  const parsed = parseDocumentText(`วันที่ ๓/๒/๒๕๖๙
สาขา 00012
ยอดรวม 25.00`, "receipt");
  assert.equal(parsed.date, "2026-02-03");
  assert.equal(parsed.merchantBranch, "00012");
  assert.equal(parsed.amount, 25);
});

test("validates tax evidence fields and linked receipt images in backups", () => {
  const backup = {
    version: 2,
    categories: { income: ["เงินเดือน"], expense: ["อาหาร"] },
    recurringRules: [],
    transactions: [{
      id: "meal",
      type: "expense",
      amount: 107,
      description: "ร้านบ้านข้าว",
      category: "อาหาร",
      date: "2026-12-22",
      note: "อาหารกลางวัน",
      evidenceType: "full-tax-invoice",
      documentId: "image-1",
    }],
    documents: [{
      id: "image-1",
      kind: "receipt",
      filename: "receipt.jpg",
      mimeType: "image/jpeg",
      createdAt: "2026-12-22T00:00:00.000Z",
      imageDataUrl: "data:image/jpeg;base64,AA==",
    }],
  };
  assert.equal(validateBackup(backup).documents.length, 1);
  assert.throws(() => validateBackup({ ...backup, documents: [] }), /เอกสารแนบซ้ำหรือไม่ครบ/);
});

test("migrates existing version-one backups without losing transactions", () => {
  const migrated = validateBackup({
    version: 1,
    transactions: [{
      id: "old-entry",
      type: "expense",
      amount: 25,
      description: "กาแฟ",
      category: "อาหาร",
      date: "2025-01-02",
    }],
    recurringRules: [],
    categories: { income: ["เงินเดือน"], expense: ["อาหาร"] },
  });
  assert.equal(migrated.version, 2);
  assert.equal(migrated.transactions[0].description, "กาแฟ");
  assert.deepEqual(migrated.documents, []);
});
