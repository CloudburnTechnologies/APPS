// GET /api/ghl/install: starts the GHL Marketplace app install (location chooser).
import { handleInstall, type OAuthEnv } from '../../../src/server/ghl-oauth.ts';

export const onRequest = (ctx: { request: Request; env: OAuthEnv }) => handleInstall(ctx.request, ctx.env);
