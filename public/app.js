'use strict';
const $ = (s) => document.querySelector(s);
const fmt = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('es'));
let allVideos = [], allPrompts = [], statuses = [], currentSeries = 'todas';

const LOGOS = {
  youtube: '<svg viewBox="0 0 24 24" fill="#fff" aria-label="YouTube"><path d="M8 5v14l11-7z"/></svg>',
  facebook: '<svg viewBox="0 0 24 24" fill="#fff" aria-label="Facebook"><path d="M13.5 21v-7h2.4l.4-3h-2.8V9.1c0-.9.3-1.5 1.6-1.5h1.3V4.9c-.3 0-1.1-.1-2-.1-2 0-3.4 1.2-3.4 3.5V11H8.5v3H11v7h2.5z"/></svg>',
  instagram: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" aria-label="Instagram"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r="1.1" fill="#fff" stroke="none"/></svg>',
  tiktok: '<svg viewBox="0 0 24 24" fill="#fff" aria-label="TikTok"><path d="M16.6 3c.4 2 1.8 3.6 3.9 3.9v3c-1.5 0-2.9-.5-3.9-1.3v6.6c0 3.3-2.4 5.8-5.6 5.8A5.7 5.7 0 0 1 5.3 15c0-3.2 2.6-5.7 5.9-5.6v3.1c-1.5-.3-2.9.8-2.9 2.5 0 1.4 1.1 2.6 2.6 2.6 1.6 0 2.7-1.2 2.7-3V3h3z"/></svg>',
};
const SERIES_ART = {
  'NYC Frutiss': { fruit: '🍌', cls: 'series-nyc' },
  'Fruti-Novela': { fruit: '🍊', cls: 'series-fruti' },
  'La Casa de las Frutas': { fruit: '🍓', cls: 'series-casa' },
};

async function api(path, options) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...options });
  if (res.status === 401) { location.href = '/login'; throw new Error('Sin sesión'); }
  return res.json();
}

function renderPlatforms(stats) {
  $('#total-views').textContent = fmt(stats.totalViews);
  $('#updated').textContent = 'Última actualización: ' + new Date(stats.updatedAt).toLocaleString('es');
  const last = stats.spider.last;
  $('#spider-status').textContent = last
    ? `Spider cada 10 min · ${stats.spider.readings} lecturas · última ${new Date(last.at).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })} (${last.source})`
    : `Spider cada 10 min · ${stats.spider.readings} lecturas`;
  $('#platforms').innerHTML = stats.platforms.map((p) => `
    <article class="platform ${p.id}">
    <div class="plat-head"><span class="plat-logo ${p.id}">${LOGOS[p.id] || ''}</span>
    <div><h4>${p.name}</h4><p class="handle">${p.handle}</p></div></div>
    <p class="meta"><span class="badge status">${p.status || 'pendiente'}</span>${p.lastAt ? ` · ${new Date(p.lastAt).toLocaleString('es')}` : ''}</p>
    <div class="views">${fmt(p.views)}</div><div class="meta">vistas registradas</div>
    <div class="meta"><b>${fmt(p.followers)}</b> ${p.followersLabel || 'seguidores'} · <b>${fmt(p.posts)}</b> publicaciones${p.likes != null ? ` · <b>${fmt(p.likes)}</b> me gusta` : ''}</div>
    <p class="muted note">${p.note || ''}</p></article>`).join('');
  $('#goal-subs').textContent = `${fmt(stats.goal.subscribers)} / ${fmt(stats.goal.subscribersTarget)} suscriptores`;
  $('#goal-bar').style.width = Math.min(100, (stats.goal.subscribers / stats.goal.subscribersTarget) * 100) + '%';
  $('#goal-note').textContent = stats.goal.note;
  $('#history').innerHTML = stats.history.slice().reverse().slice(0, 20).map((h) =>
    `<li>${new Date(h.at).toLocaleString('es')} · ${h.source} · ${fmt(h.totalViews)} vistas totales${h.note ? `<br><small>${h.note}</small>` : ''}</li>`).join('') || '<li>Aún sin lecturas. La spider lee automáticamente cada 10 minutos.</li>';
}

