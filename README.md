# Carusel MVP / SwipeLab

Рабочий прототип генератора каруселей из **пользовательских тезисов**. Генерации через LLM пока нет, сервис не придумывает новые факты.

## Уже работает

- FastAPI: API генерации структуры слайдов, строгая валидация, OpenAPI, языки ru/en.
- React + TypeScript: создание карусели, предпросмотр и редактирование карточек.
- Четыре темы оформления, смена порядка, дублирование, удаление.
- Canvas рендерит PNG слайда размером 1080×1350 либо 1080×1080.
- Полный экспорт карусели: ZIP с упорядоченными PNG и многостраничный PDF (JPEG-слайды).
- На небольшом экране до генерации сначала видна форма, а не огромный пустой предпросмотр.
- Черновик сохраняется в localStorage текущего браузера.
- Локальный CI: pytest, проверка shell-скриптов и сборка React перед git push (GitHub Actions отключены).
- Raspberry Pi через существующий Nginx: локальная сборка публикуется в GitHub deploy/raspberry, а Raspberry скачивает готовый релиз одной командой и перезапускает systemd.

## Запуск API

Нужны Python 3.11+ и Node.js 20+.

~~~bash
cd backend
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8000
~~~

Документация API: http://localhost:8000/docs

## Запуск интерфейса

В другом терминале:

~~~bash
cd frontend
npm install
npm run dev
~~~

Откройте http://localhost:5173. Vite перенаправляет запросы /api на FastAPI (порт 8000).

## Генерация

POST /api/v1/carousels/generate

~~~json
{"topic":"5 ошибок новичков","source_text":"Не писать тесты: Рефакторинг становится рискованным.\nИгнорировать Git: Теряется история изменений.","slide_count":4,"platform":"instagram_portrait","language":"ru"}
~~~

Количество слайдов: 3–12. Когда тезисов меньше запрошенного, карусель короче, без выдуманных пунктов. Когда тезисов больше, чем мест, возвращается предупреждение о пропущенных.

## Локальные проверки и публикация для Raspberry Pi

После слияния изменений в main **на своём ноутбуке**:

~~~bash
git switch main
git pull --ff-only origin main
bash scripts/install-hooks.sh
bash scripts/publish-pi.sh
~~~

Скрипт запускает локальные тесты, собирает React и публикует готовые файлы в ветку deploy/raspberry. GitHub Actions для сборки не нужны.

На Raspberry Pi после одноразовой настройки:

~~~bash
~/bin/carusel-update
~~~

Сервис работает через systemd на 127.0.0.1:18787, а Nginx может проксировать запросы к нему. Существующую настройку Nginx нужно проверить до изменения: [Полная инструкция по Raspberry Pi и Nginx](docs/raspberry-pi.md).

## Структура

- backend/app/models.py: типизированный контракт запросов.
- backend/app/generator.py: логика разбиения текста на слайды.
- backend/app/main.py: HTTP API.
- frontend/src/api.ts: запросы к API.
- frontend/src/canvas.ts: единый рендерер для превью и PNG.
- frontend/src/App.tsx: UI редактора.

## Дальше отдельными PR

Улучшения дизайна, интеграция LLM, учётные записи и база проектов, платные тарифы. Пока нет пользователей, базы данных, облачного хранения и автопубликации. Черновик сохраняется только локально, не используйте его как единственную копию важных данных.

Разработка: main для стабильных версий; отдельные feat/* и fix/* ветки, PR и локальные проверки (без GitHub Actions).
