# Собирает английскую версию сайта site/en/index.html из русской site/index.html.
# Русская страница — основная: правьте её, потом запустите
#   python promo-kit/build-en.py
# Скрипт падает, если какая-то фраза не нашлась (значит, её поменяли в русской
# версии — обновите пару здесь) или если на английской странице остался
# неожиданный русский текст.
import os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'site', 'index.html')
DST = os.path.join(ROOT, 'site', 'en', 'index.html')

s = open(SRC, encoding='utf-8').read()
errors = []

def rep(a, b, count=1):
    global s
    n = s.count(a)
    if n != count:
        errors.append(f'{n}× (ждали {count}): {a[:90]}')
        return
    s = s.replace(a, b)

# ---------- head ----------
rep('<html lang="ru">', '<html lang="en">')
rep('<title>MyTunes — музыкальный плеер для своей медиатеки</title>',
    '<title>MyTunes — a free music player for your own library</title>')
rep('content="Бесплатный плеер с открытым кодом для своей музыки: компьютер, телефон и телевизор играют одну медиатеку. Вечеринка по QR-коду, караоке из любого трека, переходы как у диджея, итоги года. Без аккаунтов и подписки."',
    'content="A free, open-source player for your own music: your computer, phone and TV play one library. QR-code party mode, karaoke from any track, DJ-style transitions and a yearly recap. No accounts, no subscription."')
rep('<link rel="canonical" href="https://knpsrb.github.io/mytunes/">',
    '<link rel="canonical" href="https://knpsrb.github.io/mytunes/en/">')
rep('<link rel="icon" type="image/png" href="icon.png">', '<link rel="icon" type="image/png" href="../icon.png">')
rep('<link rel="apple-touch-icon" href="icon.png">', '<link rel="apple-touch-icon" href="../icon.png">')
# на английской странице автоперехода нет: кто сюда пришёл, тот и хотел английский
s2 = re.sub(r'<script>\n/\* Язык:.*?</script>\n', '', s, count=1, flags=re.S)
if s2 == s: errors.append('не нашёлся скрипт автоперехода')
s = s2
rep('<meta property="og:locale" content="ru_RU">', '<meta property="og:locale" content="en_US">\n<meta property="og:locale:alternate" content="ru_RU">')
rep('<meta property="og:url" content="https://knpsrb.github.io/mytunes/">', '<meta property="og:url" content="https://knpsrb.github.io/mytunes/en/">')
rep('content="MyTunes — твоя музыка, твой плеер"', 'content="MyTunes — your music, your player"', 2)
rep('content="Бесплатный плеер с открытым кодом: компьютер, телефон и телевизор, вечеринка по QR-коду, караоке и итоги года. Без аккаунтов и подписки."',
    'content="A free, open-source player for your computer, phone and TV: QR-code party mode, karaoke and a yearly recap. No accounts, no subscription."')
rep('content="Окно MyTunes с медиатекой на тёмном фоне"', 'content="The MyTunes window with a music library on a dark background"')
rep('content="Бесплатный плеер с открытым кодом: компьютер, телефон и ТВ, вечеринка, караоке, итоги года."',
    'content="A free, open-source player for your computer, phone and TV: party mode, karaoke, yearly recap."')

# ---------- шапка ----------
rep('<img src="icon.png" alt="" width="30" height="30">', '<img src="../icon.png" alt="" width="30" height="30">')
rep('<nav aria-label="Разделы">', '<nav aria-label="Sections">')
rep('<a href="#features">Возможности</a>', '<a href="#features">Features</a>')
rep('<a href="#screens">Скриншоты</a>', '<a href="#screens">Screenshots</a>')
rep('<a href="#download">Скачать</a>', '<a href="#download">Download</a>')
rep('<a href="#news">Что нового</a>', '<a href="#news">What’s new</a>')
rep('<a href="#faq">Вопросы</a>', '<a href="#faq">FAQ</a>')
rep('<a class="lang" href="en/" hreflang="en" lang="en" data-lang="en" title="English version" aria-label="English version">EN</a>',
    '<a class="lang" href="../" hreflang="ru" lang="ru" data-lang="ru" title="Русская версия" aria-label="Русская версия">RU</a>')
rep('<a class="btn btn-ac" href="#download">Скачать</a>', '<a class="btn btn-ac" href="#download">Download</a>')

