# Deploying Cozynet

Cozynet runs on the same VPS as Diana and reads Diana's PostgreSQL database.

```
browser ─► Cloudflare (proxy, TLS) ─► nginx :443 (Origin CA cert)
                                        ├─ /        static files from current/dist
                                        └─ /api/    ─► node build/server.js on 127.0.0.1:3000
                                                         └─► PostgreSQL over the Unix socket
```

- Releases live in `/opt/cozynet/releases/<utc-time>-<sha>`. `/opt/cozynet/current` is a symlink to the live one.
- The systemd unit `cozynet.service` runs as the `cozynet` user, with secrets in `/etc/cozynet/cozynet.env`.
- nginx only accepts 443, and ufw only lets Cloudflare's IP ranges reach it. Port 80 belongs to Diana.
- Releases are built locally by `scripts/deploy.sh deploy frontend`, uploaded, switched atomically and health-checked by `/usr/local/sbin/diana-deploy release frontend`. If the health check fails, it switches back on its own.

## Before you start

Diana on the VPS must already hold the production data and be the game server cabinets talk to. Cozynet only reads and writes that database. If ARTEMiS on the old box is still taking plays, the site will show stale data.

## One-time server setup (run on the VPS)

### 1. Packages and users

```sh
sudo apt update
sudo apt install -y nginx nodejs
node --version   # must match the Node 24 version used to build the release (native argon2 binary)

# nginx's default site listens on :80, which Diana owns
sudo rm -f /etc/nginx/sites-enabled/default

sudo useradd --system --home /nonexistent --shell /usr/sbin/nologin cozynet
sudo install -d -o root -g cozynet -m 750 /opt/cozynet /opt/cozynet/releases
sudo install -d -o root -g cozynet -m 750 /etc/cozynet
```

### 2. Release helper

Nothing to do on the server. `scripts/deploy.sh sync` (or `make sync`, see Deploying) installs `/usr/local/sbin/diana-deploy` and its sudoers rule from your machine.

### 3. Database role

Cozynet connects over the Unix socket with peer authentication, so there is no database password to manage. Look up Diana's database name and owner role in `/opt/diana/config/core.yaml` (`database.name` and `database.username`). The commands below assume `aime` for both.

```sh
sudo -u postgres psql -d aime <<'SQL'
CREATE ROLE cozynet LOGIN;
GRANT CONNECT ON DATABASE aime TO cozynet;
GRANT USAGE ON SCHEMA public TO cozynet;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cozynet;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cozynet;
-- tables created later by Diana's migrations
ALTER DEFAULT PRIVILEGES FOR ROLE aime IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cozynet;
ALTER DEFAULT PRIVILEGES FOR ROLE aime IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO cozynet;
SQL

sudo -u cozynet psql -d aime -c 'select count(*) from aime_user'   # should print a number
```

Cozynet has no DDL rights. Schema changes, including the `cozynet_*` tables, come from Diana's migrations (`diana-db migrate`).

### 4. Secrets

```sh
sudo install -o root -g cozynet -m 640 /dev/null /etc/cozynet/cozynet.env
sudoedit /etc/cozynet/cozynet.env    # fill in from deploy/cozynet.env.example
```

To keep everyone logged in through the move, copy `JWT_SECRET`, `RATELIMIT_KEY` and the Turnstile keys from the old server's `.env`.

### 5. systemd

```sh
sudo cp deploy/systemd/cozynet.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable cozynet   # it starts after the first deploy creates /opt/cozynet/current
```

(Copy the `deploy/` folder to the server first, e.g. `scp -r deploy vps:~/`.)

## Cloudflare (registrar and DNS for example.com)

Do these in the Cloudflare dashboard for the `example.com` zone.

