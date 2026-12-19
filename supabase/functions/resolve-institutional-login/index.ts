// BIET Campus Connect — Edge Function: resolve-institutional-login (Fix Pack v3)
// Fixes: SUPABASE_SECRET_KEY only (Item 3), p_rate_key & p_window_sec params (Item 4),
// boolean return handling from biet_check_login_rate_limit (Item 5), strict error checks (Item 12).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') || 'https://campusconnect.bietdvg.edu,http://localhost:5173')
  .split(',').map((s) => s.trim()).filter(Boolean);

const GENERIC_AUTH_ERROR = 'Invalid institutional credentials or account inactive.';

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const allowOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0] || '';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

function jsonResp(req: Request, status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  });
}

async function sha256Hex(input: string): Promise<string> {
  const buf = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return jsonResp(req, 405, { ok: false, error: 'Method not allowed.' });

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const secretKey = Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('BIET_SECRET_KEY') || '';
    const publishableKey = Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || Deno.env.get('BIET_PUBLISHABLE_KEY') || '';
    if (!supabaseUrl) return jsonResp(req, 500, { ok: false, error: 'Missing required SUPABASE_URL configuration.' });
    if (!secretKey) return jsonResp(req, 500, { ok: false, error: 'Missing required SUPABASE_SECRET_KEY secret.' });
    if (!publishableKey) return jsonResp(req, 500, { ok: false, error: 'Missing required SUPABASE_PUBLISHABLE_KEY configuration.' });

    const body = await req.json();
    const rawIdentifier = String(body.identifier || '').trim();
    const password = String(body.password || '');

    if (!rawIdentifier || !password || password.length < 6) {
      return jsonResp(req, 401, { ok: false, error: GENERIC_AUTH_ERROR });
    }

    const identifierNorm = rawIdentifier.toLowerCase();
    const ipRaw = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('cf-connecting-ip') || 'unknown';
    const rateKey = await sha256Hex(`login:${identifierNorm}:${ipRaw}`);

    const adminClient = createClient(supabaseUrl, secretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // ITEMS 4 & 5: Exact params p_rate_key & p_window_sec; returns boolean directly
    const { data: allowed, error: rlErr } = await adminClient.rpc('biet_check_login_rate_limit', {
      p_rate_key: rateKey,
      p_max_attempts: 10,
      p_window_sec: 900,
    });
    if (rlErr) {
      return jsonResp(req, 500, { ok: false, error: 'Rate limit check unavailable.' });
    }
    if (allowed !== true) {
      return jsonResp(req, 429, {
        ok: false,
        error: 'Too many sign-in attempts. Please wait a few minutes and try again.',
      });
    }

    let targetEmail = '';
    if (identifierNorm.includes('@')) {
      const { data: uRow, error: uErr } = await adminClient
        .from('users')
        .select('email, status')
        .eq('email', identifierNorm)
        .maybeSingle();
      if (uErr) return jsonResp(req, 500, { ok: false, error: 'Unable to verify institutional account.' });
      if (uRow && uRow.status === 'ACTIVE') targetEmail = uRow.email;
    } else {
      const idUpper = rawIdentifier.toUpperCase();
      const { data: uRow, error: uErr } = await adminClient
        .from('users')
        .select('email, status')
        .eq('institutional_id', idUpper)
        .maybeSingle();
      if (uErr) return jsonResp(req, 500, { ok: false, error: 'Unable to verify institutional account.' });
      if (uRow && uRow.status === 'ACTIVE') targetEmail = uRow.email;
    }

    if (!targetEmail) {
      return jsonResp(req, 401, { ok: false, error: GENERIC_AUTH_ERROR });
    }

    const authClient = createClient(supabaseUrl, publishableKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: signInData, error: signInErr } = await authClient.auth.signInWithPassword({
      email: targetEmail,
      password,
    });

    if (signInErr || !signInData?.session) {
      return jsonResp(req, 401, { ok: false, error: GENERIC_AUTH_ERROR });
    }

    return jsonResp(req, 200, {
      ok: true,
      session: {
        access_token: signInData.session.access_token,
        refresh_token: signInData.session.refresh_token,
        expires_in: signInData.session.expires_in,
        token_type: signInData.session.token_type,
      },
    });
  } catch (_err) {
    return jsonResp(req, 401, { ok: false, error: GENERIC_AUTH_ERROR });
  }
});
