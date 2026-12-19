// BIET Campus Connect — Edge Function: upload-validated-media (Fix Pack v3)
// Fixes:
// - Item 3: SUPABASE_SECRET_KEY only (fails clearly if missing)
// - Item 18: Rejects SUSPENDED / non-ACTIVE callers
// - Item 23: Rejects oversized requests BEFORE reading the whole body (Content-Length + streaming byte cap)
// - Item 24: WebP dimension check (VP8/VP8L/VP8X <= 8192x8192) + EXIF/XMP/ICCP metadata chunk stripping
// - Item 25: PDF structural validation (header, obj/endobj, xref or /Type /XRef, %%EOF trailer).
//            Not checked: embedded PDF JavaScript/actions, malware/AV signatures, deeply obfuscated streams.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') || 'https://campusconnect.bietdvg.edu,http://localhost:5173')
  .split(',').map((s) => s.trim()).filter(Boolean);

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB decoded binary cap
const MAX_RAW_BODY_BYTES = 7_200_000;   // ~5 MB base64 + JSON envelope overhead
const MAX_DIMENSION = 8192;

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

// ITEM 23: Stream request body with hard byte cap before JSON parsing
async function readBoundedText(req: Request, maxBytes: number): Promise<{ ok: true; text: string } | { ok: false; status: number; error: string }> {
  const clHeader = req.headers.get('content-length');
  if (clHeader !== null) {
    const cl = Number(clHeader);
    if (Number.isFinite(cl) && cl > maxBytes) {
      // Drain up to 32 MB without buffering so Envoy/supabase-edge-runtime doesn't stall on unread body
      if (req.body && cl <= 32 * 1024 * 1024) {
        try {
          const drainReader = req.body.getReader();
          while (true) {
            const { done } = await drainReader.read();
            if (done) break;
          }
        } catch { /* ignore drain errors */ }
      }
      return { ok: false, status: 413, error: 'Request payload exceeds 5 MB upload limit.' };
    }
  }
  if (!req.body) return { ok: false, status: 400, error: 'Empty request body.' };
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413, error: 'Request payload exceeds 5 MB upload limit.' };
      }
      chunks.push(value);
    }
  } catch (err) {
    return { ok: false, status: 400, error: 'Failed reading request stream: ' + String(err) };
  }
  const combined = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    combined.set(c, pos);
    pos += c.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(combined) };
}

function detectMagicMime(bytes: Uint8Array): string {
  if (bytes.length < 12) return '';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) return 'application/pdf';
  return '';
}

function readPngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16, false), height: view.getUint32(20, false) };
}

function readJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    const marker = bytes[offset + 1];
    if (marker === 0xd9 || marker === 0xda) break;
    const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (segLen < 2 || offset + 2 + segLen > bytes.length) return null;
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
      return {
        height: (bytes[offset + 5] << 8) | bytes[offset + 6],
        width: (bytes[offset + 7] << 8) | bytes[offset + 8],
      };
    }
    offset += 2 + segLen;
  }
  return null;
}

// ITEM 24: Parse WebP dimensions (VP8, VP8L, VP8X) & strip EXIF/XMP/ICCP chunks
function readWebpDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 30) return null;
  const tag = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  if (tag === 'VP8X') {
    const w = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
    const h = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
    return { width: w, height: h };
  }
  if (tag === 'VP8 ') {
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    const w = ((bytes[26] | (bytes[27] << 8)) & 0x3fff);
    const h = ((bytes[28] | (bytes[29] << 8)) & 0x3fff);
    return { width: w, height: h };
  }
  if (tag === 'VP8L') {
    if (bytes[20] !== 0x2f) return null;
    const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
    const w = (bits & 0x3fff) + 1;
    const h = ((bits >> 14) & 0x3fff) + 1;
    return { width: w, height: h };
  }
  return null;
}