# ---------- первый экран ----------
rep('Вам прислали итоги года из MyTunes. Соберите свои — это бесплатно.',
    'Someone shared their MyTunes year in music with you. Make your own — it’s free.')
rep('Бесплатно и с открытым кодом</span>', 'Free and open source</span>')
rep('<h1>Твоя музыка. <span class="ac">Твой плеер.</span></h1>',
    '<h1>Your music. <span class="ac">Your player.</span></h1>')
rep('<p class="tagline">Каждый MyTunes свой.</p>', '<p class="tagline">No two MyTunes are alike.</p>')
rep('<p class="lead">MyTunes — плеер для своей медиатеки. Компьютер, телефон и телевизор играют одни и те же треки, сводят их как диджей и превращают вечер в вечеринку. Без аккаунтов, рекламы и подписки.</p>',
    '<p class="lead">MyTunes is a player for your own music library. Your computer, phone and TV play the same tracks, mix them like a DJ and turn any evening into a party. No accounts, no ads, no subscription.</p>')
rep('<span id="heroLabel">Скачать MyTunes</span>', '<span id="heroLabel">Download MyTunes</span>')
rep('        Исходный код\n', '        Source code\n')
rep('Windows, macOS, Android и Google TV · <a href="#download">все версии</a>',
    'Windows, macOS, Android and Google TV · <a href="#download">all versions</a>')
rep('<img src="screenshots/home.png" width="1440" height="900" alt="Главный экран MyTunes: медиатека, рекомендации и плеер внизу">',
    '<img src="screenshots/home.png" width="1440" height="900" alt="The MyTunes home screen: library, recommendations and the player at the bottom">')

# ---------- чем отличается ----------
rep('<span class="eyebrow rv">Чем отличается</span>', '<span class="eyebrow rv">What’s different</span>')
rep('<h2 class="rv">Не стриминг. Ваша коллекция&nbsp;— только умнее.</h2>',
    '<h2 class="rv">Not streaming. Your collection&nbsp;— just smarter.</h2>')
rep('<p class="lead rv">Вы приносите свои mp3 и flac — MyTunes делает с ними то, что обычно умеют только большие сервисы: рекомендации, тексты, итоги года, музыка по комнатам.</p>',
    '<p class="lead rv">Bring your own mp3 and flac files — MyTunes does what usually only the big services can: recommendations, lyrics, a yearly recap, music in every room.</p>')
rep('<b>0 ₽</b><h3>Навсегда бесплатно</h3><p>Ни подписки, ни рекламы, ни «премиума». Код открыт по лицензии MIT — можно проверить, что внутри.</p>',
    '<b>$0</b><h3>Free forever</h3><p>No subscription, no ads, no “premium”. The code is open under the MIT license — you can check what’s inside.</p>')
rep('<b>0</b><h3>Аккаунтов и облаков</h3><p>Музыка, плейлисты и история хранятся только на ваших устройствах. Синхронизация идёт напрямую по домашнему Wi‑Fi.</p>',
    '<b>0</b><h3>Accounts and clouds</h3><p>Music, playlists and history stay on your devices only. Sync goes directly over your home Wi‑Fi.</p>')
rep('<b>4</b><h3>Платформы — один плеер</h3><p>Windows, macOS, Android и Google TV. Начали трек на компьютере — продолжили на телевизоре с того же места.</p>',
    '<b>4</b><h3>Platforms, one player</h3><p>Windows, macOS, Android and Google TV. Start a track on your computer and carry on from the same spot on your TV.</p>')

# ---------- возможности ----------
rep('<span class="eyebrow rv">Возможности</span>', '<span class="eyebrow rv">Features</span>')
rep('<h2 class="rv">То, чего нет в обычном плеере</h2>', '<h2 class="rv">What a regular player can’t do</h2>')
rep('<h3>Вечеринка по QR-коду</h3>\n        <p>Гости сканируют код и прямо из браузера телефона, без установки, ищут треки в вашей медиатеке, ставят в очередь и голосуют. Режим «тихой дискотеки»: каждый слушает ту же музыку в своих наушниках, в такт с колонкой.</p>',
    '<h3>QR-code party</h3>\n        <p>Guests scan a code and, right in their phone’s browser with nothing to install, search your library, add tracks to the queue and vote. “Silent disco” mode: everyone hears the same music in their own headphones, in sync with the speaker.</p>')
