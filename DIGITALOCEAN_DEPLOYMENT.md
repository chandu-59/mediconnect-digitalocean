# MediConnect DigitalOcean Deployment

This runbook deploys MediConnect on a single DigitalOcean Droplet in Bangalore (`blr1`), with PostgreSQL in Docker on the same host and scribble uploads in DigitalOcean Spaces. Voice notes are not stored.

Estimated cost (USD/month, before taxes): Droplet 2 GB / 2 vCPU $18, Spaces about $5 (scribble uploads and database backups share the base price, with overage billed per GB), and optional Droplet backups about $3.60. Total about $27 plus taxes.

Trade-off: the Droplet is a single point of failure. A Droplet failure takes the app offline until it is restored, and recovery depends on the backups in section 7.

## 1. Create the Droplet

- Region: **Bangalore (blr1)**. Image: Ubuntu 24.04 LTS. Plan: Basic, 2 GB / 2 vCPU.
- Authentication: SSH key only. Do not use a password.
- Enable **Droplet backups** (weekly snapshots, about 20% of the Droplet price).
- Add a **Cloud Firewall** that allows only inbound TCP 22 (from your IP if possible), 80, and 443.
- Point the DNS `A` record for `api.madhavshomeo.in` to the Droplet IP. Caddy needs this before it can issue a certificate.

## 2. Harden the host

```sh
ssh root@<DROPLET_IP>
adduser --disabled-password --gecos "" deploy
usermod -aG sudo deploy
mkdir -p /home/deploy/.ssh && cp ~/.ssh/authorized_keys /home/deploy/.ssh/
chown -R deploy:deploy /home/deploy/.ssh && chmod 700 /home/deploy/.ssh && chmod 600 /home/deploy/.ssh/authorized_keys

# Disable root and password SSH logins
sed -i 's/^#\?PermitRootLogin.*/PermitRootLogin no/; s/^#\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
systemctl restart ssh

# Firewall (defence in depth alongside the Cloud Firewall)
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable

# Automatic security updates and brute-force protection
apt-get update && apt-get install -y unattended-upgrades fail2ban
dpkg-reconfigure -f noninteractive unattended-upgrades
```

Log out and reconnect as `deploy` for the rest of the steps.

## 3. Install Docker and prepare the deploy directory

```sh
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker deploy
sudo mkdir -p /opt/mediconnect && sudo chown deploy:deploy /opt/mediconnect
```

Reconnect again so the `docker` group applies.

## 4. Configure secrets on the Droplet

1. Create a GitHub personal access token (classic) with only the `read:packages` scope. The Droplet uses it to pull the image from GHCR.
2. Log in on the Droplet:

   ```sh
   echo '<GHCR_READ_TOKEN>' | docker login ghcr.io -u chandu-59 --password-stdin
   ```

3. Create the environment file from `deploy/.env.example` in the repo, and keep it out of Git:

   ```sh
   nano /opt/mediconnect/.env
   chmod 600 /opt/mediconnect/.env
   ```

   Set `SECRET_KEY` and `DB_PASSWORD` to long random values, for example `python3 -c "import secrets; print(secrets.token_urlsafe(50))"`. Fill in the Spaces keys.

CI copies `docker-compose.yml`, `Caddyfile`, and `backup-postgres.sh` to `/opt/mediconnect` on each deploy. It never copies `.env`.