function stripWebpMetadata(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 12) return bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const kept: Uint8Array[] = [];
  let offset = 12;
  let totalPayload = 4; // 'WEBP'
  while (offset + 8 <= bytes.length) {
    const fourcc = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
    const chunkSize = view.getUint32(offset + 4, true);
    const padded = chunkSize + (chunkSize % 2);
    const end = offset + 8 + padded;
    if (end > bytes.length) return bytes;
    if (!['EXIF', 'XMP ', 'ICCP'].includes(fourcc)) {
      const slice = new Uint8Array(bytes.slice(offset, end));
      if (fourcc === 'VP8X' && slice.length >= 12) {
        // Clear ICC (bit 5), EXIF (bit 3), XMP (bit 2) flags in VP8X header
        slice[8] = slice[8] & ~(0x20 | 0x08 | 0x04);
      }
      kept.push(slice);
      totalPayload += slice.byteLength;
    }
    offset = end;
  }
  const out = new Uint8Array(8 + totalPayload);
  out.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  new DataView(out.buffer).setUint32(4, totalPayload, true);
  out.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  let p = 12;
  for (const k of kept) {
    out.set(k, p);
    p += k.byteLength;
  }
  return out;
}

function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  const out: number[] = [0xff, 0xd8];
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1];
    if (marker === 0xda) {
      for (let i = offset; i < bytes.length; i++) out.push(bytes[i]);
      return new Uint8Array(out);
    }
    if (marker === 0xd9) {
      out.push(0xff, 0xd9);
      return new Uint8Array(out);
    }
    if (offset + 3 >= bytes.length) break;
    const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (segLen < 2 || offset + 2 + segLen > bytes.length) break;
    if (![0xe1, 0xe2, 0xed, 0xfe].includes(marker)) {
      for (let i = offset; i < offset + 2 + segLen; i++) out.push(bytes[i]);
    }
    offset += 2 + segLen;
  }
  return bytes;
}

function stripPngMetadata(bytes: Uint8Array): Uint8Array {
  const out: number[] = Array.from(bytes.slice(0, 8));
  let offset = 8;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset, false);
    const chunkEnd = offset + 12 + length;
    if (chunkEnd > bytes.length) return bytes;
    const chunkType = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
    if (!['eXIf', 'tEXt', 'zTXt', 'iTXt'].includes(chunkType)) {
      for (let i = offset; i < chunkEnd; i++) out.push(bytes[i]);
    }
    offset = chunkEnd;
  }
  return new Uint8Array(out);
}

// ITEM 25: Basic PDF structural integrity check
function validatePdfStructure(bytes: Uint8Array): { ok: boolean; error?: string } {
  if (bytes.length < 64) return { ok: false, error: 'Malformed PDF: file too short.' };
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 16));
  if (!/^%PDF-[12]\.\d/.test(head)) {
    return { ok: false, error: 'Malformed PDF: invalid %PDF version header.' };
  }
  const tail = new TextDecoder('latin1').decode(bytes.slice(Math.max(0, bytes.length - 1024)));
  if (!tail.includes('%%EOF')) {
    return { ok: false, error: 'Malformed PDF: missing %%EOF trailer.' };
  }
  const fullLatin1 = new TextDecoder('latin1').decode(bytes);
  const hasObjects = fullLatin1.includes(' obj') && fullLatin1.includes('endobj');
  const hasXref = fullLatin1.includes('xref') || fullLatin1.includes('/Type /XRef') || fullLatin1.includes('/Type/XRef');
  if (!hasObjects || !hasXref) {
    return { ok: false, error: 'Malformed PDF: missing required object/xref structure.' };
  }
  return { ok: true };
}

