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
 * Cada 10 minutos registra una lectura con los totales actuales por plataforma
 * y la acumula en db.history (archivo JSON local), sin borrar lo anterior.
 * Cuando se conecten las APIs oficiales de cada plataforma, aquí se reemplaza
 * la fuente de datos; el historial y el panel quedan iguales. */
function runSpider(source) {
  const snapshot = {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    source: source || 'programada',
    note: 'Lectura registrada desde los datos cargados en el panel. Conectar APIs oficiales para lectura en vivo.',
    platforms: db.platforms.map((p) => ({
      id: p.id, name: p.name, handle: p.handle,
      followers: p.followers, views: p.views, likes: p.likes, posts: p.posts,
    })),
    totalViews: db.platforms.reduce((sum, p) => sum + (p.views || 0), 0),
  };
  db.history.push(snapshot);
  if (db.history.length > 5000) db.history = db.history.slice(-5000);
  saveDb();
  console.log(`[spider] ${snapshot.at} (${snapshot.source}) totalViews=${snapshot.totalViews}`);
  return snapshot;
}
setInterval(() => { try { runSpider('programada'); } catch (e) { console.error('[spider]', e); } }, SPIDER_INTERVAL_MS);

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
    platforms: db.platforms,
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
      return sendJson(res, 200, { ok: true, snapshot: runSpider('manual') });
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
