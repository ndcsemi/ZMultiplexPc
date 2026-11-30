const $ = (s) => document.querySelector(s);
const accList = $('#accounts');
const tip = $('#tip');
const menu = $('#menu');

let accounts = [];      // { id, user, name, color, running, firstRun }
let info = {};
let menuTarget = null;
const opening = new Set();

const byId = (id) => accounts.find((a) => a.id === id);
const itemEl = (id) => accList.querySelector(`.acc[data-id="${id}"]`);

function initials(name) {
  const w = (name || '').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return '?';
  return (w.length > 1 ? w[0][0] + w[w.length - 1][0] : w[0].slice(0, 2)).toUpperCase();
}

// ================= Toast / tooltip / hộp thoại / chờ =================
let toastTimer;
function toast(msg, ms = 4000) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

function bindTip(el, text) {
  el.addEventListener('mouseenter', () => {
    const t = typeof text === 'function' ? text() : text;
    if (!t) return;
    tip.textContent = t;
    tip.classList.add('show');
    const r = el.getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.left = Math.min(window.innerWidth - tw - 8, Math.max(8, r.left + r.width / 2 - tw / 2)) + 'px';
    tip.style.top = r.top - th - 8 + 'px';
  });
  el.addEventListener('mouseleave', () => tip.classList.remove('show'));
  el.addEventListener('mousedown', () => tip.classList.remove('show'));
}

function dialog({ title, text = '', input = null, okText = 'Đồng ý', danger = false, cancel = true }) {
  return new Promise((resolve) => {
    const bg = $('#modalBg'), inp = $('#mInput'), ok = $('#mOk'), cc = $('#mCancel');
    $('#mTitle').textContent = title;
    $('#mText').textContent = text;
    inp.style.display = input === null ? 'none' : 'block';
    inp.value = input ?? '';
    ok.textContent = okText;
    ok.className = 'btn ' + (danger ? 'danger' : 'primary');
    cc.style.display = cancel ? '' : 'none';
    bg.classList.add('show');
    setTimeout(() => { (input === null ? ok : inp).focus(); if (input !== null) inp.select(); }, 30);
    const done = (val) => {
      bg.classList.remove('show');
      ok.onclick = cc.onclick = bg.onclick = document.onkeydown = null;
      resolve(val);
    };
    ok.onclick = () => done(input === null ? true : inp.value.trim());
    cc.onclick = () => done(input === null ? false : null);
    bg.onclick = (e) => { if (e.target === bg && cancel) cc.onclick(); };
    document.onkeydown = (e) => {
      if (e.key === 'Escape' && cancel) cc.onclick();
      if (e.key === 'Enter') ok.onclick();
    };
  });
}

function busy(text) { $('#busyText').textContent = text; $('#busy').classList.add('show'); }
function unbusy() { $('#busy').classList.remove('show'); }

async function adminFail(r) {
  if (r && r.error === 'cancel') {
    toast('Chưa thực hiện vì bạn đã bấm “Không” ở hộp thoại hỏi quyền của Windows.');
    return;
  }
  await dialog({
    title: 'Chưa thực hiện được',
    text: 'Có lỗi khi thiết lập tài khoản Windows cho Zalo.\nHãy thử lại, nếu vẫn lỗi thì khởi động lại máy rồi thử lần nữa.',
    okText: 'Đã hiểu', cancel: false
  });
}

// ================= Vẽ danh sách =================
function subHtml(a) {
  if (opening.has(a.id)) return ['', 'Đang mở Zalo…'];
  if (a.running) return ['on', 'Đang mở'];
  if (a.firstRun) return ['new', 'Chưa mở lần nào · bấm Mở để đăng nhập'];
  return ['', 'Sẵn sàng'];
}

function paintItem(a) {
  const el = itemEl(a.id);
  if (!el) return;
  const av = el.querySelector('.avatar');
  if (a.avatar) {
    av.style.background = `${a.color} url("${a.avatar}")`;
    av.classList.add('img');
    av.textContent = '';
  } else {
    av.style.background = a.color;
    av.classList.remove('img');
    av.textContent = initials(a.name);
  }
  el.querySelector('.nm').textContent = a.name;
  const [cls, text] = subHtml(a);
  const sub = el.querySelector('.sub');
  sub.className = 'sub ' + cls;
  sub.textContent = text;
  el.querySelector('.dot').className = 'dot ' + (a.running ? 'on' : a.firstRun ? 'new' : '');
  el.classList.toggle('running', !!a.running);
  const btn = el.querySelector('.open-btn');
  btn.disabled = opening.has(a.id);
  btn.textContent = opening.has(a.id) ? 'Đang mở…' : a.running ? 'Hiện' : 'Mở';
  btn.classList.toggle('focus', !!a.running && !opening.has(a.id));
}