function renderVideos() {
  const list = allVideos.filter((v) => currentSeries === 'todas' || v.series === currentSeries);
  $('#videos').innerHTML = list.map((v) => {
    const art = SERIES_ART[v.series] || { fruit: '🍍', cls: 'series-fruti' };
    const thumb = v.youtubeId
      ? `<img src="https://i.ytimg.com/vi/${v.youtubeId}/hqdefault.jpg" alt="Miniatura de ${v.title}" loading="lazy">`
      : `<div class="thumb-fallback ${art.cls}"><div><div class="fruit">${art.fruit}</div><div class="t">Cap. ${v.chapter} · ${v.title}</div></div></div>`;
    return `
    <article class="video">
    <div class="thumb">${thumb}<div class="play"><span>▶</span></div></div>
    <div class="video-body"><div class="series">${v.series}</div>
    <h4>Cap. ${v.chapter} · ${v.title}${v.model ? '<span class="badge">MODELO</span>' : ''}</h4>
    <ul>${['youtube', 'facebook', 'instagram', 'tiktok'].map((k) => {
      const m = (v.metrics || {})[k] || {};
      return `<li><span class="mini-logo ${k}">${LOGOS[k]}</span>${k[0].toUpperCase() + k.slice(1)} <b>${fmt(m.views)}${m.unique ? ` · ${fmt(m.unique)} únicos` : ''}${m.likes ? ` · ${fmt(m.likes)} ♥` : ''}</b>${m.note ? `<small>${m.note}</small>` : ''}</li>`;
    }).join('')}</ul></div></article>`;
  }).join('');
}

function drawRetention() {
  const canvas = $('#retention');
  const model = allVideos.find((v) => v.model);
  const selected = allVideos.find((v) => v.id === $('#retention-select').value);
  const dpr = window.devicePixelRatio || 1;
  canvas.width = canvas.clientWidth * dpr; canvas.height = 280 * dpr;
  const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
  const W = canvas.clientWidth, H = 280, pad = 38;
  const light = document.documentElement.dataset.theme === 'light';
  ctx.strokeStyle = light ? '#d5def2' : '#24314d'; ctx.fillStyle = light ? '#5b6b8c' : '#93a2ba'; ctx.font = '12px system-ui';
  [0, 25, 50, 75, 100].forEach((y) => {
    const yy = H - pad - (y / 100) * (H - pad * 1.6);
    ctx.beginPath(); ctx.moveTo(pad, yy); ctx.lineTo(W - 10, yy); ctx.stroke();
    ctx.fillText(y + '%', 4, yy + 4);
  });
  const maxSec = Math.max(model?.retention?.length || 0, selected?.retention?.length || 0, 30) - 1;
  [0, 5, 10, 15, 20, 25, 30].forEach((s) => {
    if (s > maxSec) return;
    ctx.fillText(s + 's', pad + (s / maxSec) * (W - pad - 14) - 6, H - 12);
  });
  const line = (data, color) => {
    if (!data || !data.length) return;
    ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.beginPath();
    data.forEach((y, i) => {
      const x = pad + (i / maxSec) * (W - pad - 14);
      const yy = H - pad - (y / 100) * (H - pad * 1.6);
      i === 0 ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy);
    });
    ctx.stroke(); ctx.lineWidth = 1;
  };
  line(model && model.retention, '#ff5d8f');
  line(selected && selected.retention, '#f5b921');
  $('#retention-note').textContent = (selected && selected.retentionNote) ||
    (selected && selected.retention && selected.retention.length
      ? `A los 2 segundos queda el ${selected.retention[2]}% de la audiencia. Compáralo con el video modelo.`
      : 'Este capítulo aún no tiene curva de retención registrada.');
}

