# Twin Bridge — Find Ur Wrapped Twin!

A public website where Spotify Wrapped listeners post their Audio Twin card,
find the cards that describe them, and reach out anonymously. No login, no
social-media connect, no handles. A match is a ranking of likelihood, not a
guarantee — Spotify gives out no twin IDs.

This is the **real website**, not the static simulation
(`twin-bridge-simulation`). The simulation's look, flow and copy were the
design reference; this codebase is new and has a real shared database.

## How it works

1. **Post your twin card** — type in the 10 fields from your Wrapped card
   (twin city, age, zodiac, listening time, joined date, shared genre,
   bridge artist 1 + 2, shared-artist count, twin's song + artist, play
   count). No screenshot upload, no name, no account. One active card per
   device; posting again replaces the old one.
2. **My card** — the site remembers your card on your device (localStorage
   device key), so you can read and reply to messages on it. No link or
   code to remember.
3. **Find your twin** — fill in *your own* details and the board ranks every
   card by a 10-field match score. The song + exact play count is the
   strongest fingerprint. City/genre/text filters narrow it further.
4. **Card detail** — per-field match breakdown, anonymous message thread on
   the card, Report button. Cards with 3 reports are hidden from the board.

## Architecture

```
public/
  index.html        page structure (English, mobile-first, dark only)
  styles.css        Wrapped aurora-ripple theme (Baloo 2 + Nunito)
  lib.js            pure logic: scoring, validation, both storage adapters
  app.js            UI wiring (board, detail, threads, My Card, report/delete)
  config.js         Supabase URL + anon key (EMPTY = demo mode)
  config.example.js same shape, documentation only
  vendor/
    supabase.min.js supabase-js v2.120.0 UMD, vendored (MIT) — no CDN
                    dependency for the database client
supabase/
  schema.sql        Postgres tables + RLS + RPCs + 6 fictional seed cards
tests/
  test-flow.mjs     node --test suite (scoring, validation, both adapters)
vercel.json / netlify.toml   static deploy configs (no build step)
```

**Storage adapters** (same interface, `lib.js`):

- `createSupabaseAdapter(client)` — the real one. Cards + messages live in
  Supabase Postgres and are visible to everyone. Row Level Security: anyone
  may read live cards and post cards/messages; deletes and reports go
  through `SECURITY DEFINER` RPCs (`delete_card` checks the device
  `owner_key`; `report_card` increments the count). The **anon key is safe
  to expose in client code** — Supabase designed it that way and RLS
  enforces the rules. The **service_role key is never used** and must never
  be put in `config.js`.
- `createLocalAdapter(store)` — demo mode (used when `config.js` is empty).
  Data lives only on the device (localStorage), seeded with the same 6
  fictional cards. The page shows a yellow "Demo mode" banner. A second
  device cannot see this device's cards — that is exactly what the shared
  database fixes.

**Scoring** (`lib.js: scoreCard`): 10 binary checks of the card's twin data
against the searcher's own attributes — city, age, zodiac, listening time,
joined date, genre, bridge artist 1, bridge artist 2, song (title + artist),
play count (exact number; "18x" and "18" are the same). Bridge artists match
regardless of order. Song + plays are flagged STRONGEST SIGNAL in the UI.

**Anti-spam (light, by design):** one active card per device, 500-char
message cap, field length/range checks in the UI *and* in Postgres `CHECK`
constraints, report-to-hide at 3 reports. There is no CAPTCHA and no
server-side rate limiting yet — see "Known limits" below.

## Run locally

```sh
# demo mode (no keys needed)
python3 -m http.server 8000 --directory public
# open http://localhost:8000/

# tests (Node 18+)
node --test tests/test-flow.mjs
```

## Go live — exact checklist

Nothing below was done by the builder: no accounts were created in anyone's
name and nothing was deployed. Each step needs a human with the accounts.

### Step 1 — Supabase project (free tier) — ~10 minutes

1. Go to https://supabase.com and sign up / log in (any email; this is the
   project owner's account, not the site visitors').
2. **New project** → name it `twin-bridge` → pick a database password
   (save it somewhere safe) → region **Singapore** (closest to Indonesia)
   → Create. Wait ~2 minutes for provisioning.
3. In the project dashboard, open the **SQL Editor** → **New query** →
   paste the entire contents of `supabase/schema.sql` → **Run**. It creates
   the `cards` + `messages` tables, RLS policies, the `report_card` /
   `delete_card` functions, and 6 fictional seed cards. Expect "Success.
   No rows returned." (Re-running is safe: everything is `IF NOT EXISTS` /
   `ON CONFLICT DO NOTHING`.)
