// pdm-alerts.js — shared across all PDM bots (same file copied into each repo).
// Failure @-tag alerts go to their own Discord channel (PDM_ALERTS_WEBHOOK_URL) so
// they don't get buried in the busy run-summary channel. Each alert links back to
// the run-summary message it relates to. If PDM_ALERTS_WEBHOOK_URL is not set,
// alerts fall back to whatever webhook the bot used before.

const guildCache = new Map();

// Add ?wait=true so Discord returns the created message (we need its id for the link).
function withWait(url) {
  if (!url) return url;
  try { const u = new URL(url); u.searchParams.set('wait', 'true'); return u.toString(); }
  catch { return url; }
}

async function guildIdFor(webhookUrl) {
  const base = String(webhookUrl).split('?')[0];
  if (guildCache.has(base)) return guildCache.get(base);
  let gid = null;
  try {
    const r = await fetch(base, { signal: AbortSignal.timeout(15000) });
    if (r.ok) gid = (await r.json()).guild_id || null;
  } catch {}
  if (gid) guildCache.set(base, gid);
  return gid;
}

// Turn a webhook response (or its parsed JSON) into a jump link to the posted message.
// Returns null when anything is missing; never throws.
async function messageLink(webhookUrl, resOrJson) {
  try {
    let msg = resOrJson;
    if (msg && typeof msg.json === 'function') {
      if (!msg.ok) return null;
      msg = await msg.clone().json();
    }
    if (!msg || !msg.id || !msg.channel_id) return null;
    const gid = msg.guild_id || await guildIdFor(webhookUrl);
    return gid ? `https://discord.com/channels/${gid}/${msg.channel_id}/${msg.id}` : null;
  } catch { return null; }
}

// Post a failure alert. `content` should already include the @-tag. `link` (optional)
// is the run-summary message link. `fallbackUrl` is used when PDM_ALERTS_WEBHOOK_URL
// is unset. Retries once on Discord 429.
async function sendAlert(content, { link = null, fallbackUrl = '' } = {}) {
  const url = process.env.PDM_ALERTS_WEBHOOK_URL || fallbackUrl;
  if (!url) return false;
  let text = String(content);
  if (link) text += `\n🔗 Run summary: ${link}`;
  if (text.length > 2000) text = text.slice(0, 1997) + '...';
  const body = JSON.stringify({ content: text, allowed_mentions: { parse: ['users'] } });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
        signal: AbortSignal.timeout(15000),
      });
      if (r.status === 429 && attempt === 0) {
        let wait = 2;
        try { wait = Number((await r.json()).retry_after) || 2; } catch {}
        await new Promise(res => setTimeout(res, Math.ceil(wait * 1000) + 250));
        continue;
      }
      if (!r.ok) console.warn(`[alerts] Discord ${r.status}: ${(await r.text().catch(() => '')).slice(0, 200)}`);
      return r.ok;
    } catch (e) { console.warn(`[alerts] post failed: ${e.message}`); return false; }
  }
  return false;
}

module.exports = { withWait, messageLink, sendAlert };
