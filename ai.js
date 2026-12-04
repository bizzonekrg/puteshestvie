// ИИ-ведущий: ведёт игру в чате группы по кнопке «Ход ведущего». Ключ и лимит задаёт админ сайта.
// Общие помощники: el, errorBox, busy, sb — app.js; rpcError, showGroup — groups.js; chatButton — chat.js; showFinish — finish.js.

const usd = (n) => String(Number(n || 0).toFixed(2)).replace('.', ',') + ' $';

// Карточка на странице группы (d — ответ group_detail)
function aiCard(profile, gid, d) {
  const err = errorBox();
  const body = el('div', { class: 'stack' });
  const card = el('div', { class: 'card', hidden: true }, body, err.node);
  const draw = (st) => {
    card.hidden = !(st.on || (st.is_leader && !st.has_master));
    if (card.hidden) return;
    const toggle = (button, on) => busy(button, '…', async () => {
      err.set('');
      const { error } = await sb.rpc('ai_set', { p_group: gid, p_on: on });
      if (error) return err.set(rpcError(error));
      showGroup(profile, gid);
    });
    if (!st.on) {
      const call = el('button', { class: 'btn', type: 'button', disabled: !st.ready }, 'Позвать ИИ-ведущего');
      call.addEventListener('click', () => toggle(call, true));
      body.replaceChildren(
        el('div', { class: 'title' }, 'ИИ-ведущий'),
        el('p', { class: 'muted' }, st.ready ? 'Живого ведущего нет? Игру может вести ИИ: в чате группы, сюжет придумывает сам.'
          : 'ИИ-ведущий ещё не настроен: админ сайта должен вписать ключ на экране заявок.'),
        call);
      return;
    }
    const left = Math.max(0, st.limit - st.spent);
    const stop = st.is_leader ? el('button', { class: 'btn link', type: 'button' }, 'Отпустить ИИ-ведущего') : null;
    if (stop) stop.addEventListener('click', () => { if (window.confirm('Отпустить ИИ-ведущего? Игра не завершится, позвать его снова можно в любой момент.')) toggle(stop, false); });
    // Завершение: ИИ делает последний ход — эпилог и награды, после чего группа распускается
    const end = st.is_leader && left > 0 ? el('button', { class: 'btn outline', type: 'button' }, 'Завершить игру') : null;
    if (end) end.addEventListener('click', () => {
      if (!window.confirm('Завершить игру? ИИ напишет эпилог и сам выдаст героям награды. После этого группа распустится.')) return;
      busy(end, 'Ведущий подводит итоги…', async () => {
        err.set('');
        const { error } = await sb.rpc('ai_final', { p_group: gid, p_on: true });
        if (error) return err.set(rpcError(error));
        let text = '', done = false;
        try {
          const { data, error: e2 } = await sb.functions.invoke('ai-master', { body: { group: gid } });
          if (e2) text = 'ИИ не ответил. Проверьте интернет и попробуйте ещё раз.';
          else if (data && data.error) text = data.error;
          else done = !!(data && data.ok);
        } catch (_) { text = 'ИИ не ответил. Проверьте интернет и попробуйте ещё раз.'; }
        if (done) return route();
        // не вышло — снимаем отметку, чтобы обычный ход не стал последним
        await sb.rpc('ai_final', { p_group: gid, p_on: false });
        err.set(text || 'ИИ не смог завершить игру. Попробуйте ещё раз или выдайте награды вручную.');
      });
    });
    const manual = st.is_leader ? el('button', { class: end ? 'btn link' : 'btn outline', type: 'button', onclick: () => showFinish(profile, gid, d, true) },
      end ? 'Завершить и выдать награды вручную' : 'Завершить игру и выдать награды') : null;
    body.replaceChildren(...[
      el('div', { class: 'cardhead' }, el('div', { class: 'title' }, 'Ведущий: ИИ'), el('span', { class: 'small warn nowrap' }, 'ведёт игру')),
      el('div', { class: 'kv' }, el('span', { class: 'muted' }, 'Потрачено за эту игру'), el('strong', {}, `${usd(st.spent)} из ${usd(st.limit)}`)),
      el('p', { class: 'muted small' }, left > 0 ? 'В чате: напишите, что делают герои, бросьте кости кнопкой «Кости» и нажмите «Ход ведущего».'
        : 'Лимит на эту игру исчерпан — ИИ больше не отвечает. Игру можно завершить.'),
      chatButton(profile, gid),
      end, manual, stop].filter(Boolean));
  };
  sb.rpc('ai_state', { p_group: gid }).then(({ data, error }) => { if (!error && data) draw(data); });
  return card;
}

