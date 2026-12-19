# VoicePoll

Favor/oppose voting feed on sourced public statements, with a search +
favorites sidebar. 50 real public figures (politicians, business leaders,
journalists) are pre-loaded as names/roles — statements and photos are added
by an admin via the fetch tool below, not by the public.

## Run locally
```
npm install
npm start
```
Visit http://localhost:3000

## Deploy to Render
1. Push this folder to a GitHub repo.
2. On Render: New -> Web Service -> connect the repo.
3. Build command: `npm install`
4. Start command: `node server.js`
5. Add environment variable `ADMIN_KEY` — any long random string you choose.
   Protects every /api/admin/* endpoint.
6. Add environment variable `X_BEARER_TOKEN` — a Bearer Token from the X/Twitter
   Developer Portal (developer.x.com). Required for the fetch tool below. The
   app runs fine without it, you just can't pull real statements/photos yet.

## Step 1 — set each person's real handle
The 50 seeded people have blank `handle` fields on purpose — these are left
for you to fill in with their actual, current, verified X/Twitter handle, so
the fetch tool pulls from the right account.
```
curl -X POST -H "x-admin-key: YOUR_ADMIN_KEY" -H "Content-Type: application/json" \
  -d '{"handle":"narendramodi"}' \
  https://your-app.onrender.com/api/admin/people/PERSON_ID/handle
```
Get a person's `PERSON_ID` from `GET /api/people`.

## Step 2 — fetch their recent statements
```
curl -X POST -H "x-admin-key: YOUR_ADMIN_KEY" \
  https://your-app.onrender.com/api/admin/people/PERSON_ID/fetch
```
This pulls their last ~10 posts from their own verified account into the
pending queue, and sets their photo from that same account's profile photo.
Nothing from this call is public yet.

## Step 3 — review and approve
```
curl -H "x-admin-key: YOUR_ADMIN_KEY" https://your-app.onrender.com/api/admin/claims/pending
curl -X POST -H "x-admin-key: YOUR_ADMIN_KEY" https://your-app.onrender.com/api/admin/claims/CLAIM_ID/approve
curl -X POST -H "x-admin-key: YOUR_ADMIN_KEY" https://your-app.onrender.com/api/admin/claims/CLAIM_ID/reject
```
Only approved claims ever show on the public site.

## Known limitations (read before pointing this at real people)
- **Storage is a JSON file**, which resets on every Render redeploy on the
  free tier. For anything real, swap `readDB`/`writeDB` in `server.js` for
  Render's free Postgres.
- **Voting is per-browser**, not per-person. Real one-person-one-vote needs
  actual login (email/OTP or OAuth) checked server-side.
- **The fetch tool pulls from whatever handle you set.** If you set the wrong
  handle for a person, you will pull someone else's posts under their name.
  Double-check each handle before fetching.
- **Nothing is ever auto-published.** Every pulled statement sits in
  `pending` until you personally approve it. Don't remove this step — a
  misattributed or out-of-context statement attached to a real person's name
  is a real defamation/misinformation risk.

## Push to GitHub
```bash
cd ~/voterr
git add .
git commit -m "Add seeded people list, admin fetch tool, remove public submission"
git push
```
(You've already done `git init`/`remote add` — this just pushes the update.)
