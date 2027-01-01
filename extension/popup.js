'use strict';
const $ = (s) => document.querySelector(s);
const send = (msg) => new Promise((r) => chrome.runtime.sendMessage(msg, (x) => r(x || { ok: false })));
const el = (tag, attrs = {}, kids = []) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'text') e.textContent = v; else if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
  }
  kids.forEach((c) => c && e.append(c));
  return e;
};
$('#ver').textContent = 'Extension v' + chrome.runtime.getManifest().version;
function showUpdate(u) { $('#latest').style.display = u && u.status === 'latest' ? 'inline-block' : 'none'; }

let tab = null, host = '', builtin = [], sites = [];

async function loadTab() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try { const u = new URL(tab.url); host = /^https?:$/.test(u.protocol) ? u.hostname.toLowerCase() : ''; } catch { host = ''; }
}

function renderSites() {
  const box = $('#sites');
  box.replaceChildren(...sites.map((s) => el('div', { class: 'site' + (s.enabled ? '' : ' off') }, [
    el('span', { text: s.host, title: s.host }),
    el('button', { class: 'x', text: '×', title: 'Gỡ', 'aria-label': 'Gỡ ' + s.host, onclick: async () => { const r = await send({ type: 'site', action: 'remove', host: s.host }); if (r.ok) { sites = r.data.sites; render(); } } }),
  ])));
  $('#sitesBox').classList.toggle('hide', !sites.length);
}

function render() {
  const here = $('#here');
  here.replaceChildren();
  here.classList.remove('hide');
  const site = sites.find((s) => s.host === host);
  if (!host) {
    here.append(el('div', { class: 'm', text: 'Mở một trang có video để dùng M Dub.' }));
  } else if (builtin.includes(host)) {
    const name = host.includes('netflix') ? 'netflix.com' : 'youtube.com';
    here.append(el('div', { class: 'm', text: `${name} có sẵn trong M Dub. Mở video và bấm nút VI.` }));
    here.append(diagBox());
  } else if (site) {
    const sw = el('input', { type: 'checkbox', class: 'sw', 'aria-label': 'Bật M Dub cho ' + host, title: 'Bật/tắt M Dub cho trang này' });
    sw.checked = !!site.enabled;
    sw.addEventListener('change', async () => {
      if (sw.checked && !(await chrome.permissions.request({ origins: [`https://${host}/*`, `http://${host}/*`] }))) { sw.checked = false; return; }
      const r = await send({ type: 'site', action: sw.checked ? 'enable' : 'disable', host, tabId: tab.id });
      if (r.ok) { sites = r.data.sites; render(); }
    });
    here.append(el('div', { class: 'row', style: 'justify-content:space-between' }, [el('span', {}, [document.createTextNode('M Dub trên '), el('b', { text: host })]), sw]));
    if (site.enabled) here.append(diagBox());
  } else {
    here.append(
      el('div', { class: 'card' }, [el('b', { text: host }), el('div', { class: 'm', text: 'Trang này chưa bật M Dub. Sau khi bật, M Dub tự tìm video và phụ đề có sẵn trên trang.' })]),
      el('button', {
        class: 'red', text: 'Bật M Dub cho trang này',
        onclick: async (e) => {
          e.target.disabled = true;
          // Chrome hỏi quyền đọc trang (phải gọi ngay khi bấm)
          const ok = await chrome.permissions.request({ origins: [`https://${host}/*`, `http://${host}/*`] }).catch(() => false);
          if (!ok) { e.target.disabled = false; return; }
          const r = await send({ type: 'site', action: 'enable', host, tabId: tab.id });
          if (r.ok) { sites = r.data.sites; render(); }
          else e.target.disabled = false;
        },
      }),
      el('div', { class: 'm', style: 'font-size:11px', text: 'Chrome sẽ hỏi quyền đọc trang này. Trang được tải lại 1 lần.' }),
    );
  }
  renderSites();
}

