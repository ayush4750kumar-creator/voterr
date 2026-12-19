# VoicePoll

Favor/oppose voting feed on sourced public statements, with a moderation queue
and a search + favorites sidebar.

## Run locally
```
npm install
npm start
```
Visit http://localhost:3000

## Deploy to Render
1. Push this folder to a GitHub repo (commands below).
2. On Render: New -> Web Service -> connect the repo.
3. Build command: `npm install`
4. Start command: `node server.js`
5. Add an environment variable `ADMIN_KEY` set to a long random string you choose —
   this protects the moderation endpoints.

## Moderating submissions
New public submissions are saved with `status: "pending"` and do NOT show in
the feed until approved. Check them with:
```
curl -H "x-admin-key: YOUR_ADMIN_KEY" https://your-app.onrender.com/api/admin/claims/pending
```
Approve one:
```
curl -X POST -H "x-admin-key: YOUR_ADMIN_KEY" https://your-app.onrender.com/api/admin/claims/c123/approve
```

## Known limitations (read before using this with real people)
- **Storage is a JSON file**, which resets on every Render redeploy on the free
  tier. For anything real, swap `readDB`/`writeDB` in `server.js` for Render's
  free Postgres.
- **Voting is per-browser**, not per-person — it stops accidental double-clicks,
  not someone voting from two devices. Real one-person-one-vote needs actual
  login (email/OTP or OAuth), checked server-side.
- **No photos are scraped or stored by this server.** `photoUrl` should point
  directly at a person's own official profile photo URL; the page just embeds
  that URL in an `<img>` tag.
- **No statements are scraped automatically.** Every claim needs a real
  `sourceUrl` and goes through the pending-approval step before it's public.
  Attaching a statement to a real person's name without a solid source is a
  defamation/misinformation risk — don't remove the moderation step.

## Push to GitHub
```bash
cd ~/voterr   # wherever you keep this project
git init
git add .
git commit -m "Initial VoicePoll backend + frontend"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/voterr.git
git push -u origin main
```
Then connect that repo in Render as described above.
