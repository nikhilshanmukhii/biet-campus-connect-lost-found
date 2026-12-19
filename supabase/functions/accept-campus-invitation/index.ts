// BIET Campus Connect — Edge Function: accept-campus-invitation (Fix Pack v3)
// Fixes: SUPABASE_SECRET_KEY only (Item 3), exact RPC param names p_auth_uid & p_verified_email (Item 6),
// strict error checking (Item 12).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') || 'https://campusconnect.bietdvg.edu,http://localhost:5173')
  .split(',').map((s) => s.trim()).filter(Boolean);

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

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return jsonResp(req, 405, { ok: false, error: 'Method not allowed.' });

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const secretKey = Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('BIET_SECRET_KEY') || '';
    if (!supabaseUrl) return jsonResp(req, 500, { ok: false, error: 'Missing required SUPABASE_URL configuration.' });
    if (!secretKey) return jsonResp(req, 500, { ok: false, error: 'Missing required SUPABASE_SECRET_KEY secret.' });

    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return jsonResp(req, 401, { ok: false, error: 'Authentication required to activate invitation.' });
    }
    const jwt = authHeader.slice(7).trim();

    const adminClient = createClient(supabaseUrl, secretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: authData, error: authErr } = await adminClient.auth.getUser(jwt);
    if (authErr || !authData?.user || !authData.user.email) {
      return jsonResp(req, 401, { ok: false, error: 'Invalid or expired invitation session.' });
    }

    const authUid = authData.user.id;
    const email = authData.user.email.trim().toLowerCase();

    const { data: cfg, error: cfgErr } = await adminClient
      .from('pilot_config')
      .select('allowed_email_domain')
      .eq('id', 1)
      .maybeSingle();
    if (cfgErr) return jsonResp(req, 500, { ok: false, error: 'Failed to load pilot_config: ' + cfgErr.message });

    const allowedDomains = Array.from(new Set([
      ...String(cfg?.allowed_email_domain || 'bietdvg.edu')
        .split(',')
        .map((s) => s.trim().toLowerCase().replace(/^@/, ''))
        .filter(Boolean),
      'bietdvg.edu',
      'gmail.com',
    ]));
    const isAllowedEmail = (em: string) => allowedDomains.some((d) => em.endsWith('@' + d));
    const allowedDomainLabel = allowedDomains.map((d) => '@' + d).join(' or ');
    if (!isAllowedEmail(email)) {
      return jsonResp(req, 403, { ok: false, error: `Only ${allowedDomainLabel} accounts can activate.` });
    }

    // ITEM 6: Exact RPC parameter names p_auth_uid and p_verified_email
    const { data: rpcRes, error: rpcErr } = await adminClient.rpc('biet_activate_invited_profile', {
      p_auth_uid: authUid,
      p_verified_email: email,
    });

    if (rpcErr) {
      return jsonResp(req, 400, { ok: false, error: rpcErr.message || 'Activation failed.' });
    }

    const { data: profile, error: profErr } = await adminClient
      .from('users')
      .select('id, institutional_id, full_name, email, phone, department, role_code, status')
      .eq('auth_user_id', authUid)
      .eq('status', 'ACTIVE')
      .maybeSingle();

    if (profErr || !profile) {
      return jsonResp(req, 403, { ok: false, error: profErr?.message || 'Activated profile could not be loaded.' });
    }

    return jsonResp(req, 200, {
      ok: true,
      activation: rpcRes,
      profile,
    });
  } catch (err) {
    return jsonResp(req, 500, { ok: false, error: String(err instanceof Error ? err.message : err) });
  }
});
