# MyTunes

A local music player in a single `index.html` file (HTML + CSS + JS, no dependencies) and a Windows app built on Electron.

![Home](docs/screenshots/home.png)

## Screenshots

| Playlist | Now Playing: equalizer and visualizer |
|---|---|
| ![Playlist](docs/screenshots/playlist.png) | ![Now Playing](docs/screenshots/now-playing.png) |
| **Playback queue** | **Search** |
| ![Queue](docs/screenshots/queue.png) | ![Search](docs/screenshots/search.png) |
| **Listening statistics** | **Year in review** |
| ![Statistics](docs/screenshots/stats.png) | ![Year in review](docs/screenshots/wrapped.png) |
| **Light theme and custom accent** | **Mobile layout** |
| ![Light theme](docs/screenshots/light-theme.png) | <img src="docs/screenshots/mobile.png" width="200"> <img src="docs/screenshots/mobile-now-playing.png" width="200"> |

> Screenshots are taken with demo tracks and can be regenerated with `npm run screenshots`. They were captured before the English translation, so some may still show the old Russian interface until they are regenerated.

## Features
- Upload your own tracks (mp3, wav, ogg, flac, m4a, aac) with a button, or drag & drop files, folders and ZIP archives
- ID3 tag and cover art parsing; tracks are stored in IndexedDB
- Playlists, Liked Songs, artists, albums, search, sorting, list/grid view
- Queue with drag & drop reordering, shuffle, repeat, 0–12 s crossfade, 10-band equalizer, visualizer
- Listening statistics (top tracks and artists, minutes, charts by hour/day/month) and a year in review
- Keyboard shortcuts, Media Session API, dark/light theme, accent color, JSON export/import
- Two interface languages: English and Russian. The player asks which one to use on first launch; you can switch any time in **Settings → Language**

## Run in the browser
Open `index.html` in Chrome / Edge / Firefox.

## Windows app
```bash
npm install
npm start        # run in development mode
npm run dist     # build the installer and portable .exe into dist/
```
> Build in a folder with a short path (e.g. `C:\Projects\MyTunes`): the NSIS installer fails on paths longer than 260 characters.

## Keyboard shortcuts
Space — pause · ←/→ — ±5 s · Ctrl+←/→ — previous/next track · ↑/↓ — volume · M — mute · S — shuffle · R — repeat · F11 — full screen

## Adding a language
All interface strings live in the `I18N` object near the top of the script in `index.html`. Copy the `en` block, translate the values, register the language in `LOCALES`, and add a button for it in `pickLanguage()` and in the Settings page.
