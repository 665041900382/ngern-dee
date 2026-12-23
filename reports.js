import { isValidDate } from "./finance.js";

const STOP_WORDS = new Set([
  "ซื้อ", "จ่าย", "กิน", "ดื่ม", "ใช้", "กับ", "และ", "หรือ", "ที่", "ใน", "ของ", "เป็น",
  "เพื่อ", "สำหรับ", "จาก", "ไป", "มา", "บาท", "รายการ", "ร้าน", "ร้านค้า", "ค่า", "กลาง", "วัน",
  "ครั้ง", "อัน", "ชิ้น", "แก้ว", "จาน", "ถุง", "กล่อง", "ชุด", "มื้อ", "แล้ว", "มาก", "น้อย",
  "the", "and", "for", "from", "with", "buy", "bought",
]);

export function getReportRange(period, dateString) {
  if (!isValidDate(dateString) || !["weekly", "monthly"].includes(period)) {
    throw new Error("ช่วงรายงานหรือวันที่ไม่ถูกต้อง");
  }
  const [year, month, day] = dateString.split("-").map(Number);
  if (period === "monthly") {
    const startDate = `${year}-${String(month).padStart(2, "0")}-01`;
    const endDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return {
      startDate,
      endDate: `${year}-${String(month).padStart(2, "0")}-${String(endDay).padStart(2, "0")}`,
    };
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  const daysSinceMonday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - daysSinceMonday);
  const startDate = date.toISOString().slice(0, 10);
  date.setUTCDate(date.getUTCDate() + 6);
  return { startDate, endDate: date.toISOString().slice(0, 10) };
}

function extractTerms(text) {
  const normalized = text.toLocaleLowerCase("th").trim();
  if (!normalized) return [];
  const segments = typeof Intl.Segmenter === "function"
    ? [...new Intl.Segmenter("th", { granularity: "word" }).segment(normalized)]
      .filter((segment) => segment.isWordLike)
      .map((segment) => segment.segment)
    : normalized.split(/[\s,，、;；/|]+/);
  const terms = [];
  for (let index = 0; index < segments.length; index += 1) {
    const current = segments[index].replace(/[^\p{L}\p{M}\p{N}]/gu, "");
    const next = segments[index + 1]?.replace(/[^\p{L}\p{M}\p{N}]/gu, "");
    if (current === "น้ำ" && ["หวาน", "อัดลม"].includes(next)) {
      terms.push(`${current}${next}`);
      index += 1;
    } else {
      terms.push(current);
    }
  }
  return terms.filter((term) => term && !STOP_WORDS.has(term) && !/^\d+$/.test(term));
}

export function summarizeTransactions(transactions, startDate, endDate) {
  if (!isValidDate(startDate) || !isValidDate(endDate) || startDate > endDate) {
    throw new Error("ช่วงวันที่รายงานไม่ถูกต้อง");
  }
  const entries = transactions
    .filter((transaction) => transaction.date >= startDate && transaction.date <= endDate)
    .sort((left, right) => right.date.localeCompare(left.date) || (right.time || "").localeCompare(left.time || ""));
  const income = entries.filter((entry) => entry.type === "income").reduce((sum, entry) => sum + entry.amount, 0);
  const expenses = entries.filter((entry) => entry.type === "expense");
  const expense = expenses.reduce((sum, entry) => sum + entry.amount, 0);
  const categories = new Map();
  const items = new Map();
  for (const entry of expenses) {
    const category = categories.get(entry.category) || { name: entry.category, count: 0, amount: 0 };
    category.count += 1;
    category.amount += entry.amount;
    categories.set(entry.category, category);

    const terms = new Set(extractTerms(`${entry.description} ${entry.note || ""}`));
    for (const term of terms) {
      const item = items.get(term) || { name: term, count: 0, amount: 0 };
      item.count += 1;
      item.amount += entry.amount;
      items.set(term, item);
    }
  }
  const byAmount = (left, right) => right.amount - left.amount || right.count - left.count || left.name.localeCompare(right.name, "th");
  return {
    entries,
    income,
    expense,
    balance: income - expense,
    expenseCount: expenses.length,
    categories: [...categories.values()].sort(byAmount),
    items: [...items.values()].sort((left, right) => right.count - left.count || byAmount(left, right)),
  };
}
