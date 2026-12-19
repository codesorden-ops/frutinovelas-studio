'use strict';
/**
 * FrutiNovelas Studio — panel privado personal de Jonnathan.
 * Solo módulos nativos de Node.js (sin dependencias) para desplegar fácil en Hostinger.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

const PORT = process.env.PORT || 3000;
const PANEL_PASSWORD = process.env.PANEL_PASSWORD || 'cambiar';
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DB_FILE = path.join(ROOT, 'data', 'db.json');
const SPIDER_INTERVAL_MS = 10 * 60 * 1000; // cada 10 minutos
const YOUTUBE_CHANNEL_ID = process.env.YOUTUBE_CHANNEL_ID || 'UC2S2dz0wpZnjLu1TcxvVEIQ';
const YOUTUBE_RSS_URL = `https://www.youtube.com/feeds/videos.xml?channel_id=${YOUTUBE_CHANNEL_ID}`;
const PROMPT_STATUSES = ['borrador', 'aprobado', 'generando', 'listo', 'publicado'];

/* ---------------- Datos ---------------- */
function loadDb() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    return { platforms: [], videos: [], prompts: [], publications: [], agentOutputs: [], history: [] };
  }
}
let db = loadDb();
if (!Array.isArray(db.history)) db.history = [];
if (!Array.isArray(db.agentOutputs)) db.agentOutputs = [];

