// Offline stand-in for the Anthropic API, used only when MOCK_ANTHROPIC=1
// (the dry run). Canned outputs follow the same templates the real prompts
// ask for. The lws-blog response is deliberately dirty (an em dash and a
// banned word) to prove the kill-list catch-and-revise pass works end to end.

function extractJonTopics(user) {
  const m = user.match(/Jon entered these topics[^\n]*\n((?:- .*\n?)+)/);
  if (!m) return [];
  return m[1].split('\n').map((l) => l.replace(/^- /, '').trim()).filter(Boolean);
}

const CLEAN_LWS_BODY = `Most small business sites are carrying weight they do not need.

## The plugin treadmill

WordPress made sense in 2012. You needed a database, a theme, a dozen plugins. Now every one of those plugins is a thing to update, a thing to patch, a thing that breaks on a Tuesday.

Static HTML skips all of it. There is no database to hack. No admin login to guess. The whole site is a folder of files, and it loads fast because there is nothing to compute.

## What AI Platformed actually means

I rebuild the site as clean HTML, then wire in the tools that matter. The client edits their blog through a simple screen. Google reads the code without tripping over page builders.

No plugin updates. No security patches. Nothing to babysit.

## The part nobody says out loud

Your visitors do not care what your site runs on. They care that it loads before they lose interest. Two seconds is the line. Most WordPress sites miss it.

I moved a contractor's site off WordPress last month. Same content, same photos. Load time went from six seconds to under one. His phone started ringing more. That is the whole story.

We should talk about this. Call me anytime at Live Web Studios.`;

const RESPONSES = {
  'lws-blog': `TITLE: Your website is slower than it needs to be
CATEGORY: Web Hosting
EXCERPT: Most small business sites carry weight they do not need. Here is what happens when you drop it.
META: Most small business websites are slower than they need to be. A North Jersey developer explains the fix in plain English.
SLUG: website-slower-than-it-needs-to-be
INTERNAL-LINKS: services page ; hosting page
BODY:
Most small business sites are carrying weight they do not need — and you can leverage static HTML to fix it.

## The plugin treadmill

WordPress made sense in 2012. Now every plugin is a thing to update.`,
  'lws-blog-revision': `TITLE: Your website is slower than it needs to be
CATEGORY: Web Hosting
EXCERPT: Most small business sites carry weight they do not need. Here is what happens when you drop it.
META: Most small business websites are slower than they need to be. A North Jersey developer explains the fix in plain English.
SLUG: website-slower-than-it-needs-to-be
INTERNAL-LINKS: services page ; hosting page
BODY:
${CLEAN_LWS_BODY}`,
  'lwp-blog': `TITLE: The photos you already have are better than you think
EXCERPT: Five business photos rescued from a phone camera roll. The before and after tells the story.
META: Before and after photo work for small business sites. Real examples, plain English, no studio required.
SLUG: photos-you-already-have
BODY:
You do not need a photo shoot. You need the photos you already have, cleaned up.

[IMAGE: before/after of a dim storefront photo brightened and straightened]

This one took four minutes. The store looks like a place you would walk into now.

[IMAGE: before/after of a product shot with a cluttered background removed]

Same product, same phone photo. The background was doing all the damage.

[IMAGE: before/after of a team photo with harsh shadows softened]

Shadows fixed, colors trued up. Nobody had to pose twice.

The camera in your pocket is fine. The editing is the difference. Reach out and I will show you on one of yours.`,
  'jws-blog': `TITLE: The rig that fits in a carry-on
EXCERPT: Twenty pounds of gear used to be four hundred. A note on the fly rig.
SLUG: rig-that-fits-in-a-carry-on
BODY:
The Kronos does not fly. Too big, too heavy, too much risk on a baggage belt.

So the fly rig is a laptop, an interface, and a controller that fits in a carry-on. Mainstage runs the whole show. Every patch tested twice before I leave the house, because there is no IT department at soundcheck.

Load-in is one trip from the car. That still feels like cheating after all these years.

The local shows keep the big boards. Fly dates get the laptop. Both jobs get done.`,
  ig: `CAPTION: Static sites load before your customer loses interest. No plugins, no patches, nothing to break. That is the whole pitch.
HASHTAGS: #webdesignnj #smallbusinessweb #staticsites #northjersey
CARD: No plugins. No patches. Nothing to break.`,
  fb: `SHAPE: story
FIRST-COMMENT: NONE
BODY:
Moved another client off WordPress this week.

Same content. Same photos. The only thing that changed is what is under the hood... and the load time went from six seconds to under one.

He called me two days later asking what I did to his phone. Nothing. People just stopped bouncing off a slow site.

Twenty years in and that call never gets old.`,
  medium: `TITLE: The quiet cost of a slow website
SUBTITLE: Nobody complains. They just leave.
TAGS: Web Development, Small Business, SEO, Static Sites, Entrepreneurship
BODY:
Nobody tells you your website is slow. They just leave.

## The three-second decision

A visitor gives your site about three seconds. Miss the window and they are back on Google tapping the next result. You never hear about it. There is no bounce report taped to your door.

## What slow actually costs

I write about this on the [Live Web Studios blog](https://livewebstudios.com/blog/) because I see the numbers every week. A six-second site is not a website problem. It is a revenue problem wearing a website costume.

## The fix is boring

Static HTML. No database, no page builder, no plugin stack. The page is already built before anyone asks for it, so it arrives fast. That is the entire trick.

## Where this goes

Speed is table stakes now. The sites that win the next five years are the ones that got out of their own way. Yours can be one of them.

Nobody complains about a fast site either. They just stay.`,
  mailchimp: `=== BNI ===
SUBJECT: The slowest thing on your website is invisible
BODY:
Quick one this week. I timed the sites of ten local businesses. Eight took over four seconds to load on a phone. That is the window where most visitors give up.

The fix is usually not a redesign. It is removing the machinery nobody needs anymore. If you want me to time yours, reach out. Takes me two minutes.

Jon Wolf / Live Web Studios
=== CUSTOMERS ===
SUBJECT: Your site is already fast. Here is what that buys you.
BODY:
You may not think about your hosting much, and that is the point. Your site is static HTML on modern hosting, which means there is nothing to patch this month. There was no emergency update. There will not be one next month either.

I keep watch on all of it, and I answer my own phone if anything ever looks off.

Thanks, Jon
=== CONTACTS ===
SUBJECT: What I tell people before they rebuild a website
BODY:
Before you spend money on a redesign, time your current site on your phone. Count the seconds. If it is past three, the design is not your problem. The machinery is.

I have been moving businesses onto plain, fast HTML sites... no plugins, no monthly patching, nothing to break. If your site feels heavy, we should talk about this.

Jon Wolf / Live Web Studios
=== MUSICIANS ===
SUBJECT: Gig pages that load from the parking lot
BODY:
A booker checks your site from a phone, usually somewhere with one bar of signal. If your EPK takes ten seconds to load, that is the impression.

I rebuilt mine as plain HTML this year. Loads instantly, works on anything, and I stopped paying for machinery I never used. If your band site needs the same treatment, call me.

Jon`,
  plan: null,
  'add-medium-plan': '{"topic": "What a 40 year old mixing board taught me about software", "angle": "Durability beats features. Gear that survives is gear that stayed simple."}',
};

