// Карта местности группы: одну картинку закрепляет ведущий, видят все участники.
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

function mapCard(profile, gid, canEdit) {
  const err = errorBox();
  const body = el('div', { class: 'stack' });
  const card = el('div', { class: 'card' }, el('div', { class: 'title' }, 'Карта местности'), body, err.node);
  let st = { url: null, path: null, is_master: false };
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
    pick.textContent = st.url ? 'Заменить карту' : 'Загрузить карту';
    const del = edit && st.url ? el('button', { class: 'btn link', type: 'button' }, 'Убрать карту') : null;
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
    body.replaceChildren(...[
      st.url ? el('button', { class: 'mapthumb', type: 'button', 'aria-label': 'Открыть карту', onclick: () => openPicture(st.url, 'Карта местности') }, el('img', { src: st.url, alt: 'Карта местности' }))
        : el('p', { class: 'muted' }, edit ? 'Карты пока нет. Загрузите картинку — её увидят все в группе.' : 'Ведущий ещё не загрузил карту. Когда загрузит, она появится здесь сама.'),
      st.url ? el('p', { class: 'muted small' }, 'Нажмите на карту, чтобы открыть на весь экран.') : null,
      edit ? input : null, edit ? pick : null, del].filter(Boolean));
  }
  const load = async () => {
    const { data, error } = await sb.rpc('group_map', { p_group: gid });
    if (error || !data) return;
    if (data.url !== st.url || data.is_master !== st.is_master) { st = data; draw(); } else st = data;
  };
  draw();
  load();
  const timer = setInterval(() => {
    if (!document.body.contains(card)) return clearInterval(timer);
    if (document.visibilityState === 'visible') load();
  }, 20000);
  return card;
}