**Push notifications for the Android app (optional).** In the Firebase console, open Project settings > Service accounts > Generate new private key. Keep the downloaded file out of Git. Encode it on your computer (PowerShell):

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\Downloads\<key>.json")) | Set-Clipboard
```

On the Droplet, add it to `/opt/mediconnect/.env` as `FIREBASE_CREDENTIALS_BASE64=<paste>`, then recreate the web container, using the image that is already running:

```sh
cd /opt/mediconnect && MEDICONNECT_IMAGE=$(docker inspect --format '{{.Config.Image}}' mediconnect-web-1) docker compose up -d web
```

## 5. Create the Spaces buckets

In the Bangalore (`blr1`) region, create two **private** buckets:

- `mediconnect-uploads`: scribble images. Block public access stays on; the app returns 5-minute signed URLs.
- `mediconnect-db-backups`: database dumps. Add a lifecycle rule that expires objects after 30 days.

Use a Spaces access key for the app. Scope it as narrowly as Spaces allows, and rotate it if it is exposed.

Note: confirm that `blr1` is shown for both Spaces and Managed Databases in your control panel. The app defaults to `blr1` for `AWS_S3_REGION_NAME`, which you can override in `.env`.

## 6. GitHub configuration

The deployment target is chosen in the repo, not in GitHub. `deploy/target.env` sets `DEPLOY_TARGET=digitalocean` (or `aws`). The non-secret settings for each target live in `deploy/targets/digitalocean.env` and `deploy/targets/aws.env`. A push to `main` deploys only the selected target.

**Environment `mediconnect`** (Settings > Environments). Restrict deployments to `main`.

- Variables:
  - `DEPLOY_HOST`: Droplet IP or hostname
- Secrets:
  - `DEPLOY_SSH_KEY`: private key for the `deploy` user. Use a dedicated deployment key.
  - `DEPLOY_KNOWN_HOSTS`: output of `ssh-keyscan -H <DROPLET_IP>`, which pins the host key.

`DEPLOY_USER`, `DEPLOY_PATH`, and `PUBLIC_API_URL` now come from `deploy/targets/digitalocean.env`, so you don't need them as GitHub variables. The AWS settings (`AWS_REGION`, `ECR_REPOSITORY`, `ECS_*`) come from `deploy/targets/aws.env`, and the only AWS GitHub secret needed is `AWS_ROLE_ARN`. You can delete any leftover GitHub variables that these files replace.

The workflow pushes the image to `ghcr.io/chandu-59/mediconnect` using `GITHUB_TOKEN`. Make the package private, or keep the GHCR read token from step 4 in place.

## 7. First deploy and backups

1. Push to `main`. The CI job builds the image, copies the deploy files, runs `docker compose up -d`, and checks `https://api.madhavshomeo.in/health/`.
2. Caddy obtains the TLS certificate on first request. Check `docker compose logs caddy` if the health check fails.
3. Create the admin user:

   ```sh
   cd /opt/mediconnect && docker compose exec web python manage.py createsuperuser
   ```

4. Schedule nightly backups and check them:

   ```sh
   chmod +x /opt/mediconnect/backup-postgres.sh
   (crontab -l 2>/dev/null; echo '30 2 * * * /opt/mediconnect/backup-postgres.sh >> /home/deploy/mediconnect-backup.log 2>&1') | crontab -
   /opt/mediconnect/backup-postgres.sh   # run once and confirm the upload
   ```

**Restore** from a dump (on a new or repaired host, with the stack running):

```sh
aws s3 cp s3://mediconnect-db-backups/postgres/<file>.dump /tmp/restore.dump --endpoint-url https://blr1.digitaloceanspaces.com
docker compose -f /opt/mediconnect/docker-compose.yml exec -T db pg_restore -U "$DB_USER" -d "$DB_NAME" --clean --if-exists < /tmp/restore.dump
```

Run a restore test at least once before go-live, and after any schema change.

## 8. Monitoring

- **Uptime:** create an external HTTP check on `https://api.madhavshomeo.in/health/` (for example, UptimeRobot or Better Stack free tier). Alert on two consecutive failures.
- **Droplet:** in the DigitalOcean control panel, enable CPU, memory, and disk alerts. Set disk alerts at 80% or lower, since Postgres and logs share the disk.
- **Logs:** `docker compose logs -f web` and `docker compose logs -f db`. Set Docker log rotation in `/etc/docker/daemon.json` if logs grow quickly.
- **Backups:** check the backup log daily for the first week, then weekly. A missing upload is the most likely silent failure.

## 9. Go-live checklist

- [ ] Health check returns 200 over HTTPS. Certificate is valid.
- [ ] SSH password login is disabled. Root login is disabled.
- [ ] Cloud Firewall and `ufw` allow only 22, 80, and 443. Postgres (5432) is not reachable from outside.
- [ ] `DEBUG=False`, and `SECRET_KEY` is random and not shared.
- [ ] Scribble upload works, and the object is private in Spaces.
- [ ] Backup uploaded and a restore was tested.
- [ ] Uptime check and disk alerts are active.
- [ ] Droplet backups are enabled.

## 10. When the Droplet fails

1. Check the DigitalOcean status page and the Droplet console.
2. If the host is healthy, restart the stack: `cd /opt/mediconnect && docker compose up -d`.
3. If the host is lost, restore the latest Droplet snapshot, or create a new Droplet from section 1-4 and restore the newest dump from section 7.
4. Update the DNS record if the IP changed, then rerun the GitHub deploy to confirm.
