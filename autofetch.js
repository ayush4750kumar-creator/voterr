const crypto = require("crypto");
const UA = { "User-Agent": "Mozilla/5.0 VoicePoll/1.0" };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const decode = s => (s || "").replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();

async function news(name) {
  const last = name.split(" ").pop().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const verbs = "says|said|asks|slams|attacks|hits out|warns|promises|announces|claims|urges|calls|vows|appeals|reacts|responds|assures|alleges|demands|targets|backs|defends|slammed|hits back|reiterates|lashes out";
  const speaker = new RegExp("^[A-Za-z.' ]{0,30}?\\b" + last + "\\b[^,:]{0,25}\\b(" + verbs + ")\\b", "i");
  const url = "https://news.google.com/rss/search?q=" + encodeURIComponent('"' + name + '" says') + "&hl=en-IN&gl=IN&ceid=IN:en";
  const xml = await (await fetch(url, { headers: UA })).text();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m => {
    const g = t => decode((m[1].match(new RegExp("<" + t + "[^>]*>([\\s\\S]*?)</" + t + ">")) || [])[1]);
    const source = g("source");
    let title = g("title");
    if (source && title.endsWith(" - " + source)) title = title.slice(0, -(source.length + 3));
    return { title, link: g("link"), source, date: g("pubDate") };
  }).filter(x => x.title && x.link && speaker.test(x.title) && !/(…|\.\.\.|\b(and|to|of|the|a|in|on|for|with|that|as)\s*)$/i.test(x.title.trim()) && x.title.length > 30).slice(0, 3);
}

async function photo(name) {
  const r = await fetch("https://en.wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(name.replace(/ /g, "_")), { headers: UA });
  if (!r.ok) return "";
  const j = await r.json();
  if (j.type === "disambiguation") return "";
  return (j.thumbnail && j.thumbnail.source) || "";
}

let running = false;
async function refresh(readDB, writeDB) {
  if (running) return;
  running = true;
  console.log("auto-refresh started");
  try {
    const ids = readDB().people.map(p => p.id);
    for (const id of ids) {
      try {
        const person = readDB().people.find(p => p.id === id);
        const [items, pic] = await Promise.all([
          news(person.name).catch(() => []),
          person.photoUrl ? Promise.resolve("") : photo(person.name).catch(() => "")
        ]);
        const db = readDB();
        const p = db.people.find(x => x.id === id);
        if (pic) p.photoUrl = pic;
        items.forEach(it => {
          const cid = "n-" + crypto.createHash("sha1").update(it.link).digest("hex").slice(0, 12);
          if (db.claims.some(c => c.id === cid)) return;
          db.claims.push({
            id: cid, personId: id, quote: it.title, sourceUrl: it.link,
            publisher: it.source, date: it.date, kind: "news",
            status: "approved", favor: 0, oppose: 0, voterIds: {}
          });
        });
        writeDB(db);
      } catch (e) { console.log("refresh failed for", id, String(e)); }
      await sleep(400);
    }
  } finally { running = false; console.log("auto-refresh done"); }
}
module.exports = { refresh };
