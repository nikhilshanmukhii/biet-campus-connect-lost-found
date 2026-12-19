// BIET Campus Connect — Edge Function: send-push
// Sends Web Push notifications for:
//   - NEW_CLAIM          -> notifies active ADMIN / SYSTEM_OWNER users (#/admin/claims)
//   - NEW_FOUND_PENDING  -> notifies active ADMIN / SYSTEM_OWNER users (#/admin/found-reports)
//   - CLAIM_STATUS       -> notifies target claimant student (#/my-activity) [Admin/Owner or webhook only]
// Automatically removes expired/gone subscriptions (HTTP 404 / 410).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') || 'https://biet-campus-connect.vercel.app,http://localhost:5173')
  .split(',').map((s) => s.trim()).filter(Boolean);

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const allowOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0] || '';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-push-secret',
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

function safeDeepLink(raw: unknown, fallback: string): string {
  const s = String(raw || '').trim();
  const allowed = ['#/admin/claims', '#/admin/found-reports', '#/admin/dashboard', '#/my-activity', '#/notifications', '#/dashboard'];
  return allowed.includes(s) ? s : fallback;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return jsonResp(req, 405, { ok: false, error: 'Method not allowed.' });

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const secretKey = Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('BIET_SECRET_KEY') || '';
    const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY') || '';
    const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY') || '';
    const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:nikhil.shanmukhii@gmail.com';
    const webhookSecret = Deno.env.get('PUSH_WEBHOOK_SECRET') || '';

    if (!supabaseUrl || !secretKey || !vapidPublic || !vapidPrivate) {
      return jsonResp(req, 500, { ok: false, error: 'Web Push server configuration is incomplete.' });
    }

    webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
    const adminClient = createClient(supabaseUrl, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Authenticate caller: internal webhook secret OR valid active user JWT
    const providedSecret = req.headers.get('x-push-secret') || '';
    const isWebhook = Boolean(webhookSecret && providedSecret && providedSecret === webhookSecret);

    let callerProfile: { id: string; role_code: string; status: string } | null = null;
    if (!isWebhook) {
      const authHeader = req.headers.get('authorization') || '';
      const token = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
      if (!token) return jsonResp(req, 401, { ok: false, error: 'Authentication required.' });

      const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
      if (userErr || !userData?.user) {
        return jsonResp(req, 401, { ok: false, error: 'Invalid or expired session token.' });
      }
      const { data: prof, error: profErr } = await adminClient
        .from('users')
        .select('id, role_code, status')
        .eq('auth_user_id', userData.user.id)
        .eq('status', 'ACTIVE')
        .maybeSingle();
      if (profErr || !prof) {
        return jsonResp(req, 403, { ok: false, error: 'Active profile required.' });
      }
      callerProfile = prof;
    }

    const body = await req.json().catch(() => ({}));
    const eventType = String(body.event_type || '').toUpperCase();
    const isCallerAdmin = isWebhook || Boolean(callerProfile && ['ADMIN', 'SYSTEM_OWNER'].includes(callerProfile.role_code));

    let recipientUserIds: string[] = [];
    let title = 'BIET Campus Connect';
    let message = 'You have a new Lost & Found update.';
    let deepLink = '#/notifications';

    if (eventType === 'NEW_CLAIM') {
      const { data: admins } = await adminClient
        .from('users')
        .select('id')
        .in('role_code', ['ADMIN', 'SYSTEM_OWNER'])
        .eq('status', 'ACTIVE');
      recipientUserIds = (admins || []).map((a) => a.id);
      title = String(body.title || 'New Ownership Claim').slice(0, 80);
      message = String(body.body || 'A student submitted a new ownership claim awaiting review.').slice(0, 180);
      deepLink = safeDeepLink(body.url, '#/admin/claims');
    } else if (eventType === 'NEW_FOUND_PENDING') {
      const { data: admins } = await adminClient
        .from('users')
        .select('id')
        .in('role_code', ['ADMIN', 'SYSTEM_OWNER'])
        .eq('status', 'ACTIVE');
      recipientUserIds = (admins || []).map((a) => a.id);
      title = String(body.title || 'New Found Item Reported').slice(0, 80);
      message = String(body.body || 'A new found item is pending physical drop-off at the Admin Desk.').slice(0, 180);
      deepLink = safeDeepLink(body.url, '#/admin/found-reports');
    } else if (eventType === 'CLAIM_STATUS') {
      if (!isCallerAdmin) {
        return jsonResp(req, 403, { ok: false, error: 'Forbidden: Only Admin or System Owner can send claim-status alerts.' });
      }
      const targetUserId = String(body.target_user_id || '').trim();
      if (targetUserId) {
        recipientUserIds = [targetUserId];
      } else if (body.claim_id) {
        const { data: clm } = await adminClient
          .from('claims')
          .select('claimant_id')
          .eq('id', String(body.claim_id))
          .maybeSingle();
        if (clm?.claimant_id) recipientUserIds = [clm.claimant_id];
      }
      title = String(body.title || 'Claim Status Updated').slice(0, 80);
      message = String(body.body || 'Your ownership claim status has been updated by BIET Admin Desk.').slice(0, 180);
      deepLink = safeDeepLink(body.url, '#/my-activity');
    } else {
      return jsonResp(req, 400, { ok: false, error: 'Invalid event_type. Allowed: NEW_CLAIM, NEW_FOUND_PENDING, CLAIM_STATUS.' });
    }

    if (recipientUserIds.length === 0) {
      return jsonResp(req, 200, { ok: true, sent: 0, removed: 0, note: 'No active recipients.' });
    }

    const { data: subs, error: subsErr } = await adminClient
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth')
      .in('user_id', recipientUserIds);

    if (subsErr) {
      return jsonResp(req, 500, { ok: false, error: 'Failed to load push subscriptions.' });
    }

    const payload = JSON.stringify({
      title,
      body: message,
      url: deepLink,
      tag: eventType.toLowerCase(),
    });

    let sent = 0;
    let removed = 0;
    let failed = 0;

    await Promise.allSettled(
      (subs || []).map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payload,
            { TTL: 86400 }
          );
          sent += 1;
        } catch (err: unknown) {
          const statusCode = Number((err as { statusCode?: number })?.statusCode || 0);
          if (statusCode === 404 || statusCode === 410) {
            await adminClient.from('push_subscriptions').delete().eq('id', sub.id);
            removed += 1;
          } else {
            failed += 1;
          }
        }
      })
    );

    return jsonResp(req, 200, { ok: true, sent, removed, failed });
  } catch (_err) {
    return jsonResp(req, 500, { ok: false, error: 'Push dispatch error.' });
  }
});
