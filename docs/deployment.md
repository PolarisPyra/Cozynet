# Deploying Diana and Cozynet on a fresh VPS

This guide sets up one VPS that runs:

- **Diana**, the game server. Cabinets connect to it by IP on ports 80, 8443 and 22345.
- **Cozynet**, the web UI, at your domain behind Cloudflare.
- **PostgreSQL**, which both of them use.

```
cabinets ──► VPS public IP :80 / :8443 / :22345 ──► diana        (no proxy, no Cloudflare)
browsers ──► Cloudflare ──► VPS :443 nginx ──┬─► static files (Cozynet)
                                             └─► /api/ ──► node on 127.0.0.1:3000
                                diana, cozynet ──► PostgreSQL on localhost
you      ──► Tailscale ──► ssh :2222                 (ssh is not public)
```

> **Never put the game ports behind Cloudflare's proxy.** ALL.Net (`80`), billing (`8443`),
> AimeDB (`22345`), and IDAC echo (`20001-20002/udp`) must connect directly to the VPS.
> Only the web UI goes through Cloudflare. For **HTTPS title servers** on port 443, use a
> dedicated **DNS-only (unproxied)** subdomain (see section 4.8).

Placeholders used below:

| Placeholder | Meaning |
|---|---|
| `you` | your login on the server |
| `YOUR_IP` | the VPS public IPv4 |
| `example.com` | the web UI domain (on Cloudflare) |
| `vps` | an `~/.ssh/config` alias for the server (step 1.6) |

## Quick setup

`scripts/install.sh` does sections 2 to 4 of this guide for you, on the server itself. It needs a fresh
Ubuntu 26.04 server with 1 GB RAM, and nothing else on port 80.

```sh
git clone https://github.com/PolarisPyra/Cozynet && cd Cozynet
sudo scripts/install.sh
```

Every answer can also be given as a variable, so it can run without questions (`--help` lists them all):

```sh
sudo PUBLIC_IP=203.0.113.10 WEBSITE=yes DOMAIN=example.com scripts/install.sh --yes
```

**What to have ready**

- The **Aime key** (16 characters), or cards won't work. Without it the card service stays off; add it later
  as `aimedb.key` in `/opt/diana/config/core.yaml`, and set `aimedb.enable` to `True`.
- **Certificates**: if your games already work with an ARTEMiS `cert/` folder, copy it to the server and
  give its path. Otherwise the script makes a new set, and every game needs `ca.crt` and `billing.pub`
  from `/opt/diana/device` in its `DEVICE` folder.
- For the **website**: a domain, and a Cloudflare Origin Certificate if it is behind Cloudflare (4.4).

**The game**

- On Linux, `scripts/setup-game.sh /path/to/game` sets the server and the keychip in `segatools.ini`, checks
  that every port can be reached, and fixes what stops Initial D under Wine (errors 0800, 0949 and 8114).
- On Windows, edit `segatools.ini` yourself:

  ```ini
  [dns]
  default=YOUR_IP

  [keychip]
  id=A69E-01A12345678
  ```

**Afterwards**

- Another cabinet: `sudo scripts/add-cabinet.sh`. Its country must match the game's region: `JPN` for Japanese
  games; an export Initial D gets no server address with `JPN`, so give it `HKG` or `USA`.
- Website account: play once with a card, sign up with its access code, then `sudo scripts/make-admin.sh <username>`.
- Update: `git pull && sudo scripts/install.sh --yes`. It keeps config, certificates and data. To deploy from
  GitHub on every push instead, run `make setup` on your PC ([ci-cd.md](ci-cd.md)).
- The script doesn't touch ssh. Sections 1.2 and 1.4 show how to close it to the public.

The rest of this guide is the same by hand, with builds on your PC.

## What you need

- A VPS: 1 vCPU and 2 GB RAM is enough. Choose **Ubuntu 26.04 LTS**. This guide was tested
  on 26.10, which works the same but is supported only until about July 2027.
