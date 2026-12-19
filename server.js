// VoicePoll backend — Express + JSON file storage.
//
// NOTE ON PERSISTENCE: Render's free web service filesystem is EPHEMERAL —
// it resets on every redeploy/restart. For real production use, swap the
// JSON-file functions below (readDB/writeDB) for a real database — Render
// offers a free Postgres instance that works well here.
//
// NOTE ON PHOTOS: this server never scrapes or stores photos itself. A
// person's photoUrl is set only from the profile_image_url that the X/Twitter
// API itself returns for their verified handle — i.e. their own posted photo
// from their own official account, fetched at review time, not downloaded or
// guessed from a generic image search.
//
// NOTE ON STATEMENTS: there is no public "submit a claim" anymore. The ONLY
// way a statement enters the system is:
//   1. An admin calls POST /api/admin/people/:id/fetch (with ADMIN_KEY),
//      which pulls that person's recent posts from their OWN verified
//      X/Twitter handle (set on the person record) via the official API.
//   2. Each pulled post lands in status "pending" with its real tweet URL
//      as sourceUrl — never auto-published.
//   3. An admin reviews and calls /approve or /reject on each one.
// This keeps a wrong or out-of-context line from ever reaching the public
// feed attributed to a real person's name without a human checking it.

const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const DB_FILE = path.join(__dirname, "db.json");
const ADMIN_KEY = process.env.ADMIN_KEY || "changeme"; // set a real one in Render env vars
const X_BEARER_TOKEN = process.env.X_BEARER_TOKEN || ""; // set this to enable the fetch tool

// ---- Seed people: name + role only. `handle` is left blank on purpose —
// fill in each person's real, verified X/Twitter handle yourself before
// using the fetch tool on them. A wrong handle pulls the wrong person's
// posts under the right person's name, so don't guess these.
const SEED_PEOPLE = [
  // Politicians
  ["Narendra Modi", "Politician"], ["Rahul Gandhi", "Politician"], ["Amit Shah", "Politician"],
  ["Mohan Bhagwat", "Public Figure"], ["Arvind Kejriwal", "Politician"], ["Mamata Banerjee", "Politician"],
  ["Yogi Adityanath", "Politician"], ["Nitish Kumar", "Politician"], ["Sharad Pawar", "Politician"],
  ["Akhilesh Yadav", "Politician"], ["Asaduddin Owaisi", "Politician"], ["Priyanka Gandhi Vadra", "Politician"],
  ["Nirmala Sitharaman", "Politician"], ["Rajnath Singh", "Politician"], ["Piyush Goyal", "Politician"],
  ["Shashi Tharoor", "Politician"], ["Omar Abdullah", "Politician"], ["Uddhav Thackeray", "Politician"],
  ["Devendra Fadnavis", "Politician"], ["M. K. Stalin", "Politician"], ["Chandrababu Naidu", "Politician"],
  ["Jagan Mohan Reddy", "Politician"], ["Tejashwi Yadav", "Politician"], ["Pinarayi Vijayan", "Politician"],
  ["Hemant Soren", "Politician"],
  // Business
  ["Mukesh Ambani", "Business"], ["Gautam Adani", "Business"], ["Ratan Tata", "Business"],
  ["N. Chandrasekaran", "Business"], ["Kumar Mangalam Birla", "Business"], ["Sundar Pichai", "Business"],
  ["Satya Nadella", "Business"], ["Nandan Nilekani", "Business"], ["Anand Mahindra", "Business"],
  ["Falguni Nayar", "Business"], ["Kiran Mazumdar-Shaw", "Business"], ["Byju Raveendran", "Business"],
  // Journalists
  ["Ravish Kumar", "Journalist"], ["Arnab Goswami", "Journalist"], ["Barkha Dutt", "Journalist"],
  ["Rajdeep Sardesai", "Journalist"], ["Sudhir Chaudhary", "Journalist"], ["Faye D'Souza", "Journalist"],
  ["Shekhar Gupta", "Journalist"], ["Vinod Dua", "Journalist"], ["Nidhi Razdan", "Journalist"],
  ["Palki Sharma", "Journalist"], ["Smita Prakash", "Journalist"], ["Karan Thapar", "Journalist"],
  ["Sreenivasan Jain", "Journalist"]
];

