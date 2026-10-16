# Raspberry Pi: GitHub release branch + systemd + existing Nginx

## Pipeline
- Laptop: after merging PRs to main, run local pytest + TypeScript/Vite build using scripts/publish-pi.sh.
- GitHub: separate deploy/raspberry branch holds ONLY the tested backend source and compiled frontend/dist. No GitHub Actions required.
- Pi: ~/bin/carusel-update fetches deploy/raspberry and activates it using systemd with a health check and rollback.
- Existing Nginx: route a dedicated hostname to 127.0.0.1:18787. Do not replace existing configuration.
- This is a manual deployment; an ordinary git push to main does not deploy automatically.

## On the laptop after merging PR #1 and deployment PR
Run:
~~~bash
git switch main
git pull --ff-only origin main
bash scripts/install-hooks.sh
bash scripts/publish-pi.sh
~~~
publish-pi.sh requires clean main matching origin/main. It executes scripts/local-ci.sh on the laptop, then publishes the tested bundle to the deploy branch. Since frontend/dist is built on the laptop and stored on deploy/raspberry, Pi needs no Node.js.

## One-time Raspberry setup
Change the sample hostname and username to yours. On the laptop:
~~~bash
scp scripts/pi/bootstrap.sh scripts/pi/update-from-github.sh pi@raspberrypi.local:~/
ssh -t pi@raspberrypi.local 'bash ~/bootstrap.sh'
~~~
This installs Python 3.11+, venv, git and curl, creates a user systemd service with linger and installs ~/bin/carusel-update. It listens only on 127.0.0.1:18787 and survives SSH logout and reboots.

### Read-only deploy key (private GitHub repository)
On Pi:
~~~bash
mkdir -p ~/.ssh
chmod 700 ~/.ssh
ssh-keygen -t ed25519 -f ~/.ssh/id_ed25519_carusel -C "carusel-raspberry-deploy"
cat ~/.ssh/id_ed25519_carusel.pub
~~~
Add the displayed PUBLIC key to the repository Settings -> Deploy keys -> Add deploy key, leaving **Allow write access** OFF. Do not share the private key. GitHub instructions: https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys

Edit ~/.ssh/config on Pi to include (merge with existing config if needed):
~~~sshconfig
Host github.com
    HostName github.com
    User git
    IdentityFile ~/.ssh/id_ed25519_carusel
    IdentitiesOnly yes
~~~
~~~bash
chmod 600 ~/.ssh/config
ssh -T git@github.com
~~~
On first connection verify GitHub's host fingerprint before accepting:
https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints

## Updating on Pi
After publishing a tested release from the laptop, SSH into Pi:
~~~bash
~/bin/carusel-update
~~~
The updater uses git fetch (equivalent source synchronization to pull, but never overwrites a running directory), extracts release into its own directory, installs production Python dependencies, switches a current symlink, restarts systemd, checks both API and website. On failure it returns to the previous release.

Check status:
~~~bash
systemctl --user status carusel --no-pager
journalctl --user -u carusel -n 80 --no-pager
curl -fsS http://127.0.0.1:18787/api/v1/health
~~~

## Nginx
First inspect existing active Nginx configuration:
~~~bash
sudo nginx -T | grep -E 'server_name|listen|proxy_pass|include'
~~~
DO NOT overwrite existing /etc/nginx/nginx.conf or other server blocks. See docs/nginx-carusel.example.conf. A distinct hostname can route to the app:
~~~nginx
server {
  listen 80;
  server_name carusel.example.com;
  location / {
    proxy_pass http://127.0.0.1:18787;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
~~~
If TLS terminates in Nginx, adapt this to an HTTPS virtual host. If Cloudflare Tunnel or ngrok already tunnels Nginx, route the new hostname to existing Nginx instead of creating a second tunnel. Check with sudo nginx -t and then sudo systemctl reload nginx.

Prefer a separate subdomain, not /carusel/: the current React bundle uses root-relative paths and /api. For private staging, use Cloudflare Access or an authentication gate; this MVP has no login.

## Notes
Git hooks only run on YOUR computer after you install them; GitHub connector pushes from ChatGPT do not run your local tests. Only running scripts/publish-pi.sh locally publishes a tested deployment. Compiled files belong solely to deploy/raspberry, not main. Do not merge deploy/raspberry into main. Old releases remain on disk for rollback and can be pruned manually later.
