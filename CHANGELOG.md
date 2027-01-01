# Changelog

Notable user-visible changes to VidArch will be recorded here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and published versions will follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Watch videos without downloading them. The server resolves the stream and relays it without ever sending the remote addresses to the browser, in the same player as the library, with chapters and a quality menu. The highest automatic quality is configurable (1080p by default), and the official YouTube player can take over if the stream fails.
- Personal feeds built from a readable recipe: trusted channels and videos, topics wanted and avoided, minimum length, strictness, share of discovery and an optional daily limit. Each suggestion explains itself, accepts "more" and "less", and videos set aside stay consultable with their reason.
- A home page in three views: suggestions in an endless page, followed channels in publication order, and downloaded videos. "My mix" sets the share of each feed.
- Installable app: icon, own window, shortcuts to the library and downloads, and a clear page when the server cannot be reached. On Android, a video link can be shared straight to VidArch. Browsers require HTTPS to install it, except Safari on iPhone and iPad.
- Optional settings to hide counters, skip Shorts and clickbait, and download liked videos.

### Changed

- Redesigned interface with one set of colours, sizes and controls, a phone navigation bar, and an online/local switch on every page.
- Local mode no longer makes any request to YouTube: suggestions use local files, missing thumbnails are not fetched, and downloads are paused until the online mode returns.
- The subscriptions page now manages each channel's automatic downloads and quality; the latest videos are in "My channels".
- Allow more thumbnail and API requests per minute, which an endless page needs.

### Compatibility

- Three tables (`feeds`, `feed_items`, `feed_feedback`) are added to the database. The schema version does not change, so a previous image can still open the same data.

- Refresh compatible server and client dependency groups, retaining the Node 22 runtime and existing security fixes.

- Refresh compatible server/client dependencies to fix compression, proxy address, upload, command quoting and source-map audit findings; update reviewed pinned CI actions.

### Security

- Update multer to `2.3.0` so the protected dependency audit can pass.

### Changed

- Treat `.env` as an optional advanced override so the default Docker path starts cleanly when it is absent.
- Let Docker Compose derive the stack and container names, and remove the obsolete duplicate Compose example now that the default file pulls GHCR directly.
- Refresh README product screenshots from the isolated English public demo, with the intro dialog closed and additional views of the library, subscriptions, watch page, and settings.
- Present Open Movie demo descriptions in English so the isolated showcase matches the English interface.

## [0.1.4] - 2026-09-08

### Changed

- Keep the default Compose file literal and copy-ready: it now names the published GHCR image directly, while first-start authentication is configured in the persisted application settings.

## [0.1.3] - 2026-09-08

### Changed

- Use the established port `2508` both on the Docker host and inside the production container; local frontend development remains on `2499`.
- Simplify the copy-ready Compose configuration to the settings required for persistence, optional authentication and child-process handling.

## [0.1.2] - 2026-09-08

### Changed

- Compose now pulls the published image and uses Docker's standard all-interface port mapping by default. Use `127.0.0.1:2499:2499` for localhost-only publication; source builds use the explicit build override.
- No database or media migration is required; operators recreating an existing container should review the new LAN-reachable port default and retain both persistent mounts.

## [0.1.1] - 2026-09-06

### Security

- Confine imported media and generated assets to trusted storage paths and validate thumbnail type and size.
- Rebuild remote image requests from fixed HTTPS origins, reject redirects and bound response sizes.
- Add explicit rate limits to media proxies, imports and other expensive operations.
- Tighten YouTube URL, identifier and error handling around remote metadata and downloads.

### Changed

- Audit both Node dependency trees and verify production/demo builds plus container health in protected CI.

## [0.1.0] - 2026-09-06

### Added

- The first deliberately maintained VidArch pre-1.0 release line.
- Familiar video discovery, subscriptions, downloads, local playback, channels, playlists, history and owned-library workflows.
- A consistent repository, quality, security, and release foundation.
- English, French, Spanish and German interfaces plus an isolated demo built only from licensed fictional/public fixtures.
- A recorded SQLite schema version, checked idempotent migrations and fail-closed protection against unsafe downgrades.
- Multi-architecture container delivery with a verified yt-dlp binary, health checks, SBOM, provenance and immutable commit-SHA rollback tags.

### Security

- Updated the transitive `qs` request parser to a patched release before publishing the first maintained version.

Earlier development remains available in Git history; this changelog does not invent releases that were never deliberately published.

[Unreleased]: https://github.com/lucas-lepajollec/vidarch/compare/v0.1.4...HEAD
[0.1.4]: https://github.com/lucas-lepajollec/vidarch/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/lucas-lepajollec/vidarch/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/lucas-lepajollec/vidarch/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/lucas-lepajollec/vidarch/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/lucas-lepajollec/vidarch/releases/tag/v0.1.0
