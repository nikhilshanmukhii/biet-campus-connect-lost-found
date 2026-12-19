// BIET Campus Connect — Edge Function: create-campus-user (Fix Pack v3)
// Fixes: SUPABASE_SECRET_KEY only (Item 3), exact user_invitations columns (Item 7),
// PENDING invitation status (Item 8), SUSPENDED on revoke (Item 9),
// STUDENT/TEACHING_STAFF/NON_TEACHING_STAFF/ADMIN roles only (Item 10),
// admin_logs table & columns (Item 11), strict DB error checking (Item 12).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') || 'https://campusconnect.bietdvg.edu,http://localhost:5173')
  .split(',').map((s) => s.trim()).filter(Boolean);

const INVITE_REDIRECT_ALLOWLIST = (Deno.env.get('INVITE_REDIRECT_ALLOWLIST') || 'https://campusconnect.bietdvg.edu/auth/callback,http://localhost:5173/auth/callback')
  .split(',').map((s) => s.trim()).filter(Boolean);

const DEFAULT_INVITE_REDIRECT = Deno.env.get('INVITE_REDIRECT_URL') || INVITE_REDIRECT_ALLOWLIST[0] || '';
const INVITABLE_ROLES = ['STUDENT', 'TEACHING_STAFF', 'NON_TEACHING_STAFF', 'ADMIN'];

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