function makeItem(a) {
  const el = document.createElement('div');
  el.className = 'acc';
  el.dataset.id = a.id;
  el.draggable = true;
  el.innerHTML = `
    <div class="av-wrap pickable"><div class="avatar"></div><span class="dot"></span></div>
    <div class="row-text"><div class="nm"></div><div class="sub"></div></div>
    <button class="more"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>
    <button class="open-btn">Mở</button>`;

  el.querySelector('.open-btn').onclick = (e) => { e.stopPropagation(); openAccount(a.id); };
  el.ondblclick = () => openAccount(a.id);
  el.oncontextmenu = (e) => { e.preventDefault(); openMenu(a.id, e.clientX, e.clientY); };
  const more = el.querySelector('.more');
  more.onclick = (e) => {
    e.stopPropagation();
    const r = more.getBoundingClientRect();
    openMenu(a.id, r.right - 200, r.bottom + 4);
  };
  bindTip(more, 'Tuỳ chọn');
  const avw = el.querySelector('.av-wrap');
  avw.onclick = (e) => { e.stopPropagation(); pickAvatar(a.id); };
  avw.ondblclick = (e) => e.stopPropagation();
  bindTip(avw, 'Bấm để đổi ảnh đại diện (hoặc kéo ảnh thả vào đây)');

  // Kéo thả để sắp xếp
  el.ondragstart = (e) => { el.classList.add('dragging'); e.dataTransfer.setData('text/plain', a.id); };
  el.ondragend = () => { el.classList.remove('dragging'); accList.querySelectorAll('.drop-target').forEach((x) => x.classList.remove('drop-target')); };
  const isFileDrag = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  el.ondragover = (e) => { e.preventDefault(); el.classList.add(isFileDrag(e) ? 'file-over' : 'drop-target'); };
  el.ondragleave = () => el.classList.remove('drop-target', 'file-over');
  el.ondrop = async (e) => {
    e.preventDefault();
    el.classList.remove('drop-target', 'file-over');
    if (isFileDrag(e)) {                     // thả ảnh từ máy vào → đặt làm ảnh đại diện
      const f = e.dataTransfer.files[0];
      const p = f && window.api.pathForFile(f);
      if (!p) return;
      const res = await window.api.setAvatarFile(a.id, p);
      if (res.ok) { a.avatar = res.avatar; paintItem(a); toast('Đã đổi ảnh đại diện.'); }
      else toast('File này không phải ảnh hợp lệ.');
      return;
    }
    const from = accounts.findIndex((x) => x.id === e.dataTransfer.getData('text/plain'));
    const to = accounts.findIndex((x) => x.id === a.id);
    if (from < 0 || from === to) return;
    const [m] = accounts.splice(from, 1);
    accounts.splice(to, 0, m);
    accounts.forEach((x) => accList.appendChild(itemEl(x.id)));
    window.api.reorder(accounts.map((x) => x.id));
  };

  accList.appendChild(el);
  paintItem(a);
}

function renderMain() {
  const box = $('#mainList');
  box.innerHTML = `
    <div class="acc">
      <div class="av-wrap"><div class="avatar main">Z</div></div>
      <div class="row-text"><div class="nm">Zalo chính</div><div class="sub"></div></div>
      <button class="open-btn">Mở</button>
    </div>`;
  box.querySelector('.sub').textContent = info.zaloInstalled
    ? `Tài khoản trên máy này${info.mainVersion ? ' · bản ' + info.mainVersion : ''}`
    : 'Chưa cài Zalo PC';
  const btn = box.querySelector('.open-btn');
  btn.disabled = !info.zaloInstalled;
  btn.onclick = async () => {
    const r = await window.api.openMain();
    toast(r.ok ? 'Đang mở Zalo chính…' : 'Không tìm thấy Zalo PC trên máy.');
  };
}

function renderList() {
  accList.innerHTML = '';
  accounts.forEach(makeItem);
  $('#empty').classList.toggle('show', accounts.length === 0);
  $('#accCount').textContent = accounts.length || '';
  updateRunning();
}

function updateRunning() {
  const n = accounts.filter((a) => a.running).length;
  const pill = $('#totalRunning');
  pill.textContent = `● ${n} đang mở`;
  pill.classList.toggle('show', n > 0);
}