- A domain on Cloudflare, for the web UI.
- A Tailscale account, for ssh.
- A build machine (your PC) with Go 1.27+, Node 24, `pnpm` 10.18, git and ssh. The server
  itself builds nothing this way.
- The `cert/` folder from an ARTEMiS install (`billing.key`, `server.key`, `server.pem`),
  and your game yaml files (`chuni.yaml`, `ongeki.yaml`, `mai2.yaml`, `cardmaker.yaml`, and `popn.yaml` or
  `idac.yaml` if you have them; pop'n and Initial D run with defaults without theirs, but Initial D's
  `matching_host` must be `YOUR_IP`).

Commands marked **(PC)** run on your machine. Everything else runs on the server.

---

## 1. Secure the server

Keep your first ssh session open until step 1.6 is done, and test every ssh change from a
second terminal. If you lock yourself out, the provider's web console still works and logs
in with your password.

### 1.1 Update and create your user

Log in as root:

```sh
apt update && apt full-upgrade -y
adduser you
usermod -aG sudo you
[ -f /var/run/reboot-required ] && reboot
```

**(PC)** Copy your key, then log in as `you` and check that `sudo -v` works:

```sh
ssh-keygen -t ed25519            # skip if you already have a key
ssh-copy-id you@YOUR_IP
```

If sudo says "I'm sorry you. I'm afraid I can't do that", your login started before the
group change took effect. Log out and back in.

### 1.2 Harden ssh

The `00-` prefix makes this file load before the provider's `50-cloud-init.conf`. sshd
keeps the first value it reads, so this file wins. Port 22 is only kept until 2222 is tested.

```sh
sudo tee /etc/ssh/sshd_config.d/00-hardening.conf >/dev/null <<'EOF'
Port 22
Port 2222
AllowUsers you
PermitRootLogin no
AuthenticationMethods publickey
PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitEmptyPasswords no
MaxAuthTries 3
LoginGraceTime 20
MaxSessions 4
ClientAliveInterval 300
ClientAliveCountMax 2
X11Forwarding no
AllowAgentForwarding no
AllowTcpForwarding no
PermitTunnel no
PermitUserEnvironment no
LogLevel VERBOSE

# diana-read imports static data through a tunnel to PostgreSQL (section 3.7)
Match User you
    AllowTcpForwarding local
    PermitOpen 127.0.0.1:5432
EOF
sudo sshd -t && sudo systemctl restart ssh
sudo ss -tlpn | grep sshd          # 22 and 2222
```

On Vultr's Ubuntu image, ssh runs as `ssh.service` and not through `ssh.socket`, so
`systemctl restart ssh` is enough. Check yours with
`systemctl is-enabled ssh.service ssh.socket`.

### 1.3 Firewall

```sh
sudo apt install -y ufw
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 2222/tcp comment ssh-temporary
sudo ufw enable
```

**(PC)** Test `ssh -p 2222 you@YOUR_IP` from a new terminal. Then remove port 22:

```sh
sudo sed -i '/^Port 22$/d' /etc/ssh/sshd_config.d/00-hardening.conf
sudo sshd -t && sudo systemctl restart ssh
sudo ufw delete allow 22/tcp; sudo ufw delete allow OpenSSH   # one of them may not exist
```

### 1.4 Tailscale (ssh only from your own devices)

```sh
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up                  # open the printed URL and approve the server
tailscale ip -4                    # note the 100.x.y.z address
```

In the Tailscale admin console, **disable key expiry** for this machine. Otherwise it drops off
your tailnet after about 180 days.

**(PC)** Install Tailscale with the same account and test `ssh -p 2222 you@100.x.y.z`. Once
that works, close public ssh:

```sh
sudo ufw allow in on tailscale0
sudo ufw delete allow 2222/tcp
```

### 1.5 Updates and basics