1. **Origin certificate.** Go to SSL/TLS → Origin Server → Create Certificate.
   - Choose RSA, with hostnames `example.com` and `*.example.com` and a 15-year validity.
   - Save both parts on the server:

     ```sh
     sudo install -d -m 755 /etc/ssl/cloudflare
     sudoedit /etc/ssl/cloudflare/example.com.pem   # paste the Origin Certificate
     sudoedit /etc/ssl/cloudflare/example.com.key   # paste the Private Key (Cloudflare shows it only once)
     sudo chmod 600 /etc/ssl/cloudflare/example.com.key
     ```

2. **Encryption mode.** Go to SSL/TLS → Overview and set **Full (strict)**. Then go to SSL/TLS → Edge Certificates and turn on **Always Use HTTPS**. Leave HSTS off in Cloudflare, because nginx already sends it.
3. **DNS records.** Change these only at cutover (see below). Both must be **Proxied** (orange cloud):

   | Type | Name | Content |
   |------|------|---------|
   | A | `example.com` (`@`) | VPS public IPv4 |
   | A | `www` | VPS public IPv4 |

   Delete any AAAA records that still point at the old server.
4. **Turnstile.** Make sure the site's hostname list includes `example.com`.

## nginx and firewall

```sh
sudo cp deploy/nginx/cozynet.conf /etc/nginx/sites-available/cozynet.conf
sudo ln -sf /etc/nginx/sites-available/cozynet.conf /etc/nginx/sites-enabled/
sudo /usr/local/sbin/diana-deploy --local config cloudflare-ips   # writes conf.d/cloudflare-realip.conf, reloads nginx, adds ufw 443 rules

# keep ssh and Diana reachable BEFORE enabling ufw
sudo ufw allow 2222/tcp comment ssh
sudo ufw allow 80/tcp comment diana
sudo ufw allow 8443/tcp comment diana
sudo ufw allow 22345/tcp comment diana
sudo ufw allow in on tailscale0
sudo ufw enable
sudo ufw status numbered
```

Refresh the Cloudflare ranges monthly:

```sh
echo '0 4 1 * * root /usr/local/sbin/diana-deploy --local config cloudflare-ips' | sudo tee /etc/cron.d/cloudflare-ips
```

## Deploying

Releases are built and shipped locally from your workstation with `scripts/deploy.sh`.

1. Create `frontend/.env.production.local` (gitignored) with `CDN_URL` and `TURNSTILE_SITE_KEY`, which get compiled into the browser bundle.
2. Once (and after any edit to `scripts/deploy.sh`), from the repo root on your machine: `scripts/deploy.sh sync` (or `make sync`). It installs `/usr/local/sbin/diana-deploy`, systemd units, sudoers, and nginx configs on the server (asks for your sudo password once).
3. Run `scripts/deploy.sh deploy frontend` (or `both`). `scripts/deploy.sh rollback frontend` goes back one release; `scripts/deploy.sh versions frontend` shows what's live.

`scripts/deploy.sh` builds `dist/`, `build/server.js` and the production `node_modules` locally, uploads the tarball, and the server script unpacks it to a new release, switches `current`, restarts the service and checks `/api/`. It keeps the last 5 releases.

Logs: `sudo journalctl -u cozynet -f`

## Test before switching DNS

On the VPS:

```sh
curl -sk --resolve example.com:443:127.0.0.1 https://example.com/ | head        # index.html
curl -sk --resolve example.com:443:127.0.0.1 -o /dev/null -w '%{http_code}\n' https://example.com/api/   # 401
```

From your machine, add `<VPS IP> example.com` to `/etc/hosts` for a moment and log in. Expect a certificate warning, because the origin certificate is only trusted by Cloudflare. ufw blocks this unless you allow your own IP on 443 temporarily.

## Cutover

1. Deploy and test as above.
2. In Cloudflare DNS, point the `@` and `www` A records at the VPS. Proxied records switch within seconds.
3. Watch `journalctl -u cozynet -f` and nginx's `/var/log/nginx/access.log`.
4. On the old server:
   - stop the old Cozynet process;
   - close MariaDB 3306 and port 3000 to the internet;
   - remove the `make-recommendations.py` cron job, or move it.

Rollback during cutover: point DNS back at the old server, which is still intact.
