const crypto = require("crypto");
const UA = { "User-Agent": "Mozilla/5.0 VoicePoll/1.0" };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const decode = s => (s || "").replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();

const SPEECH = "says|said|warns|warned|promises|promised|assures|assured|vows|vowed|claims|claimed|stresses|stressed|asserts|asserted|insists|insisted|urges|urged|announces|announced|declares|declared|reiterates|reiterated|alleges|alleged|appeals|appealed|tells|told|remarks|remarked|asks|asked";
const COMMON = ["kumar","singh","yadav","gandhi","reddy","sharma","naidu","pawar","soren","das"];
const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function aliasRe(name) {
  const parts = name.replace(/[.']/g, "").split(" ").filter(w => w.length > 1);
  const last = parts[parts.length - 1];
  const alts = [esc(name.replace(/\./g, "\\.?"))];
  alts[0] = parts.map(esc).join("\\.?\\s+");
  if (!COMMON.includes(last.toLowerCase()) && last.length >= 4) alts.push(esc(last));
  return "(?:" + alts.join("|") + ")";
}

function clean(t) {
  t = (t || "").trim().replace(/^that\s+/i, "").replace(/^[\u201c"'\u2018]+|[\u201d"'\u2019]+$/g, "").trim();
  if (t.length < 25 || t.length > 220) return "";
  if (/(\u2026|\.\.\.)\s*$/.test(t)) return "";
  if (/^(about|on|over|after|for|to)\b/i.test(t)) return "";
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function extract(title, name) {
  const N = aliasRe(name);
  const V = "(?:" + SPEECH + ")";
  let m;
  // 1) "Modi says India will ..."  /  "PM Modi says ..."
  m = title.match(new RegExp("^([A-Za-z.' ]{0,28}?)" + N + "\\s+" + V + "\\s+(.+)$", "i"));
  if (m && !new RegExp("\\b" + V + "\\b", "i").test(m[1])) return clean(m[2]);
  // 2) "India will ..., says Modi"
  m = title.match(new RegExp("^(.{20,}?)[,\u2014-]\\s*" + V + "\\s+[A-Za-z.' ]{0,25}?" + N + "\\s*$", "i"));
  if (m) return clean(m[1]);
  // 3) "Modi: India will ..."
  m = title.match(new RegExp("^([A-Za-z.' ]{0,28}?)" + N + "\\s*:\\s*(.+)$", "i"));
  if (m && !new RegExp("\\b" + V + "\\b", "i").test(m[1])) return clean(m[2]);
  return "";
}

async function news(name) {
  const q = '"' + name + '" (says OR said OR warns OR promises OR vows OR stresses)';
  const url = "https://news.google.com/rss/search?q=" + encodeURIComponent(q) + "&hl=en-IN&gl=IN&ceid=IN:en";
  const xml = await (await fetch(url, { headers: UA })).text();
  const out = [], seen = new Set();
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const g = t => decode((m[1].match(new RegExp("<" + t + "[^>]*>([\\s\\S]*?)</" + t + ">")) || [])[1]);
    const source = g("source");
    let title = g("title");
    if (source && title.endsWith(" - " + source)) title = title.slice(0, -(source.length + 3));
    const statement = extract(title, name);
    const key = statement.toLowerCase().slice(0, 60);
    if (!statement || !g("link") || seen.has(key)) continue;
    seen.add(key);
    out.push({ title: statement, link: g("link"), source, date: g("pubDate") });
    if (out.length >= 8) break;
  }
  return out;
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