4. Go to **Project Settings → API** and copy two values:
   - **Project URL** (e.g. `https://abcdefghijklm.supabase.co`)
   - **anon / public key** (the long `eyJ...` token under "Project API keys").

### Step 2 — point the site at Supabase — ~2 minutes

Edit `public/config.js` and fill in the two values from Step 1:

```js
window.TWIN_BRIDGE_CONFIG = {
  supabaseUrl: "https://abcdefghijklm.supabase.co",
  supabaseAnonKey: "eyJhbGciOi..."
};
```

Only the **anon** key goes here. Never the `service_role` key.

### Step 3 — deploy the static files (free tier) — ~5 minutes

Pick one host. No build step, no GitHub connection needed.

**Option A — Netlify Drop (simplest):** go to https://app.netlify.com/drop,
drag the `public/` folder onto the page. You get a public URL instantly
(`https://random-name.netlify.app`). A free Netlify account is needed to
keep the site and rename it.

**Option B — Vercel:** `npm i -g vercel && vercel --prod` inside this
folder (or drag `public/` into https://vercel.com/new). A free Vercel
account is needed.

**Option C — Cloudflare Pages:** https://dash.cloudflare.com → Pages →
"Upload assets" → select the `public/` folder. A free Cloudflare account
is needed.

After deploy, open the public URL on a phone and check: the yellow Demo
banner must be **gone**, the 6 seed cards are on the board, and posting a
card from one phone makes it appear on another phone's board.

### Step 4 — (optional) custom domain

Buy / point a domain at the host (all three hosts have free domain setup
in their dashboards). Not required for the hangout test.

## Test report (what was verified)

Run on 2026-12-03, code as committed here:

- **Unit tests: 17/17 pass** — `node --test tests/test-flow.mjs`.
  Scoring (10/10 for the real Madrid-twin example, order-insensitive
  bridge, song+plays worth exactly 2 points), validation, and the full
  local-adapter flow (post → board → ranking → message → reply → 3
  reports hide a card → wrong-key delete fails, right-key delete works).
  The Supabase adapter is tested against a mock supabase-js client
  (query shape, `listening_time` row mapping, insert payloads, RPC
  names/args, error propagation).
- **Headless-browser smoke test: 22/22 checks pass** (Chromium 159,
  served over plain HTTP, demo mode): seed board of 6, search ranking
  (Barcelona 6/10 first for the Madrid twin), posting a card, own card
  excluded from the board, card detail with 10-row breakdown and song rows
  flagged strongest signal, message thread, a second browser context
  (different device) seeing only the 6 seeds — proving demo mode is
  per-device, inbox conversation + owner reply after reload, report
  button + 3 reports hiding a card, mobile screenshots at 390×844, zero
  console errors.
- **Mobile layout verified visually** (390×844 screenshots): hero, demo
  banner, sticky nav, violet "About you" fieldset, per-field accent
  colors, no horizontal overflow.

### NOT tested (needs live keys — do this at go-live)

- The **live Supabase round-trip**: creating the project, running
  `schema.sql` in the SQL Editor, and the real cross-device flow
  (post on phone A → appears on phone B). The adapter code is tested
  against a mock, and the SQL was reviewed but not executed against a
  live Postgres here.
- **Old Android WebView** (the user's OPPO A31, Android 9): the code uses
  conservative JS (no modules, no optional chaining) and no `color-mix`,
  but it was tested on desktop Chromium only. Check on the real phone at
  go-live; the Google Fonts + jsDelivr CDNs need internet, which the
  phone has.

## Known limits (for later, not launch-blockers)

- No CAPTCHA / server-side rate limiting: a determined user could flood
  the board from many devices. Mitigation later: Cloudflare Turnstile on
  the post form, or a Supabase Edge Function with per-IP throttling.
- No admin panel: reported cards are hidden at 3 reports but stay in the
  DB; review them in Supabase → Table Editor → `cards` (filter
  `reports_count >= 3`) and delete rows by hand.
- Messages are public on the card page by design (anonymous threads).
  There is no private 1:1 inbox beyond "My card".
- The board loads the newest 100 cards; with real traffic this needs
  pagination / server-side search.
- Supabase free tier limits (500 MB DB, 50k monthly active users) are
  plenty for a hangout toy; the project pauses after 7 days of
  inactivity on the free tier — reopen the dashboard to resume it.
- `window.__tb` exposes the active adapter in the console (dev handle,
  used by the smoke test). It cannot do anything the public anon key
  cannot already do.

## Privacy

- No accounts, no emails, no handles, no tracking, no analytics.
- A card contains only the 10 twin fields the poster typed in.
- "My card" is keyed by a random device key in localStorage; clearing
  browser data loses access to the card (it stays on the board until
  reported/deleted by other means).
- Not affiliated with Spotify. No Spotify logos or brand assets are used.