export function mockComplete({ user, hint }) {
  if (hint === 'plan') {
    const jon = extractJonTopics(user);
    const plan = {
      lwsBlog: jon[0]
        ? { topic: jon[0], angle: 'Jon takes a direct position on it.', source: 'jon' }
        : { topic: 'Why your website is slower than it needs to be', angle: 'The machinery is the problem, not the design.', source: 'proposed' },
      lwpBlog: { topic: 'Rescuing phone photos for business sites', angle: 'The camera is fine. The editing is the difference.', source: 'proposed' },
      jwsBlog: { topic: 'The fly rig that fits in a carry-on', angle: 'Mainstage does the road work.', source: 'proposed', musicAdjacent: true },
      igStandalone: { topic: 'Static sites have nothing to break', angle: 'No plugins, no patches.', source: 'proposed' },
      fbStandalone: { topic: 'A client migration story with a real outcome', angle: 'Load time dropped, the phone rang.', source: 'proposed' },
      medium: [
        jon[1]
          ? { topic: jon[1], angle: 'Long-form treatment of Jon\'s topic.', source: 'jon' }
          : { topic: 'The quiet cost of a slow website', angle: 'Nobody complains. They just leave.', source: 'proposed' },
      ],
      newsletter: { topic: 'Timing your own website before deciding anything', angle: 'Three seconds is the line.', source: 'proposed' },
      consumedJonTopics: jon.slice(0, 2),
    };
    return JSON.stringify(plan);
  }
  const base = hint.replace(/^regen-/, '').replace(/-revision$/, '');
  if (hint.endsWith('-revision') && RESPONSES[`${hint}`]) return RESPONSES[hint];
  if (hint === 'lws-blog') return RESPONSES['lws-blog'];
  if (base === 'blog') return RESPONSES['lws-blog-revision'];
  if (RESPONSES[base]) return base === 'lws-blog' ? RESPONSES['lws-blog-revision'] : RESPONSES[base];
  if (RESPONSES[hint]) return RESPONSES[hint];
  if (base === 'instagram') return RESPONSES.ig;
  if (base === 'facebook') return RESPONSES.fb;
  throw new Error(`Mock has no response for hint "${hint}".`);
}
