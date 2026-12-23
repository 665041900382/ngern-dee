import test from "node:test";
import assert from "node:assert/strict";
import { fetchNewsFeed } from "../news-feed.js";

const sampleXml = `<?xml version="1.0"?>
<rss><channel><item>
  <title><![CDATA[ธนาคารกลางประกาศอัตราดอกเบี้ยใหม่]]></title>
  <link>https://news.example.test/business/rate-update</link>
  <pubDate>Tue, 22 Dec 2026 10:00:00 GMT</pubDate>
  <source url="https://news.example.test">แหล่งข่าวตัวอย่าง</source>
  <description>ประกาศสำคัญเกี่ยวกับดอกเบี้ย</description>
</item></channel></rss>`;

test("fetches recent public headlines with source, original link, category, and priority", async () => {
  const result = await fetchNewsFeed({
    now: Date.parse("2026-12-23T00:00:00Z"),
    feeds: [{ name: "ตัวอย่าง", url: "https://news.example.test/feed", defaultCategory: "investment" }],
    fetchImpl: async () => new Response(sampleXml, { status: 200 }),
    logger: { warn() {} },
  });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].title, "ธนาคารกลางประกาศอัตราดอกเบี้ยใหม่");
  assert.equal(result.items[0].source, "แหล่งข่าวตัวอย่าง");
  assert.equal(result.items[0].url, "https://news.example.test/business/rate-update");
  assert.equal(result.items[0].category, "important");
  assert.equal(result.items[0].priority, true);
});

test("reports source failure instead of silently publishing an empty feed", async () => {
  await assert.rejects(fetchNewsFeed({
    feeds: [{ name: "ตัวอย่าง", url: "https://news.example.test/feed", defaultCategory: "technology" }],
    fetchImpl: async () => new Response("", { status: 503 }),
    logger: { warn() {} },
  }), /No news articles could be fetched/);
});