// ---------- Kiểm tra M Dub có chạy trên trang hiện tại không ----------
const originsOf = (h) => [`https://${h}/*`, `http://${h}/*`];
async function collectDiag() {
  const out = { ext: chrome.runtime.getManifest().version, host, path: '', permission: null, page: null, hook: null, err: null };
  try { out.permission = await chrome.permissions.contains({ origins: [`https://${host}/*`] }); } catch (e) { out.permission = 'err'; }
  try {
    const [iso] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => ({ loaded: !!window.__mdubContent, d: window.__mdubDiag ? window.__mdubDiag() : null, path: location.pathname }) });
    out.page = iso && iso.result;
    out.path = out.page && out.page.path;
  } catch (e) { out.err = 'iso: ' + e.message; }
  try {
    const [main] = await chrome.scripting.executeScript({
      target: { tabId: tab.id }, world: 'MAIN',
      func: () => new Promise((resolve) => {
        const r = { yt: !!window.__mdubHook, nf: !!window.__mdubHookNf, web: !!window.__mdubHookWeb, nfDiag: null };
        if (!r.nf) return resolve(r);
        const id = 77700000 + Math.floor(Math.random() * 1000);
        const on = (e) => { if (e.data && e.data.__mdub === 'res' && e.data.id === id) { removeEventListener('message', on); r.nfDiag = e.data.res; resolve(r); } };
        addEventListener('message', on);
        postMessage({ __mdub: 'req', id, cmd: 'diag' }, '*');
        setTimeout(() => resolve(r), 1500);
      }),
    });
    out.hook = main && main.result;
  } catch (e) { out.err = (out.err ? out.err + ' | ' : '') + 'main: ' + e.message; }
  return out;
}

function diagBox() {
  const box = el('div', { class: 'card' }, [el('div', { class: 'm', text: 'Đang kiểm tra M Dub trên trang này…' })]);
  collectDiag().then((d) => {
    lastDiag = d;
    const running = d.page && d.page.loaded;
    const rows = [];
    rows.push(el('div', { class: 'row' }, [el('i', { class: 'dot ' + (running ? 'on' : 'err') }), el('span', { text: running ? 'M Dub đang chạy trên trang này' : 'M Dub chưa chạy trên trang này' })]));
    if (running && d.page.d) {
      const pd = d.page.d;
      const msg = !pd.key ? 'Chưa mở video (mở một phim để xem).'
        : !pd.video ? 'Chưa thấy khung video trên trang.'
          : pd.noSubs || pd.error || pd.info || (pd.job ? `Trạng thái: ${pd.job}` : '');
      if (msg) rows.push(el('div', { class: 'm', text: msg }));
    } else if (!running) {
      rows.push(el('div', { class: 'm', text: 'Có thể Chrome chưa cho M Dub quyền đọc trang này, hoặc trang mở trước khi M Dub cập nhật.' }));
      rows.push(el('button', {
        class: 'red', text: 'Cấp quyền & tải lại trang',
        onclick: async () => {
          await chrome.permissions.request({ origins: originsOf(host) }).catch(() => false);
          chrome.tabs.reload(tab.id); window.close();
        },
      }));
    }
    rows.push(el('button', {
      text: 'Sao chép thông tin lỗi',
      onclick: async (e) => {
        const text = 'M Dub chẩn đoán:\n' + JSON.stringify(lastDiag, null, 1);
        try { await navigator.clipboard.writeText(text); e.target.textContent = 'Đã sao chép ✓'; } catch { e.target.textContent = 'Không sao chép được'; }
      },
    }));
    box.replaceChildren(...rows);
  });
  return box;
}
let lastDiag = null;

(async () => {
  await loadTab();
  const s = await send({ type: 'site', action: 'list' });
  if (s.ok) { sites = s.data.sites; builtin = s.data.builtin; }
  render();
  const r = await send({ type: 'status' });
  if (!r.ok) {
    $('#dot').className = 'dot err';
    $('#st').textContent = 'Chưa kết nối app M Dub';
    $('#info').textContent = 'Mở app M Dub trên máy tính rồi thử lại.';
    $('#show').disabled = true;
    return;
  }
  const st = r.data;
  $('#dot').className = 'dot on';
  $('#st').textContent = 'Đã kết nối app M Dub v' + st.version;
  $('#info').textContent = !st.ready ? 'Chưa tải giọng đọc — mở app M Dub để tải.' : !st.hasApiKey ? 'Chưa nhập API key Claude (cần khi dịch từ tiếng Anh).' : '';
  $('#info').classList.toggle('hide', !$('#info').textContent);
  showUpdate(st.update);
})();
$('#show').addEventListener('click', () => send({ type: 'showApp' }));
$('#upd').addEventListener('click', async () => {
  $('#upd').textContent = 'Đang kiểm tra…';
  const r = await send({ type: 'checkUpdate' });
  const u = r.ok ? r.data : null;
  showUpdate(u);
  $('#upd').textContent = !u ? 'Lỗi kết nối' : u.status === 'latest' ? 'Đã là bản mới nhất' : u.status === 'available' ? 'Có bản mới v' + u.latest : 'Kiểm tra cập nhật';
});