```sh
sudo apt install -y unattended-upgrades
sudo dpkg-reconfigure -plow unattended-upgrades     # answer Yes
sudo passwd -l root
sudo hostnamectl set-hostname vps
sudo truncate -s 0 /etc/motd                         # Vultr's "cloud-init may still be running" banner
```

Also turn on 2FA for your VPS provider, Tailscale and Cloudflare accounts, and turn on the
provider's automatic backups or take a snapshot.

### 1.6 ssh alias **(PC)**

`scripts/setup-server.sh`, `scripts/setup-ci.sh` and `diana-read` use this alias. Add it to `~/.ssh/config`:

```
Host vps
    HostName 100.x.y.z
    Port 2222
    User you
```

---

## 2. PostgreSQL

```sh
sudo apt install -y postgresql
pg_lsclusters                      # note the version (18 on Ubuntu 26.x)
```

Tuning for a 1–2 GB VPS. This is `backend/deploy/postgres/postgresql.conf` with
`synchronous_commit = on`, so a crash can't lose the last moments of saved plays:

```sh
sudo tee /etc/postgresql/18/main/conf.d/diana.conf >/dev/null <<'EOF'
listen_addresses = 'localhost'
max_connections = 30
shared_buffers = 192MB
effective_cache_size = 512MB
work_mem = 4MB
maintenance_work_mem = 64MB
wal_buffers = 8MB
checkpoint_completion_target = 0.9
random_page_cost = 1.1
effective_io_concurrency = 200
synchronous_commit = on
EOF
sudo systemctl restart postgresql
```

Create Diana's role and database. Diana logs in with a password over localhost:

```sh
openssl rand -hex 24               # use this as the password, and keep it for core.yaml
sudo -u postgres psql -c "CREATE ROLE aime LOGIN PASSWORD 'PASTE_PASSWORD'"
sudo -u postgres createdb -O aime aime
```

PostgreSQL only listens on localhost, so don't open 5432 in ufw.

---

## 3. Diana (game server)

### 3.1 Build **(PC)**

The repo has the game server in `backend/` and the web UI in `frontend/`. The PC commands in
this section run from `backend/`.

```sh
git clone https://github.com/PolarisPyra/Cozynet && cd Cozynet/backend
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 make build     # bin/diana, bin/diana-db, bin/diana-read
```

### 3.2 User and folders

```sh
sudo useradd --system --home /opt/diana --shell /usr/sbin/nologin diana
sudo install -d -o root -g diana -m 750 /opt/diana/config /opt/diana/cert
sudo install -d -o diana -g diana /opt/diana/logs
sudo install -d /opt/diana/releases
```

Each build goes into its own `/opt/diana/releases/<stamp>/` folder. `/opt/diana/bin`
and `/opt/diana/data` are symlinks to the current release, so an update or a rollback
is just a symlink change.

### 3.3 Upload a release **(PC)**

```sh
tar czf - bin/diana bin/diana-db bin/diana-read data | ssh vps 'cat > /tmp/diana.tgz'
scp -r deploy vps:~/diana-deploy
```

On the server:

```sh
R=/opt/diana/releases/$(date +%Y%m%d-%H%M)
sudo install -d "$R" && sudo tar xzf /tmp/diana.tgz -C "$R" && rm /tmp/diana.tgz
sudo chown -R root:root "$R" && sudo chmod 755 "$R"/bin/*
for d in bin data; do sudo ln -sfn "$R/$d" /opt/diana/$d; done
```

### 3.4 Config and certificates

**(PC)** Upload the yaml files and the ARTEMiS `cert/` folder:

```sh
scp config/example/core.yaml path/to/{chuni,ongeki,mai2,cardmaker}.yaml vps:/tmp/
scp path/to/artemis/cert/{billing.key,server.key,server.pem} vps:/tmp/
```

On the server:

```sh
cd /tmp
sudo install -o root -g diana -m 640 core.yaml chuni.yaml ongeki.yaml mai2.yaml cardmaker.yaml /opt/diana/config/
sudo install -o root -g diana -m 640 billing.key server.key server.pem /opt/diana/cert/
rm -f /tmp/*.yaml /tmp/billing.key /tmp/server.key /tmp/server.pem
sudoedit /opt/diana/config/core.yaml
```

