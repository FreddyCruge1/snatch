# Snatch

> Скачивай видео с YouTube, Twitter/X, Instagram, TikTok, Twitch, ВКонтакте и 1000+ других сайтов в пару кликов.

![Platform](https://img.shields.io/badge/platform-Windows-blue?style=flat-square)
![Electron](https://img.shields.io/badge/Electron-28-47848F?style=flat-square&logo=electron)
![License](https://img.shields.io/badge/license-MIT-green?style=flat-square)
![Version](https://img.shields.io/badge/version-2.1.0-purple?style=flat-square)

---

## ✨ Возможности

- **Очередь загрузок** — добавляй сразу несколько ссылок или список из буфера, последовательная или параллельная загрузка (1–4 одновременно) с прогрессом, скоростью и ETA по каждому файлу
- **Отмена загрузки** — остановка любого активного или ожидающего элемента очереди с корректным завершением процессов
- **Умные плейлисты** — выбор «Только это видео» или «Весь плейлист», галочки выбора роликов, сохранение в отдельную подпапку с нумерацией (`01 - Название`)
- **Обрезка по таймкодам** — скачивание нужного фрагмента видео или аудио («От / До»)
- **Аудио с обложкой и тегами** — выбор формата (`MP3`, `M4A`, `FLAC`, `WAV`), битрейта и автоматическое вшивание обложки и метаданных
- **Субтитры** — вшивание в видео или сохранение в отдельный `.srt` с выбором языка (`RU`, `EN`, все)
- **Поддержка прокси** — HTTP / SOCKS5 прокси в настройках для загрузок, плейлистов и обновления `yt-dlp`
- **Системные диалоги и Проводник** — выбор папки и `cookies.txt` через «Обзор…» и кнопка «Показать файл в Проводнике»
- **Системный трей** — сворачивание в трей для фоновых загрузок
- **Фирменная иконка и проверка обновлений** — автоматическая проверка новых релизов Snatch на GitHub
- **Встроенный медиаплеер** — потоковое воспроизведение скачанных видео и аудио прямо в приложении (Plyr) с поддержкой кириллицы
- **Автосортировка, история, cookies, 2 темы** — всё в одном установщике с вшитыми `yt-dlp` и `ffmpeg`

---

## 📥 Установка

### Простой способ (рекомендуется)

1. Скачай последний релиз: **[Snatch Setup.exe](https://github.com/FreddyCruge1/snatch/releases/latest)**
2. Запусти установщик
3. Готово — запускай Snatch из меню Пуск

### Запуск из исходников

Требования: [Node.js](https://nodejs.org) 18+

```bash
git clone https://github.com/FreddyCruge1/snatch.git
cd snatch
npm install
npm start
```

---

## 🔐 Скачивание с сайтов требующих авторизацию (ВКонтакте и др.)

Некоторые сайты (ВКонтакте, Bilibili и др.) требуют авторизацию для доступа к видео. Snatch поддерживает два способа передачи cookies.

### Способ 1 — Файл cookies.txt (рекомендуется, браузер можно держать открытым)

**Шаг 1 — Установи расширение для экспорта cookies:**

| Браузер | Расширение |
|---------|-----------|
| Chrome | [Get cookies.txt LOCALLY](https://chrome.google.com/webstore/detail/get-cookiestxt-locally/cclelndahbckbenkjhflpdbgdldlbecc) |
| Firefox | [cookies.txt](https://addons.mozilla.org/en-US/firefox/addon/cookies-txt/) |
| Edge | [Get cookies.txt LOCALLY](https://microsoftedge.microsoft.com/addons/detail/get-cookiestxt-locally/helkgkhjbclbhdkbmclopcfpdbdbikge) |
| Vivaldi | [Get cookies.txt LOCALLY](https://chrome.google.com/webstore/detail/get-cookiestxt-locally/cclelndahbckbenkjhflpdbgdldlbecc) (поддерживает расширения Chrome) |
| Opera | [Get cookies.txt LOCALLY](https://chrome.google.com/webstore/detail/get-cookiestxt-locally/cclelndahbckbenkjhflpdbgdldlbecc) |
| Brave | [Get cookies.txt LOCALLY](https://chrome.google.com/webstore/detail/get-cookiestxt-locally/cclelndahbckbenkjhflpdbgdldlbecc) |

**Шаг 2 — Экспортируй cookies:**
1. Зайди на **vkvideo.ru** (или другой нужный сайт) и авторизуйся
2. Нажми на иконку расширения в панели браузера
3. Нажми **Export** → сохрани файл как `cookies.txt`

**Шаг 3 — Настрой Snatch:**
1. Открой **Настройки** в Snatch
2. Включи **"Использовать cookies из браузера"**
3. В поле **"Путь к файлу cookies.txt"** укажи путь к файлу, например: `C:/Users/Acer/Downloads/cookies.txt`
4. Нажми **Сохранить**

**Шаг 4 — Скачивай:**
1. На главном экране включи переключатель **COOKIES** (правый верхний угол карточки)
2. Вставь ссылку на видео ВКонтакте
3. Нажми **Скачать**

> ⚠️ **Важно:** Для YouTube cookies включать не нужно — оставь переключатель выключенным.

---

### Способ 2 — Напрямую из браузера (браузер должен быть закрыт)

1. В настройках включи **"Использовать cookies из браузера"**
2. Выбери свой браузер из списка
3. **Полностью закрой браузер** перед скачиванием
4. Включи переключатель COOKIES на главном экране и скачивай

---

## 🎯 Поддерживаемые сайты

Через yt-dlp поддерживается более 1000 сайтов, включая:

| Сайт | Требует cookies? |
|------|----------------|
| YouTube | ❌ |
| Twitter / X | ❌ |
| Instagram | ❌ |
| TikTok | ❌ |
| Twitch | ❌ |
| Reddit | ❌ |
| ВКонтакте | ✅ |
| Bilibili | Зависит от видео |
| Facebook | Зависит от видео |

Полный список: [yt-dlp/supportedsites.md](https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md)

---

## 🛠️ Технологии

| Технология | Назначение | Лицензия |
|------------|-----------|----------|
| [Electron](https://electronjs.org) | Desktop-фреймворк | MIT |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Скачивание видео | Unlicense |
| [ffmpeg](https://ffmpeg.org) | Обработка видео | LGPL 2.1+ |
| [Plyr](https://plyr.io) | Видеоплеер | MIT |

---

## 📄 Лицензия

MIT © 2026

This application uses [yt-dlp](https://github.com/yt-dlp/yt-dlp), [ffmpeg](https://ffmpeg.org) and [Plyr](https://plyr.io) under their respective open source licenses.
