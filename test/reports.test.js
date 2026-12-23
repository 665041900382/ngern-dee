import test from "node:test";
import assert from "node:assert/strict";
import { getReportRange, summarizeTransactions } from "../reports.js";

test("builds Monday-to-Sunday weekly and calendar-month ranges", () => {
  assert.deepEqual(getReportRange("weekly", "2026-12-23"), {
    startDate: "2026-12-21",
    endDate: "2026-12-27",
  });
  assert.deepEqual(getReportRange("monthly", "2024-02-13"), {
    startDate: "2024-02-01",
    endDate: "2024-02-29",
  });
  assert.throws(() => getReportRange("yearly", "2024-02-13"), /ช่วงรายงานหรือวันที่ไม่ถูกต้อง/);
});

test("summarizes totals, top categories, and item mentions without counting units", () => {
  const report = summarizeTransactions([
    { id: "income", type: "income", amount: 300, description: "เงินเดือน", category: "เงินเดือน", date: "2026-12-22" },
    { id: "drink-1", type: "expense", amount: 30, description: "น้ำหวาน", note: "ซื้อ 2 แก้ว", category: "อาหาร", date: "2026-12-22" },
    { id: "meal", type: "expense", amount: 55, description: "ข้าว", note: "น้ำหวาน", category: "อาหาร", date: "2026-12-23" },
    { id: "outside", type: "expense", amount: 200, description: "ค่าเดินทาง", category: "เดินทาง", date: "2026-12-28" },
  ], "2026-12-21", "2026-12-27");

  assert.equal(report.income, 300);
  assert.equal(report.expense, 85);
  assert.equal(report.balance, 215);
  assert.equal(report.expenseCount, 2);
  assert.deepEqual(report.categories.map(({ name, count, amount }) => ({ name, count, amount })), [
    { name: "อาหาร", count: 2, amount: 85 },
  ]);
  assert.deepEqual(report.items.find(({ name }) => name === "น้ำหวาน"), {
    name: "น้ำหวาน",
    count: 2,
    amount: 85,
  });
  assert.equal(report.entries.some(({ id }) => id === "outside"), false);
});
