import { createHash } from "node:crypto";

const FEEDS = [
  { name: "Thailand Business News", url: "https://www.thailand-business-news.com/feed", defaultCategory: "investment" },
  { name: "Bangkok Post Business", url: "https://www.bangkokpost.com/rss/data/business.xml", defaultCategory: "investment" },
  { name: "Techsauce", url: "https://techsauce.co/feed/", defaultCategory: "technology" },
  { name: "TechCrunch", url: "https://techcrunch.com/feed/", defaultCategory: "technology" },
];
const MAX_ITEMS_PER_FEED = 24;
const MAX_AGE_DAYS = 30;

function decodeXml(value) {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function readElement(block, tag) {
  const expression = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i");
  return block.match(expression)?.[1] || "";
}

function readLink(block) {
  const atomLink = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i)?.[1];
  const rssLink = readElement(block, "link").trim();
  return decodeXml(atomLink || rssLink);
}

function classify(title, description, fallback) {
  const text = `${title} ${description}`.toLocaleLowerCase("th");
  if (/เทคโนโลยี|เทคโนโลยี|ปัญญาประดิษฐ์|ไซเบอร์|สตาร์ทอัป|technology|artificial intelligence|\bai\b|cybersecurity|startup/i.test(text)) {
    return "technology";
  }
  if (/ประกาศสำคัญ|ด่วน|เตือนภัย|ฉุกเฉิน|ความปลอดภัย|fraud|scam|cyber attack|emergency|breaking/i.test(text)) {
    return "important";
  }
  return fallback;
}

function isPriority(title, description) {
  return /ด่วน|ประกาศสำคัญ|เตือนภัย|ฉุกเฉิน|ดอกเบี้ย|อัตราดอกเบี้ย|ธนาคารกลาง|กฎหมาย|ภาษี|ตลาดหุ้น|ตลาดหลักทรัพย์|เงินเฟ้อ|recession|interest rate|central bank|regulation|tax|market crash|inflation|security breach|data breach|breaking/i
    .test(`${title} ${description}`);
}

function parseFeed(xml, feed, now = Date.now()) {
  const blocks = [...xml.matchAll(/<(item|entry)\b[^>]*>[\s\S]*?<\/\1>/gi)].map(([block]) => block);
  const oldest = now - MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  return blocks.slice(0, MAX_ITEMS_PER_FEED).flatMap((block) => {
    const title = decodeXml(readElement(block, "title"));
    const url = readLink(block);
    if (!title || !url) return [];
    let parsedUrl;
    try {
      parsedUrl = new URL(url);
    } catch {
      return [];
    }
    if (parsedUrl.protocol !== "https:") return [];
    const sourceTag = block.match(/<source\b([^>]*)>([\s\S]*?)<\/source>/i);
    const sourceName = sourceTag ? decodeXml(sourceTag[2]) : feed.name;
    const publishedText = decodeXml(readElement(block, "pubDate") || readElement(block, "published") || readElement(block, "updated"));
    const publishedMs = Date.parse(publishedText);
    if (Number.isFinite(publishedMs) && publishedMs < oldest) return [];
    const publishedAt = Number.isFinite(publishedMs) ? new Date(publishedMs).toISOString() : null;
    const description = decodeXml(readElement(block, "description") || readElement(block, "summary"));
    const id = createHash("sha256").update(parsedUrl.href).digest("hex").slice(0, 20);
    return [{
      id,
      title,
      source: sourceName || feed.name,
      url: parsedUrl.href,
      publishedAt,
      category: classify(title, description, feed.defaultCategory),
      priority: isPriority(title, description),
    }];
  });
}

export async function fetchNewsFeed({
  feeds = FEEDS,
  fetchImpl = fetch,
  now = Date.now(),
  logger = console,
} = {}) {
  const items = [];
  const failures = [];
  for (const feed of feeds) {
    try {
      const response = await fetchImpl(feed.url, {
        headers: { "user-agent": "NgernDeeNews/1.0 (public RSS headlines)" },
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      items.push(...parseFeed(await response.text(), feed, now));
    } catch (error) {
      failures.push(`${feed.name}: ${error.message}`);
    }
  }
  if (failures.length) logger.warn(`News sources unavailable: ${failures.join("; ")}`);
  const deduplicated = [...new Map(items.map((item) => [item.id, item])).values()]
    .sort((left, right) => (Date.parse(right.publishedAt || "") || 0) - (Date.parse(left.publishedAt || "") || 0))
    .slice(0, 60);
  if (!deduplicated.length) {
    throw new Error(`No news articles could be fetched. ${failures.join("; ") || "All feeds returned no recent articles."}`);
  }
  return {
    fetchedAt: new Date(now).toISOString(),
    items: deduplicated,
    warnings: failures,
  };
}

export const NEWS_FEEDS = FEEDS;