rep('<h3>Звук вечеринки</h3>\n        <p>Нарисуйте кривую вечера — разогрев, пик, спад — и плеер выстроит порядок треков, чуть поднимет темп на подъёме, добавит баса на пике и мягко уведёт верха под конец. Управляется с телефона.</p>',
    '<h3>Party sound</h3>\n        <p>Draw the shape of the night — warm-up, peak, cool-down — and the player orders the tracks, nudges the tempo up on the rise, adds bass at the peak and gently rolls off the highs at the end. Controlled from your phone.</p>')
rep('<h3>Весь дом</h3>\n        <p>Все комнаты играют одну очередь в такт. У каждой своя громкость, задержку Bluetooth-колонки телефон выровняет сам — по щелчкам через микрофон.</p>',
    '<h3>Whole home</h3>\n        <p>Every room plays one queue in sync, each with its own volume. Your phone lines up a Bluetooth speaker’s delay by itself, listening to clicks through the mic.</p>')
rep('<h3>Караоке из любого трека</h3>\n        <p>Голос убирается из обычной стереозаписи, текст идёт строками и закрашивается по ходу песни. На телевизоре тоже.</p>',
    '<h3>Karaoke from any track</h3>\n        <p>The vocals are removed from a regular stereo recording, and the lyrics fill in line by line as the song plays. On the TV too.</p>')
rep('<h3>Итоги года</h3>\n        <p>Истории о том, что вы слушали: топы, минуты, саундтрек каждого месяца, темп и настроение. Каждый раз — новое оформление.</p>',
    '<h3>Year in music</h3>\n        <p>Stories about what you listened to: top lists, minutes, the soundtrack of every month, tempo and mood. A new look every time.</p>')
rep('<h3>Компьютер, телефон, ТВ</h3>\n        <p>Синхронизация по QR-коду через домашний Wi‑Fi. Телефон и телевизор слушают медиатеку компьютера, не скачивая её. Телефон — пульт для любого экрана.</p>',
    '<h3>Computer, phone, TV</h3>\n        <p>Sync by QR code over your home Wi‑Fi. Your phone and TV play the computer’s library without downloading it. Your phone is a remote for any screen.</p>')
rep('<h3>«Слушает MyTunes» в Discord</h3>\n        <p>Друзья видят в профиле, что играет: трек, исполнителя, альбом и время. Что показывать — выбираете вы.</p>',
    '<h3>“Listening to MyTunes” on Discord</h3>\n        <p>Friends see what’s playing on your profile: track, artist, album and time. You choose what to show.</p>')
rep('<h3>Открытый код</h3>\n        <p>Весь плеер — один файл без зависимостей. Лицензия MIT: смотрите, правьте, предлагайте улучшения на GitHub.</p>',
    '<h3>Open source</h3>\n        <p>The whole player is one file with no dependencies. MIT license: read it, change it, suggest improvements on GitHub.</p>')
rep('<h3>Переходы как у диджея</h3>\n        <p>Плеер слушает темп и тональность и сводит треки без пауз: подстраивает темп и меняет басы посередине перехода.</p>',
    '<h3>DJ-style transitions</h3>\n        <p>The player listens for tempo and key and mixes tracks with no gaps: it matches the tempo and swaps the bass halfway through the transition.</p>')
rep('<h3>Музыка под момент</h3>\n        <p>Напишите «тихий вечер», «тренировка» или «утро» — MyTunes соберёт плейлист из вашей медиатеки по темпу, громкости и ладу. Плюс «Микс для вас», «Давно не слушал», радио по треку, эквалайзер и звучание «кассета» и «пластинка».</p>',
    '<h3>Music for the moment</h3>\n        <p>Type “quiet evening”, “workout” or “morning” and MyTunes builds a playlist from your library by tempo, loudness and mode. Plus “Mix for you”, “Haven’t heard in a while”, track radio, an equalizer and “cassette” and “vinyl” sound.</p>')

# ---------- итоги года, тексты ----------
rep('<span class="eyebrow rv">Итоги года</span>', '<span class="eyebrow rv">Year in music</span>')
rep('<h2 class="rv">Год в музыке&nbsp;— без чужих серверов</h2>', '<h2 class="rv">Your year in music&nbsp;— no one else’s servers</h2>')
rep('<p class="lead rv">MyTunes сам считает, что вы слушали, и складывает это в истории с графиками. Всё считается на устройстве, ничего не уходит в интернет.</p>',
    '<p class="lead rv">MyTunes keeps track of what you listen to and turns it into stories with charts. Everything is counted on your device; nothing goes online.</p>')
