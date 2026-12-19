// VoicePoll backend — Express + JSON file storage.
//
// NOTE ON PERSISTENCE: Render's free web service filesystem is EPHEMERAL —
// it resets on every redeploy/restart. For real production use, swap the
// JSON-file functions below (readDB/writeDB) for a real database — Render
// offers a free Postgres instance that works well here. The file-based
// version is fine for testing/demo.
//
// NOTE ON PHOTOS: this server never downloads or stores photos itself.
// A person's photoUrl field should point directly at their own official
// profile photo (e.g. the profile_image_url field returned by the X/Twitter
// API for their verified handle, or a press-kit photo URL from their own
// official site). The frontend just renders that URL in an <img> tag.
//
// NOTE ON STATEMENTS: there is no automatic scraping here on purpose.
// Every claim requires a sourceUrl. Public submissions go to status
// "pending" and only show in the public feed once an admin approves them
// via /api/admin/claims/:id/approve. This is the moderation gate that
// keeps this from becoming a misinformation generator.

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

function readDB() {
  if (!fs.existsSync(DB_FILE)) {
    return { people: [], claims: [] };
  }
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
}
function writeDB(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}
if (!fs.existsSync(DB_FILE)) {
  writeDB({
    people: [
      { id: "p1", name: "Example Politician A", role: "Politician", photoUrl: "" },
      { id: "p2", name: "Example Journalist B", role: "Journalist", photoUrl: "" }
    ],
    claims: [
      {
        id: "c1", personId: "p1", quote: "[Example] We will cut taxes for every working family next year.",
        sourceUrl: "https://example.com/source", status: "approved",
        favor: 0, oppose: 0, voterIds: {}
      }
    ]
  });
}

function requireAdmin(req, res, next) {
  if (req.headers["x-admin-key"] !== ADMIN_KEY) return res.status(401).json({ error: "unauthorized" });
  next();
}

// Identify a voter without real login: a random id the frontend generates
// once and stores in localStorage, sent as a header. This stops accidental
// double-votes in the same browser; it does NOT stop someone voting twice
// from two browsers/devices. For real one-person-one-vote enforcement you
// need actual user accounts (e.g. email/OTP or OAuth login) checked here
// server-side — swap voterId below for req.user.id once you add auth.
function getVoterId(req) {
  return req.headers["x-voter-id"] || null;
}

// ---- Public: people + approved claims ----
app.get("/api/people", (req, res) => {
  const db = readDB();
  res.json(db.people);
});

app.get("/api/claims", (req, res) => {
  const db = readDB();
  const approved = db.claims.filter(c => c.status === "approved");
  res.json(approved);
});

// ---- Public: submit a new claim (goes to "pending") ----
app.post("/api/claims", (req, res) => {
  const { personName, role, quote, sourceUrl, photoUrl } = req.body;
  if (!personName || !quote || !sourceUrl) {
    return res.status(400).json({ error: "personName, quote, and sourceUrl are required" });
  }
  const db = readDB();
  let person = db.people.find(p => p.name.toLowerCase() === personName.toLowerCase());
  if (!person) {
    person = { id: "p" + crypto.randomUUID(), name: personName, role: role || "Other", photoUrl: photoUrl || "" };
    db.people.push(person);
  }
  const claim = {
    id: "c" + crypto.randomUUID(),
    personId: person.id,
    quote,
    sourceUrl,
    status: "pending", // hidden from public feed until an admin approves it
    favor: 0,
    oppose: 0,
    voterIds: {}
  };
  db.claims.push(claim);
  writeDB(db);
  res.json({ ok: true, claim, note: "Submitted for review — it will appear once approved." });
});

// ---- Public: vote ----
app.post("/api/claims/:id/vote", (req, res) => {
  const { choice } = req.body; // "favor" | "oppose"
  const voterId = getVoterId(req);
  if (!voterId) return res.status(400).json({ error: "missing x-voter-id header" });
  if (choice !== "favor" && choice !== "oppose") return res.status(400).json({ error: "choice must be favor or oppose" });

  const db = readDB();
  const claim = db.claims.find(c => c.id === req.params.id && c.status === "approved");
  if (!claim) return res.status(404).json({ error: "claim not found" });

  const prev = claim.voterIds[voterId];
  if (prev === choice) return res.json(claim); // no-op, already voted this way
  if (prev) claim[prev] = Math.max(0, claim[prev] - 1);
  claim[choice]++;
  claim.voterIds[voterId] = choice;

  writeDB(db);
  res.json(claim);
});

// ---- Admin: moderation queue ----
app.get("/api/admin/claims/pending", requireAdmin, (req, res) => {
  const db = readDB();
  res.json(db.claims.filter(c => c.status === "pending"));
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

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log("VoicePoll listening on " + PORT));
