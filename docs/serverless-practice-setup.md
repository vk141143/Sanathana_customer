# Chant, Meditation and XP deployment

Media stays on Cloudflare. Published catalogue records and media URLs are read
from Supabase; playback uses those URLs directly. Private account history,
session writes and verified XP use same-origin Netlify Functions backed by
Supabase. No separately hosted Express server is required in production.
`npm run dev` uses Express locally to emulate these API routes.

Routes: `/api/chant/*`, `/api/meditation/*`, `/api/sadhana-xp/*`.
Leave `VITE_API_BASE_URL` unset/empty to use these same-origin routes.

The reported CHANT_NOT_CONFIGURED and MEDITATION_NOT_CONFIGURED errors occur
before database access. The inspected `.env.local` was missing the private
`SUPABASE_SERVICE_ROLE_KEY`; public Supabase URL/key settings were present.

Set the following locally in `.env.local` and in the deployed function
environment. Use matching values from your own Supabase/Firebase projects:

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY=YOUR_PRIVATE_SERVICE_ROLE_KEY
FIREBASE_PROJECT_ID=YOUR_FIREBASE_PROJECT_ID
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_KEY
```

The VITE public variables must also be available during the frontend build.
Never use a VITE prefix for the service-role key, commit it, or send it in chat.
Restart `npm run dev` after local changes; redeploy after Netlify changes.
R2 credentials are not needed merely to play existing public media URLs.

XP has additional existing prerequisites: manually reviewed SQL, reconciliation,
published award configuration and trusted source verification. Only after these
are complete, set `SADHANA_XP_API_ENABLED=true` in Functions and
`VITE_CUSTOMER_XP_ENABLED=true` in the frontend build. XP Firebase verification
checks revocation and needs Firebase Admin credentials through Application
Default Credentials; a Firebase project ID alone does not supply those private
credentials. Do not disable revocation checks to work around missing credentials.

After configuration, sign in and test Chant history, Meditation history, session
completion and XP retry/idempotency. Missing database objects or Firebase
credentials are separate deployment issues; no remote database was modified by
the serverless routing fix.