// Кнопка «Ход ведущего» для чата. Возвращает null-карточку, пока ИИ не ведёт игру.
function aiTurnBar(gid, refresh) {
  const err = errorBox();
  const btn = el('button', { class: 'btn small', type: 'button' }, 'Ход ведущего');
  const note = el('p', { class: 'muted small center' }, '');
  const bar = el('div', { class: 'aiturn', hidden: true }, err.node, btn, note);
  let st = null, thinking = false;
  const draw = () => {
    bar.hidden = !(st && st.on);
    if (bar.hidden) return;
    const over = st.spent >= st.limit;
    btn.disabled = thinking || over || st.busy;
    btn.textContent = thinking || st.busy ? 'Ведущий думает…' : 'Ход ведущего';
    note.textContent = over ? `Лимит ${usd(st.limit)} на эту игру исчерпан — ИИ больше не отвечает.`
      : `Потрачено ${usd(st.spent)} из ${usd(st.limit)}`;
  };
  const load = async () => {
    const { data, error } = await sb.rpc('ai_state', { p_group: gid });
    if (!error && data) { st = data; draw(); }
  };
  btn.addEventListener('click', async () => {
    if (thinking) return;
    err.set(''); thinking = true; draw();
    let text = '';
    try {
      const { data, error } = await sb.functions.invoke('ai-master', { body: { group: gid } });
      if (error) text = 'ИИ не ответил. Проверьте интернет и попробуйте ещё раз.';
      else if (data && data.error) text = data.error;
    } catch (_) { text = 'ИИ не ответил. Проверьте интернет и попробуйте ещё раз.'; }
    thinking = false;
    if (text) err.set(text);
    await load();
    if (refresh) await refresh(true);
  });
  load();
  const timer = setInterval(() => {
    if (!document.body.contains(bar)) return clearInterval(timer);
    if (document.visibilityState === 'visible' && !thinking) load();
  }, 15000);
  return bar;
}

// Карточка админа: ключ, лимит, расход
async function aiAdminCard() {
  const { data, error } = await sb.rpc('ai_admin_get');
  if (error || !data) return null;
  const err = errorBox();
  const key = el('input', { id: 'aikey', type: 'password', autocomplete: 'off', placeholder: data.has_key ? `Ключ сохранён (…${data.key_tail || ''}). Впишите новый, чтобы заменить` : 'sk-ant-…' });
  const limit = el('input', { id: 'ailimit', type: 'text', inputmode: 'decimal', autocomplete: 'off' });
  limit.value = String(data.limit).replace('.', ',');
  const state = el('p', { class: data.has_key ? 'muted' : 'warn' }, data.has_key ? 'Ключ сохранён. ИИ-ведущего можно звать в группах.' : 'Ключ не вписан — ИИ-ведущий выключен.');
  const spent = el('p', { class: 'muted small' }, `Расход: за 7 дней ${usd(data.week)}, всего ${usd(data.total)}, ходов ${data.turns}. Считает сайт; точная сумма — в кабинете platform.claude.com.`);
  const save = el('button', { class: 'btn', type: 'button' }, 'Сохранить');
  save.addEventListener('click', async () => {
    err.set('');
    const lim = parseFloat(limit.value.replace(',', '.'));
    if (!Number.isFinite(lim)) return err.set('Впишите лимит числом, например 10.');
    await busy(save, 'Сохраняем…', async () => {
      const res = await sb.rpc('ai_admin_set', { p_key: key.value.trim(), p_limit: lim });
      if (res.error) return err.set(rpcError(res.error));
      key.value = '';
      key.setAttribute('placeholder', res.data.has_key ? `Ключ сохранён (…${res.data.key_tail || ''}). Впишите новый, чтобы заменить` : 'sk-ant-…');
      state.className = res.data.has_key ? 'muted' : 'warn';
      state.textContent = res.data.has_key ? 'Сохранено. ИИ-ведущего можно звать в группах.' : 'Ключ не вписан — ИИ-ведущий выключен.';
    });
  });
  return el('div', { class: 'card' },
    el('div', { class: 'title' }, 'ИИ-ведущий'),
    state,
    el('div', { class: 'field' }, el('label', { for: 'aikey' }, 'Ключ с platform.claude.com'), key),
    el('p', { class: 'muted small' }, 'Ключ хранится в закрытой части базы. После сохранения его не видит никто, даже вы — только заменить.'),
    el('div', { class: 'field' }, el('label', { for: 'ailimit' }, 'Лимит на одну игру, $'), limit),
    err.node, save, spent);
}
