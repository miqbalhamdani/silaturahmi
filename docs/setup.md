# Running silaturahmi

Next.js on the VPS, Postgres on Neon, Google sign-in through Auth.js. Design and
reasoning live in [supabase-integration.md](./supabase-integration.md), whose first
paragraph says what the move to Neon changed.

## 1. Environment

```bash
cp .env.local.example .env.local
```

| Variable | Where it comes from |
|---|---|
| `DATABASE_URL` | Neon project `silaturahmi` → Connect, pooled |
| `DATABASE_URL_UNPOOLED` | The same dialog with pooling off; only `db:migrate` uses it |
| `AUTH_SECRET` | `openssl rand -base64 32` |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | Google Cloud Console → Clients, type "Web application" |
| `EDIT_ACTOR_SALT` | `openssl rand -hex 32` |

The Google client needs these redirect URIs:

- `https://silaturahmi.jadigampang.com/api/auth/callback/google`
- `http://localhost:3000/api/auth/callback/google`

## 2. Database

```bash
npm run db:migrate   # applies db/schema.sql; safe to run again
```

## 3. Run

```bash
npm run dev
```

1. `/` is the demo tree. Edits there live in React state and vanish on reload.
2. `/login` → Google → `/app` → **Create a family**.
3. You land on `/f/<slug>`. Anyone holding that URL can view *and edit*. Rotating it
   in the family settings is the only way to take that back.

## Checks

```bash
npm test                # the schema, on an in-memory Postgres
npx tsc --noEmit        # types
npx tsx lib/layout.ts   # tree layout self-check
npx tsx lib/family.tsx  # local reducer self-check
```

## Deploy

A push to main builds in GitHub Actions and releases to the VPS
(`.github/workflows/deploy.yml` lists the secrets). Apply a schema change with
`npm run db:migrate` before pushing the code that needs it.
