// Лавка: цены из правил 2024, покупка и продажа за полцены. В группе лавку открывает ведущий.
// Общие помощники: el, errorBox, busy, sb — app.js; rpcError, loadMyGroups — groups.js; toInt, coinGet, coinSet, COINS, applyGift, changed, renderChar, CH — sheet.js; CATALOG — catalog.js.

const COIN_CP = { pp: 1000, gp: 100, ep: 50, sp: 10, cp: 1 };

// 250 → «2 зм 5 см»
function priceText(cp) {
  cp = Math.max(0, Math.floor(cp));
  if (!cp) return '0 мм';
  const out = [];
  const gp = Math.floor(cp / 100); if (gp) out.push(gp + ' зм');
  const sp = Math.floor((cp % 100) / 10); if (sp) out.push(sp + ' см');
  if (cp % 10) out.push((cp % 10) + ' мм');
  return out.join(' ');
}
function walletCp(s) { return COINS.reduce((sum, [k]) => sum + coinGet(s, k) * COIN_CP[k], 0); }

// Заплатить: сначала уходит мелочь, крупные монеты размениваются, сдача возвращается золотом, серебром и медью.
// Возвращает false, если денег не хватает (кошелёк тогда не меняется).
function walletPay(s, cost) {
  cost = Math.max(0, Math.floor(cost));
  if (walletCp(s) < cost) return false;
  let rest = cost;
  for (const k of ['cp', 'sp', 'ep', 'gp', 'pp']) {
    if (rest <= 0) break;
    const take = Math.min(coinGet(s, k), Math.ceil(rest / COIN_CP[k]));
    coinSet(s, k, coinGet(s, k) - take);
    rest -= take * COIN_CP[k];
  }
  if (rest < 0) walletAdd(s, -rest);
  return true;
}
function walletAdd(s, cp) {
  cp = Math.max(0, Math.floor(cp));
  coinSet(s, 'gp', coinGet(s, 'gp') + Math.floor(cp / 100));
  coinSet(s, 'sp', coinGet(s, 'sp') + Math.floor((cp % 100) / 10));
  coinSet(s, 'cp', coinGet(s, 'cp') + (cp % 10));
}

function shopFind(name) {
  const n = String(name || '').trim().toLowerCase();
  return CATALOG.find((it) => it.price && it.name.toLowerCase() === n) || null;
}
// За сколько лавка возьмёт n штук: полцены, округление вниз до медяка
function sellValue(it, n) { return Math.floor(it.price * n / (it.pack || 1) / 2); }

// Что из вещей персонажа можно продать: [{ it, name, qty }]
function shopSellList(s) {
  const out = [];
  for (const x of s.items || []) {
    const it = shopFind(x.name);
    if (it) out.push({ it, name: x.name, qty: Math.max(1, toInt(x.qty, 1)) });
  }
  for (const w of s.weapons || []) {
    const it = shopFind(w.name);
    if (!it || out.some((o) => o.it === it)) continue;
    out.push({ it, name: w.name, qty: s.weapons.filter((y) => shopFind(y.name) === it).length });
  }
  return out;
}

function shopBuy(s, it, n) {
  if (!walletPay(s, it.price * n)) return null;
  return applyGift(s, { kind: it.kind, name: it.name, dmg: it.dmg, props: it.props, descr: it.descr, ability: it.ability || 'best', qty: n * (it.pack || 1) });
}
// Продать n штук. Возвращает вырученные медяки или 0, если столько нет.
function shopSell(s, it, n) {
  const row = shopSellList(s).find((o) => o.it === it);
  if (!row || n < 1 || n > row.qty) return 0;
  const item = (s.items || []).find((x) => shopFind(x.name) === it);
  let left = 0;
  if (item) {
    left = Math.max(1, toInt(item.qty, 1)) - n;
    if (left > 0) item.qty = left; else s.items.splice(s.items.indexOf(item), 1);
  }
  // оружие: в «Оружии» оставляем не больше строк, чем осталось штук
  let drop = item ? Math.max(0, (s.weapons || []).filter((w) => shopFind(w.name) === it).length - left) : n;
  for (let i = (s.weapons || []).length - 1; i >= 0 && drop > 0; i--) {
    if (shopFind(s.weapons[i].name) === it) { s.weapons.splice(i, 1); drop--; }
  }
  const got = sellValue(it, n);
  walletAdd(s, got);
  return got;
}

