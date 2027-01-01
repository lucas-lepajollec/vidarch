<div align="center">
  <img src="assets/vidarch-logo.svg" width="88" height="88" alt="VidArch logo" />
  <h1>VidArch</h1>
  <p><strong>A self-hosted video discovery, download, and library experience built for permanent local ownership.</strong></p>

  <p>
    <a href="https://vidarch.lucas-homelab.fr"><strong>Website</strong></a> ·
    <a href="https://demo.vidarch.lucas-homelab.fr"><strong>Live demo</strong></a> ·
    <a href="https://docs.vidarch.lucas-homelab.fr"><strong>Documentation</strong></a>
  </p>

  <p>
    <a href="https://github.com/lucas-lepajollec/vidarch/pkgs/container/vidarch"><img src="https://img.shields.io/badge/container-GHCR-e54b64" alt="Container on GHCR" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-e54b64" alt="MIT license" /></a>
    <img src="https://img.shields.io/badge/self--hosted-111827" alt="Self-hosted" />
  </p>

  <img src="docs/assets/screenshots/vidarch-demo-home.png" alt="VidArch home feed with downloaded and discoverable videos" width="1200" />
</div>

## Overview

VidArch keeps familiar video-discovery patterns while adding a durable local layer. Browse feeds you build yourself, watch online without saving anything, download what matters, and return later from a private library backed by ordinary files and SQLite.

It remains one product across online and local use: discovery becomes download, download becomes archived media, and archived media stays browsable when network-dependent features are unavailable.

## Product preview

Home, library, subscriptions, and playback below use locally bundled Blender Open Movie stills and simulated account state. Screenshots use the English interface with the demo intro dialog closed.

| Permanent local library | Subscriptions |
| --- | --- |
| Filter archived files, inspect disk usage, and keep channel spaces on the server. | Follow a creator space and move between downloaded and discoverable titles. |
| <img src="docs/assets/screenshots/vidarch-demo-library.png" alt="VidArch permanent local video library" width="640" /> | <img src="docs/assets/screenshots/vidarch-demo-subscriptions.png" alt="VidArch subscriptions with a Blender Open Movies demo channel" width="640" /> |

| Personal feeds | Downloads |
| --- | --- |
| Describe what you want, see what it gives, and read why each video was kept or set aside. | Follow the queue, retry a failure, and keep a history. |
| <img src="docs/assets/screenshots/vidarch-demo-feed.png" alt="VidArch feed editor with its live preview" width="640" /> | <img src="docs/assets/screenshots/vidarch-demo-downloads.png" alt="VidArch download manager" width="640" /> |

| Playback | Settings |
| --- | --- |
| Play archived or online videos with chapters, speed, quality, and the rest of your feed beside them. | Choose between online and local, the player, and its highest automatic quality. |
| <img src="docs/assets/screenshots/vidarch-demo-watch.png" alt="VidArch watch page for the Big Buck Bunny demo title" width="640" /> | <img src="docs/assets/screenshots/vidarch-demo-settings.png" alt="VidArch settings with English selected" width="640" /> |

## Highlights

- Home in three views: suggestions from your own feeds, your channels in publication order without an algorithm, and what is on your disk.
- Personal feeds written as readable recipes: trusted channels, topics you want or avoid, minimum length, strictness, share of discovery and a daily limit. Every suggestion says why it is there, and every video set aside keeps its reason.
- Online playback without downloading, in the same player: the stream is relayed by your server, up to the quality you choose, with the official YouTube player as a fallback.
- Unified search across local media, subscriptions, channels, and supported online results.
- Automatic or on-demand archiving with selectable quality or audio-only output.
- Download queue, progress, history, and subscription checks.
- Physical folder view matching files stored under `downloads/`.
- Local playback with HTTP range requests, seeking, playback speed, theater mode, and picture-in-picture.
- Playlists, history, creator spaces, banners, avatars, and imported MP4/WebM files.
- An online/local switch on every page. Local mode sends nothing to YouTube, pauses downloads and keeps feeds working on your own files.
- Installable on phones and computers, with video links shared straight to it on Android.
- Optional password lock, constrained paths, request throttling, and security headers.

## Quick start

### Docker Compose

Requirements: Docker Engine with Compose `2.24.0` or newer, and host port `2508`.

Create `docker-compose.yml`:

```yaml
services:
  vidarch:
    image: ghcr.io/lucas-lepajollec/vidarch:latest
    ports:
      - "2508:2508"
    env_file:
      - path: .env
        required: false
    volumes:
      - ./data:/app/data
      - ./downloads:/app/downloads
    init: true
    restart: unless-stopped
```

```bash
mkdir -p data downloads
sudo chown -R 1000:1000 data downloads
docker compose up -d
```

Open `http://<server-ip>:2508` from the LAN, or `http://localhost:2508` on the Docker host. VidArch uses port `2508` both on the Docker host and inside the production container. No `.env` is required. On first start, set a password in **Settings → Security** before making the service reachable outside a trusted LAN. Advanced unattended deployments may provide `AUTH_PASSWORD` through the optional untracked `.env` file or a platform secret.