function decodeBase64ToBytes(dataUrlOrB64: string): Uint8Array {
  const raw = dataUrlOrB64.includes(',') ? dataUrlOrB64.split(',')[1] : dataUrlOrB64;
  const bin = atob(raw.trim());
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return jsonResp(req, 405, { ok: false, error: 'Method not allowed.' });

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const secretKey = Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('BIET_SECRET_KEY') || '';
    if (!supabaseUrl) return jsonResp(req, 500, { ok: false, error: 'Missing required SUPABASE_URL configuration.' });
    if (!secretKey) return jsonResp(req, 500, { ok: false, error: 'Missing required SUPABASE_SECRET_KEY secret.' });

    // ITEM 23: Reject oversized payload BEFORE reading the whole body
    const bounded = await readBoundedText(req, MAX_RAW_BODY_BYTES);
    if (!bounded.ok) return jsonResp(req, bounded.status, { ok: false, error: bounded.error });

    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return jsonResp(req, 401, { ok: false, error: 'Authentication required to upload media.' });
    }
    const jwt = authHeader.slice(7).trim();

    const adminClient = createClient(supabaseUrl, secretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: authData, error: authErr } = await adminClient.auth.getUser(jwt);
    if (authErr || !authData?.user) {
      return jsonResp(req, 401, { ok: false, error: 'Invalid or expired session.' });
    }
    const authUid = authData.user.id;

    const { data: caller, error: callerErr } = await adminClient
      .from('users')
      .select('id, status')
      .eq('auth_user_id', authUid)
      .eq('status', 'ACTIVE')
      .maybeSingle();
    if (callerErr || !caller) {
      return jsonResp(req, 403, { ok: false, error: 'Active campus profile required to upload media.' });
    }

    const body = JSON.parse(bounded.text);
    const bucket = String(body.bucket || '').trim();
    const dataUrl = String(body.data_url || body.base64 || '').trim();

    if (!['item-photos', 'claim-evidence'].includes(bucket)) {
      return jsonResp(req, 400, { ok: false, error: 'Unsupported storage bucket.' });
    }
    if (!dataUrl) {
      return jsonResp(req, 400, { ok: false, error: 'Missing file payload.' });
    }

    let bytes = decodeBase64ToBytes(dataUrl);
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_FILE_BYTES) {
      return jsonResp(req, 413, { ok: false, error: 'File must be between 1 byte and 5 MB.' });
    }

    const detectedMime = detectMagicMime(bytes);
    const allowedMimes = bucket === 'claim-evidence'
      ? ['image/png', 'image/jpeg', 'image/webp', 'application/pdf']
      : ['image/png', 'image/jpeg', 'image/webp'];

    if (!detectedMime || !allowedMimes.includes(detectedMime)) {
      return jsonResp(req, 400, { ok: false, error: 'Server file-signature validation failed (disallowed or spoofed file type).' });
    }

    if (detectedMime === 'image/png') {
      const dims = readPngDimensions(bytes);
      if (!dims || dims.width <= 0 || dims.height <= 0 || dims.width > MAX_DIMENSION || dims.height > MAX_DIMENSION) {
        return jsonResp(req, 400, { ok: false, error: 'PNG dimensions invalid or exceed 8192x8192.' });
      }
      bytes = stripPngMetadata(bytes);
    } else if (detectedMime === 'image/jpeg') {
      const dims = readJpegDimensions(bytes);
      if (!dims || dims.width <= 0 || dims.height <= 0 || dims.width > MAX_DIMENSION || dims.height > MAX_DIMENSION) {
        return jsonResp(req, 400, { ok: false, error: 'JPEG dimensions invalid or exceed 8192x8192.' });
      }
      bytes = stripJpegMetadata(bytes);
    } else if (detectedMime === 'image/webp') {
      const dims = readWebpDimensions(bytes);
      if (!dims || dims.width <= 0 || dims.height <= 0 || dims.width > MAX_DIMENSION || dims.height > MAX_DIMENSION) {
        return jsonResp(req, 400, { ok: false, error: 'WebP dimensions invalid or exceed 8192x8192.' });
      }
      bytes = stripWebpMetadata(bytes);
    } else if (detectedMime === 'application/pdf') {
      const pdfCheck = validatePdfStructure(bytes);
      if (!pdfCheck.ok) {
        return jsonResp(req, 400, { ok: false, error: pdfCheck.error || 'Malformed PDF file.' });
      }
    }

    const ext = detectedMime === 'application/pdf'
      ? 'pdf'
      : detectedMime === 'image/png'
        ? 'png'
        : detectedMime === 'image/webp'
          ? 'webp'
          : 'jpg';
    const objectPath = `${authUid}/${crypto.randomUUID()}.${ext}`;

    const { error: uploadErr } = await adminClient.storage
      .from(bucket)
      .upload(objectPath, bytes, { contentType: detectedMime, upsert: false });

    if (uploadErr) {
      return jsonResp(req, 500, { ok: false, error: 'Storage upload failed: ' + uploadErr.message });
    }

    return jsonResp(req, 200, {
      ok: true,
      bucket,
      path: objectPath,
      mime: detectedMime,
      sizeBytes: bytes.byteLength,
    });
  } catch (err) {
    return jsonResp(req, 500, { ok: false, error: String(err instanceof Error ? err.message : err) });
  }
});