Change these in `core.yaml`:

```yaml
server:
  listen_address: "0.0.0.0"      # games connect from outside
  hostname: "YOUR_IP"            # the address handed to games; same as in segatools.ini
  is_using_proxy: False          # games talk to Diana directly
database:
  host: "localhost"
  username: "aime"
  password: "PASTE_PASSWORD"     # from section 2
  name: "aime"
```

`core.yaml` needs `cdn.asset_hmac_key` if you import static data with images (section 3.7).
All games share it. Keep the same key you used before, or image names won't match earlier imports.

### 3.5 Database schema

```sh
sudo -u diana /opt/diana/bin/diana-db -c /opt/diana/config migrate
sudo -u diana /opt/diana/bin/diana-db -c /opt/diana/config version
```

**Moving from ARTEMiS?** Stop ARTEMiS first so no plays are lost, then copy its MariaDB data
in. Avoid passing a long-lived password directly in command-line arguments (which are visible
in `ps`/`/proc/<pid>/cmdline` to local users); instead create a temporary read-only MySQL
migration user and revoke it right after the import, and keep the DSN in a root/diana-only
`0600` file rather than shell history:

```sh
# Create a temporary mode-0600 DSN file containing:
#   migrator:TEMP_PASSWORD@tcp(OLD_HOST:3306)/aime
sudo install -o diana -g diana -m 600 /dev/null /tmp/artemis.dsn
sudoedit /tmp/artemis.dsn
sudo -u diana sh -c 'exec /opt/diana/bin/diana-db -c /opt/diana/config import-mysql "$(cat /tmp/artemis.dsn)"'
sudo rm -f /tmp/artemis.dsn
# Then DROP USER 'migrator'@'...' on the old MySQL server.
```

It copies everything in one transaction and refuses to write into tables that already have
rows (`--truncate` overrides that). Afterwards, compare a few counts on both sides, for
example `SELECT count(*) FROM chuni_score_playlog`.

### 3.6 Service, logs, backups and firewall

```sh
sudo cp ~/diana-deploy/systemd/diana.service /etc/systemd/system/
sudo cp ~/diana-deploy/logrotate/diana /etc/logrotate.d/diana

sudo install -d -o postgres -g postgres -m 700 /var/backups/diana
sudo install -o root -g root -m 755 ~/diana-deploy/backup/diana-backup.sh /usr/local/sbin/diana-backup
sudo cp ~/diana-deploy/backup/diana-backup.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now diana diana-backup.timer
sudo systemctl start diana-backup.service && sudo ls -l /var/backups/diana   # one dump now

sudo ufw allow 80/tcp comment diana
sudo ufw allow 8443/tcp comment diana-billing
sudo ufw allow 22345/tcp comment diana-aimedb
sudo ufw allow 20001:20002/udp comment diana-idac-echo   # only for Initial D
```

`scripts/setup-server.sh` (`make setup-server`) also installs and updates
`/usr/local/sbin/diana-backup` alongside `/usr/local/sbin/diana-release` and
`/usr/local/sbin/cozynet-release`, so backup scripts are never loaded from CI release tarballs.

Backups are kept for 14 days on the same disk. To also copy them off the server, put
`BACKUP_REMOTE=user@host:/path` in `/etc/diana/backup.env` (see
`deploy/backup/backup.env.example`).

Check it:

```sh
systemctl status diana --no-pager
sudo ss -tlnp | grep -E ':80 |:8443 |:22345 '
curl -s http://YOUR_IP/ | head -3          # from the PC: the "Service OK" page
```

Then point each cabinet's `segatools.ini` (`[dns] default=`) at `YOUR_IP`.

### 3.7 Static data (song lists, images) **(PC)**