rep('<li><b>Топы и минуты</b> — исполнители, треки, альбомы года</li>', '<li><b>Top lists and minutes</b> — artists, tracks and albums of the year</li>')
rep('<li><b>Саундтрек каждого месяца</b> и календарь прослушиваний</li>', '<li><b>The soundtrack of every month</b> and a listening calendar</li>')
rep('<li><b>Темп и тональность</b> — какой музыкой был ваш год</li>', '<li><b>Tempo and key</b> — what your year sounded like</li>')
rep('<li><b>Разные оформления</b> — кольца, волны, календарь</li>', '<li><b>Different designs</b> — rings, waves, calendar</li>')
rep('<img src="screenshots/wrapped.png" width="1440" height="900" loading="lazy" alt="Итоги года в MyTunes: история с графиками">',
    '<img src="screenshots/wrapped.png" width="1440" height="900" loading="lazy" alt="Year in music in MyTunes: a story with charts">')
rep('<span class="eyebrow rv">Тексты и караоке</span>', '<span class="eyebrow rv">Lyrics and karaoke</span>')
rep('<h2 class="rv">Пойте. Слова уже на экране.</h2>', '<h2 class="rv">Sing along. The words are on screen.</h2>')
rep('<p class="lead rv">Тексты берутся из тегов файла, из .lrc рядом с треком или находятся в открытой базе по одной кнопке — сразу для всего альбома.</p>',
    '<p class="lead rv">Lyrics come from the file’s tags, from an .lrc file next to the track, or from an open lyrics database with one click — for a whole album at once.</p>')
rep('<li><b>Строки подсвечиваются</b> по ходу песни</li>', '<li><b>Lines light up</b> as the song plays</li>')
rep('<li><b>Караоке-режим</b> убирает голос из записи</li>', '<li><b>Karaoke mode</b> removes the vocals</li>')
rep('<li><b>На телевизоре</b> — крупно, на весь экран</li>', '<li><b>On the TV</b> — big and full screen</li>')
rep('<img src="screenshots/lyrics.png" width="1440" height="900" loading="lazy" alt="Экран текста песни с подсветкой текущей строки">',
    '<img src="screenshots/lyrics.png" width="1440" height="900" loading="lazy" alt="The lyrics screen with the current line highlighted">')

# ---------- скриншоты ----------
rep('<span class="eyebrow rv">Скриншоты</span>', '<span class="eyebrow rv">Screenshots</span>')
rep('<h2 class="rv">Посмотрите поближе</h2>', '<h2 class="rv">Take a closer look</h2>')
rep('aria-label="Экраны приложения"', 'aria-label="App screens"')

# ---------- скачать ----------
rep('<span class="eyebrow rv">Скачать</span>', '<span class="eyebrow rv">Download</span>')
rep('<h2 class="rv">Установите на всё, что есть дома</h2>', '<h2 class="rv">Install it on everything at home</h2>')
rep('<p class="lead rv">Все версии — с официальной страницы релизов на GitHub. Приложение для компьютера обновляется само.</p>',
    '<p class="lead rv">All versions come from the official GitHub releases page. The desktop app updates itself.</p>')
rep('<span class="tag">Ваша система</span>', '<span class="tag">Your system</span>', 4)
rep('<p class="req">Windows 10 и 11, 64 бит. Установщик обновляется сам; переносная версия работает без установки.</p>',
    '<p class="req">Windows 10 and 11, 64-bit. The installer updates itself; the portable version runs without installing.</p>')
rep('>Установщик <span>.exe</span>', '>Installer <span>.exe</span>')
rep('>Переносная версия <span>.exe</span>', '>Portable <span>.exe</span>')
rep('<p class="req">Apple M1–M4 или Intel. Перетащите в «Программы»; первый запуск — через «Всё равно открыть».</p>',
    '<p class="req">Apple M1–M4 or Intel. Drag it to Applications; open it the first time with “Open Anyway”.</p>')
rep('<p class="req">Android 7.0 и новее. Играет в фоне, управление с экрана блокировки.</p>',
    '<p class="req">Android 7.0 or newer. Plays in the background, with lock-screen controls.</p>')
