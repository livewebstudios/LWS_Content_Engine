# LWS Content Engine

Weekly multi-platform content dashboard for Live Web Studios. One Netlify app that writes the week's content Sunday night, queues it for Jon's review Monday morning, and publishes each piece only on his explicit per-item approval.

Zero npm dependencies. Static dashboard in `public/`, plain Node functions in `netlify/functions/`, persistent state as JSON commits in this repo's `data/` folder.

## What it produces every week

| Piece | Where it goes | How it publishes |
|---|---|---|
| LWS blog post (600 to 1,000 words, Mode C1, the anchor) | livewebstudios.com | Commit to `livewebstudios/_posts/` via GitHub API |
| LWP blog post (400 to 700 words, image-led) | livewebphotos.com | Blocked until its Decap config arrives, then commits |
| jonwolfstudios post (Mode E when music-adjacent, else C1) | jonwolfstudios.com | Prepends to `_content/posts.json` via GitHub API |
| Instagram x2 (one from the anchor, one standalone) + branded cards | Instagram | Zapier webhook behind a feature flag, paste-ready otherwise |
| Facebook x2 (quick hit or story shape, picked per topic) | Jon's personal profile | Copy button only, always |
| Medium x1 (x2 on request, different topic from the anchor) | Medium | Copy button only, always |
| Mailchimp newsletter x4 audiences (BNI, customers, contacts, musicians) | Mailchimp | Copy button only, always |

Every piece passes the Part 1 kill-list from `context/jon_voice_master.md` before it reaches the queue. Anything dirty gets one automatic revision pass; if it is still dirty it shows up flagged, and publishing stays blocked until the flags are gone. Zero em dashes anywhere, including the image cards.

## The rules this app lives by

- Nothing ever publishes without Jon's per-item click. A skipped week publishes nothing and waits.
- Every publish failure shows a red flag on the item with the error text. Nothing fails silently.
- Facebook is a personal profile and Medium's publish API is dead: both are manual paste, forever, by design. LinkedIn does not exist here.
- Decap CMS on the sites is pinned at 3.1.2 and never touched. This app commits Markdown/JSON that matches Decap's expected shapes exactly (see `context/decap-*.yml` and `config/sites.json`).
- Used topics are tracked permanently in `data/topic-history.json` and never repeat.

## Deploying (one time)

1. Push this repo to `github.com/livewebstudios/LWS_Content_Engine`.
2. In Netlify: Add new site, Import an existing project, pick the repo. All build settings come from `netlify.toml` (publish `public/`, no build command).
3. Add the environment variables below (Site configuration, Environment variables).
4. Deploy. The Sunday scheduler registers itself from `netlify.toml`.
5. Open the site URL, enter the dashboard password, and check the SETUP tab: everything should be green except livewebphotos (pending its Decap config).

### Environment variables

| Variable | Required | What it does |
|---|---|---|
| `ANTHROPIC_API_KEY` | yes | Writes the weekly batch. |
| `GITHUB_TOKEN` | yes | Fine-grained PAT with Contents read/write on: `LWS_Content_Engine`, `livewebstudios`, `livewebphotos`, `jonwolfstudios`. Stores batches/topics and commits approved posts. |
| `DASHBOARD_PASSWORD` | yes | The dashboard login. Every function checks it. |
| `ANTHROPIC_MODEL` | no | Defaults to `claude-sonnet-5`. |
| `GITHUB_OWNER` | no | Defaults to `livewebstudios`. |
| `APP_REPO` | no | Defaults to `LWS_Content_Engine`. |
| `IG_ZAPIER_ENABLED` | no | `true` turns on the Instagram Zapier hand-off. Anything else = paste-ready mode. |
| `ZAPIER_IG_WEBHOOK_URL` | only if IG is on | The Zapier catch-hook URL. |

Secrets live only in Netlify env vars. Nothing secret is in this repo or the client code, and the config endpoint returns booleans only.

### Netlify plan note

Generation runs in a background function (`generate-background`, 15 minute budget) because a full batch takes several minutes of model calls. Background functions need to be available on the Netlify team plan. If a batch never starts, check the function logs for `generate-background` first.

## The weekly rhythm

1. Sunday 9:00 PM Eastern: the scheduled function fires (cron runs at both 01:00 and 02:00 UTC Monday; the function itself checks Eastern time so DST never shifts the hour) and generates the full batch.
2. Monday morning: the batch is waiting on THIS WEEK. Review each piece: approve, edit, regenerate with a note, or kill.
3. Approving a blog post commits it to the site repo; Netlify builds the site from the commit. Nothing else needed.
4. Approving anything else makes it paste-ready with copy buttons (or fires Zapier for IG once that flag is on).
5. Add topics anytime on the TOPICS tab. Your entries always take priority over proposed ones.

Batches, approvals, and topic history are all JSON commits in `data/`, so there is a full audit trail in the git log. Data-only commits skip the Netlify rebuild (see the ignore rule in `netlify.toml`).

## Turning on Instagram via Zapier (later)

Stays off until both are true:

1. The IG account is switched to Business or Creator and connected to a Zapier Zap that starts with a Catch Hook and posts to Instagram.
2. Netlify env gets `IG_ZAPIER_ENABLED=true` and `ZAPIER_IG_WEBHOOK_URL=<the catch hook URL>`.

The webhook payload is `{ week, item_id, topic, caption, hashtags, caption_full, image_url }`. The card PNG is committed to `public/cards/` on approval, so give the Netlify deploy a minute before the Zap's IG step fetches the image. Until the flag is on, IG items are paste-ready: copy the caption, download the card, post by hand. The app is fully usable in that mode.

## When the livewebphotos Decap config arrives

1. Drop it in `context/decap-livewebphotos.yml`.
2. Fill in the `livewebphotos` block in `config/sites.json` to match it (folder or file, fields, slug pattern) and set `ready` to `true`.
3. Commit. LWP publishing unblocks; everything else already works.

## Branded cards

Instagram cards render in the browser from the locked template: LWS Blue `#009BCC`, Navy `#2D6A9F`, Dark `#1A1A1A`, Arial, logo mark, headline text per post. No AI image generation anywhere in the weekly pipeline. Per-post override: USE MY IMAGE swaps in Jon's own photo behind the branded frame.

Drop the real logo at `public/images/logoRGB.png` (transparent PNG). Until it exists, the header and cards fall back to an LWS text wordmark.

LWS blog posts publish without a `thumbnail` field for now; add one later in `/admin/` if a post needs a card image on the blog index.

## Dry run

```
npm run dry-run
```

Runs the whole pipeline offline: mocked Anthropic (including one deliberately dirty response to prove the kill-list catch works), in-memory GitHub, Zapier never called, data written to `.dryrun-data/`. 54 checks. This is the same code the deployed functions run.

## Repo map

```
context/            voice sources (the only ones) + Decap configs
config/sites.json   publish mapping distilled from the Decap configs
data/               batches, topic queue, topic history (written by the app as commits)
public/             the dashboard (index.html, app.js, style.css, cards/, images/)
netlify/functions/  api-batch, api-item, api-topics, api-config,
                    publish-item, generate-background, scheduled-generate
netlify/functions/lib/  the actual logic (generation, kill-list, publish, store)
scripts/dry-run.mjs the offline end-to-end test
```
