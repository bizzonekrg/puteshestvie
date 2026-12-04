// Поле боя: общая сетка группы. Свою фишку двигает игрок, любые — ведущий. Кубики и сам бой остаются за столом.
// Общие помощники: el, show, errorBox, busy, sb — app.js; rpcError, showGroup — groups.js; openForm, shrinkImage — sheet.js.

// Расстояние в футах: клетка 5 фт, по диагонали тоже 5 фт
function fieldFeet(a, b) { return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) * 5; }
function fieldLabel(t) {
  if (t.kind === 'npc') return (t.name || '?').slice(0, 1).toUpperCase() + (t.num || '');
  return (t.name || '?').slice(0, 2);
}

// Клетки как на шахматной доске: буква столбца (без Ё, Й, Ъ, Ы, Ь) и номер ряда сверху вниз. Те же обозначения знает ИИ-ведущий.
const FIELD_ABC = 'АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЩЭЮЯ';
function fieldCol(x) { return x < 28 ? FIELD_ABC[x] : FIELD_ABC[Math.floor(x / 28) - 1] + FIELD_ABC[x % 28]; }
function fieldCell(x, y) { return fieldCol(x) + (y + 1); }
// Сетка с буквами сверху и цифрами слева
function fieldFrame(cols, rows, grid, cellPx) {
  const top = el('div', { class: 'faxis top', 'aria-hidden': 'true' });
  top.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  for (let x = 0; x < cols; x++) top.append(el('span', {}, fieldCol(x)));
  const left = el('div', { class: 'faxis left', 'aria-hidden': 'true' });
  left.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
  for (let y = 0; y < rows; y++) left.append(el('span', {}, String(y + 1)));
  const frame = el('div', { class: 'fieldframe' }, el('span', { class: 'faxis corner' }), top, left, grid);
  frame.style.minWidth = (cols * cellPx + 20) + 'px';
  return frame;
}
// Снимок поля для чата: расстановка на момент хода ведущего, без нажатий
function fieldMini(f) {
  const walls = new Set(f.walls || []);
  const byCell = new Map((f.tokens || []).map((t) => [t.x + ',' + t.y, t]));
  const grid = el('div', { class: 'fieldgrid' });
  grid.style.gridTemplateColumns = `repeat(${f.cols}, 1fr)`;
  for (let y = 0; y < f.rows; y++) {
    for (let x = 0; x < f.cols; x++) {
      const key = x + ',' + y, tok = byCell.get(key);
      const cell = el('div', { class: 'fcell' + (walls.has(key) ? ' wall' : '') });
      if (tok) cell.append(el('span', { class: 'ftok ' + (tok.kind === 'npc' ? 'npc' : 'pc') }, fieldLabel(tok)));
      grid.append(cell);
    }
  }
  const who = (f.tokens || []).map((t) => `${t.name}${t.num ? ' ' + t.num : ''} — ${fieldCell(t.x, t.y)}`).join(' · ');
  return el('div', { class: 'stack fieldmini' },
    el('div', { class: 'fieldscroll', role: 'img', 'aria-label': 'Расстановка на поле боя: ' + who }, fieldFrame(f.cols, f.rows, grid, 22)),
    el('p', { class: 'muted small' }, who));
}