function renderBanner() {
  const b = $('#banner'), t = $('#bannerText'), btn = $('#bannerBtn');
  b.className = 'banner';
  if (!info.zaloInstalled) {
    b.classList.add('show', 'warn');
    t.innerHTML = '<b>Máy chưa cài Zalo PC.</b> Hãy cài Zalo PC và đăng nhập tài khoản chính trước.';
    btn.textContent = 'Tải Zalo PC';
    btn.onclick = () => window.api.openExternal('https://zalo.me/pc');
    return;
  }
  if (info.oldUsers && info.oldUsers.length) {
    b.classList.add('show');
    t.innerHTML = `<b>Tìm thấy ${info.oldUsers.length} tài khoản Zalo phụ</b> tạo trước đây. Thêm vào để quản lý (vẫn giữ đăng nhập).`;
    btn.textContent = 'Thêm vào';
    btn.onclick = importOld;
    return;
  }
  if (accounts.length && info.appVersion && info.mainVersion && info.appVersion !== info.mainVersion) {
    b.classList.add('show');
    t.innerHTML = `<b>Có bản Zalo mới ${info.mainVersion}.</b> Tài khoản phụ đang dùng bản ${info.appVersion === '?' ? 'cũ' : info.appVersion}.`;
    btn.textContent = 'Cập nhật';
    btn.onclick = updateZalo;
  }
}

async function refreshAll() {
  [info, accounts] = await Promise.all([window.api.info(), window.api.list()]);
  renderMain();
  renderList();
  renderBanner();
}

// Cập nhật trạng thái "đang mở" mỗi 2 giây
setInterval(async () => {
  const st = await window.api.status();
  let changed = false;
  for (const a of accounts) {
    if (st[a.id] !== undefined && !!st[a.id] !== !!a.running) { a.running = !!st[a.id]; changed = true; paintItem(a); }
  }
  if (changed) updateRunning();
}, 2000);

// ================= Chức năng =================
async function openAccount(id) {
  const a = byId(id);
  if (!a || opening.has(id)) return;
  opening.add(id);
  paintItem(a);
  const first = a.firstRun;
  const r = await window.api.open(id);
  opening.delete(id);
  if (r.ok) {
    a.running = true;
    toast(first
      ? `Đang mở “${a.name}”. Lần đầu có thể mất 20–30 giây, bạn chờ chút rồi quét mã QR nhé.`
      : `Đang mở “${a.name}”…`, first ? 7000 : 3000);
    setTimeout(async () => { const l = await window.api.list(); const x = l.find((y) => y.id === id); if (x && byId(id)) { byId(id).firstRun = x.firstRun; paintItem(byId(id)); } }, 30000);
  } else if (r.error === 'noapp') {
    const ok = await dialog({
      title: 'Thiếu Zalo cho tài khoản phụ',
      text: 'Bản Zalo dùng cho các tài khoản phụ chưa có hoặc đã bị xoá. Cài lại ngay?',
      okText: 'Cài lại'
    });
    if (ok) await updateZalo(true);
  } else {
    const ok = await dialog({
      title: 'Không mở được Zalo',
      text: `Không mở được “${a.name}”.\nBấm “Sửa lỗi” để thiết lập lại tài khoản Windows của nó (Zalo vẫn giữ đăng nhập).`,
      okText: 'Sửa lỗi'
    });
    if (ok) await repairAccount(id);
  }
  paintItem(a);
  updateRunning();
}

async function addAccount() {
  if (!info.zaloInstalled) { renderBanner(); toast('Hãy cài Zalo PC trước.'); return; }
  const name = await dialog({
    title: 'Thêm tài khoản Zalo',
    text: 'Đặt một cái tên để dễ nhận ra, ví dụ: Bán hàng, Công việc, Gia đình…',
    input: 'Zalo ' + (accounts.length + 2),
    okText: 'Tạo tài khoản'
  });
  if (!name) return;
  busy('Đang tạo tài khoản mới…');
  const r = await window.api.add(name);
  unbusy();
  if (!r.ok) return adminFail(r);
  await refreshAll();
  const ok = await dialog({
    title: 'Đã tạo xong!',
    text: `Mở “${name}” ngay để quét mã QR đăng nhập?`,
    okText: 'Mở ngay'
  });
  if (ok) openAccount(r.id);
}

async function importOld() {
  busy('Đang thêm tài khoản cũ…');
  const r = await window.api.importOld(info.oldUsers);
  unbusy();
  if (!r.ok) return adminFail(r);
  await refreshAll();
  toast(`Đã thêm ${r.count} tài khoản. Bấm “Mở” để dùng như bình thường.`);
}

