# StreamHub

One home screen for everything you watch: Netflix, Hulu, Disney+, Prime Video, HBO Max,
Apple TV, Paramount+, Peacock, Crunchyroll, Tubi, Warhammer TV and YouTube.

- **Home** mixes it all: continue watching, recommendations, what's trending on your
  services, and new YouTube uploads.
- **Movies & Shows** sorts the catalog by genre (horror, thriller, comedy, …).
- **YouTube** is its own section and plays videos right in the app.
- **Hover a card** and its trailer (or the video itself) plays in the card. It lifts a little too.
- **Click a card** and the movie or show opens on the service's **website**. It never asks
  for an installed app.

There are two ways to use it: the **Windows app**, or in a **browser**.

## The Windows app

**[Download StreamHub.exe](https://github.com/Sniderman97/streamhub/releases/latest/download/StreamHub.exe)**
(always the newest version; older ones are on the
[releases page](https://github.com/Sniderman97/streamhub/releases)).

One file, `StreamHub.exe`. Nothing to install: put it anywhere (Desktop, Documents) and
double-click it. It needs Windows 10 or 11.

- **Titles play inside StreamHub.** Clicking a card shows the service's own website in the
  StreamHub window, with a slim bar to get back. Sign in to each service once; the app
  remembers, the way a browser does.
- **Any service can go to your browser instead.** If one won't play properly inside
  StreamHub, or looks worse than in your browser, switch it under **Settings → Playback →
  Open in my browser instead**. The player's **Open in my browser** button does the same for
  the page you're on.
- **Full screen** works as usual: the video's own full-screen button fills the screen.
- **It keeps itself up to date** (see [Updates](#updates)).

The first time you open a copy you downloaded, Windows may say "Windows protected your PC",
because the app isn't signed with a paid certificate. Choose **More info → Run anyway**.

The app shows web pages with WebView2, the Microsoft Edge engine that is part of Windows.
That is what lets protected video from the streaming services play in it.

### Updates

When the app starts, and a few times a day while it's open, it asks the project's GitHub
page whether there is a newer version. If there is, it downloads it, checks that it really
came from the publisher (each release is signed, and the app refuses anything that doesn't
match), and switches to it the next time the app opens. **Settings → This app** shows the
version, has a **Restart and install** button when one is waiting, and a switch to turn
automatic updates off.

## In a browser

You need [Node.js](https://nodejs.org) 22 or newer.

```
npm install
npm run dev
```

Then open http://localhost:5173. Here, titles open in a new browser tab.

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
**Like** button and **comments** in the player act on your YouTube account.

If the copy you were given already has Google sign-in set up, **Settings → Sign in with
Google** shows just a button. Before it works for you, the person who shared the app has to
add your Google address to their list of testers; until then Google answers "Access blocked".

Otherwise, Google requires every app to register, so this needs a one-time setup:

1. Open the [Google Cloud console](https://console.cloud.google.com) and create a project.
2. **APIs & Services → Library**: enable **YouTube Data API v3**.
3. **APIs & Services → OAuth consent screen**: choose **External**, and add yourself (and any
   friends who will use your client ID) as **test users**.
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**, type
   **Web application**, with:
   - **Authorized JavaScript origins:** `http://localhost:5173`
   - **Authorized redirect URIs:** `http://localhost:5173/oauth/google` (this one is for the
     Windows app)
5. Copy the client ID into StreamHub's **Settings → Sign in with Google**.

Google shows an "unverified app" notice to test users; that is expected for a private app.
A sign-in lasts about an hour, then the button asks again.

**Sharing your setup with friends.** To save them steps 1 to 5, build your client ID into
the copies you share: put `VITE_GOOGLE_CLIENT_ID=<your client ID>` in a file named
`.env.local` in the project folder (it is not committed) and build or release as usual. A
client ID is not a secret. You still add each friend's Google address as a test user, and
everyone shares your project's daily YouTube allowance. Each person's sign-in stays on their
own device.

In the Windows app, Google's sign-in page opens in your regular browser and comes straight
back (Google doesn't allow its sign-in inside an app's own window). Close the browser
version of StreamHub first if it is running, since both use the same local address.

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

You land on the title's page, signed in as yourself, and press play there. The hub can't
start a specific episode for you; services don't allow that from outside.

## Your list and recommendations

Streaming services don't share your watch history with other apps, so the hub keeps its own:

- **My List** tracks what you're watching, with season and episode. Tick ✓ on a card after
  an episode and it moves to the next one.
- **Recommended for you** is built on your device from what you open and play in the hub,
  weighted toward what you've looked at recently, and limited to your services.

## Privacy

Your list, progress, viewing history, API keys and settings stay on your device: in your
browser's storage for the web version, and in the app's own folder under your Windows
account (`%LOCALAPPDATA%\StreamHub`) for the Windows app, which also holds your sign-ins to
each service. There is no StreamHub account and no StreamHub server. Your Google sign-in is
held only while the app or tab is open, and is sent only to Google.

The only requests StreamHub itself makes are to TMDB, Wikidata, YouTube and Google, to fetch
what you see, and (Windows app) to GitHub to look for a newer version.

Sending someone `StreamHub.exe` or the project folder sends none of your keys, list or
sign-ins. Each person's copy keeps its own.

## Known limits

- It can't read "continue watching" or recommendations from inside Netflix, Hulu and the
  rest; none of them offer that. The hub's own list fills that gap.
- Where a service has no direct link for a title, you get its search page instead.
- Warhammer TV has no public catalog, so it appears as a service you can open and through
  the Warhammer YouTube channel, not as title cards.
- Hover previews start muted (browsers require it). The speaker button on the card turns
  sound on for the session.
- "Which service has it" depends on your country setting and TMDB's data (from JustWatch).
- Windows app: protected video is supported, but each service decides for itself what
  picture quality it gives an app like this. Where one falls short, send it to your browser
  with the switch in Settings.
- Windows app: Windows only. On a Mac or Linux, use the browser version.

## For developers

```
npm run dev            # the web version on http://localhost:5173
npm test               # unit tests for the web app
npm run typecheck      # TypeScript
npm run build          # production web build into dist/

npm run desktop        # build dist-desktop/StreamHub.exe
npm run desktop:test   # tests for the Windows app's own code
npm run release        # build and sign a release (see below)
```

The web app is Vite + React + TypeScript. Its dev server also proxies YouTube's public
channel feeds (`/api/youtube/...`), which is why it runs through `npm run dev` or
`npm run preview` rather than as loose files.

| Where | What |
| --- | --- |
| `src/lib/services.ts` | The service catalog: names, colors, link formats |
| `src/lib/catalog.ts` | One front door for title data (live TMDB or samples) |
| `src/lib/launch.ts` | The only place that decides how a title opens |
| `src/lib/recommend.ts` | Local recommendations |
| `src/lib/youtube.ts`, `src/lib/google.ts` | YouTube feeds, API and Google sign-in |
| `src/lib/store.ts` | Everything saved on the device |
| `src/lib/desktop.ts` | The web app's link to the Windows app |
| `src/pages`, `src/components` | The screens and their parts |
| `desktop/src` | The Windows app (C#): window, in-app player, sign-in, updates |
| `desktop/tools/MakeIcon.cs` | Draws the app icon |
| `desktop/*.mjs` | Build, test and release scripts |

### How the Windows app is built

`npm run desktop` needs nothing beyond Node. The C# is compiled with the compiler that ships
with Windows (.NET Framework's `csc.exe`), which is why `desktop/src` is written in plain
C# 5. Microsoft's WebView2 SDK is fetched from nuget.org on the first build and checked
against a pinned checksum. The web app, the WebView2 libraries and the icon are packed
inside the exe, and the hub's pages are served to its window in-process: the app opens no
network port, except briefly during a Google sign-in.

Switches for development (none are needed normally):

| Switch | What it does |
| --- | --- |
| `--dev` | Load the hub from the dev server (`npm run dev`) instead of the built-in copy |
| `--data-dir=<folder>` | Use a different profile folder (a throwaway one for testing) |
| `--debug-port=<n>` | Expose the Chromium debugging port |
| `--update-feed=http://127.0.0.1:<n>` | Look for updates on this PC instead of GitHub; they still have to be signed |

### Releasing a new version

Copies of the app update from the GitHub repository named in `package.json`
(`"repository": "github:owner/name"`), and only accept releases signed with the project's
key.

1. Raise the version: `npm version patch --no-git-tag-version` (or `minor`). Copies only
   move to a higher version than their own.
2. `npm run release` builds and signs. Try `dist-release/StreamHub.exe` before going further:
   whatever is published is what everyone gets.
3. `npm run release -- --publish --notes="What changed"` uploads it to GitHub as a release.
   This needs the [GitHub CLI](https://cli.github.com), signed in.

**The signing key.** The first release creates it. The public half, `desktop/update-key.json`,
is committed and built into every copy. The private half is saved outside the project, at
`%USERPROFILE%\.streamhub\release-signing-key.pem`. Keep a backup of that file and never
share it: anyone holding it can publish updates that every copy will accept. If it is lost,
create a new one (delete `desktop/update-key.json` and release again); existing copies will
ignore releases signed with the new key, so everyone has to download that version by hand
once.

Title data and images from TMDB; this product uses the TMDB API but is not endorsed or
certified by TMDB. Streaming availability data by JustWatch. Not affiliated with any
streaming service.