Run `diana-read` on your PC, with the game files there. The `--config` folder needs a
`core.yaml` with the database password, `cdn.asset_hmac_key` and the alias from step 1.6 as
`database.ssh_host`. diana-read opens the ssh tunnel to the database by itself:

```sh
bin/diana-read --config path/to/config --game SDHD --version 21 \
  --binfolder "/path/to/App/data" --optfolder "/path/to/option"
```

Fill in the `cdn:` section of `core.yaml` to have it upload the extracted images for
Cozynet. The repo README has the details.

### 3.8 Updating Diana

Updates go through GitHub Actions only: push to `main`, and CI tests, builds and deploys. Set it up
once as described in [ci-cd.md](ci-cd.md):

```sh
HOST=vps make setup     # (PC) installs the release helpers on the server, then the GitHub secrets
```

To watch a run, roll back, or check what's live: `make watch`, `make rollback`, or `make status`
(add `TARGET=backend` for the backend only), or Actions → CI → Run workflow for `rollback` / `status`.

A deploy does the following, through `/usr/local/sbin/diana-release` (`backend/deploy/diana-release.sh`):
- unpacks the Linux binaries built by CI into `/opt/diana/releases/<utc-time>-<sha>`
- runs `diana-backup.service` (`/usr/local/sbin/diana-backup`), and stops if the backup fails
- switches the `bin` and `data` symlinks and runs `diana-db migrate` as `diana`
- restarts Diana and waits for a 200 on `http://127.0.0.1/`
- if migrate or the health check fails, puts the previous release back
- keeps the last 5 releases

If GitHub Actions is down and a fix can't wait, do it by hand: `make build` as in 3.1, upload as in 3.3, then on the server:

```sh
# after unpacking into $R and switching the symlinks (3.3):
sudo systemctl start diana-backup.service
sudo -u diana /opt/diana/bin/diana-db -c /opt/diana/config migrate
sudo systemctl restart diana
```

To roll back by hand, point the symlinks at the previous release and restart. Use
`diana-db rollback <version>` only when the new migration has to be undone.

---

## 4. Cozynet (web UI)

### 4.1 Packages, user and folders

```sh
sudo apt install -y nginx nodejs npm
node --version                      # 22 or newer
sudo npm install -g pnpm@10.18.0
sudo rm -f /etc/nginx/sites-enabled/default    # its port 80 belongs to Diana

sudo useradd --system --home /nonexistent --shell /usr/sbin/nologin cozynet
sudo install -d -o root -g cozynet -m 755 /opt/cozynet /opt/cozynet/releases
sudo install -d -o root -g root -m 700 /etc/cozynet
```

Do **not** add `www-data` to the `cozynet` group. `cozynet-release` keeps each release
directory traversable (`755`) and `dist/` world-readable (`a+rX`) for nginx, while keeping
`build/` and `node_modules/` restricted to `root:cozynet` (`750`/`640`). systemd reads
`/etc/cozynet/cozynet.env` as `root` before dropping privileges to `User=cozynet`.

Releases are installed by `/usr/local/sbin/cozynet-release` (`frontend/deploy/cozynet-release.sh`),
which `make setup` installs in 4.6.

**(PC)** From the repo root, copy the deploy files over:

```sh
scp -r frontend/deploy vps:~/cozynet-deploy
```

### 4.2 Database role

Cozynet uses the Unix socket with peer authentication: the `cozynet` system user logs in as
the `cozynet` database role, with no password.

```sh
sudo -u postgres psql -d aime <<'SQL'
CREATE ROLE cozynet LOGIN;
GRANT CONNECT ON DATABASE aime TO cozynet;
GRANT USAGE ON SCHEMA public TO cozynet;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cozynet;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cozynet;
ALTER DEFAULT PRIVILEGES FOR ROLE aime IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cozynet;
ALTER DEFAULT PRIVILEGES FOR ROLE aime IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO cozynet;
SQL
sudo -u cozynet psql -d aime -c 'SELECT count(*) FROM aime_user'    # prints a number
```

