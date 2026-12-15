# Contributing to Koyrax

Thanks for helping! Koyrax is an **information-only** release radar for tickets, sneakers
and collectibles. Contributions of code, new sources, docs and bug reports are welcome.

## Ground rules (non-negotiable)

Every contribution must respect the [project limits](README.md#project-limits):

- **Information only:** no automated checkout, queue skipping, `queueittoken` passes,
  proxies, shared accounts or anti-bot evasion. PRs that add any of these are closed.
- **Respectful collection:** read sites without an API only through public pages, at a
  moderate rate, with an identified User-Agent, and only where robots.txt allows. Never
  through internal APIs or site searches.
- **Privacy:** never read, log or store private Discord content (chats, marketplace,
  support tickets).
- **No secrets in the repo:** keys live in GitHub Secrets and Cloudflare only.

## Development

```bash
npm ci
npm run typecheck
npx vitest run packages/core apps/jobs   # core + jobs
(cd apps/worker && npx vitest run)        # worker
```

Node.js 22+ is required. Every fix comes with a test.

## Good ways to help

- **New data sources:** add official ticket pages to `data/sports-pages.json`, fan clubs to
  `data/fanclubs.json`, or news sources to `data/news-sources.json`.
- **Release card accuracy:** report wrong dates, prices or sign-up links with the
  *Wrong release info* issue template.
- **Sneakers and collectibles:** better resale estimates and new store pages.
- **Docs:** most internal docs are in Spanish; English translations are welcome.

## Pull requests

- Keep PRs focused and describe *why* the change is needed.
- `npm run typecheck` and the test suites must pass. The supply-chain scan (ULTRAMEN)
  runs on every PR.
- Do not change workflow files casually: most of them run production jobs.

By contributing you agree that your work is released under the [MIT license](LICENSE).