rep('>Скачать APK <span>.apk</span>', '>Download APK <span>.apk</span>')
rep('<p class="req">Тот же APK, что и для Android. Музыку берёт с компьютера, управляется пультом.</p>',
    '<p class="req">The same APK as for Android. Plays music from your computer and works with the remote.</p>')
rep('>APK для ТВ <span>.apk</span>', '>APK for TV <span>.apk</span>')
rep('<a href="#faq-tv">Как установить <span>FAQ</span></a>', '<a href="#faq-tv">How to install <span>FAQ</span></a>')
rep('<p class="relinfo rv" id="relinfo">Последняя версия и список изменений — на <a href="https://github.com/KnpSrb/mytunes/releases/latest">странице релиза</a>. Хотите попробовать без своих файлов — там же есть демо-версия с готовой медиатекой.</p>',
    '<p class="relinfo rv" id="relinfo">The latest version and its changes are on the <a href="https://github.com/KnpSrb/mytunes/releases/latest">release page</a>. Want to try it without your own files? There’s a demo with a ready-made library there too.</p>\n'
    '    <p class="relinfo rv" id="langinfo">The app speaks English and Russian: it picks your system language, and you can switch it any time in Settings → Language.</p>')

# ---------- что нового ----------
rep('<span class="eyebrow rv">Что нового</span>', '<span class="eyebrow rv">What’s new</span>')
rep('<h2 class="rv">MyTunes обновляется часто</h2>', '<h2 class="rv">MyTunes updates often</h2>')
rep('<p class="lead rv">Свежие версии — сверху. Приложение для компьютера обновится само, на телефоне и ТВ достаточно поставить новый APK поверх старого.</p>',
    '<p class="lead rv">Newest versions first. The desktop app updates itself; on a phone or TV just install the new APK over the old one. Release notes are in Russian with a short English summary.</p>')
rep('<p class="news-note">Список изменений — на <a href="https://github.com/KnpSrb/mytunes/releases">странице релизов</a>.</p>',
    '<p class="news-note">See the changes on the <a href="https://github.com/KnpSrb/mytunes/releases">releases page</a>.</p>')
rep('id="news-more">Показать ещё</button>', 'id="news-more">Show more</button>')
rep('>Все версии на GitHub</a>', '>All versions on GitHub</a>')

# ---------- FAQ ----------
rep('<span class="eyebrow rv">Вопросы</span>', '<span class="eyebrow rv">FAQ</span>')
rep('<h2 class="rv">Частые вопросы</h2>', '<h2 class="rv">Frequently asked questions</h2>')
rep('''<summary>Windows пишет «Система Windows защитила ваш компьютер». Это вирус?</summary>
        <div class="a">
          <p>Нет. Так Windows SmartScreen реагирует на любую программу без платного сертификата подписи, которую скачало ещё мало людей. MyTunes — проект одного разработчика с открытым кодом, сертификата у него пока нет.</p>
          <ol><li>Нажмите <b>«Подробнее»</b>.</li><li>Нажмите <b>«Выполнить в любом случае»</b>.</li></ol>
          <p>Если сомневаетесь — весь код открыт на GitHub, а файл можно проверить на VirusTotal перед запуском.</p>''',
'''<summary>Windows says “Windows protected your PC”. Is it a virus?</summary>
        <div class="a">
          <p>No. Windows SmartScreen shows this for any program without a paid code-signing certificate that few people have downloaded yet. MyTunes is an open-source project by one developer and doesn’t have a certificate yet.</p>
          <ol><li>Click <b>“More info”</b>.</li><li>Click <b>“Run anyway”</b>.</li></ol>
          <p>If in doubt: all the code is open on GitHub, and you can check the file on VirusTotal before running it.</p>''')
rep('''<summary>Как установить APK на Android?</summary>
        <div class="a">
          <ol>
            <li>Откройте этот сайт на телефоне и нажмите «Скачать APK».</li>
            <li>Откройте скачанный файл из уведомления или из «Загрузок».</li>
            <li>Android попросит разрешить установку из этого источника (браузера) — разрешите и вернитесь назад.</li>
            <li>Нажмите «Установить». Если появится Google Play Защита — «Всё равно установить».</li>
          </ol>
          <p>Новые версии приложение найдёт само и предложит скачать.</p>''',
'''<summary>How do I install the APK on Android?</summary>
        <div class="a">
          <ol>
            <li>Open this site on your phone and tap “Download APK”.</li>
            <li>Open the downloaded file from the notification or from Downloads.</li>
            <li>Android asks you to allow installs from this source (your browser) — allow it and go back.</li>
            <li>Tap “Install”. If Google Play Protect appears, choose “Install anyway”.</li>
          </ol>
          <p>The app finds new versions by itself and offers to download them.</p>''')
