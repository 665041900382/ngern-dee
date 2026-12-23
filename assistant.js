const CATEGORY_RULES = [
  { type: "expense", category: "บิล/ค่าสาธารณูปโภค", terms: ["ค่าไฟ", "ค่าไฟฟ้า", "ค่าน้ำประปา", "ค่าโทรศัพท์", "ค่าอินเทอร์เน็ต", "อินเทอร์เน็ต", "wifi", "internet", "electricity", "utility", "phone bill"] },
  { type: "expense", category: "ที่อยู่อาศัย", terms: ["ค่าเช่า", "rent", "ที่พัก"] },
  { type: "expense", category: "เดินทาง", terms: ["ค่าเดินทาง", "รถเมล์", "รถไฟ", "รถไฟฟ้า", "แท็กซี่", "แท็กซี่", "น้ำมัน", "ทางด่วน", "ที่จอดรถ", "bts", "mrt", "grab", "bolt", "taxi", "fuel", "parking"] },
  { type: "expense", category: "สุขภาพ", terms: ["ยา", "หมอ", "โรงพยาบาล", "คลินิก", "ตรวจสุขภาพ", "ยา", "pharmacy", "hospital", "clinic"] },
  { type: "expense", category: "ช้อปปิ้ง", terms: ["เสื้อ", "รองเท้า", "เครื่องสำอาง", "ช้อป", "ซื้อของ", "ออนไลน์", "shopping", "clothes", "shoes"] },
  { type: "expense", category: "อาหาร", terms: ["ข้าว", "อาหาร", "น้ำหวาน", "กาแฟ", "ชา", "ชานม", "ขนม", "ก๋วยเตี๋ยว", "ร้านอาหาร", "food", "coffee", "meal", "drink", "snack"] },
  { type: "income", category: "เงินเดือน", terms: ["เงินเดือน", "salary", "payroll"] },
  { type: "income", category: "รายได้เสริม", terms: ["ฟรีแลนซ์", "งานเสริม", "ขายของ", "ค่าจ้าง", "freelance", "side job"] },
];

const DISCRETIONARY_TERMS = [
  "น้ำหวาน", "ชานม", "กาแฟ", "ขนม", "เดลิเวอรี", "delivery", "ของหวาน",
  "ช้อป", "ช้อปปิ้ง", "shopping", "สตรีมมิง", "subscription", "netflix", "เกม", "game",
];

export function suggestCategory(transaction, categories) {
  const text = `${transaction.description || ""} ${transaction.note || ""}`.toLocaleLowerCase("th");
  const rule = CATEGORY_RULES.find((candidate) => (
    candidate.type === transaction.type
    && candidate.terms.some((term) => text.includes(term))
    && categories[transaction.type].includes(candidate.category)
  ));
  return rule?.category && rule.category !== transaction.category ? rule.category : null;
}

export function findSpendingReviewCandidates(transactions, { limit = 5 } = {}) {
  const groups = new Map();
  for (const transaction of transactions) {
    if (transaction.type !== "expense") continue;
    const text = `${transaction.description || ""} ${transaction.note || ""}`.toLocaleLowerCase("th");
    const discretionary = transaction.category === "ช้อปปิ้ง"
      || DISCRETIONARY_TERMS.some((term) => text.includes(term));
    if (!discretionary) continue;
    const key = `${transaction.category}:${transaction.description.trim().toLocaleLowerCase("th")}`;
    const candidate = groups.get(key) || {
      description: transaction.description || transaction.category,
      category: transaction.category,
      count: 0,
      amount: 0,
      lastDate: transaction.date,
    };
    candidate.count += 1;
    candidate.amount += transaction.amount;
    if (transaction.date > candidate.lastDate) candidate.lastDate = transaction.date;
    groups.set(key, candidate);
  }
  return [...groups.values()]
    .sort((left, right) => right.amount - left.amount || right.count - left.count || left.description.localeCompare(right.description, "th"))
    .slice(0, limit)
    .map((candidate) => ({
      ...candidate,
      suggestion: candidate.count > 1 ? "ลองลดความถี่หรือกำหนดงบต่อสัปดาห์" : "ลองทบทวนว่ารายการนี้ลดหรือเลื่อนออกไปได้หรือไม่",
    }));
}
