# 7amdi

- Next.js v16
- MDX Rust & Shiki inside React Server Components
- Tailwind CSS v4
- `<ViewTransition/>` from React Experimental

## SIFTLI Route

- App route: `/siftli`
- API route: `/api/siftli/send`
- Required env vars:
  - `TELEGRAM_BOT_TOKEN`
  - `TELEGRAM_CHAT_ID`
  - `DISCORD_WEBHOOK_URL`

## ListenBrainz

- Public data is fetched from ListenBrainz for user `7amdi`; no API key is required.
- API route: `/api/listenbrainz/latest`
- `/top` shows artist, recording, and release stats; `/mh` shows recent listens.

Use `.env.example` as the template for local setup.

## Vercel Analytics (Optional)

- Set `NEXT_PUBLIC_ENABLE_VERCEL_ANALYTICS=1` to render the analytics script.
- Keep it `0` (or unset) to disable analytics script injection.

## Helpers

- [Copilot](https://github.com/apps/copilot-swe-agent) - coding assistance
- [conew-app\[bot\]](https://github.com/apps/conew-app) - Quran feature contribution
- [vercel\[bot\]](https://github.com/apps/vercel) - Vercel Speed Insights setup