rep('''<summary>Как поставить MyTunes на Google TV или Android TV?</summary>
        <div class="a">
          <p>Телевизор не умеет скачивать файлы из браузера, поэтому есть два простых способа:</p>
          <ol>
            <li><b>Downloader.</b> Установите из Google Play приложение Downloader, разрешите ему установку неизвестных приложений (Настройки → Приложения → Безопасность) и откройте в нём адрес <code>knpsrb.github.io/mytunes</code> или прямую ссылку на APK.</li>
            <li><b>Send Files to TV.</b> Поставьте одноимённое приложение на телефон и на ТВ, скачайте APK на телефон и отправьте на телевизор.</li>
          </ol>
          <p>Затем на компьютере: Настройки → «Синхронизация» → «Включить», а на телевизоре: Настройки → «Найти компьютер в сети» и 6-значный код с экрана компьютера.</p>''',
'''<summary>How do I put MyTunes on Google TV or Android TV?</summary>
        <div class="a">
          <p>A TV can’t download files from a browser, so there are two easy ways:</p>
          <ol>
            <li><b>Downloader.</b> Install the Downloader app from Google Play, allow it to install unknown apps (Settings → Apps → Security) and open <code>knpsrb.github.io/mytunes</code> or a direct APK link in it.</li>
            <li><b>Send Files to TV.</b> Install the app of that name on your phone and TV, download the APK on your phone and send it to the TV.</li>
          </ol>
          <p>Then on the computer: Settings → Sync → Turn on; and on the TV: Settings → Find computer on network, and enter the 6-digit code shown on the computer.</p>''')
rep('''<summary>Где хранится моя музыка и данные?</summary>
        <div class="a">
          <p><b>Только на ваших устройствах.</b> У MyTunes нет серверов, аккаунтов и аналитики. Треки, плейлисты, оценки и история прослушиваний лежат в памяти приложения, а синхронизация между компьютером, телефоном и ТВ идёт напрямую по вашей локальной сети.</p>
          <p>В интернет плеер выходит только чтобы проверить новую версию на GitHub и, когда вы сами нажмёте «Найти тексты», — к открытой базе текстов lrclib.net. Всю медиатеку можно сохранить в один .zip и перенести куда угодно.</p>''',
'''<summary>Where are my music and data stored?</summary>
        <div class="a">
          <p><b>Only on your devices.</b> MyTunes has no servers, accounts or analytics. Tracks, playlists, ratings and listening history live in the app’s storage, and sync between your computer, phone and TV goes directly over your local network.</p>
          <p>The player only goes online to check GitHub for a new version and, when you tap “Find lyrics” yourself, to reach the open lyrics database lrclib.net. You can save your whole library to one .zip and move it anywhere.</p>''')
rep('''<summary>macOS не открывает приложение. Что делать?</summary>
        <div class="a">
          <p>Приложение не подписано сертификатом Apple. Откройте «Системные настройки» → «Конфиденциальность и безопасность» и нажмите <b>«Всё равно открыть»</b> рядом с MyTunes. Это нужно сделать один раз.</p>''',
'''<summary>macOS won’t open the app. What do I do?</summary>
        <div class="a">
          <p>The app isn’t signed with an Apple certificate. Open System Settings → Privacy &amp; Security and click <b>“Open Anyway”</b> next to MyTunes. You only need to do this once.</p>''')
rep('''<summary>Можно слушать Spotify, Яндекс Музыку или VK?</summary>
        <div class="a">
          <p>Нет — MyTunes играет ваши собственные файлы: mp3, flac, wav, ogg, m4a и aac. Это плеер для тех, у кого есть своя коллекция и кто хочет, чтобы она жила на всех устройствах сразу.</p>''',
'''<summary>Can I play Spotify, Apple Music or YouTube Music?</summary>
        <div class="a">
          <p>No — MyTunes plays your own files: mp3, flac, wav, ogg, m4a and aac. It’s a player for people who have their own collection and want it on all their devices at once.</p>''')