function renderPrompts() {
  $('#prompts').innerHTML = statuses.map((status) => `
    <div class="column"><h4>${status}</h4>
    ${allPrompts.filter((p) => p.status === status).map((p) => `
      <article class="prompt"><small class="muted">${p.series} · ${p.agent}</small>
      <strong>${p.title}</strong><p>${p.body || ''}</p>
      <div class="row">
        ${statuses.indexOf(status) > 0 ? `<button data-move="${p.id}|-1">← Atrás</button>` : ''}
        ${statuses.indexOf(status) < statuses.length - 1 ? `<button data-move="${p.id}|1">Avanzar →</button>` : ''}
        <button data-delete="${p.id}">Borrar</button>
      </div></article>`).join('') || '<p class="muted">Vacío</p>'}
    </div>`).join('');
  document.querySelectorAll('[data-move]').forEach((btn) => btn.addEventListener('click', async () => {
    const [id, dir] = btn.dataset.move.split('|');
    const prompt = allPrompts.find((p) => p.id === id);
    const next = statuses[statuses.indexOf(prompt.status) + Number(dir)];
    await api(`/api/prompts/${id}`, { method: 'PATCH', body: JSON.stringify({ status: next }) });
    load();
  }));
  document.querySelectorAll('[data-delete]').forEach((btn) => btn.addEventListener('click', async () => {
    await api(`/api/prompts/${btn.dataset.delete}`, { method: 'DELETE' }); load();
  }));
}

function renderPublications(pubs) {
  $('#publications').innerHTML = pubs.map((p) => `<tr><td>${p.date}</td><td>${p.video}</td><td>${p.platform}</td>
    <td>${p.status}</td><td>${p.url ? `<a href="${p.url}" target="_blank" rel="noopener">Abrir</a>` : '—'}</td></tr>`).join('');
}

async function load() {
  const [stats, videos, prompts, pubs, agents] = await Promise.all([
    api('/api/stats'), api('/api/videos'), api('/api/prompts'), api('/api/publications'), api('/api/agents/brief'),
  ]);
  allVideos = videos.videos; allPrompts = prompts.prompts; statuses = prompts.statuses;
  renderPlatforms(stats); renderVideos(); renderPrompts(); renderPublications(pubs.publications);
  const select = $('#retention-select');
  const previous = select.value;
  select.innerHTML = allVideos.filter((v) => v.retention && v.retention.length)
    .map((v) => `<option value="${v.id}">${v.series} cap. ${v.chapter} · ${v.title}</option>`).join('');
  select.value = [...select.options].some((o) => o.value === previous) ? previous : 'nyc-cap2';
  drawRetention();
  $('#brief').value = agents.brief;
  $('#agent-outputs').innerHTML = agents.outputs.map((o) =>
    `<article class="prompt"><small class="muted">${o.agent} · ${new Date(o.at).toLocaleString('es')}</small><p>${o.text.replace(/</g, '&lt;')}</p></article>`).join('');
}

$('#series-filters').addEventListener('click', (e) => {
  if (!e.target.dataset.series) return;
  currentSeries = e.target.dataset.series;
  document.querySelectorAll('#series-filters .chip').forEach((c) => c.classList.toggle('active', c === e.target));
  renderVideos();
});
$('#retention-select').addEventListener('change', drawRetention);
window.addEventListener('resize', drawRetention);
const themeBtn = $('#theme-toggle');
function paintThemeBtn() { themeBtn.textContent = document.documentElement.dataset.theme === 'light' ? '🌙' : '☀️'; }
paintThemeBtn();
themeBtn.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('fruti-theme', next);
  paintThemeBtn();
  drawRetention();
});
$('#logout').addEventListener('click', async () => { await api('/api/logout', { method: 'POST', body: '{}' }); location.href = '/login'; });
$('#copy-brief').addEventListener('click', async () => {
  await navigator.clipboard.writeText($('#brief').value);
  $('#copy-brief').textContent = 'Copiado ✓';
  setTimeout(() => { $('#copy-brief').textContent = 'Copiar encargo'; }, 2000);
});
$('#prompt-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/api/prompts', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) });
  e.target.reset(); load();
});
$('#pub-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/api/publications', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) });
  e.target.reset(); load();
});
$('#output-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/api/agents/outputs', { method: 'POST', body: JSON.stringify({ agent: 'OpenAI', text: new FormData(e.target).get('text') }) });
  e.target.reset(); load();
});

load();
setInterval(load, 60000); // refresca el panel cada minuto; la spider corre cada 10 en el servidor