function saveDb() {
  db.updatedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

/* ---------------- Spider ----------------
 * Cada 10 minutos lee en vivo el RSS público de YouTube del canal
 * @FrutiNovelasTVHD y actualiza vistas/likes de los videos que coincidan
 * por ID. Facebook/Instagram/TikTok entran por POST /api/ingest (Muse los
 * lee con sus conectores y empuja las cifras). Todo queda en db.history. */
function decodeXml(s) {
  return String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
}
function parseYoutubeRss(xml) {
  const entries = [];
  for (const block of String(xml).split('<entry>').slice(1)) {
    const id = (block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1];
    if (!id) continue;
    const title = decodeXml((block.match(/<media:title>([^<]*)<\/media:title>/) || block.match(/<title>([^<]*)<\/title>/) || [])[1] || '');
    const views = Number((block.match(/<media:statistics[^>]*views="(\d+)"/) || [])[1]);
    const likes = Number((block.match(/<media:starRating[^>]*count="(\d+)"/) || [])[1]);
    entries.push({ platformId: id, title, views: Number.isFinite(views) ? views : null, likes: Number.isFinite(likes) ? likes : null });
  }
  return entries;
}
async function fetchYoutube() {
  const res = await fetch(YOUTUBE_RSS_URL, { headers: { 'User-Agent': 'FrutiNovelasStudio/1.0' }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`YouTube RSS HTTP ${res.status}`);
  return parseYoutubeRss(await res.text());
}
function youtubeIdOf(video) {
  if (video.youtubeId) return video.youtubeId;
  const m = video.metrics && video.metrics.youtube;
  if (m && m.platformId) return m.platformId;
  const pub = (db.publications || []).find((x) => /youtube/i.test(x.platform || '') &&
    x.video && x.video.toLowerCase().includes((video.series || '').toLowerCase().split(' ')[0]) &&
    new RegExp(`cap\\.?\\s*${video.chapter}\\b`, 'i').test(x.video));
  const match = pub && String(pub.url || '').match(/(?:shorts\/|v=|youtu\.be\/)([\w-]{6,})/);
  return match ? match[1] : null;
}
function platformStatus(p) {
  if (p.id === 'youtube') return p.lastError && !p.lastAt ? 'pendiente' : 'en vivo · YouTube RSS';
  return p.lastAt ? 'vía Muse' : 'pendiente';
}
function snapshot(source, note, extra) {
  const snap = {
    id: crypto.randomUUID(), at: new Date().toISOString(), source, note,
    platforms: db.platforms.map((p) => ({ id: p.id, name: p.name, handle: p.handle, followers: p.followers, views: p.views, likes: p.likes, posts: p.posts, status: platformStatus(p), lastAt: p.lastAt || null })),
    totalViews: db.platforms.reduce((sum, p) => sum + (p.views || 0), 0),
    ...(extra || {}),
  };
  db.history.push(snap);
  if (db.history.length > 5000) db.history = db.history.slice(-5000);
  saveDb();
  console.log(`[spider] ${snap.at} (${source}) totalViews=${snap.totalViews} ${note}`);
  return snap;
}
async function runSpider(source) {
  source = source || 'programada';
  const yt = db.platforms.find((p) => p.id === 'youtube');
  try {
    const entries = await fetchYoutube();
    let matched = 0;
    for (const e of entries) {
      const video = db.videos.find((v) => youtubeIdOf(v) === e.platformId);
      if (!video) continue;
      video.youtubeId = e.platformId;
      video.metrics = video.metrics || {};
      video.metrics.youtube = { ...(video.metrics.youtube || {}), platformId: e.platformId, views: e.views, likes: e.likes, at: new Date().toISOString() };
      matched++;
    }
    if (yt) {
      const feedViews = entries.reduce((s, e) => s + (e.views || 0), 0);
      const feedLikes = entries.reduce((s, e) => s + (e.likes || 0), 0);
      if (feedViews > 0) yt.views = Math.max(yt.views || 0, feedViews);
      yt.likes = feedLikes;
      yt.posts = Math.max(yt.posts || 0, entries.length);
      yt.lastAt = new Date().toISOString(); yt.lastSource = 'YouTube RSS en vivo'; delete yt.lastError;
    }
    return snapshot(source, `YouTube en vivo: ${entries.length} videos en RSS, ${matched} actualizados por ID.`,
      { youtube: { channelId: YOUTUBE_CHANNEL_ID, entries, matched } });
  } catch (err) {
    if (yt) yt.lastError = String(err.message || err);
    return snapshot(source, `YouTube no respondió (${err.message || err}); se conservan las últimas cifras.`,
      { youtube: { channelId: YOUTUBE_CHANNEL_ID, error: String(err.message || err) } });
  }
}
setInterval(() => { runSpider('programada').catch((e) => console.error('[spider]', e)); }, SPIDER_INTERVAL_MS);

/* Ingest: Muse empuja cifras de Facebook/Instagram/TikTok leídas por sus conectores */
function ingest(body) {
  const platformId = String(body.platform || '').toLowerCase().trim();
  const platform = db.platforms.find((p) => p.id === platformId || p.name.toLowerCase() === platformId);
  if (!platform) return { error: `Plataforma no conocida: ${body.platform}` };
  if (body.account) platform.handle = String(body.account);
  for (const k of ['followers', 'views', 'likes', 'posts']) {
    if (body[k] !== undefined && body[k] !== null && Number.isFinite(Number(body[k]))) platform[k] = Number(body[k]);
  }
  let matched = 0;
  for (const item of Array.isArray(body.videos) ? body.videos : []) {
    const video = db.videos.find((v) => v.id === item.id ||
      (item.platformId && v.metrics && v.metrics[platform.id] && v.metrics[platform.id].platformId === item.platformId) ||
      (item.platformId && platform.id === 'youtube' && youtubeIdOf(v) === item.platformId));
    if (!video) continue;
    video.metrics = video.metrics || {};
    const m = { ...(video.metrics[platform.id] || {}) };
    if (item.platformId) m.platformId = String(item.platformId);
    if (item.views !== undefined) m.views = item.views === null ? null : Number(item.views);
    if (item.likes !== undefined) m.likes = item.likes === null ? null : Number(item.likes);
    if (item.unique !== undefined) m.unique = Number(item.unique);
    m.at = new Date().toISOString();
    video.metrics[platform.id] = m;
    if (Array.isArray(item.retention) && item.retention.length) video.retention = item.retention.map(Number);
    matched++;
  }
  platform.lastAt = new Date().toISOString();
  platform.lastSource = 'vía Muse';
  delete platform.lastError;
  const snap = snapshot(`ingest:${platform.id}`,
    `${platform.name} actualizado vía Muse${body.note ? ': ' + String(body.note) : ''} (${matched} videos).`,
    { ingest: { platform: platform.id, account: platform.handle, matched } });
  return { platform, matched, snapshot: snap };
}

/* ---------------- Autenticación ---------------- */
function sessionToken() {
  return crypto.createHmac('sha256', PANEL_PASSWORD).update('frutinovelas-studio-session-v1').digest('hex');
}
function isAuthed(req) {
  const cookie = req.headers.cookie || '';
  const match = cookie.match(/(?:^|;\s*)fs_session=([a-f0-9]+)/);
  if (!match) return false;
  const expected = sessionToken();
  return match[1].length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(match[1]), Buffer.from(expected));
}
function passwordOk(candidate) {
  const a = Buffer.from(String(candidate || ''));
  const b = Buffer.from(PANEL_PASSWORD);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* ---------------- Utilidades HTTP ---------------- */
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => { data += chunk; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch { resolve({}); }
    });
  });
}
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
function serveStatic(res, filePath) {
  fs.readFile(filePath, (err, content) => {
    if (err) { res.writeHead(404); return res.end('No encontrado'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(content);
  });
}

function statsPayload() {
  const totalViews = db.platforms.reduce((s, p) => s + (p.views || 0), 0);
  const youtube = db.platforms.find((p) => p.id === 'youtube') || {};
  return {
    updatedAt: db.updatedAt,
    platforms: db.platforms.map((p) => ({ ...p, status: platformStatus(p) })),
    totalViews,
    goal: {
      subscribers: youtube.followers || 0, subscribersTarget: 1000,
      shortsViewsTarget: 10000000,
      note: 'Monetización YouTube: 1.000 suscriptores y 10 millones de vistas Shorts calificadas en 90 días.',
    },
    history: db.history.slice(-100),
    spider: { intervalMinutes: 10, readings: db.history.length, last: db.history[db.history.length - 1] || null },
  };
}

function agentBrief() {
  const s = statsPayload();
  const lines = db.platforms.map((p) =>
    `- ${p.name} (${p.handle}): ${p.followers ?? '—'} ${p.followersLabel || 'seguidores'}, ${p.views ?? '—'} vistas, ${p.posts ?? '—'} publicaciones. ${p.note || ''}`);
  const videos = db.videos.map((v) => {
    const m = Object.entries(v.metrics || {}).map(([k, val]) => `${k}: ${val.views ?? '—'}`).join(' · ');
    return `- ${v.series} cap. ${v.chapter} «${v.title}»${v.model ? ' (VIDEO MODELO)' : ''}: ${m}`;
  });
  return [
    'Eres el agente analista y creador de prompts de Fruti Novelas (NYC Frutiss, Fruti-Novela, La Casa de las Frutas).',
    'Analiza estas cifras reales y devuelve: 1) qué está funcionando y por qué, 2) dónde se pierde retención en los primeros segundos, 3) el prompt completo del siguiente capítulo (30 s, vertical 9:16, 3D familiar, frutas antropomórficas, nunca humanos, sin letras ni narrador, gancho en los primeros 2 segundos, cierre con intriga).',
    'No inventes cifras. Si un dato falta, dilo.',
    '',
    `Vistas totales registradas: ${s.totalViews}`,
    'Plataformas:', ...lines,
    '', 'Videos:', ...videos,
    '', 'Dato clave de retención: NYC Frutiss cap. 2 en Facebook cae 100% → 71% → 46% en 2 segundos. El video modelo es Fruti-Novela cap. 1 (4.581 vistas en YouTube).',
  ].join('\n');
}

/* ---------------- Servidor ---------------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(url.pathname);
  const method = req.method;

  try {
    /* Salud (sin clave, para Hostinger/monitoreo) */
    if (pathname === '/health') return sendJson(res, 200, { ok: true, app: 'frutinovelas-studio' });

    /* Login */
    if (pathname === '/login' && method === 'GET') {
      if (isAuthed(req)) { res.writeHead(302, { Location: '/' }); return res.end(); }
      return serveStatic(res, path.join(PUBLIC_DIR, 'login.html'));
    }
    if (pathname === '/api/login' && method === 'POST') {
      const body = await readBody(req);
      if (!passwordOk(body.password)) return sendJson(res, 401, { ok: false, error: 'Clave incorrecta' });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Set-Cookie': `fs_session=${sessionToken()}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`,
      });
      return res.end(JSON.stringify({ ok: true }));
    }
    if (pathname === '/api/logout' && method === 'POST') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'fs_session=; HttpOnly; Path=/; Max-Age=0' });
      return res.end(JSON.stringify({ ok: true }));
    }

    /* Ingest con token (sin sesión; lo usa Muse para empujar cifras) */
    if (pathname === '/api/ingest' && method === 'POST') {
      const expected = process.env.INGEST_TOKEN;
      if (!expected) return sendJson(res, 503, { ok: false, error: 'INGEST_TOKEN no configurado en el servidor' });
      const given = Buffer.from(String(req.headers['x-ingest-token'] || ''));
      const want = Buffer.from(expected);
      if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
        return sendJson(res, 401, { ok: false, error: 'Token incorrecto' });
      }
      const result = ingest(await readBody(req));
      if (result.error) return sendJson(res, 400, { ok: false, error: result.error });
      return sendJson(res, 200, { ok: true, platform: result.platform.id, matchedVideos: result.matched, snapshot: result.snapshot });
    }

    /* Todo lo demás exige sesión */
    if (!isAuthed(req)) {
      if (pathname.startsWith('/api/')) return sendJson(res, 401, { ok: false, error: 'Sin sesión' });
      res.writeHead(302, { Location: '/login' });
      return res.end();
    }

    /* API REST */
    if (pathname === '/api/stats' && method === 'GET') return sendJson(res, 200, statsPayload());
    if (pathname === '/api/videos' && method === 'GET') return sendJson(res, 200, { videos: db.videos });
    if (pathname === '/api/prompts' && method === 'GET') return sendJson(res, 200, { prompts: db.prompts, statuses: PROMPT_STATUSES });
    if (pathname === '/api/prompts' && method === 'POST') {
      const body = await readBody(req);
      const prompt = {
        id: crypto.randomUUID(),
        series: String(body.series || 'NYC Frutiss'),
        title: String(body.title || 'Sin título'),
        status: PROMPT_STATUSES.includes(body.status) ? body.status : 'borrador',
        agent: String(body.agent || 'Muse'),
        body: String(body.body || ''),
        createdAt: new Date().toISOString(),
      };
      db.prompts.unshift(prompt); saveDb();
      return sendJson(res, 201, { ok: true, prompt });
    }
    const promptMatch = pathname.match(/^\/api\/prompts\/([\w-]+)$/);
    if (promptMatch && (method === 'PATCH' || method === 'PUT')) {
      const body = await readBody(req);
      const prompt = db.prompts.find((p) => p.id === promptMatch[1]);
      if (!prompt) return sendJson(res, 404, { ok: false, error: 'Prompt no encontrado' });
      if (body.status && PROMPT_STATUSES.includes(body.status)) prompt.status = body.status;
      if (body.title) prompt.title = String(body.title);
      if (body.body !== undefined) prompt.body = String(body.body);
      if (body.agent) prompt.agent = String(body.agent);
      saveDb();
      return sendJson(res, 200, { ok: true, prompt });
    }
    if (promptMatch && method === 'DELETE') {
      db.prompts = db.prompts.filter((p) => p.id !== promptMatch[1]); saveDb();
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/publications' && method === 'GET') return sendJson(res, 200, { publications: db.publications });
    if (pathname === '/api/publications' && method === 'POST') {
      const body = await readBody(req);
      const pub = {
        id: crypto.randomUUID(), video: String(body.video || ''), platform: String(body.platform || ''),
        url: String(body.url || ''), date: String(body.date || new Date().toISOString().slice(0, 10)),
        status: String(body.status || 'publicado'),
      };
      db.publications.unshift(pub); saveDb();
      return sendJson(res, 201, { ok: true, publication: pub });
    }
    if (pathname === '/api/spider/run' && method === 'POST') {
      return sendJson(res, 200, { ok: true, snapshot: await runSpider('manual') });
    }
    if (pathname === '/api/agents/brief' && method === 'GET') {
      return sendJson(res, 200, { brief: agentBrief(), outputs: db.agentOutputs });
    }
    if (pathname === '/api/agents/outputs' && method === 'POST') {
      const body = await readBody(req);
      const output = { id: crypto.randomUUID(), agent: String(body.agent || 'OpenAI'), text: String(body.text || ''), at: new Date().toISOString() };
      db.agentOutputs.unshift(output); saveDb();
      return sendJson(res, 201, { ok: true, output });
    }

    /* Panel y estáticos */
    if (pathname === '/' && method === 'GET') return serveStatic(res, path.join(PUBLIC_DIR, 'index.html'));
    const filePath = path.normalize(path.join(PUBLIC_DIR, pathname));
    if (filePath.startsWith(PUBLIC_DIR) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      return serveStatic(res, filePath);
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('No encontrado');
  } catch (err) {
    console.error(err);
    return sendJson(res, 500, { ok: false, error: 'Error interno' });
  }
});

server.listen(PORT, () => {
  console.log(`FrutiNovelas Studio escuchando en puerto ${PORT}`);
  console.log(`Spider programada cada 10 minutos. Historial acumulado: ${db.history.length} lecturas.`);
  if (PANEL_PASSWORD === 'cambiar') console.warn('AVISO: PANEL_PASSWORD no está definida; usando clave por defecto "cambiar". Cámbiala en Hostinger.');
});
