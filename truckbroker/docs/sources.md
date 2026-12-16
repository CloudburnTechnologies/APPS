# Sources checked

| Date | Topic | Source | Notes |
|---|---|---|---|
| 2026-12-16 | Supabase Sign in with Apple (web) | https://supabase.com/docs/guides/auth/social-login/auth-apple?platform=web | Services ID as client ID; callback `https://<project>.supabase.co/auth/v1/callback`; signing key generates the client secret (Apple secrets expire every 6 months, put a renewal on the calendar). Apple's web OAuth does not return the user's full name. |
| 2026-12-16 | Supabase Google login | https://supabase.com/docs/guides/auth/social-login/auth-google | Google Cloud OAuth client (Web), authorized redirect = the Supabase callback above. |
| 2026-12-16 | GHL Upsert Contact | GHL API v2 `POST /contacts/upsert` (checked via the GHL connector's operation schema) | `locationId` required; sending `tags` overwrites all tags, so `app-user` is added with `POST /contacts/{id}/tags`. Header `Version: 2021-07-28`. |
| 2026-12-16 | Direct Freight | https://www.directfreight.com/ | No public API or developer docs found. Partners page only. |
| 2026-12-16 | Trulos | https://www.trulos.com/ | Free public load board, Dispatch at https://dispatch.trulos.com/, iOS/Android apps. No public API found. Parking map URL not yet verified. |