The ownership preparation is required for Linux bind mounts because the image runs as UID/GID `1000:1000`; Docker Desktop normally handles host-file sharing itself. When mounting an existing shared media library instead of `./downloads`, follow the ACL method below rather than changing all files to world-writable mode.

Before an update, stop VidArch, back up `./data` and `./downloads` together, and record the current image digest. Pull, recreate, and verify `/api/health` plus representative local playback. Roll back by restoring the matching pair of backups and changing the `image:` line to the previous version or `sha-<full-commit>` tag. Removing the container is safe; deleting either persistent directory is not. VidArch records its SQLite schema and refuses to open data created by a newer unsupported application version rather than attempting an unsafe downgrade.

To build the current checkout:

```bash
git clone https://github.com/lucas-lepajollec/vidarch.git
cd vidarch
cp .env.example .env
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

### Local development

Requirements: Node.js 22, Python 3.10+ with current `yt-dlp`, and FFmpeg/FFprobe on `PATH`.

```bash
npm ci
npm --prefix client ci
npm run dev
```

The frontend uses `http://127.0.0.1:2499` and the development API `http://127.0.0.1:2498`. Use `npm run dev:lan` only on a trusted network with authentication configured.

## Configuration and persistence

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `2498` for the development API, `2508` in production | Express listening port. |
| `DATA_DIR` | `./data` | SQLite, sessions, configuration, and optional `cookies.txt`. |
| `DOWNLOADS_DIR` | `./downloads` | Archived video, thumbnails, and metadata. |
| `YT_DLP_PATH` | Auto-detected | Override the `yt-dlp` executable. |
| `AUTH_PASSWORD` | Unset | Require a password for the UI and API. |
| `SESSION_SECRET` | Generated and persisted | Sign session cookies. |

Back up `DATA_DIR` and `DOWNLOADS_DIR` together while VidArch is stopped: the database describes the library while the download directory contains its media, so a mismatched pair is not a complete recovery point.

The published image runs as UID/GID `1000:1000`. When replacing `./downloads` with an existing host media directory, grant that identity read/write access with ownership or POSIX ACLs; do not solve bind-mount errors with `chmod 777`. The [storage documentation](https://docs.vidarch.lucas-homelab.fr/en/docs/getting-started/storage) includes copy-ready checks and permission commands.

## Security, privacy, and limitations

- Set a password in **Settings → Security**, or supply `AUTH_PASSWORD` through your deployment platform, before exposing VidArch beyond a trusted LAN.
- Use HTTPS and a trusted reverse proxy for remote access.
- Keep `cookies.txt`, SQLite, session secrets, and downloaded media out of public static paths.
- Treat imported cookies as account credentials and rotate them if exposure is suspected.
- Review filesystem ownership instead of granting world-writable permissions.
- Supported sources and metadata behavior can change when third-party sites or `yt-dlp` change.
- Published containers use the verified yt-dlp build shipped in the image; update it by pulling a newer VidArch image. Direct yt-dlp self-update remains available only in writable source installations.
- Keep download targets and media use within applicable law, licenses, terms, and access restrictions.

VidArch applies content-security policy, rate limiting, path confinement, restricted remote-image handling, and optional password sessions. These controls reduce risk; they do not make an internet-exposed personal media server maintenance-free.

Feeds are computed on your server from your library, subscriptions, likes and feedback. No account is used, and nothing about your taste leaves it. VidArch asks YouTube for public data only: search results, neighbouring videos and channel feeds.

Online playback relays public streams for the person watching and stores nothing. It depends on `yt-dlp` and can stop working when the source changes.

VidArch is independent and is not affiliated with, endorsed by, or sponsored by Google LLC or YouTube LLC. The presence of a technical download path does not grant permission to copy or redistribute content.

## Architecture

| Layer | Technology |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS |
| Backend | Node.js 22, Express 5, TypeScript |
| Persistence | SQLite via `better-sqlite3`, WAL mode |
| Media | `yt-dlp`, FFmpeg, FFprobe |
| Deployment | Docker, Docker Compose, GHCR |

```text
client/       # React application and isolated demo
server/src/   # API, library, download, search, and security logic
data/         # Private persistent runtime state
downloads/    # Private persistent archived media
scripts/      # Development and operational helpers
```

## Development and quality

| Command | Purpose |
| --- | --- |
| `npm run build` | Build the client and server. |
| `npm test` | Run server utility and security-focused tests. |
| `npm run build:demo` | Build the isolated client demo. |
| `npm --prefix client run lint` | Run the client linter. |

Validated main and release workflows build the application before publishing container images.

## Public demo

The [public demo](https://demo.vidarch.lucas-homelab.fr) runs the real interface with a curated Blender Open Movies dataset. Actions are simulated, external services are disabled, and state resets. Artwork comes from Blender Studio projects released under Creative Commons licenses with attribution in the demo entries.

The demo is not connected to a private library, cookies file, downloader, or personal account.

## Documentation and community

- [Documentation](https://docs.vidarch.lucas-homelab.fr)
- [Contributing guide](CONTRIBUTING.md)
- [Changelog](CHANGELOG.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)
- [Security policy](SECURITY.md)
- [MIT License](LICENSE)

Third-party tools and demo media retain their own licenses.
