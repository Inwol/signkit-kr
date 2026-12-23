# SignKit KR

[한국어](README.md) · [Try a sample in your browser](https://inwol.github.io/signkit-kr/?en) · [MIT](LICENSE)

A self-hosted, Korean-language app for routing PDF agreements. Place fields on a document, send each participant a private link and keep a completed PDF with an audit trail. Use it for a freelance handover, a team approval or individual acknowledgements. The public walkthrough is bilingual. The full application currently uses Korean.

![Demo workspace with two signers](docs/workspace.png)

## Try it

The [public demo](https://inwol.github.io/signkit-kr/?en) simulates two signers on a fixed document in one tab. It uses fictional names, creates a sample PDF locally and shows its SHA-256 digest. Reload to reset. It does not upload files, send messages or run the server.

For the full local experience with disposable data, install Docker with Compose and run:

```sh
git clone https://github.com/Inwol/signkit-kr.git
cd signkit-kr
docker compose up --build
```

Open the first terminal link on the host. The demo binds to 127.0.0.1 on port 3377. The login link grants administrator access. Never post it or share logs. Stop with Ctrl+C and run `docker compose down`. Use fictional data only. Temporary server files are held on tmpfs in the default Compose setup.

Without Docker, use Node.js 24.12 or later, npm and Chromium:

```sh
npm ci
npx playwright install --only-shell chromium
npm run demo
```

On Linux, install the [Playwright browser dependencies](https://playwright.dev/docs/browsers) as needed. Use `npm run check` and `npm test` to run the type checker and server, browser and PDF tests.

## Your first agreement

1. Open **문서함** (inbox) and select the sample document. Use **열기** to open the active signer's link. Review the page, fill each field, choose a name mark, stamp or hand-drawn signature and confirm.
2. Refresh the request details to unlock the next participant. Once both finish, download the PDF and compare its digest using **내 파일 검증**. Local verification never uploads the selected file.
3. Select **PDF로 시작** to create a template. Assign each field to a participant. Click the page to place it, drag to reposition and adjust the size in the sidebar. Each participant needs a signature or stamp. All fields are mandatory.
4. Choose sequential or parallel signing. Send individual links privately. A resend invalidates the previous link. An optional text-message adapter can require an OTP. Without it, anyone with the link can act as that participant.
5. For single-person templates, use a batch of up to 100 independent requests or a shareable intake link for up to 500 copies. Only use intake for forms safe to disclose publicly.

## Persistent installation

For a fresh install create independent random keys with `npm run setup`, or use Docker alone:

```sh
docker compose build
docker compose run --rm -T --no-deps signkit node -e "const k=()=>require('node:crypto').randomBytes(32).toString('base64url');console.log('WORKSPACE_TOKEN='+k()+'\\nDATA_KEY='+k()+'\\nPUBLIC_ORIGIN=http://127.0.0.1:3377')"
```

For the Docker-only option, copy the three lines printed by the command into a new, private `.env`. Never overwrite an existing storage key. Use `chmod 600 .env` on Unix. Alternatively, use the host setup script above. Review [.env.example](.env.example) and configure the external HTTPS origin when using a reverse proxy. Preserve the original Host header and proxy to the loopback endpoint. Then start:

```sh
docker compose -f compose.yaml -f compose.persist.yaml up --build -d
```

For a native installation, use `npm start` instead. Log in with WORKSPACE_TOKEN. Store credentials separately from backups. The persistent Compose configuration uses a named volume at /app/data. Avoid deleting the volume. Stop the service and back up both SQLite databases, local files and remote storage together. Restore with the original DATA_KEY.

**Upgrading from 0.1**. Stop the old process, back up data and configuration and run `npm run migrate` in the same directory as the existing .env. It appends missing settings. Use the existing ADMIN_TOKEN at /legacy, and WORKSPACE_TOKEN at /. The optional legacy service requires SMS settings. Existing documents stay in their original format. See the [migration guide in Korean](docs/migration.md).

## Capabilities and limits

- Separate workspaces, expiring user keys, owner, editor and viewer roles. The initial operator creates workspaces. Renew owner access before expiry. One server process and a trusted administrator are assumed.
- One static PDF per template, up to 5 MiB, 12 pages, 10 participants, 80 fields and 1–90 days. Forms, annotations, encrypted, active or previously signed PDFs may be refused. The completed document uses rasterized pages. Compare the preview against the original before sharing.
- Local encrypted storage, optional S3-compatible or Google Drive archive, signed event and notification webhooks. Original files and previews stay in the local database. Provider integrations require a live test before production.
- The server API under `/api/v2` accepts bearer keys. Keep them out of public client code. See [API and webhook examples](docs/contracts.md) and [deployment precautions](docs/operations.md) in Korean.
- Images and logs capture intent. SignKit makes no guarantee of legal effect, identity, signing authority, certificate-based PDF signatures (PAdES) or trusted timestamps. Review the requirements for your jurisdiction. Establish your own deletion and backup policies.

Source code is under the MIT license. Dependencies retain their respective licenses. Font licenses are copied with the fonts at build time.