async function pickAvatar(id) {
  const a = byId(id);
  const res = await window.api.pickAvatar(id);
  if (res.ok) { a.avatar = res.avatar; paintItem(a); toast('Đã đổi ảnh đại diện.'); }
  else if (!res.canceled) toast('Không đọc được ảnh này, hãy chọn ảnh khác.');
}

async function clearAvatar(id) {
  const a = byId(id);
  if (await window.api.clearAvatar(id)) { a.avatar = null; paintItem(a); }
}

async function renameAccount(id) {
  const a = byId(id);
  const name = await dialog({ title: 'Đổi tên', input: a.name, okText: 'Lưu' });
  if (!name) return;
  if (await window.api.rename(id, name)) { a.name = name; paintItem(a); }
}

async function repairAccount(id) {
  const a = byId(id);
  busy('Đang sửa lỗi…');
  const r = await window.api.repair(id);
  unbusy();
  if (!r.ok) return adminFail(r);
  toast(`Đã sửa xong “${a.name}”. Bấm “Mở” để thử lại.`);
}

async function removeAccount(id) {
  const a = byId(id);
  const ok = await dialog({
    title: `Xoá “${a.name}”?`,
    text: 'Zalo của tài khoản này sẽ bị đóng và đăng xuất, toàn bộ dữ liệu của nó trên máy sẽ bị xoá.\nTin nhắn vẫn còn trên điện thoại. Các tài khoản khác không bị ảnh hưởng.',
    okText: 'Xoá', danger: true
  });
  if (!ok) return;
  busy('Đang xoá tài khoản…');
  const r = await window.api.remove(id);
  unbusy();
  if (!r.ok) return adminFail(r);
  await refreshAll();
  toast(`Đã xoá “${a.name}”.`);
}

async function updateZalo(silentConfirm = false) {
  if (!info.mainVersion) { toast('Không tìm thấy Zalo PC trên máy.'); return; }
  if (silentConfirm !== true) {
    const ok = await dialog({
      title: 'Cập nhật Zalo cho tài khoản phụ',
      text: `Sao chép Zalo bản ${info.mainVersion} (từ Zalo chính) cho các tài khoản phụ.\nCác cửa sổ Zalo phụ đang mở sẽ tự đóng. Đăng nhập vẫn được giữ.`,
      okText: 'Cập nhật'
    });
    if (!ok) return;
  }
  busy('Đang cập nhật Zalo…');
  const r = await window.api.updateZalo();
  unbusy();
  if (!r.ok) return adminFail(r);
  await refreshAll();
  toast(`Đã cập nhật Zalo bản ${r.version} cho các tài khoản phụ.`);
}

async function openAll() {
  if (!accounts.length) return toast('Chưa có tài khoản phụ nào.');
  const list = accounts.filter((a) => !a.running);
  if (!list.length) return toast('Tất cả tài khoản phụ đều đang mở.');
  for (const a of list) await openAccount(a.id);
}

// ================= Menu ⋯ =================
function openMenu(id, x, y) {
  menuTarget = id;
  tip.classList.remove('show');
  $('#miNoAvatar').style.display = byId(id)?.avatar ? '' : 'none';
  menu.classList.add('show');
  menu.style.left = Math.max(8, Math.min(x, window.innerWidth - menu.offsetWidth - 8)) + 'px';
  menu.style.top = Math.min(y, window.innerHeight - menu.offsetHeight - 8) + 'px';
}
menu.onclick = (e) => {
  const act = e.target.dataset.act;
  if (!act) return;
  menu.classList.remove('show');
  if (act === 'open') openAccount(menuTarget);
  if (act === 'rename') renameAccount(menuTarget);
  if (act === 'avatar') pickAvatar(menuTarget);
  if (act === 'noavatar') clearAvatar(menuTarget);
  if (act === 'repair') repairAccount(menuTarget);
  if (act === 'remove') removeAccount(menuTarget);
};
document.addEventListener('mousedown', (e) => { if (!menu.contains(e.target)) menu.classList.remove('show'); });
window.addEventListener('blur', () => menu.classList.remove('show'));

// ================= Khởi động =================
$('#addBtn').onclick = addAccount;
$('#openAllBtn').onclick = openAll;
$('#updateBtn').onclick = () => updateZalo();
bindTip($('#updateBtn'), 'Cập nhật Zalo cho các tài khoản phụ');

refreshAll().finally(() => requestAnimationFrame(() => document.body.classList.remove('preload')));
