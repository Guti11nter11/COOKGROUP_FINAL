# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Report them privately using
GitHub's **Security → Report a vulnerability** on this repository.

Examples of what to report:

- A way to make the bot post or reveal content it should not, such as private Discord
  data or encrypted sign-up links.
- Abuse of the Worker endpoints (`/inbox`, interactions, the PWA or Web Push).
- Any secret or token exposed in the repository or in Actions logs.

You can expect an acknowledgement within 72 hours. Confirmed issues are fixed as a priority
and credited in the commit message unless you prefer otherwise.

## How secrets are handled

Keys live only in GitHub Secrets and Cloudflare. Sensitive job output leaves Actions
encrypted (`tools/discord/`). Every push is scanned for leaked tokens and supply-chain
risks with [ULTRAMEN](https://github.com/Guti11nter11/ULTRAMEN).