// Пометка «Владеете» / «Нет владения…» под названием вещи
function fitTag(s, it) {
  const f = itemFit(s, it);
  return f ? el('div', { class: 'fit ' + (f.ok ? 'ok' : 'no') }, f.text) : null;
}

const SHOP_CATS = [
  ['all', 'Всё', () => true],
  ['weapon', 'Оружие', (it) => it.kind === 'weapon'],
  ['armor', 'Доспехи', (it) => it.group === 'Доспехи'],
  ['gear', 'Снаряжение', (it) => it.kind !== 'weapon' && it.group !== 'Доспехи' && it.group !== 'Еда и питьё' && !it.name.startsWith('Рационы')],
  ['food', 'Еда', (it) => it.group === 'Еда и питьё' || it.name.startsWith('Рационы')],
];

// Окно лавки. c — открытый лист (CH).
function openShop(c) {
  const s = c.sheet;
  const back = el('div', { class: 'modal-back' });
  const close = () => { back.remove(); if (CH === c) renderChar(); };
  let cat = 'all', mode = 'buy', group = null, open = null; // open: null — узнаём, true/false

  const wallet = el('strong', {}, '');
  const status = el('p', { class: 'muted small' }, 'Узнаём, открыта ли лавка…');
  const err = errorBox();
  const search = el('input', { id: 'shopq', type: 'text', placeholder: 'Поиск: меч, верёвка, зелье', autocomplete: 'off', 'aria-label': 'Поиск' });
  const chips = el('div', { class: 'chips' });
  const results = el('div', { class: 'results' });
  const modeBtn = el('button', { class: 'btn outline', type: 'button' }, '');

  const loadState = async () => {
    if (group === null) {
      const r = await loadMyGroups();
      if (r.error) { open = false; status.textContent = 'Не удалось узнать, открыта ли лавка. Проверьте интернет и откройте лавку заново.'; return draw(); }
      group = (r.groups || []).find((g) => g.character_id === c.id) || false;
    }
    if (!group) { open = true; status.textContent = 'Персонаж не в группе — лавка открыта всегда.'; return draw(); }
    const { data, error } = await sb.rpc('shop_state', { p_group: group.id });
    if (error) { open = false; status.textContent = 'Не удалось узнать, открыта ли лавка. Проверьте интернет.'; return draw(); }
    open = !!(data && data.open);
    status.textContent = open ? 'Лавка открыта ведущим. Можно покупать и продавать.' : 'Лавка закрыта. Цены посмотреть можно, а купить и продать — когда ведущий её откроет.';
    draw();
  };

  // Окно подтверждения покупки или продажи
  const deal = (it, max) => {
    const sell = mode === 'sell';
    const b2 = el('div', { class: 'modal-back' });
    const shut = () => b2.remove();
    const qty = el('input', { id: 'shopn', type: 'text', inputmode: 'numeric', autocomplete: 'off' });
    qty.value = '1';
    const total = el('strong', {}, ''), after = el('strong', {}, '');
    const e2 = errorBox();
    const ok = el('button', { class: 'btn', type: 'button' }, '');
    const count = () => Math.max(1, toInt(qty.value, 1));
    const sum = () => sell ? sellValue(it, count()) : it.price * count();
    const calc = () => {
      const n = count(), cp = sum(), have = walletCp(s);
      total.textContent = priceText(cp);
      after.textContent = sell ? priceText(have + cp) : (have >= cp ? priceText(have - cp) : 'не хватает ' + priceText(cp - have));
      ok.textContent = (sell ? 'Продать за ' : 'Купить за ') + priceText(cp);
      ok.disabled = sell ? n > max : have < cp;
    };
    qty.addEventListener('input', calc);
    ok.addEventListener('click', async () => {
      e2.set('');
      const n = count(), cp = sum();
      if (sell && n > max) return e2.set(`У вас только ${max} шт.`);
      await busy(ok, '…', async () => {
        if (group) {
          const { error } = await sb.rpc('shop_log', { p_group: group.id, p_action: sell ? 'sell' : 'buy', p_item: it.name, p_qty: sell ? n : n * (it.pack || 1), p_sum: priceText(cp) });
          if (error) { e2.set(rpcError(error)); loadState(); return; }
        }
        if (sell) {
          if (!shopSell(s, it, n)) return e2.set('Не получилось продать: такого количества уже нет.');
          c.notices.push({ title: `Продано: ${it.name}${n > 1 ? ', ' + n + ' шт.' : ''}`, sub: `В кошелёк: +${priceText(cp)}.`, own: true });
        } else {
          const note = shopBuy(s, it, n);
          if (!note) return e2.set('Не хватает монет.');
          const armor = it.group === 'Доспехи' ? ' Класс Доспеха сайт сам не меняет: поправьте КД на вкладке «Главное» по описанию доспеха.' : '';
          c.notices.push({ title: `Куплено: ${it.name}${n * (it.pack || 1) > 1 ? ', ' + n * (it.pack || 1) + ' шт.' : ''}`, sub: `Заплачено ${priceText(cp)}.${armor}`, own: true });
        }
        changed();
        shut();
        draw();
      });
    });
    const kv = (a, b) => el('div', { class: 'kv' }, el('span', { class: 'muted' }, a), b);
    b2.append(el('div', { class: 'modal stack' },
      el('div', { class: 'title' }, (sell ? 'Продать: ' : 'Купить: ') + it.name),
      el('div', { class: 'field' }, el('label', { for: 'shopn' }, sell ? `Сколько штук (есть ${max})` : (it.pack > 1 ? `Сколько пачек (в пачке ${it.pack} шт.)` : 'Сколько')), qty),
      sell ? null : fitTag(s, it),
      kv(sell ? 'Цена в лавке' : 'Цена', el('strong', {}, priceText(it.price) + (it.pack > 1 ? ` за ${it.pack} шт.` : ''))),
      kv(sell ? 'За это дадут' : 'Всего', total),
      kv('В кошельке сейчас', el('strong', {}, priceText(walletCp(s)))),
      kv(sell ? 'Станет' : 'Останется', after),
      el('p', { class: 'muted small' }, sell ? 'Лавка берёт вещи за полцены.' : 'Если нужных монет нет, сайт сам разменяет крупные и даст сдачу.'),
      e2.node, ok,
      el('button', { class: 'btn link', type: 'button', onclick: shut }, 'Отмена')));
    b2.addEventListener('click', (e) => { if (e.target === b2) shut(); });
    document.body.append(b2);
    calc();
  };

  function draw() {
    const have = walletCp(s);
    wallet.textContent = walletText(s);
    modeBtn.textContent = mode === 'buy' ? 'Продать свои вещи' : 'Назад к покупкам';
    chips.hidden = search.hidden = mode === 'sell';
    chips.replaceChildren(...SHOP_CATS.map(([key, label]) => el('button', { class: 'chipbtn', type: 'button', 'aria-pressed': String(key === cat), onclick: () => { cat = key; draw(); } }, label)));
    const row = (it, right, dim) => el('div', { class: 'shoprow' + (dim ? ' dim' : '') },
      el('div', { class: 'grow', onclick: (e) => e.currentTarget.classList.toggle('full') }, el('div', { class: 'title' }, it.name), el('div', { class: 'muted small' }, it.kind === 'weapon' ? `${it.group} · ${it.dmg}` : it.descr), fitTag(s, it)),
      el('div', { class: 'shopside' }, right));
    if (mode === 'sell') {
      const list = shopSellList(s);
      results.replaceChildren(...(list.length ? list.map((o) => row(o.it, [
        el('span', { class: 'price' }, priceText(sellValue(o.it, 1)) + (o.qty > 1 ? ' за шт.' : '')),
        el('span', { class: 'muted small' }, `есть ${o.qty}`),
        el('button', { class: 'mini solid', type: 'button', disabled: !open, onclick: () => deal(o.it, o.qty) }, 'Продать')]))
        : [el('p', { class: 'muted' }, 'Продавать нечего: лавка берёт только вещи из своего списка. Цену остального назначает ведущий.')]));
      return;
    }
    const q = search.value.trim().toLowerCase();
    const test = SHOP_CATS.find((x) => x[0] === cat)[2];
    const list = CATALOG.filter((it) => it.price && test(it) && (!q || it.name.toLowerCase().includes(q) || it.group.toLowerCase().includes(q)))
      .sort((a, b) => a.price - b.price);
    results.replaceChildren(...(list.length ? list.map((it) => {
      const can = have >= it.price;
      return row(it, [
        el('span', { class: 'price' }, priceText(it.price) + (it.pack > 1 ? ` · ${it.pack} шт.` : '')),
        can ? el('button', { class: 'mini solid', type: 'button', disabled: !open, onclick: () => deal(it, 0) }, 'Купить')
          : el('span', { class: 'muted small' }, 'не хватает')], !can);
    }) : [el('p', { class: 'muted' }, 'Ничего не нашлось. Попробуйте другое слово.')]));
  }

  search.addEventListener('input', draw);
  modeBtn.addEventListener('click', () => { mode = mode === 'buy' ? 'sell' : 'buy'; draw(); });
  back.append(el('div', { class: 'modal stack full fixed' },
    el('div', { class: 'cardhead' }, el('div', { class: 'title' }, 'Лавка'), el('button', { class: 'mini', type: 'button', onclick: close }, 'Закрыть')),
    el('div', { class: 'kv' }, el('span', { class: 'muted' }, 'Кошелёк'), wallet),
    status, err.node, search, chips, results, modeBtn));
  document.body.append(back);
  draw();
  loadState();
}

