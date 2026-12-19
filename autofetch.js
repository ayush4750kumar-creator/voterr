const crypto = require("crypto");
const UA = { "User-Agent": "Mozilla/5.0 VoicePoll/1.0" };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const decode = s => (s || "").replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();

async function news(name) {
  const parts = name.replace(/[.']/g, "").split(" ").filter(w => w.length > 2);
  const last = parts[parts.length - 1].toLowerCase();
  const first = parts[0].toLowerCase();
  const verbs = /\b(says?|said|asks?|slams?|slammed|attacks?|warns?|promises?|announces?|claims?|urges?|calls?|vows?|appeals?|reacts?|responds?|assures?|alleges?|demands?|targets?|backs?|defends?|hits? (out|back)|reiterates?|lashes? out|remarks?|tells?|stresses|asserts|insists|hails|criticises|criticizes)\b/i;
  const url = "https://news.google.com/rss/search?q=" + encodeURIComponent('"' + name + '" says') + "&hl=en-IN&gl=IN&ceid=IN:en";
  const xml = await (await fetch(url, { headers: UA })).text();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m => {
    const g = t => decode((m[1].match(new RegExp("<" + t + "[^>]*>([\\s\\S]*?)</" + t + ">")) || [])[1]);
    const source = g("source");
    let title = g("title");
    if (source && title.endsWith(" - " + source)) title = title.slice(0, -(source.length + 3));
    return { title, link: g("link"), source, date: g("pubDate") };
  }).filter(x => {
    if (!x.title || !x.link || x.title.length < 30) return false;
    if (/(…|\.\.\.)\s*$/.test(x.title)) return false;
    const head = x.title.toLowerCase().slice(0, 45);
    return (head.includes(last) || head.includes(first)) && verbs.test(x.title);
  }).slice(0, 5);
}

async function photo(name) {
  const r = await fetch("https://en.wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(name.replace(/ /g, "_")), { headers: UA });
  if (!r.ok) return "";
  const j = await r.json();
  if (j.type === "disambiguation") return "";
  return (j.thumbnail && j.thumbnail.source) || "";
}

let running = false;
async function one(id, readDB, writeDB) {
  try {
    const person = readDB().people.find(p => p.id === id);
    const [items, pic] = await Promise.all([
      news(person.name).catch(e => { console.log("news failed", person.name, String(e)); return []; }),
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
    console.log("fetched", person.name, items.length);
  } catch (e) { console.log("refresh failed for", id, String(e)); }
}
async function refresh(readDB, writeDB) {
  if (running) return;
  running = true;
  console.log("auto-refresh started");
  try {
    const ids = readDB().people.map(p => p.id);
    for (let i = 0; i < ids.length; i += 4) {
      await Promise.all(ids.slice(i, i + 4).map(id => one(id, readDB, writeDB)));
      await sleep(300);
    }
  } finally { running = false; console.log("auto-refresh done"); }
}
module.exports = { refresh };
