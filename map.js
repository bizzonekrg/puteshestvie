// Карта местности группы: одну картинку загружает любой участник или ведущий, видят все.
// Общие помощники: el, errorBox, busy, sb — app.js; rpcError — groups.js; shrinkImage — sheet.js. Картинки лежат в хранилище «art».

// Картинка на весь экран (общий просмотр для карты)
function openPicture(url, title) {
  const back = el('div', { class: 'modal-back artview' });
  const close = () => back.remove();
  back.append(el('div', { class: 'modal stack full' },
    title ? el('div', { class: 'title' }, title) : null,
    el('div', { class: 'picscroll' }, el('img', { class: 'picfull', src: url, alt: title || 'Картинка' })),
    el('p', { class: 'muted small' }, 'Картинку можно двигать пальцем. Чтобы увеличить двумя пальцами, откройте её отдельно.'),
    el('a', { class: 'btn outline', href: url, target: '_blank', rel: 'noopener' }, 'Открыть отдельно'),
    el('button', { class: 'btn', type: 'button', onclick: close }, 'Закрыть')));
  document.body.append(back);
}

// ---------- карта от ИИ-ведущего: сайт сам чертит схему по списку мест, дорог и рек ----------
// Координаты ИИ: 0–100, x с запада на восток, y с севера на юг. Текст вставляется только через mapEsc.
function mapEsc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function mapSvg(m) {
  const S = (v) => Math.round((16 + Math.max(0, Math.min(100, Number(v) || 0)) * 3.08) * 10) / 10;
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const out = [];
  const boxes = []; // занятые подписями прямоугольники
  const hit = (b) => b.x < 2 || b.y < 2 || b.x + b.w > 338 || b.y + b.h > 338 || boxes.some((o) => b.x < o.x + o.w && o.x < b.x + b.w && b.y < o.y + o.h && o.y < b.y + b.h);
  // подпись рядом с точкой: справа, слева, снизу, сверху — первая свободная
  const label = (x, y, text, gap, size, attrs) => {
    const w = String(text).length * size * 0.6 + 4, h = size + 3;
    const tries = [
      { x: x + gap, y: y - h / 2, a: 'start', tx: x + gap }, { x: x - gap - w, y: y - h / 2, a: 'end', tx: x - gap },
      { x: x - w / 2, y: y + gap - 2, a: 'middle', tx: x }, { x: x - w / 2, y: y - gap - h + 2, a: 'middle', tx: x },
      { x: x + gap, y: y + 4, a: 'start', tx: x + gap }, { x: x - gap - w, y: y - h - 4, a: 'end', tx: x - gap }];
    const t = tries.find((c) => !hit({ x: c.x, y: c.y, w, h })) || tries[0];
    boxes.push({ x: t.x, y: t.y, w, h });
    return `<text x="${Math.round(t.tx)}" y="${Math.round(t.y + h - 4)}" text-anchor="${t.a}" font-size="${size}" ${attrs} stroke="#1B1E26" stroke-width="3" paint-order="stroke" stroke-linejoin="round">${mapEsc(text)}</text>`;
  };
  const areas = Array.isArray(m.areas) ? m.areas : [], lines = Array.isArray(m.lines) ? m.lines : [], places = Array.isArray(m.places) ? m.places : [];
  places.forEach((p) => boxes.push({ x: S(p.x) - 7, y: S(p.y) - 7, w: 14, h: 14 }));
  const late = []; // подписи областей и рек — после мест, чтобы уступали им
  areas.forEach((a) => {
    const cx = S(a.x), cy = S(a.y), rx = Math.max(4, Math.min(40, num(a.r, 12))) * 3.08, ry = rx * 0.78;
    const inside = (n, draw) => { for (let i = 0; i < n; i++) { const an = rnd() * 6.283, d = Math.sqrt(rnd()) * 0.82; draw(Math.round(cx + Math.cos(an) * rx * d), Math.round(cy + Math.sin(an) * ry * d)); } };
    const n = Math.max(3, Math.round(rx * ry / 260));
    let col = '#A9ADB8';
    if (a.kind === 'forest') { col = '#7FBF8E'; out.push(`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#22382A"/>`); inside(n + 2, (x, y) => out.push(`<path d="M${x} ${y - 6} L${x + 5} ${y + 4} L${x - 5} ${y + 4} Z" fill="#3F7D4E"/>`)); }
    else if (a.kind === 'lake') { col = '#7FB7E3'; out.push(`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#2C5A7D" stroke="#4F8FC0" stroke-width="2"/>`); }
    else if (a.kind === 'swamp') { col = '#7FB3A6'; out.push(`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#22302D"/>`); inside(n + 2, (x, y) => out.push(`<path d="M${x - 5} ${y} H${x + 5} M${x - 2} ${y - 3} V${y} M${x + 2} ${y - 4} V${y}" stroke="#5E9486" stroke-width="1.4" fill="none"/>`)); }
    else if (a.kind === 'mountains') inside(Math.max(3, Math.round(n * 0.7)), (x, y) => out.push(`<path d="M${x - 10} ${y + 7} L${x} ${y - 9} L${x + 10} ${y + 7} Z" fill="#1B1E26" stroke="#A9ADB8" stroke-width="1.6" stroke-linejoin="round"/>`));
    else inside(Math.max(3, Math.round(n * 0.8)), (x, y) => out.push(`<path d="M${x - 8} ${y + 3} Q${x} ${y - 7} ${x + 8} ${y + 3}" fill="none" stroke="#8C8F99" stroke-width="1.5" stroke-linecap="round"/>`));
    if (a.name) late.push(() => label(cx, cy + ry * 0.55, a.name, 8, 10, `font-style="italic" fill="${col}"`));
  });
  const curve = (pts) => {
    const q = pts.map((p) => [S(p.x), S(p.y)]);
    let d = `M${q[0][0]} ${q[0][1]}`;
    for (let i = 1; i < q.length - 1; i++) d += ` Q${q[i][0]} ${q[i][1]} ${(q[i][0] + q[i + 1][0]) / 2} ${(q[i][1] + q[i + 1][1]) / 2}`;
    return d + ` L${q[q.length - 1][0]} ${q[q.length - 1][1]}`;
  };
  ['river', 'road', 'path'].forEach((kind) => lines.filter((l) => l.kind === kind && Array.isArray(l.points) && l.points.length >= 2).forEach((l) => {
    const style = kind === 'river' ? 'stroke="#4F8FC0" stroke-width="6"' : kind === 'road' ? 'stroke="#C9A36A" stroke-width="2.5" stroke-dasharray="7 5"' : 'stroke="#C9A36A" stroke-width="1.8" stroke-dasharray="2 5"';
    out.push(`<path d="${curve(l.points)}" fill="none" ${style} stroke-linecap="round" stroke-linejoin="round"/>`);
    const mid = l.points[Math.floor((l.points.length - 1) / 2)], nx = l.points[Math.floor((l.points.length - 1) / 2) + 1] || mid;
    if (l.name) late.push(() => label((S(mid.x) + S(nx.x)) / 2, (S(mid.y) + S(nx.y)) / 2, l.name, 8, 10, `font-style="italic" fill="${kind === 'river' ? '#7FB7E3' : '#C9A36A'}"`));
  }));
  const p0 = m.party && Number.isFinite(Number(m.party.x)) && Number.isFinite(Number(m.party.y)) ? { x: S(m.party.x), y: S(m.party.y) } : null;
  if (p0) boxes.push({ x: p0.x - 12, y: p0.y - 12, w: 24, h: 24 });
  places.forEach((p) => {
    const x = S(p.x), y = S(p.y), W = 'fill="#F2F3F5"', O = 'fill="#1B1E26" stroke="#F2F3F5" stroke-width="1.8" stroke-linejoin="round"';
    out.push(p.kind === 'city' ? `<rect x="${x - 6}" y="${y - 6}" width="12" height="12" rx="2" ${W}/>`
      : p.kind === 'village' ? `<circle cx="${x}" cy="${y}" r="4.5" ${W}/>`
        : p.kind === 'ruin' ? `<path d="M${x - 5} ${y + 5} V${y - 4} H${x - 2} V${y} H${x + 2} V${y - 5} H${x + 5} V${y + 5} Z" ${O}/>`
          : p.kind === 'cave' ? `<path d="M${x - 6} ${y + 4} A6 7 0 0 1 ${x + 6} ${y + 4} Z" ${O}/>`
            : p.kind === 'tower' ? `<rect x="${x - 3}" y="${y - 7}" width="6" height="13" ${O}/>`
              : p.kind === 'camp' ? `<path d="M${x - 6} ${y + 5} L${x} ${y - 6} L${x + 6} ${y + 5} Z" ${O}/>`
                : `<path d="M${x} ${y - 5} L${x + 5} ${y} L${x} ${y + 5} L${x - 5} ${y} Z" ${W}/>`);
  });
  places.forEach((p) => out.push(label(S(p.x), S(p.y), p.name, p0 && Math.abs(S(p.x) - p0.x) < 12 && Math.abs(S(p.y) - p0.y) < 12 ? 16 : 10, 11, 'font-weight="600" fill="#F2F3F5"')));
  if (p0) {
    out.push(`<circle cx="${p0.x}" cy="${p0.y}" r="11" fill="none" stroke="#E3B04B" stroke-width="2.5"/>`);
    out.push(label(p0.x, p0.y, 'вы здесь', 14, 10, 'font-weight="700" fill="#E3B04B"'));
  }
  late.forEach((f) => out.push(f()));
  out.push('<g transform="translate(322 316)"><path d="M0 -14 L5 0 L0 -4 L-5 0 Z" fill="#F2F3F5"/><text x="0" y="12" text-anchor="middle" font-size="10" font-weight="700" fill="#F2F3F5">С</text></g>');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 340" width="1020" height="1020" font-family="-apple-system, 'Segoe UI', Roboto, Arial, sans-serif"><rect width="340" height="340" fill="#1B1E26"/>${out.join('')}</svg>`;
}
// Адрес картинки для карты от ИИ: одна на версию карты
const mapAiUrls = new Map();
function mapAiUrl(ai) {
  if (!ai) return null;
  const key = String(ai.rev || JSON.stringify(ai).length);
  if (!mapAiUrls.has(key)) mapAiUrls.set(key, URL.createObjectURL(new Blob([mapSvg(ai)], { type: 'image/svg+xml' })));
  return mapAiUrls.get(key);
}
// Открыть текущую карту группы (кнопка в чате)
async function openGroupMap(gid) {
  const { data, error } = await sb.rpc('group_map', { p_group: gid });
  if (error || !data) return false;
  const url = data.url || mapAiUrl(data.ai);
  if (!url) return false;
  openPicture(url, (data.ai && data.ai.title) || 'Карта местности');
  return true;
}