Cozynet can't change the schema. Its tables (`cozynet_*`) come from Diana's migrations.

### 4.3 Secrets and service

```sh
sudo install -o root -g root -m 600 /dev/null /etc/cozynet/cozynet.env
sudoedit /etc/cozynet/cozynet.env     # fill in from ~/cozynet-deploy/cozynet.env.example
sudo cp ~/cozynet-deploy/systemd/cozynet.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable cozynet
```

Create `JWT_SECRET` and `RATELIMIT_KEY` with `openssl rand -hex 32`. When moving from an
old server, copy them (and the Turnstile keys) from its `.env` so nobody gets logged out.
The service starts after the first deploy (4.6).

### 4.4 Cloudflare

In the Cloudflare dashboard for `example.com`:

1. **SSL/TLS → Origin Server → Create Certificate** (RSA, `example.com` and `*.example.com`,
   15 years). Save both parts on the server. Cloudflare shows the key only once.

   ```sh
   sudo install -d -m 755 /etc/ssl/cloudflare
   sudoedit /etc/ssl/cloudflare/example.com.pem    # the certificate
   sudoedit /etc/ssl/cloudflare/example.com.key    # the private key
   sudo chmod 600 /etc/ssl/cloudflare/example.com.key
   ```

2. **SSL/TLS → Overview:** set **Full (strict)**. **Edge Certificates:** turn on
   **Always Use HTTPS**. Leave HSTS off; nginx sends it.
3. **Turnstile:** add `example.com` to the widget's hostnames.
4. DNS comes last (4.7).

### 4.5 nginx

`frontend/deploy/nginx/cozynet.conf` is written for `example.com` and includes the shared
security headers snippet from `/etc/nginx/snippets/cozynet-security-headers.conf`. Put your domain
in the two `server_name` lines, the redirect and the certificate paths:

```sh
sudo install -o root -g root -m 644 ~/cozynet-deploy/nginx/cozynet-security-headers.conf /etc/nginx/snippets/cozynet-security-headers.conf
sed 's/example\.com/YOUR_DOMAIN/g' ~/cozynet-deploy/nginx/cozynet.conf | sudo tee /etc/nginx/sites-available/cozynet.conf >/dev/null
sudo ln -sf /etc/nginx/sites-available/cozynet.conf /etc/nginx/sites-enabled/
sudo systemctl enable --now nginx
sudo bash ~/cozynet-deploy/update-cloudflare-ips.sh   # real client IPs + ufw: 443 from Cloudflare only
```

nginx must be running before that script, because it ends with `systemctl reload nginx`.
Refresh Cloudflare's ranges every month:

```sh
sudo install -m 755 ~/cozynet-deploy/update-cloudflare-ips.sh /usr/local/sbin/
echo '0 4 1 * * root /usr/local/sbin/update-cloudflare-ips.sh' | sudo tee /etc/cron.d/cloudflare-ips
```

### 4.6 Deploy

Releases are built and shipped by GitHub Actions; nothing is built on the PC or the server. Once
both Diana and the Cozynet folders above exist:

1. **(PC)** Put the values that get compiled into the browser bundle in
   `frontend/.env.production.local` (gitignored). `make setup-ci` copies them to GitHub repo variables:

   ```
   # the public address of the folder that holds <game>/assets (cdn.paths in core.yaml)
   CDN_URL=https://your-cdn.example/client
   TURNSTILE_SITE_KEY=...
   ```

2. **(PC)** `HOST=vps make setup`, as described in [ci-cd.md](ci-cd.md). It installs the release
   helpers on the server and the deploy secrets on GitHub.
3. Deploy: push to `main` (CI deploys automatically; run `make watch` to follow progress).

Each deploy unpacks into `/opt/cozynet/releases/<utc-time>-<sha>`, points `current` at it,
restarts `cozynet` and checks `/api/`. If the check fails it points `current` back. The last 5
releases are kept.

Check it on the server. `/api/` answers 401 when nobody is logged in, which means it's
working:

