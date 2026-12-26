# PDF Toolkit v1.2.0

## Что нового / What's New / Yangiliklar

### Русский
- **Новый интерфейс и темы**: сворачиваемая боковая панель, недавние инструменты, быстрый поиск `Ctrl+K`, светлая и тёмная темы, плавные анимации и чёткие иконки `lucide-react`.
- **Встроенный PDF Ридер**: чтение прямо внутри приложения — выделение и копирование текста, поиск `Ctrl+F`, миниатюры и оглавление, режимы ленты / одной страницы / разворота, темы чтения (обычная / сепия / ночной режим), печать и переход в редактор в 1 клик.
- **Улучшенный редактор PDF**: векторный рендер `pdfjs-dist`, маркер (`highlight`), ластик (`whiteout`), линия (`line`), толщина обводки, изменение размера и перемещение элементов, двойной клик для редактирования текста, Undo/Redo.
- **Полноценный узбекский язык (`uz`)**: полный перевод интерфейса на латинский узбекский язык (переключатель `RU | UZ | EN` сохраняет открытые файлы и правки).
- **Моментальный запуск Desktop-версии**: параллельный старт серверов, кэширование Python и полностью фоновая проверка обновлений на GitHub без задержки при открытии.
- **Новая иконка Windows**: логотип приложения теперь встроен напрямую в `.exe`, ярлыки и установщик.
- **Исправлено 20+ багов**: `dpi` в PDF→JPG, лишняя рамка вокруг подписи, поворот страниц в `crop`/`edit-pdf`, фразы с запятыми в `redact`, совместимость `protect`/`unlock` с `pypdf 5/6`, кириллические пути в PDF/A, CSP `blob:`/`worker-src`, офисные конвертации и MCP-сервер.

### English
- **Redesigned UI & Themes**: collapsible sidebar, recent tools, `Ctrl+K` command palette, light & dark modes, smooth animations, and crisp `lucide-react` icons.
- **Built-in PDF Reader**: read PDFs directly inside the app with text selection, `Ctrl+F` search, thumbnails & outline, continuous/single/spread layouts, sepia & night modes, print, and 1-click Edit.
- **Upgraded PDF Editor**: crisp `pdfjs-dist` rendering, highlighter, whiteout, line tool, stroke width, move & resize handles, inline text editing, Undo/Redo.
- **Full Uzbek (`uz`) Language**: complete Latin Uzbek localization alongside `RU` and `EN` with state-preserving switching.
- **Instant Desktop Startup**: parallel server launch, cached Python verification, and non-blocking background GitHub auto-updates.
- **New Windows App Icon**: brand logo properly embedded into `.exe`, installer, and shortcuts.
- **20+ Bug Fixes**: `dpi` in PDF→JPG, signature border box, rotated page crop/edit coordinates, comma-safe redaction, `pypdf 5/6` encryption, Cyrillic Windows paths in PDF/A, CSP `blob:`/`worker-src`, Office converters, and MCP server.

### O'zbekcha
- **Yangi interfeys va mavzular**: yig'iladigan yon panel, so'nggi vositalar, `Ctrl+K` tezkor qidiruv, yorug' va tungi mavzular, ravon animatsiyalar va `lucide-react` ikonkalari.
- **O'rnatilgan PDF O'quvchi**: matn tanlash, `Ctrl+F` qidiruv, miniatyura va mundarija, sepiya va tungi rejim, chop etish va bir bosishda tahrirlagichga o'tish.
- **Yangilangan PDF Tahrirlagich**: tiniq `pdfjs-dist` ko'rinishi, marker, o'chirgich, chiziq, qalinlik sozlamasi, o'lcham o'zgartirish va sudrab ko'chirish.
- **To'liq o'zbek tili (`uz`)** va **tez ishga tushuvchi Desktop ilova** (fon yangilanishlari va yangi Windows `.exe` ikonkasi bilan).
