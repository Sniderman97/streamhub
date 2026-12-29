# StreamHub

One home screen for everything you watch: Netflix, Hulu, Disney+, Prime Video, HBO Max,
Apple TV, Paramount+, Peacock, Crunchyroll, Tubi, Warhammer TV and YouTube.

- **Home** mixes it all: continue watching, recommendations, what's trending on your
  services, and new YouTube uploads.
- **Movies & Shows** sorts the catalog by genre (horror, thriller, comedy, …).
- **YouTube** is its own section and plays videos right in the app.
- **Hover a card** and its trailer (or the video itself) plays in the card. It lifts a little too.
- **Click a card** and the movie or show opens on the service's **website** in your browser.
  It never asks for an installed app.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer.

```
npm install
npm run dev
```

Then open http://localhost:5173.

Out of the box you see a small built-in sample catalog, so every screen works before any setup.

## Turn on the real catalog (free, 2 minutes)

Live titles, artwork, trailers and "which service has this" come from
[TMDB](https://www.themoviedb.org).

1. Make a free account at themoviedb.org.
2. Go to **Settings → API** there and request an API key.
3. In StreamHub, open **Settings** (top right), paste the key under **Movies & Shows**, and
   pick your country.

Either the short "API Key" or the long "API Read Access Token" works.

## YouTube

**Without an account:** in Settings, add any channel by link or `@handle`. New uploads show up
on Home and in the YouTube section. Warhammer is followed by default, and the YouTube section
also shows fresh trailers from each service's official channel.

**With your Google account:** signing in pulls in your real subscriptions and makes the
**Like** button and **comments** in the player act on your YouTube account. Google requires
every app to register, so this needs a one-time setup:

1. Open the [Google Cloud console](https://console.cloud.google.com) and create a project.
2. **APIs & Services → Library**: enable **YouTube Data API v3**.
3. **APIs & Services → OAuth consent screen**: choose **External**, and add yourself (and any
   friends who will use your copy) as **test users**.
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   type **Web application**, and under **Authorized JavaScript origins** add
   `http://localhost:5173`.
5. Copy the client ID into StreamHub's **Settings → Sign in with Google**.

Google shows an "unverified app" notice to test users; that is expected for a private app.
A sign-in lasts about an hour, then the button asks again.

Optionally, a **YouTube Data API key** (same console, Credentials → API key) adds a
"Popular on YouTube" shelf and loads comments without signing in.

## How "play" works

Streaming services don't offer a public "play this" link format, so the hub works out the
best link it can:

1. **A direct link to the title's page** on the service, looked up through Wikidata. This
   covers most well-known titles on Netflix, Hulu, Disney+, Prime Video, HBO Max, Apple TV,
   Peacock, Crunchyroll and Tubi.
2. Otherwise, **the service's own search page** for that title.
3. You can always paste your own link for a title in its details panel ("Custom link"), and
   the card uses that from then on.

You land on the title's page, signed in as yourself in your browser, and press play there.
The hub can't start a specific episode for you; services don't allow that from outside.

## Your list and recommendations

Streaming services don't share your watch history with other apps, so the hub keeps its own:

- **My List** tracks what you're watching, with season and episode. Tick ✓ on a card after
  an episode and it moves to the next one.
- **Recommended for you** is built on your device from what you open and play in the hub,
  weighted toward what you've looked at recently, and limited to your services.

## Privacy

Your list, progress, viewing history, API keys and settings are saved in your browser on
your device (localStorage). There is no StreamHub account and no StreamHub server. Your
Google sign-in is held only for the session and sent only to Google. The only requests the
app makes are to TMDB, Wikidata, YouTube and Google, to fetch what you see.

If you share the project with friends, each person's copy keeps its own data. Your keys and
your list are stored in your browser, not in these files, so sending the folder doesn't send
them.

## Known limits

- It can't read "continue watching" or recommendations from inside Netflix, Hulu and the
  rest; none of them offer that. The hub's own list fills that gap.
- Where a service has no direct link for a title, you get its search page instead.
- Warhammer TV has no public catalog, so it appears as a service you can open and through
  the Warhammer YouTube channel, not as title cards.
- Hover previews start muted (browsers require it). The speaker button on the card turns
  sound on for the session.
- "Which service has it" depends on your country setting and TMDB's data (from JustWatch).

## Roadmap

- **Desktop app** that friends can install with one file, no Node needed.
- **Watch inside the app**: a built-in browser window per service, with a per-service switch
  to open in your regular browser instead where in-app playback isn't good enough.

## For developers

```
npm run dev        # start the app on http://localhost:5173
npm test           # unit tests
npm run typecheck  # TypeScript
npm run build      # production build into dist/
npm run preview    # serve the production build
```

Vite + React + TypeScript. The dev server also proxies YouTube's public channel feeds
(`/api/youtube/...`), which is why the app runs through `npm run dev` or `npm run preview`
rather than as loose files.

| Where | What |
| --- | --- |
| `src/lib/services.ts` | The service catalog: names, colors, link formats |
| `src/lib/catalog.ts` | One front door for title data (live TMDB or samples) |
| `src/lib/launch.ts` | The only place that decides how a title opens |
| `src/lib/recommend.ts` | Local recommendations |
| `src/lib/youtube.ts`, `src/lib/google.ts` | YouTube feeds, API and Google sign-in |
| `src/lib/store.ts` | Everything saved on the device |
| `src/pages`, `src/components` | The screens and their parts |

Title data and images from TMDB; this product uses the TMDB API but is not endorsed or
certified by TMDB. Streaming availability data by JustWatch. Not affiliated with any
streaming service.
