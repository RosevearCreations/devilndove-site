// File: /functions/api/auth/session-info.js
// Brief description: Returns the current authenticated session details and a small summary for the logged-in user.

function json(data, status = 200) { return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control":"private, no-store", "X-Robots-Tag":"noindex, nofollow", "Referrer-Policy":"no-referrer" } }); }
function parseCookies(request) {
  const raw = request.headers.get("Cookie") || "";
  return raw.split(/;\s*/).reduce((acc, part) => {
    if (!part) return acc;
    const eq = part.indexOf("=");
    if (eq === -1) return acc;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    try { acc[key] = decodeURIComponent(value); } catch { acc[key] = value; }
    return acc;
  }, {});
}

function getBearerToken(request) {
  const authHeader = request.headers.get("Authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? String(match[1] || "").trim() : "";
}

function getRequestToken(request) {
  const bearer = getBearerToken(request);
  if (bearer) return bearer;
  const cookies = parseCookies(request);
  return String(cookies.dd_auth_token || "").trim();
}

function buildSessionCookie(request, token, maxAgeSeconds = 60 * 60 * 24 * 30) {
  const url = new URL(request.url);
  const secure = url.protocol === "https:";
  const host = String(url.hostname || "").toLowerCase();
  const parts = [
    `dd_auth_token=${encodeURIComponent(String(token || ""))}`,
    'Path=/',
    `Max-Age=${Number(maxAgeSeconds || 0)}`,
    'HttpOnly',
    'SameSite=Lax'
  ];
  if (secure) parts.push('Secure');
  if (host === 'devilndove.com' || host.endsWith('.devilndove.com')) parts.push('Domain=.devilndove.com');
  return parts.join('; ');
}

function clearSessionCookie(request) {
  return buildSessionCookie(request, '', 0);
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const token = getRequestToken(request);
  if (!token) return json({ ok: false, error: "Unauthorized." }, 401);
  const sessionUser = await env.DB.prepare(`SELECT s.session_id, s.user_id, s.expires_at, s.created_at AS session_created_at, u.user_id AS resolved_user_id, u.email, u.display_name, u.role, u.is_active, u.created_at, u.updated_at FROM sessions s INNER JOIN users u ON u.user_id = s.user_id WHERE (s.session_token=? OR s.token=?) AND julianday(s.expires_at)>julianday('now') AND NOT EXISTS(SELECT 1 FROM sessions other WHERE other.user_id<>s.user_id AND (other.session_token=? OR other.token=?) AND julianday(other.expires_at)>julianday('now')) LIMIT 1`).bind(token, token, token, token).first();
  if (!sessionUser) return json({ ok: false, error: "Invalid or expired session." }, 401);
  if (Number(sessionUser.is_active || 0) !== 1) return json({ ok: false, error: "Account is inactive." }, 403);
  const allSessionsResult = await env.DB.prepare(`SELECT session_id, expires_at, created_at, CASE WHEN julianday(expires_at) > julianday('now') THEN 1 ELSE 0 END AS is_active_session, CASE WHEN julianday(expires_at) <= julianday('now') THEN 1 ELSE 0 END AS is_expired_session, CASE WHEN julianday(expires_at) > julianday('now') AND julianday(expires_at) <= julianday('now','+7 days') THEN 1 ELSE 0 END AS is_expiring_soon, CASE WHEN julianday(expires_at) <= julianday('now','-7 days') THEN 1 ELSE 0 END AS is_stale_expired FROM sessions WHERE user_id = ?`).bind(Number(sessionUser.resolved_user_id || sessionUser.user_id || 0)).all();
  if(allSessionsResult?.success===false||!Array.isArray(allSessionsResult?.results))return json({ok:false,error:'Session records temporarily unavailable.'},503);
  const sessions = allSessionsResult.results;
  return json({ ok: true, session_mode:"http_only_cookie", session_rotation:"server_managed", user: { user_id:Number(sessionUser.resolved_user_id || sessionUser.user_id || 0), email:sessionUser.email || "", display_name:sessionUser.display_name || "", role:sessionUser.role || "member", is_active:Number(sessionUser.is_active || 0), created_at:sessionUser.created_at || null, updated_at:sessionUser.updated_at || null }, session: { session_id:Number(sessionUser.session_id || 0), expires_at:sessionUser.expires_at || null, created_at:sessionUser.session_created_at || null, is_current:true }, session_summary: { total_sessions:sessions.length, active_sessions:sessions.filter((row) => Number(row?.is_active_session || 0) === 1).length, expired_sessions:sessions.filter((row) => Number(row?.is_expired_session || 0) === 1).length, expiring_soon_sessions:sessions.filter((row) => Number(row?.is_expiring_soon || 0) === 1).length, stale_expired_sessions:sessions.filter((row) => Number(row?.is_stale_expired || 0) === 1).length, other_active_sessions:sessions.filter((row) => Number(row?.is_active_session || 0) === 1 && Number(row?.session_id || 0) !== Number(sessionUser.session_id || 0)).length } });
}