function mapCard(profile, gid, canEdit) {
  const err = errorBox();
  const body = el('div', { class: 'stack' });
  const badge = el('span', { class: 'small warn nowrap', hidden: true }, 'нарисовал ИИ');
  const card = el('div', { class: 'card' }, el('div', { class: 'cardhead' }, el('div', { class: 'title' }, 'Карта местности'), badge), body, err.node);
  let st = { url: null, path: null, ai: null, is_master: false };
  const input = el('input', { id: 'mapfile', type: 'file', accept: 'image/*', class: 'filehide' });
  const pick = el('label', { class: 'btn outline', for: 'mapfile' }, '');
  input.addEventListener('change', async () => {
    err.set('');
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    const label = pick.textContent;
    pick.textContent = 'Загружаем…';
    try {
      const blob = await shrinkImage(file, 2000);
      if (blob.size > 1000000) throw new Error('big');
      const path = `${profile.id}/map-${gid}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.jpg`;
      const up = await sb.storage.from('art').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
      if (up.error) throw up.error;
      const url = sb.storage.from('art').getPublicUrl(path).data.publicUrl;
      const old = st.path;
      const { data, error } = await sb.rpc('group_map_set', { p_group: gid, p_url: url, p_path: path });
      if (error) { err.set(rpcError(error)); pick.textContent = label; return; }
      if (old) sb.storage.from('art').remove([old]).then(() => {}, () => {});
      st = data; draw();
    } catch (e) {
      pick.textContent = label;
      err.set(e && e.message === 'image' ? 'Не получилось открыть картинку. Попробуйте другую или сделайте её снимок экрана.'
        : e && e.message === 'big' ? 'Картинка слишком большая даже после сжатия. Попробуйте другую.'
          : 'Не удалось загрузить карту. Проверьте интернет и попробуйте ещё раз.');
    }
  });
  function draw() {
    const edit = canEdit && st.is_master;
    const ai = !st.url && st.ai ? st.ai : null;
    const shown = st.url || mapAiUrl(ai);
    const name = (ai && ai.title) || 'Карта местности';
    badge.hidden = !ai;
    pick.textContent = ai ? 'Заменить своей картинкой' : st.url ? 'Заменить карту' : 'Загрузить карту';
    const del = edit && shown ? el('button', { class: 'btn link', type: 'button' }, 'Убрать карту') : null;
    if (del) del.addEventListener('click', async () => {
      if (!window.confirm('Убрать карту у всех?')) return;
      await busy(del, '…', async () => {
        const old = st.path;
        const { data, error } = await sb.rpc('group_map_set', { p_group: gid, p_url: null, p_path: null });
        if (error) return err.set(rpcError(error));
        if (old) sb.storage.from('art').remove([old]).then(() => {}, () => {});
        st = data; draw();
      });
    });
    const sign = (mark, color, text) => el('span', {}, el('span', { style: 'color: ' + color }, mark), ' ' + text);
    body.replaceChildren(...[
      ai && ai.title ? el('p', { class: 'muted' }, ai.title) : null,
      shown ? el('button', { class: ai ? 'mapthumb full' : 'mapthumb', type: 'button', 'aria-label': 'Открыть карту', onclick: () => openPicture(shown, name) }, el('img', { src: shown, alt: name }))
        : el('p', { class: 'muted' }, edit ? 'Карты пока нет. Загрузить может любой участник — её увидят все в группе.' : 'Карты нет.'),
      ai ? el('div', { class: 'maplegend' }, sign('▲', '#3F7D4E', 'лес'), sign('━', '#4F8FC0', 'река'), sign('┅', '#C9A36A', 'дорога'), sign('●', '#F2F3F5', 'место'), sign('◯', '#E3B04B', 'отряд')) : null,
      shown ? el('p', { class: 'muted small' }, 'Нажмите на карту, чтобы открыть на весь экран.') : null,
      edit ? input : null, edit ? pick : null, del].filter(Boolean));
  }
  const load = async () => {
    const { data, error } = await sb.rpc('group_map', { p_group: gid });
    if (error || !data) return;
    const rev = (x) => (x && x.ai ? x.ai.rev : 0);
    if (data.url !== st.url || data.is_master !== st.is_master || rev(data) !== rev(st)) { st = data; draw(); } else st = data;
  };
  draw();
  load();
  const timer = setInterval(() => {
    if (!document.body.contains(card)) return clearInterval(timer);
    if (document.visibilityState === 'visible') load();
  }, 20000);
  return card;
}