```sh
curl -sk --resolve example.com:443:127.0.0.1 https://example.com/ | head -3
curl -sk --resolve example.com:443:127.0.0.1 -o /dev/null -w '%{http_code}\n' https://example.com/api/   # 401
```

### 4.7 DNS

In Cloudflare DNS, add these, both **Proxied** (orange cloud):

| Type | Name | Content |
|---|---|---|
| A | `@` | `YOUR_IP` |
| A | `www` | `YOUR_IP` |

Delete any AAAA records that point elsewhere. These records are only for the web UI.

### 4.8 HTTPS Title Servers (Recommended for IDAC, CHUNITHM, maimai DX, O.N.G.E.K.I.)

Newer Sega titles (especially Initial D THE ARCADE 3.x) expect a real domain with a publicly
trusted HTTPS certificate on port 443 for title and matching endpoints.

#### Option A: Shared port 443 via nginx SNI + Let's Encrypt (recommended when Cozynet is on the same VPS)

1. In Cloudflare DNS, add a **DNS-only (grey cloud, NOT proxied)** `A` record pointing to `YOUR_IP`:
   - `title.example.com` -> `YOUR_IP` (DNS only)
   - Optionally `matching.example.com` -> `YOUR_IP` (DNS only) if you want a separate IDAC matching domain.

2. Issue a Let's Encrypt certificate using DNS-01 (zero downtime; Diana stays on port 80):

   ```sh
   sudo apt install -y certbot python3-certbot-dns-cloudflare
   # Put `dns_cloudflare_api_token = <Zone:DNS:Edit token>` in /etc/letsencrypt/cloudflare.ini (chmod 600)
   sudo certbot certonly --dns-cloudflare \
     --dns-cloudflare-credentials /etc/letsencrypt/cloudflare.ini \
     -d title.example.com
   ```

3. Install the title server nginx vhost (`backend/deploy/nginx/diana-title.conf`):

   ```sh
   sed 's/title\.example\.com/YOUR_TITLE_DOMAIN/g' ~/diana-deploy/nginx/diana-title.conf \
     | sudo tee /etc/nginx/sites-available/diana-title.conf >/dev/null
   sudo ln -sf /etc/nginx/sites-available/diana-title.conf /etc/nginx/sites-enabled/diana-title.conf
   ```

4. Keep the Cozynet website restricted to Cloudflare IPs inside nginx before opening port 443
   publicly in `ufw`: uncomment `include /etc/nginx/snippets/cloudflare-only.conf;` in both
   `server {}` blocks of `/etc/nginx/sites-available/cozynet.conf`, then run:

   ```sh
   sudo /usr/local/sbin/update-cloudflare-ips.sh
   ```

   Because `/etc/nginx/sites-enabled/diana-title.conf` exists, `update-cloudflare-ips.sh`
   refreshes `/etc/nginx/snippets/cloudflare-only.conf`, reloads nginx, and opens `443/tcp`
   in `ufw` for cabinets while nginx continues rejecting direct non-Cloudflare hits to `example.com`.

5. Update `/opt/diana/config/core.yaml` and restart Diana:

   ```yaml
   server:
     hostname: "title.example.com"     # or keep hostname and set title_hostname: "title.example.com"
     use_https: True                   # enables HTTPS across all HTTPS-capable Sega titles
     is_using_proxy: True
     proxy_port: 80
     proxy_port_ssl: 443
   ```

   If using a separate matching domain for Initial D, also set `server.matching_domain: "matching.example.com"`
   in `/opt/diana/config/idac.yaml` (keeping `server.matching_host: "YOUR_IP"` for P2P room IPv4).

   ```sh
   sudo systemctl restart diana
   curl -fsS https://title.example.com/   # should print "Service OK" with a valid Let's Encrypt cert
   ```

   Then point each cabinet's `segatools.ini` (`[dns] default=`) at `title.example.com`.

#### Option B: Native dual-port TLS in Diana (no nginx on port 443, or dedicated SSL port)