// Карточка ведущего на странице группы
function shopMasterCard(gid) {
  const err = errorBox();
  const body = el('div', { class: 'stack' });
  const render = (isOpen) => {
    const b = el('button', { class: isOpen ? 'btn outline' : 'btn', type: 'button' }, isOpen ? 'Закрыть лавку' : 'Открыть лавку');
    b.addEventListener('click', async () => {
      err.set('');
      await busy(b, '…', async () => {
        const { data, error } = await sb.rpc('shop_set', { p_group: gid, p_open: !isOpen });
        if (error) return err.set(rpcError(error));
        render(!!(data && data.open));
      });
    });
    body.replaceChildren(
      el('p', { class: isOpen ? 'warn' : 'muted' }, isOpen ? 'Лавка открыта: идёт торговля. Покупки и продажи игроков видны в чате.'
        : 'Откройте лавку, когда персонажи в городе или у торговца. Пока она закрыта, игроки видят цены, но купить и продать не могут.'), b);
  };
  body.append(el('p', { class: 'muted' }, 'Загрузка…'));
  sb.rpc('shop_state', { p_group: gid }).then(({ data, error }) => { if (error) err.set(rpcError(error)); else render(!!(data && data.open)); });
  return el('div', { class: 'card' }, el('div', { class: 'title' }, 'Лавка'), body, err.node,
    el('p', { class: 'muted small' }, 'В лавке обычные вещи по ценам правил. Магические предметы выдаёте вы кнопкой «Выдать».'));
}
