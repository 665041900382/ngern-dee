import test from "node:test";
import assert from "node:assert/strict";
import { findSpendingReviewCandidates, suggestCategory } from "../assistant.js";

const categories = {
  income: ["เงินเดือน", "รายได้เสริม", "อื่น ๆ"],
  expense: ["อาหาร", "เดินทาง", "ที่อยู่อาศัย", "บิล/ค่าสาธารณูปโภค", "สุขภาพ", "ช้อปปิ้ง", "อื่น ๆ"],
};

test("suggests a matching category without changing the saved category", () => {
  const transaction = {
    type: "expense",
    category: "อื่น ๆ",
    description: "ค่าไฟบ้าน",
  };
  assert.equal(suggestCategory(transaction, categories), "บิล/ค่าสาธารณูปโภค");
  assert.equal(transaction.category, "อื่น ๆ");
  assert.equal(suggestCategory({ ...transaction, description: "รายการไม่ชัดเจน" }, categories), null);
});

test("identifies optional spending for review without making fixed savings claims", () => {
  const candidates = findSpendingReviewCandidates([
    { type: "expense", amount: 40, description: "ชานม", category: "อาหาร", date: "2026-12-01" },
    { type: "expense", amount: 50, description: "ชานม", category: "อาหาร", date: "2026-12-08" },
    { type: "expense", amount: 100, description: "ค่าเช่า", category: "ที่อยู่อาศัย", date: "2026-12-01" },
    { type: "income", amount: 500, description: "เงินเดือน", category: "เงินเดือน", date: "2026-12-01" },
  ]);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].count, 2);
  assert.equal(candidates[0].amount, 90);
  assert.match(candidates[0].suggestion, /ลดความถี่/);
});