Diana can also serve HTTPS directly alongside port 80 HTTP (for ALL.Net) with automatic
certificate reload when Let's Encrypt renews:

```yaml
server:
  hostname: "title.example.com"
  port: 80
  use_https: True
  ssl_enable: True
  ssl_port: 443                        # or another port (e.g. 8444) if nginx owns 443
  ssl_cert: "/etc/letsencrypt/live/title.example.com/fullchain.pem"
  ssl_key: "/etc/letsencrypt/live/title.example.com/privkey.pem"
  is_using_proxy: False
```

Make sure the `diana` user can read the cert/key files (or copy them into `/opt/diana/cert/`
in a Certbot deploy hook with `root:diana` mode `640`), open `ssl_port/tcp` in `ufw`, and
restart Diana.

---

## 5. Final check

`sudo ufw status` should show only these rules:

| Port | From | For |
|---|---|---|
| 80, 8443, 22345 /tcp | anywhere | Diana (games) |
| 20001:20002/udp | anywhere | Diana (Initial D echo, if you opened it) |
| 443/tcp | Cloudflare ranges only | Cozynet |
| anything | `tailscale0` | ssh and your own access |

And:

- [ ] `systemctl is-active diana cozynet nginx postgresql` prints `active` four times.
- [ ] A cabinet boots to the network and a play shows up in Cozynet.
- [ ] https://example.com loads and you can log in.
- [ ] `sudo ls /var/backups/diana` has a dump. Restore one into a scratch database at least once:
      `sudo -u postgres createdb restore_test && sudo -u postgres pg_restore -d restore_test --no-owner <dump>`,
      then `dropdb restore_test`.
- [ ] Public ssh is closed: from the PC, `ssh -p 2222 -o ConnectTimeout=10 you@YOUR_IP` times out.
- [ ] Take a snapshot of the finished server.

## Day-to-day

| What | Command |
|---|---|
| Diana logs | `journalctl -u diana -f` and `/opt/diana/logs/` |
| Cozynet logs | `journalctl -u cozynet -f`, `/var/log/nginx/cozynet.*.log` |
| Restart | `sudo systemctl restart diana` / `cozynet` |
| Update Diana or Cozynet | push to `main` ([ci-cd.md](ci-cd.md)) |
| Watch CI, roll back or check status | `make watch`, or Actions → CI → Run workflow / `make rollback` / `make status` (`TARGET=backend` or `frontend` for one half) |
| Game yaml changed | edit in `/opt/diana/config`, then restart diana |
| Backups | `systemctl list-timers diana-backup.timer` |

## Troubleshooting

| Symptom | Cause |
|---|---|
| Every page and asset on the site is 403 | nginx (`www-data`) can't traverse `/opt/cozynet` or read `dist/`: ensure `/opt/cozynet`, `/opt/cozynet/releases`, and the current release dir are mode `755` and `dist/` is `a+rX` (never add `www-data` to the `cozynet` group) |
| Site loads with no styling | Same as above (the CSS is a 403), or `dist/` is missing from the release |
| `/api/` returns 401 | Normal when not logged in |
| `update-cloudflare-ips.sh` exits early, no 443 rules | nginx wasn't running: `sudo systemctl enable --now nginx`, run it again |
| Cloudflare error 521/526 | nginx isn't listening on 443, ufw is missing the Cloudflare rules, or the origin cert doesn't match the domain |
| Diana won't start: `open cert/billing.key` | `/opt/diana/cert` is missing the ARTEMiS cert files (3.4) |
| Cabinet can't reach the network | ufw is missing 80/8443/22345, `hostname` in core.yaml or `segatools.ini` is wrong, or something is proxying the game ports |
| `diana-read` can't connect to the database | `database.ssh_host` in the PC's `core.yaml` is missing or wrong, or the `Match User` block from 1.2 is missing (`AllowTcpForwarding local`, `PermitOpen 127.0.0.1:5432`) |
