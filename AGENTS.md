# Strada GT

- Use Node 24 and the pinned pnpm version. Run `pnpm install --frozen-lockfile`, `pnpm test`, `pnpm build` and `pnpm test:browser`. Install Playwright Chromium if it is missing.
- Keep simulation ticks independent of rendering and React. Exercise the replay and network tests after changing physics or multiplayer.
- Keep all solo assets available offline, scope caches and storage to this game, and keep the top bar Share action separate from room invitations.
- When interacting with Cloudflare, use the cf CLI unless the project has a Wrangler configuration file.
- Deploy from main through GitHub Actions. Keep the Pages path portable.
