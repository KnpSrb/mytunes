# Reddit (на английском)

Важно до публикации:
- Сайт и приложение пока только на русском. Об этом прямо сказано в постах — иначе в комментариях будет первым вопросом. Если до публикации появится английский интерфейс, уберите эту строку.
- Публикуйте с аккаунта, у которого есть история обычных комментариев. Посты от новых аккаунтов со ссылкой часто удаляет автомодератор.
- Перед постом прочитайте правила сабреддита (боковая панель / About → Rules) и выберите нужный флейр. Сводка правил — в `../PLACES.md`.
- Одна площадка — один пост. Не публикуйте один и тот же текст в пять сабреддитов в один день.
- Первые 2 часа после публикации отвечайте на все комментарии.

---

## r/software

**Title:** I built MyTunes, a free open-source player for your own music library that syncs between PC, phone and Google TV

**Body:**

Hi r/software! I've been building a music player for my own mp3/flac collection, and it got to the point where I'd like other people to try it.

**What it does**

- **One library on every screen.** Windows/macOS app, Android app and Google TV app. Devices pair with a QR code and sync directly over your home Wi‑Fi. Your phone and TV can stream from the PC library without copying files.
- **Party mode.** Guests scan a QR code and, from their phone's browser (no install), search your library, queue tracks and vote. There's also a "silent disco" mode: everyone listens in their own headphones, in sync with the speaker.
- **Whole home.** All rooms play the same queue in sync; the phone measures each Bluetooth speaker's delay with its microphone and corrects it.
- **DJ-style transitions.** It analyses tempo and key, matches tempo and swaps the bass mid-transition.
- **Karaoke from any track** (vocal removal from regular stereo) with synced lyrics.
- **Year in review** with charts, computed locally.
- **Discord Rich Presence** ("Listening to MyTunes").

**What it doesn't do:** no accounts, no ads, no telemetry, no streaming services — it plays your own files only.

The whole player is a single HTML file with no dependencies, wrapped in Electron for desktop and Capacitor for Android. MIT license.

Heads up: **the interface is in Russian for now.** If there's interest, English is next on my list — let me know.

Site: https://knpsrb.github.io/mytunes/
Source: https://github.com/KnpSrb/mytunes

Happy to answer questions and very open to criticism.

---

## r/androidapps

**Title:** [Dev] MyTunes — free, open-source local music player for Android and Google TV that syncs with your PC (no ads, no accounts)

**Body:**

Hi! I'm the developer. MyTunes is a player for your own music files (mp3, flac, ogg, m4a, wav, aac).

**On Android:**
- background playback, lock screen and notification controls
- synced lyrics (from tags, .lrc files, or the open lrclib.net database) and karaoke mode
- smart mixes by mood ("workout", "quiet evening") built from your own library
- your phone becomes a remote for the PC and TV ("Spotify Connect"-style), and can hand playback over to another device from the same position
- pair with the desktop app via QR code: the phone can play the whole PC library over Wi‑Fi without downloading it, or download what you want offline

**On Google TV / Android TV:** the same APK, D-pad navigation, music comes from your PC, big lyrics on screen.

No ads, no in-app purchases, no tracking, no account. Open source (MIT). The APK is about 3 MB.

Not on Google Play yet — the APK is on GitHub releases and the app checks for updates itself.

The interface is **in Russian for now**; English is planned if people are interested.

Site: https://knpsrb.github.io/mytunes/
Source: https://github.com/KnpSrb/mytunes

Feedback welcome, especially from TV users.

---

## Запасные площадки (тот же текст, другой акцент)

- **r/musichoarder** — акцент на «большая локальная коллекция, теги, .lrc, flac, бэкап всей медиатеки в один .zip».
- **r/selfhosted** — акцент на «мини-ПК как домашний музыкальный сервер, всё в локальной сети, без облака». Там нужен раздел «как это работает» и честное «это не веб-сервер в Docker, а десктоп-приложение».
- **r/googletv / r/AndroidTV** — короткий пост со скриншотом ТВ-интерфейса.
- **r/opensource** — только после английского интерфейса, иначе мало пользы.