rep('''<summary>Это правда бесплатно? В чём подвох?</summary>
        <div class="a">
          <p>Подвоха нет: проект с открытым кодом под лицензией MIT, без рекламы и платных функций. Лучшая помощь — рассказать друзьям, поставить звезду на GitHub или написать о найденной ошибке.</p>''',
'''<summary>Is it really free? What’s the catch?</summary>
        <div class="a">
          <p>No catch: it’s an open-source project under the MIT license, with no ads and no paid features. The best way to help is to tell your friends, star it on GitHub or report a bug you find.</p>''')

# ---------- финал и подвал ----------
rep('<h2 class="rv">Включите свою <span class="ac">музыку.</span></h2>', '<h2 class="rv">Play your <span class="ac">music.</span></h2>')
rep('        Скачать бесплатно\n', '        Download for free\n')
rep('>Звезда на GitHub</a>', '>Star on GitHub</a>')
rep('<img src="icon.png" alt="" width="24" height="24"', '<img src="../icon.png" alt="" width="24" height="24"')
rep('<span>Открытый код · лицензия MIT</span>', '<span>Open source · MIT license</span>')
rep('>Все релизы</a>', '>All releases</a>')
rep('>Сообщить об ошибке</a>', '>Report a bug</a>')

# ---------- скрипт ----------
rep("{t:'Главная', f:'home', c:'Медиатека, рекомендации и плеер — всё на одном экране.'}",
    "{t:'Home', f:'home', c:'Library, recommendations and the player — all on one screen.'}")
rep("{t:'Сейчас играет', f:'now-playing', c:'Обложка, эквалайзер и визуализатор. Вид плеера настраивается.'}",
    "{t:'Now playing', f:'now-playing', c:'Cover art, equalizer and visualizer. The player’s look is customizable.'}")
rep("{t:'Текст песни', f:'lyrics', c:'Строки подсвечиваются по ходу песни — можно подпевать.'}",
    "{t:'Lyrics', f:'lyrics', c:'Lines light up as the song plays, so you can sing along.'}")
rep("{t:'Очередь', f:'queue', c:'Очередь с перетаскиванием и выстраиванием по темпу и тональности.'}",
    "{t:'Queue', f:'queue', c:'A drag-and-drop queue that can be ordered by tempo and key.'}")
rep("{t:'Музыка под момент', f:'smart-mix', c:'Плейлист по настроению — из вашей же медиатеки.'}",
    "{t:'Music for the moment', f:'smart-mix', c:'A playlist for your mood, made from your own library.'}")
rep("{t:'Статистика', f:'stats', c:'Минуты, топы и графики по часам, дням и месяцам.'}",
    "{t:'Stats', f:'stats', c:'Minutes, top lists and charts by hour, day and month.'}")
rep("{t:'Итоги года', f:'wrapped', c:'Истории о вашем музыкальном годе с разными оформлениями.'}",
    "{t:'Year in music', f:'wrapped', c:'Stories about your year in music, in different designs.'}")
rep("{t:'Телефон', phones:['mobile','mobile-now-playing'], c:'На телефоне — та же медиатека, фоновое воспроизведение и пульт для других экранов.'}",
    "{t:'Phone', phones:['mobile','mobile-now-playing'], c:'On your phone: the same library, background playback and a remote for other screens.'}")
rep("im.src = 'screenshots/'+p+'.png'", "im.src = 'screenshots/'+p+'.png'")
rep("el.src = 'screenshots/'+s.f+'.png'", "el.src = 'screenshots/'+s.f+'.png'")
rep("var names = {win:'для Windows', mac:'для Mac', android:'для Android', tv:'для Google TV'};",
    "var names = {win:'for Windows', mac:'for Mac', android:'for Android', tv:'for Google TV'};")
rep("heroLabel.textContent = 'Скачать ' + names[os];", "heroLabel.textContent = 'Download ' + names[os];")
rep("heroLabel.textContent = 'Выбрать версию';", "heroLabel.textContent = 'Choose a version';", 2)
rep("'Версии для iPhone пока нет — есть для Windows, macOS, Android и Google TV. <a href=\"#download\">Все версии</a>'",
    "'There’s no iPhone version yet — there are versions for Windows, macOS, Android and Google TV. <a href=\"#download\">All versions</a>'")
rep("'Версии для Linux пока нет — есть для Windows, macOS, Android и Google TV. <a href=\"#download\">Все версии</a>'",
    "'There’s no Linux version yet — there are versions for Windows, macOS, Android and Google TV. <a href=\"#download\">All versions</a>'")
