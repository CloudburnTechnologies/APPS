// GET /api/ghl/callback: GHL redirects here with ?code; tokens are exchanged and stored server-side.
import { handleCallback, type OAuthEnv } from '../../../src/server/ghl-oauth.ts';

export const onRequest = (ctx: { request: Request; env: OAuthEnv }) => handleCallback(ctx.request, ctx.env);
