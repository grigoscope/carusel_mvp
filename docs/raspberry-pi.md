# Raspberry Pi staging: локальный CI + SSH + постоянный HTTPS

Схема: ноутбук -> локальный pytest + TypeScript/Vite -> SSH/rsync -> Raspberry Pi (user systemd) -> Cloudflare Tunnel. GitHub Actions не используются.

## Предварительные условия

- Raspberry Pi OS Bookworm/Debian с systemd, Python 3.11+ и SSH-доступом.
- На ноутбуке Python 3.11+, Node.js 20+, npm, SSH и rsync.
- У пользователя на Raspberry должны быть права sudo **только для первоначальной настройки**.
- Доступ к GitHub с Raspberry не нужен: собираем frontend и передаём готовые файлы с ноутбука.
- Наш сервис занимает только **127.0.0.1:18787** и не мешает сайтам на обычных портах 80/443.

## 1. Подготовить Raspberry (один раз)

После клонирования проекта на ноутбуке:

~~~bash
scp scripts/pi/bootstrap.sh pi@raspberrypi.local:~/carusel-bootstrap.sh
ssh -t pi@raspberrypi.local 'bash ~/carusel-bootstrap.sh'
~~~

Замените pi@raspberrypi.local на свой рабочий SSH-адрес (можно Tailscale IP или DNS-имя). Скрипт установит Python/rsync/curl, включит linger и создаст сервис systemd пользователя. Пароли, ключи SSH и токены в репозиторий не добавлять.

## 2. Проверки полностью на ноутбуке

~~~bash
bash scripts/install-hooks.sh
bash scripts/local-ci.sh
~~~

После установки Git hook перед **каждым git push** запускает pytest и сборку frontend. Пуш прерывается при ошибке. Hooks локальны для текущего клона, на другие компьютеры не передаются без отдельной установки.

Первый запуск устанавливает зависимости. Пока нет package-lock.json, npm выбирает версии по диапазонам package.json. Позже добавим lockfile для воспроизводимости.

## 3. Деплой через SSH

~~~bash
export PI_SSH_TARGET=pi@raspberrypi.local
export PI_SSH_PORT=22
bash scripts/deploy-pi.sh
~~~

Каждый деплой:
1. Запускает локальные тесты и сборку.
2. Отправляет по SSH/rsync только backend-код, backend requirements и уже собранный frontend/dist.
3. На Raspberry создаёт **отдельную Python venv для каждого релиза**, устанавливая ARM-совместимые зависимости.
4. Переключает симлинк current, перезапускает user systemd-сервис.
5. Проверяет /api/v1/health. При неудаче **восстанавливает предыдущий релиз**.

Программа продолжает работать после закрытия SSH, ноутбука и перезагрузки Raspberry (при условии включённого systemd linger). Деплой запускается вручную, поэтому случайные незаконченные изменения не отправляются на Raspberry; скрипт тестирует текущее содержимое локальных файлов, даже если оно ещё не закоммичено.

Для осмотра сервиса:
~~~bash
ssh pi@raspberrypi.local 'systemctl --user status carusel --no-pager'
ssh pi@raspberrypi.local 'journalctl --user -u carusel -n 100 --no-pager'
ssh pi@raspberrypi.local 'curl -fsS http://127.0.0.1:18787/api/v1/health'
~~~

## 4. Cloudflare Tunnel, HTTPS 24/7

Для постоянного удобного адреса нужен домен, DNS которого обслуживает Cloudflare. Если домена нет, используйте ngrok с выделяемым dev-доменом (см. официальный сайт).

На Raspberry установите cloudflared из официального APT-репозитория (поддерживаемый Debian/Ubuntu):

~~~bash
sudo mkdir -p --mode=0755 /usr/share/keyrings
curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | sudo tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' | sudo tee /etc/apt/sources.list.d/cloudflared.list
sudo apt-get update
sudo apt-get install -y cloudflared
~~~

Для другой архитектуры Raspberry проверьте пакет на странице https://developers.cloudflare.com/tunnel/features/locally-managed-tunnels/create-local-tunnel/

~~~bash
cloudflared tunnel login
cloudflared tunnel create carusel-staging
cloudflared tunnel list
~~~

На headless Raspberry команда login выводит ссылку, которую можно открыть в браузере ноутбука. Из результата tunnel create возьмите UUID. В ~/.cloudflared/config.yml создайте:

~~~yaml
tunnel: UUID-ВАШЕГО-ТУННЕЛЯ
credentials-file: /home/pi/.cloudflared/UUID-ВАШЕГО-ТУННЕЛЯ.json
ingress:
  - hostname: demo.example.com
    service: http://127.0.0.1:18787
  - service: http_status:404
~~~

Поменяйте pi, UUID и demo.example.com на реальные значения.

~~~bash
cloudflared tunnel route dns carusel-staging demo.example.com
cloudflared tunnel --config ~/.cloudflared/config.yml ingress validate
sudo cloudflared --config /home/pi/.cloudflared/config.yml service install
sudo systemctl enable --now cloudflared
~~~

Cloudflare поднимает внешний HTTPS; открывать TCP 18787 или перенаправлять порт на роутере **не нужно**. Для непубличного тестирования включите Cloudflare Access и разрешите доступ только вашим email-адресам. Без Access URL доступен другим людям, если они его узнают.

Документация Cloudflare: https://developers.cloudflare.com/tunnel/features/locally-managed-tunnels/as-a-service/linux/

## Если нет домена: ngrok вместо Cloudflare

На бесплатном тарифе ngrok доступен один домен разработки, закреплённый за аккаунтом, с ограничениями по трафику. Установите ngrok для Raspberry Pi по https://ngrok.com/download/raspberry-pi и добавьте токен **на Raspberry**, не в GitHub:

~~~bash
ngrok config add-authtoken YOUR_PRIVATE_TOKEN
ngrok config check
ngrok config edit
~~~

В конфигурации версии 3 сохраните agent.authtoken и добавьте:

~~~yaml
endpoints:
  - name: carusel-staging
    url: https://YOUR-ASSIGNED-DOMAIN.ngrok-free.app
    upstream:
      url: http://127.0.0.1:18787
~~~

Используйте **свой** dev-домен из кабинета ngrok. После сохранения проверьте `ngrok start carusel-staging`, остановите команду Ctrl+C и установите постоянную службу:

~~~bash
sudo ngrok service install --config /home/pi/.config/ngrok/ngrok.yml
sudo ngrok service start
~~~

Если `ngrok config check` указал другой путь, используйте его вместо `/home/pi/.config/ngrok/ngrok.yml`. Не запускайте **два туннеля одновременно**, если нужен только один тестовый адрес. Адрес сайта будет держаться, пока работает Raspberry, её интернет и ngrok-агент.

Документация: https://ngrok.com/download/raspberry-pi

## Диагностика

~~~bash
ssh pi@raspberrypi.local 'systemctl --user is-active carusel'
ssh pi@raspberrypi.local 'journalctl --user -u carusel -n 80 --no-pager'
ssh pi@raspberrypi.local 'sudo systemctl status cloudflared --no-pager'
~~~

Если SSH не работает без пароля, настройте ключи локально (ssh-keygen, ssh-copy-id) и проверьте BatchMode=yes до деплоя. Если systemctl --user сообщает Failed to connect to bus, проверьте, что выполняете команды от обычного SSH-пользователя с активной login-сессией и что linger включён.

Важно: это тестовый сервер, пока **без авторизации**. Нельзя размещать на публичном адресе личные данные/секреты или коммерчески использовать без дополнительного hardening, резервных копий и ограничений нагрузки.
