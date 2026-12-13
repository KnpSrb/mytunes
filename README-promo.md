# Ветка продвижения MyTunes

Что в ветке:

| Папка / файл | Что это |
|---|---|
| `site/` | Сайт-витрина для GitHub Pages: один `index.html` без сборки, скриншоты, иконка, картинка превью `og.png` |
| `.github/workflows/pages.yml` | Публикация `site/` на Pages. Ничего не делает, пока Pages не включены |
| `promo-kit/PLAN.md` | План на 4 недели, метрики, идеи вирусности |
| `promo-kit/PLACES.md` | Где публиковать и правила каждой площадки |
| `promo-kit/posts/` | Готовые тексты: Telegram, VK, Reddit (англ.), Пикабу, Хабр |
| `promo-kit/listings.md` | Описания для каталогов: AlternativeTo, 4PDA, IzzyOnDroid/F-Droid, awesome-списки |
| `promo-kit/stats.ps1` | Скачивания, звёзды и трафик через `gh api`; пишет историю в `stats-log.csv` |
| `promo-kit/og/` | Исходник картинки превью и скрипт, который её перерисовывает |

Код приложения (`index.html`, `main.js` и т. д.) в этой ветке не менялся.

## Сайт

Адрес после включения: **https://knpsrb.github.io/mytunes/**

- Определяет систему посетителя и подставляет в главную кнопку прямую ссылку на нужный файл последнего релиза (через GitHub API). Если API недоступен — кнопки ведут на страницу последнего релиза.
- `?from=wrapped` в адресе показывает плашку «Вам прислали итоги года из MyTunes. Соберите свои». Эту ссылку стоит вшить в картинку и текст кнопки «Поделиться итогами года».
- Без счётчиков, cookie и внешних шрифтов. Единственный внешний запрос — к `api.github.com` за ссылками на файлы.

Посмотреть локально: откройте `site/index.html` через любой локальный сервер (например, `npx serve site`), по `file://` не подгрузятся ссылки на файлы.

### Как включить GitHub Pages

Это настройки репозитория — их делаете вы.

**Способ 1 — через Actions (рекомендую, сайт обновляется сам)**

1. Влейте эту ветку в рабочую ветку `feature/v1.2-lyrics-smart-updates` (или в `main`) и отправьте на GitHub.
2. GitHub → репозиторий → **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. **Settings → Environments → github-pages → Deployment branches**: по умолчанию разрешена только ветка по умолчанию (`main`). Если публикуете из `feature/v1.2-lyrics-smart-updates`, добавьте её сюда.
4. Внесите любое изменение в `site/` и отправьте — или во вкладке **Actions → «Сайт (GitHub Pages)» → Run workflow** (кнопка появится, когда workflow будет в `main`).
5. Через 1–2 минуты сайт откроется по адресу выше.

**Способ 2 — без Actions, из отдельной ветки**

```powershell
git subtree push --prefix site origin gh-pages
```

Затем **Settings → Pages → Source: Deploy from a branch → `gh-pages` / `(root)`**. Минус: после каждой правки сайта команду нужно повторять.

### После включения

1. Проверьте превью: отправьте ссылку себе в Telegram — должна появиться картинка.
2. Заполните «About» репозитория (описание, сайт, темы):

```powershell
gh repo edit KnpSrb/mytunes --description "Бесплатный плеер для своей музыки: ПК, телефон и Google TV, вечеринка по QR, караоке, итоги года" --homepage "https://knpsrb.github.io/mytunes/" --add-topic music-player --add-topic electron --add-topic capacitor --add-topic android-tv --add-topic lyrics --add-topic karaoke --add-topic local-music
```

3. Добавьте ссылку на сайт в начало `README.md` и в описание следующего релиза.

### Обновить сайт

- Скриншоты: скопируйте нужные из `docs/screenshots/` в `site/screenshots/` (после `npm run screenshots`).
- Картинка превью: `npx electron promo-kit/og/make-og.js` из корня репозитория — перерисует `site/og.png`.
- Версию и ссылки на файлы менять не нужно — сайт берёт их из последнего релиза сам. Важно только сохранять имена файлов: `MyTunes-Setup-X.exe`, `MyTunes-Portable-X.exe`, `MyTunes-X-mac-arm64.dmg`, `MyTunes-X-mac-x64.dmg`, `MyTunes-X.apk`.

## Что сделать самому

1. Решить, когда вливать ветку, и включить Pages (выше).
2. Дописать своими словами места в `[скобках]` в `promo-kit/posts/habr.md`.
3. Публиковать посты по `promo-kit/PLAN.md`, сверяясь с правилами в `promo-kit/PLACES.md`.
4. Раз в день запускать `promo-kit/stats.ps1`.
