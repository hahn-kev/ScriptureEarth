# Live preview for database editors

A small Node server that shows how one language's page will look on the new site,
rendered from the live database. An editor saves in the PHP editor, then opens
`/preview/<idx>/` on this server.

On each request the server:

1. Gets that one language from the dump API (`db_dump.php?v=1&idx=<idx>&key=…`).
2. Runs the normal projector on it: `scripts/extract.mjs` with `SE_MIN_LANGS=1`. No build
   code is changed.
3. Renders the language page, in one of two modes (`PREVIEW_MODE`, below).
4. Returns the language page, with a yellow "Preview" bar and `noindex`.

Languages with many playlists take longer, because their `.txt` files are fetched fresh
each time. One preview runs at a time. Two requests for the same idx share one run.

### Modes

| `PREVIEW_MODE` | Time per preview | Memory (docker stats) | Page HTML |
|---|---|---|---|
| `fast` (default) | about 0.6 s plus the API call | about 230 MB | Not minified, scripts and styles not bundled |
| `low-memory` | 2 to 5 s plus the API call | about 25 MB | The same as on the public site |

- **fast:** an `astro dev` server, started on the first preview and kept running, renders
  the page (config: `preview/astro.preview.config.mjs`, which turns off the dev toolbar
  and hot reload). Astro sees the new content files and reloads them. The first preview
  after the container starts takes a few seconds more. The files the page loads
  (`/src/…`, `/@vite/…`, `/node_modules/…`) are passed through to `astro dev`.
- **low-memory:** each preview runs a full `astro build`, and no process stays running
  between previews. The server keeps the built assets (`/_astro/…`, icons) of every
  build in `PREVIEW_ASSETS_DIR` and serves them.

The content and layout are the same in both modes.

Links off the preview page (home, browse, other languages, countries) redirect to the
public site (`SE_SITE_URL`), because the preview build holds only the one language.

## Environment

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `SE_KEY` | yes | | API key for `db_dump.php` (a row in `api_users`) |
| `SE_BASE` | no | `https://www.scriptureearth.org` | Host of the API. On the SE server, use the PHP container, for example `http://server` |
| `SE_DUMP_PATH` | no | `/api/db_dump.php` | API path |
| `SE_DUMP_URL` | no | | Full API URL; replaces `SE_BASE` + `SE_DUMP_PATH` |
| `SE_SITE_URL` | no | `https://se-proto-en.pages.dev` | Public new site, for links off the preview page |
| `PORT` | no | `8080` | Port the server listens on |
| `PREVIEW_MODE` | no | `fast` | `fast` or `low-memory` (see [Modes](#modes)) |
| `BUILD_TIMEOUT_MS` | no | `180000` | A step (extract, build, `astro dev` start, render) that runs longer than this is stopped |
| `PREVIEW_DEV_PORT` | no | `4321` | `fast` only: port of the internal `astro dev` server (not published) |
| `PREVIEW_ASSETS_DIR` | no | `<tmp>/se-preview-assets` | `low-memory` only: folder for the built assets |

The key never shows in logs or error pages.

## The dump API's `idx` filter

The server sends `idx=<idx>` to `db_dump.php` and then keeps only the entry whose
`relationships.idx` matches. So:

- `db_dump.php` on scriptureearth.org supports `idx` (since 2026-11), so each preview
  downloads only that language.
- An API without `idx` still works, but each preview then downloads the full dump
  (slower).

## Published image

CI (`.github/workflows/preview-image.yml`) publishes the image to GitHub's container
registry:

- `ghcr.io/hahn-kev/scriptureearth-preview:latest` after each push to `main` that changes
  `astro/` (also tagged `sha-<short sha>`).
- `ghcr.io/hahn-kev/scriptureearth-preview:pr-<number>` for a PR that changes the image's
  own files, to test it before merging.

The image is for `linux/amd64` and is about 190 MB to download (about 870 MB on disk).
It holds no API key. If the package is private, log in first with a GitHub token that
has `read:packages`: `docker login ghcr.io -u <github user>`.

```bash
docker run -d --name se-preview --restart unless-stopped -p 8081:8080 \
  -e SE_KEY=… -e SE_BASE=https://www.scriptureearth.org \
  ghcr.io/hahn-kev/scriptureearth-preview:latest
# then open http://<host>:8081/preview/<idx>/
```

To update: `docker pull ghcr.io/hahn-kev/scriptureearth-preview:latest`, then remove and
start the container again.

### Docker Compose on any server

`preview/compose.yaml` runs the published image on its own. Copy it and
`preview/.env.example` (as `.env`) to a folder on the server, set `SE_KEY` in `.env`, then
run `docker compose up -d`. Set `PREVIEW_TAG=pr-<number>` in `.env` to test a PR's image.
To update: `docker compose pull && docker compose up -d`.

## Build and run from source

From the `astro/` folder:

```bash
docker build -f preview/Dockerfile -t se-preview .
docker run -d --name se-preview -p 8081:8080 -e SE_KEY=… -e SE_BASE=https://www.scriptureearth.org se-preview
# then open http://localhost:8081/preview/<idx>/
```

Without Docker (after `pnpm install`):

```bash
SE_KEY=… node preview/server.mjs
```

### Docker Compose on the SE server

Add a service next to the PHP `server` service in `compose.yaml`. `SE_BASE` can point at
the PHP container, so the API call stays on the server:

```yaml
  preview:
    image: ghcr.io/hahn-kev/scriptureearth-preview:latest
    restart: always
    environment:
      - SE_KEY=${SE_PREVIEW_KEY}  # an api_users key
      - SE_BASE=http://server     # the PHP container
    ports:
      - 9002:8080
```

To build it on the server from source instead, replace `image:` with
`build: { context: ./astro, dockerfile: preview/Dockerfile }` (the path to this repo's
`astro/` folder).

Then publish it on a path or subdomain of the SE site in the web server config (for
example `preview.scriptureearth.org`).

## Link from the PHP editor

In `Scripture_Edit.php`, after a save (or next to the language being edited), add a link
to the preview, for example:

```php
<?php $previewBase = getenv('SE_PREVIEW_URL') ?: 'https://preview.scriptureearth.org'; ?>
<a href="<?= htmlspecialchars($previewBase) ?>/preview/<?= (int)$idx ?>/" target="_blank" rel="noopener">Preview on the new site</a>
```

## Things to know

- The preview is public to anyone who can reach the server, but it shows only what the
  database already shows on the old site. Each request calls the API and runs the
  projector, so do not expose it where crawlers or the whole internet can hammer it, or
  put it behind the web server's basic auth.
- `GET /healthz` returns `ok` (used by the Docker health check).
- The image installs all dev dependencies, wrangler included, because the extract step
  needs `d3-geo`, a dev dependency.