rep("+ ' МБ'; }", "+ ' MB'; }")
rep("heroNote.innerHTML = 'Версия ' + rel.tag_name.replace(/^v/, '') + ' · ' + mb(found[heroKey].size) + ' · <a href=\"#download\">другие системы</a>';",
    "heroNote.innerHTML = 'Version ' + rel.tag_name.replace(/^v/, '') + ' · ' + mb(found[heroKey].size) + ' · <a href=\"#download\">other systems</a>';")
rep("toLocaleDateString('ru-RU', {day:'numeric', month:'long', year:'numeric'})", "toLocaleDateString('en-US', {day:'numeric', month:'long', year:'numeric'})", 2)
rep("innerHTML = 'Версия ' + rel.tag_name.replace(/^v/, '') + (d ? ' от ' + d : '') + '. Список изменений — на <a href=\"' + REL + '\">странице релиза</a>. Там же демо-версия с готовой медиатекой — чтобы попробовать без своих файлов.';",
    "innerHTML = 'Version ' + rel.tag_name.replace(/^v/, '') + (d ? ', released ' + d : '') + '. Changes are on the <a href=\"' + REL + '\">release page</a>, along with a demo that has a ready-made library, so you can try it without your own files.';")
rep("m.textContent = 'Читать полностью';", "m.textContent = 'Read more';")
rep("m.textContent = o ? 'Читать полностью' : 'Свернуть';", "m.textContent = o ? 'Read more' : 'Show less';")
rep("'<span class=\"new\">Последняя</span>'", "'<span class=\"new\">Latest</span>'")
rep("'<p>Исправления и улучшения.</p>'", "'<p>Fixes and improvements.</p>'")

# ---------- Поддержать ----------
rep('<a href="#support" data-support hidden>Поддержать</a>', '<a href="#support" data-support hidden>Support</a>')
rep('<span class="eyebrow rv">Поддержать</span>', '<span class="eyebrow rv">Support</span>')
rep('<h2 class="rv">Поддержите MyTunes</h2>', '<h2 class="rv">Support MyTunes</h2>')
rep('<p class="lead rv">MyTunes бесплатный, без рекламы и подписок, и его делает один человек. Если плеер вам нравится, можно поддержать разработку криптовалютой: переведите любую сумму на один из кошельков ниже.</p>',
    '<p class="lead rv">MyTunes is free, with no ads or subscriptions, and it’s made by one person. If you like the player, you can support its development with crypto: send any amount to one of the wallets below.</p>')
rep('<p class="wallet-note rv">Отправляйте монеты только в указанной сети: перевод в другой сети не дойдёт, и вернуть его не получится.</p>',
    '<p class="wallet-note rv">Send coins only on the network shown: a transfer on another network won’t arrive and can’t be recovered.</p>')
rep("var T = {net:'Сеть ', copy:'Скопировать адрес', done:'Скопировано', sample:'Образец'};",
    "var T = {net:'Network: ', copy:'Copy address', done:'Copied', sample:'Sample'};")

rep('<a class="btn btn-gh" href="#support" data-support hidden>Поддержать криптовалютой</a>', '<a class="btn btn-gh" href="#support" data-support hidden>Support with crypto</a>')
rep('<a href="#support" data-support hidden>Поддержать проект</a>', '<a href="#support" data-support hidden>Support the project</a>')

# ---------- картинка превью ссылки ----------
rep('content="https://knpsrb.github.io/mytunes/og.png"', 'content="https://knpsrb.github.io/mytunes/og-en.png"', 2)

if errors:
    print('Не нашлось (русская страница поменялась — обновите пары в build-en.py):')
    for e in errors: print('  -', e)
    sys.exit(1)

# Русский текст остаться может только в комментариях скрипта/стилей,
# в регулярках для заголовков релизов и в ссылке на русскую версию.
ok_lines = ('/*', 'Скачать|Download', 'Что нового', 'Русская версия')
left = [l.strip() for l in s.split('\n') if re.search('[А-Яа-яЁё]', l) and not any(k in l for k in ok_lines)]
if left:
    print('Остался русский текст:')
    for l in left: print('  ', l[:140])
    sys.exit(1)

os.makedirs(os.path.dirname(DST), exist_ok=True)
open(DST, 'w', encoding='utf-8', newline='').write(s)
print('Готово:', DST)