function isValidRedirect(url: string): boolean {
  if (!url) return false;
  return INVITE_REDIRECT_ALLOWLIST.some((allowed) => url === allowed || url.startsWith(allowed + '#') || url.startsWith(allowed + '?'));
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
      return jsonResp(req, 401, { ok: false, error: 'Missing bearer authorization.' });
    }
    const jwt = authHeader.slice(7).trim();

    const adminClient = createClient(supabaseUrl, secretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: authData, error: authErr } = await adminClient.auth.getUser(jwt);
    if (authErr || !authData?.user) {
      return jsonResp(req, 401, { ok: false, error: 'Invalid or expired session.' });
    }

    const { data: caller, error: callerErr } = await adminClient
      .from('users')
      .select('id, auth_user_id, institutional_id, full_name, role_code, status')
      .eq('auth_user_id', authData.user.id)
      .eq('status', 'ACTIVE')
      .maybeSingle();

    if (callerErr || !caller || !['ADMIN', 'SYSTEM_OWNER'].includes(caller.role_code)) {
      return jsonResp(req, 403, { ok: false, error: 'Active Admin or System Owner authority required.' });
    }

    const body = await req.json();
    const action = String(body.action || 'provision').trim().toLowerCase();

    const { data: cfg, error: cfgErr } = await adminClient
      .from('pilot_config')
      .select('max_campus_accounts, max_active_admins, allowed_email_domain')
      .eq('id', 1)
      .maybeSingle();
    if (cfgErr) return jsonResp(req, 500, { ok: false, error: 'Failed to load pilot_config: ' + cfgErr.message });

    const maxCampus = cfg?.max_campus_accounts ?? 26;
    const maxAdmins = cfg?.max_active_admins ?? 1;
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

    const redirectTo = String(body.redirect_to || DEFAULT_INVITE_REDIRECT).trim();
    if (action !== 'revoke_invite' && !isValidRedirect(redirectTo)) {
      return jsonResp(req, 400, { ok: false, error: 'Invalid or unapproved invitation redirect URL.' });
    }

    // --- ACTION: REVOKE INVITE ---
    if (action === 'revoke_invite') {
      const targetUserId = String(body.user_id || '').trim();
      const targetEmail = String(body.email || '').trim().toLowerCase();
      if (!targetUserId && !targetEmail) {
        return jsonResp(req, 400, { ok: false, error: 'user_id or email is required to revoke an invitation.' });
      }
      let q = adminClient.from('user_invitations')
        .select('id, user_id, auth_user_id, invited_email, status')
        .eq('status', 'PENDING');
      q = targetUserId ? q.eq('user_id', targetUserId) : q.eq('invited_email', targetEmail);
      const { data: inv, error: invReadErr } = await q.order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (invReadErr) return jsonResp(req, 500, { ok: false, error: invReadErr.message });
      if (!inv) return jsonResp(req, 404, { ok: false, error: 'No pending invitation found for that account.' });

      const nowIso = new Date().toISOString();
      const { error: updInvErr } = await adminClient.from('user_invitations').update({
        status: 'REVOKED',
        revoked_at: nowIso,
        updated_at: nowIso,
      }).eq('id', inv.id);
      if (updInvErr) return jsonResp(req, 500, { ok: false, error: 'Failed to revoke invitation: ' + updInvErr.message });

      const { error: updUserErr } = await adminClient.from('users').update({
        status: 'SUSPENDED',
        updated_at: nowIso,
      }).eq('id', inv.user_id).eq('status', 'INVITED');
      if (updUserErr) return jsonResp(req, 500, { ok: false, error: 'Failed to suspend invited profile: ' + updUserErr.message });

      const { error: logErr } = await adminClient.from('admin_logs').insert({
        actor_id: caller.id,
        actor_auth_uid: caller.auth_user_id,
        actor_name: caller.full_name,
        action_type: 'USER_INVITATION_REVOKED',
        target_ref: inv.invited_email,
        detail: `Revoked pending invitation for ${inv.invited_email} and suspended invited profile.`,
      });
      if (logErr) return jsonResp(req, 500, { ok: false, error: 'Failed to write audit log: ' + logErr.message });

      return jsonResp(req, 200, { ok: true, action: 'revoke_invite', invitation_id: inv.id, invited_email: inv.invited_email });
    }

    // --- ACTION: RESEND INVITE ---
    if (action === 'resend_invite') {
      const targetEmail = String(body.email || '').trim().toLowerCase();
      if (!targetEmail || !isAllowedEmail(targetEmail)) {
        return jsonResp(req, 400, { ok: false, error: `Valid ${allowedDomainLabel} email is required.` });
      }
      const { data: existingUser, error: uReadErr } = await adminClient
        .from('users')
        .select('id, auth_user_id, institutional_id, email, role_code, status')
        .eq('email', targetEmail)
        .maybeSingle();
      if (uReadErr) return jsonResp(req, 500, { ok: false, error: uReadErr.message });
      if (!existingUser || existingUser.status !== 'INVITED' || !existingUser.auth_user_id) {
        return jsonResp(req, 400, { ok: false, error: 'Only INVITED accounts can receive a resent invitation.' });
      }
      if (!INVITABLE_ROLES.includes(existingUser.role_code)) {
        return jsonResp(req, 403, { ok: false, error: 'This role cannot be invited.' });
      }

      const { error: invErr } = await adminClient.auth.admin.inviteUserByEmail(targetEmail, { redirectTo });
      if (invErr) return jsonResp(req, 400, { ok: false, error: invErr.message });

      const nowIso = new Date().toISOString();
      const expIso = new Date(Date.now() + 48 * 3600 * 1000).toISOString();

      const { error: expErr } = await adminClient.from('user_invitations')
        .update({ status: 'EXPIRED', updated_at: nowIso })
        .eq('user_id', existingUser.id)
        .eq('status', 'PENDING');
      if (expErr) return jsonResp(req, 500, { ok: false, error: 'Failed to expire previous invitation: ' + expErr.message });

      const { data: newInv, error: insInvErr } = await adminClient.from('user_invitations').insert({
        user_id: existingUser.id,
        auth_user_id: existingUser.auth_user_id,
        invited_email: targetEmail,
        target_role_code: existingUser.role_code,
        status: 'PENDING',
        invited_by_id: caller.id,
        expires_at: expIso,
      }).select('id, expires_at').single();
      if (insInvErr || !newInv) return jsonResp(req, 500, { ok: false, error: 'Failed to record resent invitation: ' + (insInvErr?.message || 'unknown') });

      const { error: logErr } = await adminClient.from('admin_logs').insert({
        actor_id: caller.id,
        actor_auth_uid: caller.auth_user_id,
        actor_name: caller.full_name,
        action_type: 'USER_INVITATION_RESENT',
        target_ref: targetEmail,
        detail: `Resent campus invitation email to ${targetEmail}.`,
      });
      if (logErr) return jsonResp(req, 500, { ok: false, error: 'Failed to write audit log: ' + logErr.message });

      return jsonResp(req, 200, { ok: true, action: 'resend_invite', invitation_id: newInv.id, expires_at: expIso });
    }

    // --- ACTION: PROVISION NEW INVITED USER ---
    const fullName = String(body.full_name || '').trim();
    const institutionalId = String(body.institutional_id || '').trim().toUpperCase();
    const email = String(body.email || '').trim().toLowerCase();
    const department = String(body.department || '').trim();
    const phone = String(body.phone || '').trim();
    const roleCode = String(body.role_code || 'STUDENT').trim().toUpperCase();

    if (!fullName || fullName.length < 2) return jsonResp(req, 400, { ok: false, error: 'Full name is required.' });
    if (!institutionalId || institutionalId.length < 4) return jsonResp(req, 400, { ok: false, error: 'Valid BIET Institutional ID is required.' });
    if (!email || !isAllowedEmail(email)) {
      return jsonResp(req, 400, { ok: false, error: `Email must end with ${allowedDomainLabel}.` });
    }
    if (!INVITABLE_ROLES.includes(roleCode)) {
      return jsonResp(req, 400, { ok: false, error: 'Invalid role_code. Allowed invitable roles: STUDENT, TEACHING_STAFF, NON_TEACHING_STAFF, ADMIN.' });
    }
    if (roleCode === 'ADMIN' && caller.role_code !== 'SYSTEM_OWNER') {
      return jsonResp(req, 403, { ok: false, error: 'Only SYSTEM_OWNER can provision ADMIN accounts.' });
    }

    const { count: totalActiveOrInvited, error: cntErr } = await adminClient
      .from('users')
      .select('id', { count: 'exact', head: true })
      .in('status', ['ACTIVE', 'INVITED']);
    if (cntErr) return jsonResp(req, 500, { ok: false, error: cntErr.message });
    if ((totalActiveOrInvited || 0) >= maxCampus) {
      return jsonResp(req, 409, { ok: false, error: `Pilot account limit (${maxCampus}) reached.` });
    }

    if (roleCode === 'ADMIN') {
      const { count: adminCount, error: admCntErr } = await adminClient
        .from('users')
        .select('id', { count: 'exact', head: true })
        .eq('role_code', 'ADMIN')
        .in('status', ['ACTIVE', 'INVITED']);
      if (admCntErr) return jsonResp(req, 500, { ok: false, error: admCntErr.message });
      if ((adminCount || 0) >= maxAdmins) {
        return jsonResp(req, 409, { ok: false, error: `Active/invited admin limit (${maxAdmins}) reached.` });
      }
    }

    const { data: inviteData, error: inviteErr } = await adminClient.auth.admin.inviteUserByEmail(email, {
      redirectTo,
      data: { institutional_id: institutionalId, full_name: fullName, role_code: roleCode },
    });
    if (inviteErr || !inviteData?.user) {
      return jsonResp(req, 400, { ok: false, error: inviteErr?.message || 'Unable to send Supabase Auth invitation.' });
    }

    const authUserId = inviteData.user.id;
    const newUserId = 'u-' + crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const { data: userRow, error: userErr } = await adminClient.from('users').insert({
      id: newUserId,
      auth_user_id: authUserId,
      institutional_id: institutionalId,
      full_name: fullName,
      email,
      phone: phone || null,
      department: department || null,
      role_code: roleCode,
      status: 'INVITED',
      invited_at: nowIso,
    }).select('id, institutional_id, email, role_code, status').single();

    if (userErr || !userRow) {
      await adminClient.auth.admin.deleteUser(authUserId);
      return jsonResp(req, 400, { ok: false, error: userErr?.message || 'Failed to create institutional user profile.' });
    }

    const expIso = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
    const { data: invRow, error: invInsErr } = await adminClient.from('user_invitations').insert({
      user_id: userRow.id,
      auth_user_id: authUserId,
      invited_email: email,
      target_role_code: roleCode,
      status: 'PENDING',
      invited_by_id: caller.id,
      expires_at: expIso,
    }).select('id, expires_at').single();

    if (invInsErr || !invRow) {
      await adminClient.from('users').delete().eq('id', userRow.id);
      await adminClient.auth.admin.deleteUser(authUserId);
      return jsonResp(req, 500, { ok: false, error: 'Failed to persist invitation record: ' + (invInsErr?.message || 'unknown') });
    }

    const { error: logErr } = await adminClient.from('admin_logs').insert({
      actor_id: caller.id,
      actor_auth_uid: caller.auth_user_id,
      actor_name: caller.full_name,
      action_type: 'ADMIN_CREATE_USER',
      target_ref: institutionalId,
      detail: `Invited ${fullName} (${institutionalId}, ${roleCode}) via invite-only onboarding.`,
    });
    if (logErr) return jsonResp(req, 500, { ok: false, error: 'User invited, but failed to write audit log: ' + logErr.message });

    return jsonResp(req, 201, {
      ok: true,
      action: 'provision',
      user: userRow,
      invitation_id: invRow.id,
      expires_at: expIso,
    });
  } catch (err) {
    return jsonResp(req, 500, { ok: false, error: String(err instanceof Error ? err.message : err) });
  }
});