function showField(profile, gid, back) {
  const err = errorBox();
  let st = null;          // { field, is_master, active, mine }
  let sel = null;         // id выбранной фишки
  let wallMode = false, wallDraft = null;
  let alive = true, busyMove = false;
  const gridBox = el('div', { class: 'fieldscroll' });
  const info = el('p', { class: 'muted small' }, 'Загрузка…');
  const tools = el('div', { class: 'stack' });
  const legend = el('div', { class: 'fieldlegend' });
  const goBack = () => { alive = false; (back || (() => showGroup(profile, gid)))(); };

  const apply = (field) => { st.field = field; draw(); };
  const load = async (force) => {
    if (busyMove || wallMode) return;
    const { data, error } = await sb.rpc('field_get', { p_group: gid });
    if (!alive) return;
    if (error) { if (!st) info.textContent = rpcError(error); return; }
    if (!force && st && st.field && data.field && st.field.rev === data.field.rev && st.is_master === data.is_master) return;
    st = data;
    draw();
  };
  const master = async (button, action, data) => {
    err.set('');
    let ok = false;
    const run = async () => {
      const res = await sb.rpc('field_master', { p_group: gid, p_action: action, p_data: data || {} });
      if (res.error) return err.set(rpcError(res.error));
      ok = true; apply(res.data);
    };
    if (button) await busy(button, '…', run); else await run();
    return ok;
  };
  const move = async (tok, x, y) => {
    err.set('');
    if (tok.kind === 'pc') {
      const feet = fieldFeet(tok, { x, y }), speed = tok.speed || 30;
      if (feet > speed && !window.confirm(`Это ${feet} фт, а скорость ${speed} фт. Всё равно перейти?`)) return;
    }
    busyMove = true;
    const old = { x: tok.x, y: tok.y };
    tok.x = x; tok.y = y; sel = null; draw(); // сразу показываем ход, сервер подтвердит
    const res = await sb.rpc('field_move', { p_group: gid, p_id: tok.id, p_x: x, p_y: y });
    busyMove = false;
    if (!alive) return;
    if (res.error) { tok.x = old.x; tok.y = old.y; err.set(rpcError(res.error)); draw(); load(true); return; }
    apply(res.data);
  };

  function draw() {
    const f = st && st.field;
    if (!f) return;
    const canAll = st.is_master, mine = st.mine;
    const walls = new Set(wallMode ? wallDraft : (f.walls || []));
    const byCell = new Map((f.tokens || []).map((t) => [t.x + ',' + t.y, t]));
    const picked = (f.tokens || []).find((t) => t.id === sel) || null;
    if (sel && !picked) sel = null;
    const grid = el('div', { class: 'fieldgrid' + (f.bg ? ' hasbg' : '') });
    grid.style.gridTemplateColumns = `repeat(${f.cols}, 1fr)`;
    if (f.bg && f.bg.url) grid.style.backgroundImage = `url("${f.bg.url}")`;
    for (let y = 0; y < f.rows; y++) {
      for (let x = 0; x < f.cols; x++) {
        const key = x + ',' + y, tok = byCell.get(key), wall = walls.has(key);
        const reach = picked && picked.kind === 'pc' && !tok && fieldFeet(picked, { x, y }) <= (picked.speed || 30);
        const cell = el('button', { class: 'fcell' + (wall ? ' wall' : '') + (reach ? ' reach' : ''), type: 'button',
          'aria-label': tok ? tok.name + (tok.num ? ' ' + tok.num : '') + ', ' + fieldCell(x, y) : wall ? 'Стена ' + fieldCell(x, y) : 'Клетка ' + fieldCell(x, y) });
        if (tok && !wallMode) {
          const own = tok.id === mine;
          cell.append(el('span', { class: 'ftok ' + (tok.kind === 'npc' ? 'npc' : own ? 'own' : 'pc') + (tok.id === sel ? ' sel' : '') }, fieldLabel(tok)));
        }
        cell.addEventListener('click', () => {
          err.set('');
          if (wallMode) { if (tok) return; if (walls.has(key)) wallDraft.delete(key); else wallDraft.add(key); return draw(); }
          if (!st.active) return;
          if (tok) {
            if (!(canAll || tok.id === mine)) { info.textContent = `${tok.name}${tok.num ? ' ' + tok.num : ''}. Двигать можно только свою фишку.`; return; }
            sel = sel === tok.id ? null : tok.id;
            return draw();
          }
          if (picked) move(picked, x, y);
        });
        grid.append(cell);
      }
    }
    const keepLeft = gridBox.scrollLeft, keepTop = gridBox.scrollTop;
    gridBox.replaceChildren(fieldFrame(f.cols, f.rows, grid, 28)); // до 8 клеток помещается в экран телефона без прокрутки
    gridBox.scrollLeft = keepLeft; gridBox.scrollTop = keepTop;

    info.textContent = !st.active ? 'Игра завершена — поле только для просмотра.'
      : wallMode ? 'Нажимайте клетки: стена ставится и снимается. Потом «Готово».'
        : picked ? (picked.kind === 'pc' ? `Выбрано: ${picked.name}. Зелёные клетки — куда хватает скорости (${picked.speed || 30} фт). Нажмите клетку, чтобы перейти.` : `Выбрано: ${picked.name} ${picked.num || ''}. Нажмите клетку, чтобы передвинуть.`)
          : canAll ? 'Нажмите на любую фишку, потом на клетку. 1 клетка = 5 фт.'
            : mine ? 'Нажмите на свою фишку (золотая), потом на клетку. 1 клетка = 5 фт. Ведущему можно назвать клетку словами: «иду на Д4».' : '1 клетка = 5 фт.';

    const names = (f.tokens || []).map((t) => el('span', { class: 'fname' }, el('span', { class: 'ftok mini ' + (t.kind === 'npc' ? 'npc' : t.id === mine ? 'own' : 'pc') }, fieldLabel(t)), t.name + (t.num ? ' ' + t.num : '') + ' · ' + fieldCell(t.x, t.y)));
    legend.replaceChildren(...names);

    if (!canAll) { tools.replaceChildren(); return; }
    if (wallMode) {
      const done = el('button', { class: 'btn', type: 'button' }, 'Готово');
      done.addEventListener('click', async () => { const cells = [...wallDraft]; if (await master(done, 'walls', { cells })) { wallMode = false; wallDraft = null; draw(); } });
      tools.replaceChildren(done, el('button', { class: 'btn link', type: 'button', onclick: () => { wallMode = false; wallDraft = null; draw(); } }, 'Отмена'));
      return;
    }
    const b = (text, fn, cls) => { const x = el('button', { class: cls || 'btn outline small', type: 'button' }, text); x.addEventListener('click', () => fn(x)); return x; };
    const bgInput = el('input', { id: 'fieldbg', type: 'file', accept: 'image/*', class: 'filehide' });
    const bgLabel = el('label', { class: 'btn outline small', for: 'fieldbg' }, f.bg ? 'Сменить подложку' : 'Подложка');
    bgInput.addEventListener('change', async () => {
      err.set('');
      const file = bgInput.files && bgInput.files[0];
      bgInput.value = '';
      if (!file) return;
      bgLabel.textContent = 'Загружаем…';
      try {
        const blob = await shrinkImage(file, 1600);
        if (blob.size > 1000000) throw new Error('big');
        const path = `${profile.id}/field-${gid}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.jpg`;
        const up = await sb.storage.from('art').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
        if (up.error) throw up.error;
        const old = f.bg && f.bg.path;
        const url = sb.storage.from('art').getPublicUrl(path).data.publicUrl;
        if (await master(null, 'bg', { url, path }) && old) sb.storage.from('art').remove([old]).then(() => {}, () => {});
      } catch (e) {
        err.set(e && e.message === 'image' ? 'Не получилось открыть картинку. Попробуйте другую.' : e && e.message === 'big' ? 'Картинка слишком большая даже после сжатия.' : 'Не удалось загрузить подложку. Проверьте интернет.');
        draw();
      }
    });
    tools.replaceChildren(...[
      picked && picked.kind === 'npc' ? b(`Убрать фишку: ${picked.name} ${picked.num || ''}`, (x) => master(x, 'remove', { id: picked.id }), 'btn outline danger') : null,
      el('div', { class: 'grid2' },
        b('+ Враг', () => openForm({
          title: 'Добавить врагов',
          fields: [{ key: 'name', label: 'Кто', value: '', hint: 'Например: Упырь. Фишки будут У1, У2…' }, { key: 'count', label: 'Сколько', numeric: true, value: 1, fallback: 1 }],
          saveText: 'Поставить на поле',
          onSave: (v) => { if (!v.name) return err.set('Впишите, кого ставим.'); master(null, 'enemy', { name: v.name, count: v.count }); },
        })),
        b('Стены', () => { wallMode = true; wallDraft = new Set(f.walls || []); sel = null; draw(); }),
        el('span', { class: 'cellwrap' }, bgInput, bgLabel),
        b('Размер поля', () => openForm({
          title: 'Размер поля',
          fields: [{ key: 'cols', label: 'Клеток в ширину (3–40)', numeric: true, value: f.cols, fallback: f.cols }, { key: 'rows', label: 'Клеток в высоту (3–40)', numeric: true, value: f.rows, fallback: f.rows }],
          onSave: (v) => master(null, 'size', { cols: v.cols, rows: v.rows }),
        }))),
      f.bg ? b('Убрать подложку', (x) => { const old = f.bg.path; master(x, 'bg', { url: null, path: null }).then((ok) => { if (ok && old) sb.storage.from('art').remove([old]).then(() => {}, () => {}); }); }, 'btn link') : null,
      b('Очистить поле', (x) => { if (window.confirm('Убрать всех врагов, стены и подложку? Фишки героев останутся.')) { const old = f.bg && f.bg.path; master(x, 'clear').then((ok) => { if (ok && old) sb.storage.from('art').remove([old]).then(() => {}, () => {}); }); } }, 'btn link')].filter(Boolean));
  }

  show(false,
    el('div', { class: 'head' }, el('h1', { class: 'small' }, 'Поле боя'), el('p', { class: 'muted' }, 'Общее для группы. Обновляется само раз в несколько секунд.')),
    el('div', { class: 'card' }, gridBox, info, err.node, tools),
    el('div', { class: 'card tight' }, el('div', { class: 'label' }, 'Кто на поле'), legend),
    el('button', { class: 'btn outline', type: 'button', onclick: goBack }, 'Назад'));
  load(true);
  const timer = setInterval(() => {
    if (!alive || !document.body.contains(gridBox)) { alive = false; return clearInterval(timer); }
    if (document.visibilityState === 'visible') load(false);
  }, 3000);
}