function readDB() {
  if (!fs.existsSync(DB_FILE)) return { people: [], claims: [] };
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
}
function writeDB(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}
const slug = n => n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
if (!fs.existsSync(DB_FILE)) {
  const people = SEED_PEOPLE.map(([name, role]) => ({
    id: "p-" + slug(name), name, role, handle: "", photoUrl: ""
  }));
  let claims = [];
  try {
    const seed = JSON.parse(fs.readFileSync(path.join(__dirname, "claims.seed.json"), "utf8"));
    claims = seed
      .filter(x => x.person && x.quote && /^https?:\/\//.test(x.sourceUrl))
      .map(x => ({
        id: "c-" + crypto.createHash("sha1").update(slug(x.person) + x.quote).digest("hex").slice(0, 12),
        personId: "p-" + slug(x.person),
        quote: x.quote, sourceUrl: x.sourceUrl,
        status: "approved", favor: 0, oppose: 0, voterIds: {}
      }));
  } catch (e) { console.log("no claims.seed.json loaded:", e.message); }
  writeDB({ people, claims });
}

function requireAdmin(req, res, next) {
  if (req.headers["x-admin-key"] !== ADMIN_KEY) return res.status(401).json({ error: "unauthorized" });
  next();
}

// Per-browser voter id, sent as a header by the frontend. Stops accidental
// double-votes in one browser; does NOT stop voting from two devices — real
// one-person-one-vote needs actual login (email/OTP or OAuth) checked here.
function getVoterId(req) {
  return req.headers["x-voter-id"] || null;
}

// ---- Public: people + approved claims ----
app.get("/api/people", (req, res) => {
  res.json(readDB().people);
});

app.get("/api/claims", (req, res) => {
  res.json(readDB().claims.filter(c => c.status === "approved"));
});

// ---- Public: vote ----
app.post("/api/claims/:id/vote", (req, res) => {
  const { choice } = req.body;
  const voterId = getVoterId(req);
  if (!voterId) return res.status(400).json({ error: "missing x-voter-id header" });
  if (choice !== "favor" && choice !== "oppose") return res.status(400).json({ error: "choice must be favor or oppose" });

  const db = readDB();
  const claim = db.claims.find(c => c.id === req.params.id && c.status === "approved");
  if (!claim) return res.status(404).json({ error: "claim not found" });

  const prev = claim.voterIds[voterId];
  if (prev === choice) return res.json(claim);
  if (prev) claim[prev] = Math.max(0, claim[prev] - 1);
  claim[choice]++;
  claim.voterIds[voterId] = choice;

  writeDB(db);
  res.json(claim);
});

// ---- Admin: set/update a person's verified handle ----
app.post("/api/admin/people/:id/handle", requireAdmin, (req, res) => {
  const { handle } = req.body;
  const db = readDB();
  const person = db.people.find(p => p.id === req.params.id);
  if (!person) return res.status(404).json({ error: "not found" });
  person.handle = (handle || "").replace(/^@/, "");
  writeDB(db);
  res.json(person);
});

// ---- Admin: fetch recent posts from a person's own verified handle ----
// Pulls into status "pending" — nothing here is ever auto-published.
app.post("/api/admin/people/:id/fetch", requireAdmin, async (req, res) => {
  if (!X_BEARER_TOKEN) {
    return res.status(400).json({ error: "X_BEARER_TOKEN is not set on the server — add it in Render's environment variables to enable fetching." });
  }
  const db = readDB();
  const person = db.people.find(p => p.id === req.params.id);
  if (!person) return res.status(404).json({ error: "person not found" });
  if (!person.handle) return res.status(400).json({ error: "this person has no handle set yet — set one first with /api/admin/people/:id/handle" });

  try {
    const headers = { Authorization: "Bearer " + X_BEARER_TOKEN };
    const userRes = await fetch(
      `https://api.twitter.com/2/users/by/username/${encodeURIComponent(person.handle)}?user.fields=profile_image_url`,
      { headers }
    );
    const userData = await userRes.json();
    if (!userData.data) return res.status(502).json({ error: "could not look up that handle on X", detail: userData });

    const userId = userData.data.id;
    const photoUrl = (userData.data.profile_image_url || "").replace("_normal", ""); // full-size version

    const tweetsRes = await fetch(
      `https://api.twitter.com/2/users/${userId}/tweets?max_results=10&exclude=replies,retweets`,
      { headers }
    );
    const tweetsData = await tweetsRes.json();
    const tweets = tweetsData.data || [];

    if (photoUrl) { person.photoUrl = photoUrl; }

    let added = 0;
    tweets.forEach(t => {
      const alreadyExists = db.claims.some(c => c.sourceTweetId === t.id);
      if (alreadyExists) return;
      db.claims.push({
        id: "c" + crypto.randomUUID(),
        personId: person.id,
        quote: t.text,
        sourceUrl: `https://x.com/${person.handle}/status/${t.id}`,
        sourceTweetId: t.id,
        status: "pending",
        favor: 0, oppose: 0, voterIds: {}
      });
      added++;
    });

    writeDB(db);
    res.json({ ok: true, fetched: tweets.length, newPending: added, photoUrl: person.photoUrl });
  } catch (e) {
    res.status(500).json({ error: "fetch failed", detail: String(e) });
  }
});

// ---- Admin: manually add a claim ----
app.post("/api/admin/claims", requireAdmin, (req, res) => {
  const db = readDB();
  const { personId, quote, sourceUrl } = req.body || {};
  const person = db.people.find(p => p.id === personId);
  if (!person) return res.status(404).json({ error: "unknown personId" });
  if (!quote || !sourceUrl || !/^https?:\/\//.test(sourceUrl)) {
    return res.status(400).json({ error: "quote and a valid http(s) sourceUrl are required" });
  }
  const claim = {
    id: "c" + crypto.randomUUID(),
    personId,
    quote: String(quote).slice(0, 1000),
    sourceUrl,
    status: "pending",
    favor: 0, oppose: 0, voterIds: {}
  };
  db.claims.push(claim);
  writeDB(db);
  res.json(claim);
});

// ---- Admin: moderation queue ----
app.get("/api/admin/claims/pending", requireAdmin, (req, res) => {
  const db = readDB();
  const people = Object.fromEntries(db.people.map(p => [p.id, p.name]));
  res.json(db.claims.filter(c => c.status === "pending").map(c => ({ ...c, personName: people[c.personId] })));
});
app.post("/api/admin/claims/:id/approve", requireAdmin, (req, res) => {
  const db = readDB();
  const claim = db.claims.find(c => c.id === req.params.id);
  if (!claim) return res.status(404).json({ error: "not found" });
  claim.status = "approved";
  writeDB(db);
  res.json(claim);
});
app.post("/api/admin/claims/:id/reject", requireAdmin, (req, res) => {
  const db = readDB();
  const claim = db.claims.find(c => c.id === req.params.id);
  if (!claim) return res.status(404).json({ error: "not found" });
  claim.status = "rejected";
  writeDB(db);
  res.json(claim);
});

const auto = require("./autofetch");
app.post("/api/admin/refresh", requireAdmin, (req, res) => { auto.refresh(readDB, writeDB); res.json({ started: true }); });
setTimeout(() => auto.refresh(readDB, writeDB), 3000);
setInterval(() => auto.refresh(readDB, writeDB), 3 * 60 * 60 * 1000);

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log("VoicePoll listening on " + PORT));
