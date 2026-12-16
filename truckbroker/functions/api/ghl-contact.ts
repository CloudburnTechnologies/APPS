// Cloudflare Pages Function: POST /api/ghl-contact
import { handleGhlContact, type Env } from '../../src/server/ghl.ts';

export const onRequest = (ctx: { request: Request; env: Partial<Env> }) => handleGhlContact(ctx.request, ctx.env);
