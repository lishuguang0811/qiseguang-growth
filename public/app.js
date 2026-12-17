'use strict';
let me = null, csrf = '';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const roleName = { admin: '管理员', teacher: '教师', parent: '家长' };
// 七色花瓣 Logo（内联 SVG，纯展示）
const LOGO_SVG = `<svg viewBox="0 0 64 64" role="img" aria-label="七色光花朵标志"><g>`
  + [['#f26d6d',0],['#f59e42',51],['#f6c945',103],['#7ac74f',154],['#38b2a6',206],['#4a90d9',257],['#9b6dd6',309]]
    .map(([c,a]) => `<ellipse cx="32" cy="14" rx="7" ry="12" fill="${c}"${a ? ` transform="rotate(${a} 32 32)"` : ''}/>`).join('')
  + `<circle cx="32" cy="32" r="8" fill="#fff3c4" stroke="#f0a832" stroke-width="2"/></g></svg>`;
// 底部导航线条图标（内联 SVG，stroke 跟随 currentColor）
const NAV_ICONS = {
  workbench: '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>',
  children: '<circle cx="9" cy="8" r="3.6"/><path d="M3.5 20c.7-3.2 2.8-4.8 5.5-4.8s4.8 1.6 5.5 4.8"/><circle cx="17.2" cy="9.5" r="2.8"/><path d="M16.4 15.4c2.2.3 3.7 1.8 4.2 4.1"/>',
  quick: '<path d="M13 2.5 4.8 13.2h5.4L9 21.5l8.2-10.7h-5.4z"/>',
  records: '<rect x="5" y="3.5" width="14" height="17" rx="2.5"/><path d="M9 8.5h6M9 12.5h6M9 16.5h4"/>',
  courses: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  plans: '<path d="M12 3.5 4 6v5.2c0 4.6 3.3 7.7 8 9.3 4.7-1.6 8-4.7 8-9.3V6z"/><path d="m8.8 12 2.2 2.2 4.2-4.4"/>',
  growth: '<path d="M4 20.5h16.5"/><path d="M7 20.5v-6M12 20.5V9M17 20.5V5.5"/><path d="m6.5 10.5 4.5-3.5 3.5 2.5 4-4.5"/>',
  people: '<circle cx="12" cy="8" r="3.8"/><path d="M5 20.5c.8-3.7 3.5-5.5 7-5.5s6.2 1.8 7 5.5"/>',
  system: '<circle cx="12" cy="12" r="3.2"/><path d="M12 3v2.6M12 18.4V21M3 12h2.6M18.4 12H21M5.6 5.6l1.9 1.9M16.5 16.5l1.9 1.9M18.4 5.6l-1.9 1.9M7.5 16.5l-1.9 1.9"/>',
};
const navIcon = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NAV_ICONS[k] || NAV_ICONS.workbench}</svg>`;
// 儿童头像色块：按姓名取首字 + 七色轮换（纯展示）
const avatarHtml = (name, cls = '') => {
  const n = String(name || '孩');
  let h = 0; for (const ch of n) h = (h * 31 + ch.codePointAt(0)) % 7;
  return `<span class="child-avatar av-${h} ${cls}" aria-hidden="true">${esc([...n][0] || '孩')}</span>`;
};
let _toastTimer = null;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(_toastTimer); _toastTimer = setTimeout(() => t.hidden = true, 2800); }
async function api(method, url, body) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
    body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || ('请求失败 ' + res.status));
  return data;
}
function mondayStr(d = new Date()) { const x = new Date(d); const day = x.getDay() || 7; x.setDate(x.getDate() - day + 1); return x.toISOString().slice(0, 10); }
function todayStr() { return new Date().toISOString().slice(0, 10); }
const val = id => document.getElementById(id).value.trim();

async function boot() {
  try { const r = await api('GET', '/api/me'); me = r.user; csrf = r.csrfToken; renderHome(); }
  catch { renderLogin(); }
}
function renderUserbar() {
  document.body.classList.toggle('login-mode', !me);
  document.body.classList.toggle('logged-in', !!me);
  const name = me ? (me.display_name || me.username || '') : '';
  $('#userbar').innerHTML = me
    ? `<span class="user-chip"><span class="user-avatar" aria-hidden="true">${esc([...String(name)][0] || '七')}</span>
       <span class="user-meta"><span class="user-name">${esc(name)}</span>
       <span class="role-badge">${roleName[me.role] || ''}</span></span></span>
       <button class="secondary" onclick="changePassword()">改密码</button>
       <button class="secondary" onclick="logout()">退出</button>` : '';
}
async function logout() { await api('POST', '/api/logout'); me = null; csrf = ''; renderLogin(); }
async function changePassword() {
  const oldP = prompt('请输入原密码'); if (!oldP) return;
  const newP = prompt('请输入新密码（至少 8 位）'); if (!newP) return;
  try { await api('POST', '/api/change-password', { oldPassword: oldP, newPassword: newP }); toast('密码已修改'); }
  catch (e) { toast(e.message); }
}
function renderLogin() {
  renderUserbar(); const _nav = document.getElementById('mainnav'); if (_nav) _nav.innerHTML = '';
  $('#app').innerHTML = `<div class="login-wrap"><div class="card login-card">
    <div class="login-head">
      <div class="login-logo">${LOGO_SVG}</div>
      <h1 class="login-brand">七色光</h1>
      <p class="login-subtitle">儿童成长档案管理平台</p>
    </div>
    <h2 class="login-title">登录系统</h2>
    <div class="login-tabs" role="tablist" aria-label="登录方式">
      <button type="button" class="login-tab on" data-login-tab="account" onclick="loginTab('account',this)">账号密码</button>
      <button type="button" class="login-tab" data-login-tab="phone" onclick="loginTab('phone',this)">手机号验证码</button>
      <button type="button" class="login-tab" data-login-tab="email" onclick="loginTab('email',this)">邮箱验证码</button>
    </div>
    <label for="u">账号</label><input id="u" autocomplete="username" placeholder="请输入机构分配的账号">
    <label for="p">密码</label><input id="p" type="password" autocomplete="current-password" placeholder="请输入密码">
    <button class="login-btn" onclick="doLogin()">登录 / 进入系统</button>
    <div class="demo-box">
      <h3>演示账号（虚构演示数据）</h3>
      <p>教师 <code>teacher1</code> / <code>TeacherDemo123!</code>　家长 <code>parent1</code> / <code>ParentDemo123!</code></p>
      <p>管理员 <code>admin</code> 的密码由部署环境变量设置，请向机构管理员索取。</p>
      <div class="demo-actions">
        <button type="button" class="secondary" onclick="fillDemo('teacher1','TeacherDemo123!')">一键填充教师演示</button>
        <button type="button" class="secondary" onclick="fillDemo('parent1','ParentDemo123!')">一键填充家长演示</button>
      </div>
    </div>
    <p class="login-foot">登录后按身份进入管理后台、教师端或家长端；<br>
    三端数据实时同步，家长只看自家孩子。</p>
  </div></div>`;
  const onEnter = e => { if (e.key === 'Enter') doLogin(); };
  $('#p').addEventListener('keydown', onEnter);
  $('#u').addEventListener('keydown', onEnter);
}
// 验证码页签仅作视觉占位：不发送任何验证码，提示后切回账号密码页签
function loginTab(kind, el) {
  if (kind !== 'account') toast('验证码登录即将开通，请使用账号密码登录');
  document.querySelectorAll('.login-tab').forEach(t =>
    t.classList.toggle('on', t.dataset.loginTab === 'account'));
  const u = document.getElementById('u'); if (u) u.focus();
}
function fillDemo(username, password) {
  document.getElementById('u').value = username;
  document.getElementById('p').value = password;
  toast('已填充演示账号，点「登录 / 进入系统」即可');
}
async function doLogin() {
  try {
    const r = await api('POST', '/api/login', { username: val('u'), password: document.getElementById('p').value });
    me = r.user; csrf = r.csrfToken; renderHome();
  } catch (e) { toast(e.message); }
}

async function renderHome() {
  renderUserbar();
  navView = 'workbench';
  goView('workbench');
}

// ---------- 教师今日待办 ----------
async function renderTeacherHome() {
  const [todos, children] = await Promise.all([api('GET', '/api/teacher/todos'), api('GET', '/api/children')]);
  const todoItem = (c, extra) => `<div class="todo-item" onclick="openChild(${c.id})">
    ${avatarHtml(c.name, 'sm')}<div class="todo-main">
    <b>${esc(c.name)}</b> <span class="badge">${esc(c.code)}</span>
    <span class="muted">${esc(c.class_name || '')}${extra ? ' · ' + extra : ''}</span></div>
    <span class="todo-go">去录入 →</span></div>`;
  $('#app').innerHTML = `
  <div class="card"><h2>今日待办（${todos.date}）</h2>
    <div class="grid">
      <div class="todo-stat"><div class="stat">${todos.missing_records.length}</div><div class="muted">今天还没写每日记录</div></div>
      <div class="todo-stat"><div class="stat">${todos.incomplete_plans.length}</div><div class="muted">本周评分未填满</div></div>
      <div class="todo-stat"><div class="stat">${todos.pending_suggestion_count}</div><div class="muted">待确认智能建议</div></div>
      <div class="todo-stat"><div class="stat">${todos.unreplied_messages}</div><div class="muted">家长留言待回复</div></div>
    </div>
    <h3>未写今日记录（点名字直达）</h3>
    ${todos.missing_records.map(c => todoItem(c)).join('') || '<p class="muted empty">全部写完了 🎉</p>'}
    <h3>本周（${todos.week_start} 起）评分未填满</h3>
    ${todos.incomplete_plans.map(c => todoItem(c, c.plan_rows ? `已填 ${c.filled}/${c.total} 格` : '本周还没有计划')).join('') || '<p class="muted empty">本周评分已填满 🎉</p>'}
    <h3>待确认建议</h3>
    ${todos.pending_suggestions.map(c => todoItem(c, c.count + ' 条草稿待确认')).join('') || '<p class="muted empty">没有待确认草稿</p>'}
  </div>
  <div class="card"><h2>本班儿童（${children.length}）</h2>
    <div class="grid">${children.map(c => `<div class="child-item" onclick="openChild(${c.id})">
      ${avatarHtml(c.name)}<div class="child-main">
      <b>${esc(c.name)}</b> <span class="badge">${esc(c.code)}</span><br>
      <span class="muted">${esc(c.class_name || '')} · ${esc(c.developmental_stage || '')}</span></div></div>`).join('')
      || '<p class="muted empty">暂无本班儿童，请联系管理员分配班级。</p>'}</div></div>`;
}

// ---------- Admin ----------
async function renderAdmin(target) {
  const [stats, users, classes, children, logs] = await Promise.all([
    api('GET', '/api/stats'), api('GET', '/api/users'), api('GET', '/api/classes'),
    api('GET', '/api/children'), api('GET', '/api/audit-logs')]);
  const teachers = users.filter(u => u.role === 'teacher'), parents = users.filter(u => u.role === 'parent');
  const opts = (list, sel) => list.map(u => `<option value="${u.id}" ${u.id === sel ? 'selected' : ''}>${esc(u.display_name || u.username)}</option>`).join('');
  $(target || '#app').innerHTML = `
  <div class="grid">
    <div class="card"><div class="muted">儿童档案</div><div class="stat">${stats.children}</div></div>
    <div class="card"><div class="muted">班级</div><div class="stat">${stats.classes}</div></div>
    <div class="card"><div class="muted">教师 / 家长账号</div><div class="stat">${stats.teachers} / ${stats.parents}</div></div>
    <div class="card"><div class="muted">本周（${stats.week_start} 起）评分完成率</div><div class="stat">${stats.week_completion_rate}%</div>
      <div class="muted">已填 ${stats.week_filled} / ${stats.week_total} 格 · 待确认建议 ${stats.pending_suggestions} 条</div></div>
  </div>

  <div class="card"><h2>儿童档案（${children.length}）</h2>
    <div class="row"><div><label>按姓名/编号搜索</label><input id="child-q" placeholder="输入姓名或档案编号" oninput="filterChildren()"></div>
    <div><label>按班级筛选</label><select id="child-class-filter" onchange="filterChildren()">
      <option value="">全部班级</option>${classes.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}
      <option value="none">未分班</option></select></div></div>
    <div class="grid" id="child-grid">${children.map(c => `<div class="child-item" data-name="${esc(c.name)}" data-code="${esc(c.code)}" data-class="${c.class_id || 'none'}" onclick="openChild(${c.id})">
      ${avatarHtml(c.name)}<div class="child-main">
      <b>${esc(c.name)}</b> <span class="badge">${esc(c.code)}</span><br>
      <span class="muted">${esc(c.class_name || '未分班')} · ${esc(c.diagnosis_category || '')}</span></div></div>`).join('') || '<p class="muted empty">暂无档案</p>'}</div>
    <p class="muted" id="child-filter-count"></p>
    <h3>CSV 批量导入儿童名单（开学建档）</h3>
    <p class="muted">表头：档案编号,姓名,性别,出生日期,班级,家长账号,症状类别,发育阶段（班级不存在会自动创建；家长账号须先建好）。可粘贴内容或选择 CSV 文件。</p>
    <input type="file" id="import-file" accept=".csv,text/csv" onchange="loadImportFile()">
    <textarea id="import-csv" placeholder="档案编号,姓名,性别,出生日期,班级,家长账号,症状类别,发育阶段&#10;2026-001,示例儿童,女,2020-05-01,演示班一,parent1,语言发育迟缓,词组表达阶段"></textarea>
    <button onclick="importChildren()">开始导入</button>
    <div id="import-result"></div>
    <h3>新建儿童档案</h3>
    <div class="row"><div><label>档案编号*</label><input id="nc-code" placeholder="如 2026-001"></div>
    <div><label>姓名*</label><input id="nc-name"></div>
    <div><label>性别</label><input id="nc-gender"></div>
    <div><label>出生日期</label><input id="nc-birth" type="date"></div></div>
    <div class="row"><div><label>班级</label><select id="nc-class"><option value="">未分班</option>${classes.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div>
    <div><label>绑定家长</label><select id="nc-parent"><option value="">未绑定</option>${opts(parents)}</select></div>
    <div><label>症状类别</label><input id="nc-cat"></div>
    <div><label>发育阶段</label><input id="nc-stage"></div></div>
    <button onclick="createChild()">建档</button>
  </div>

  <div class="card"><h2>班级管理</h2>
    <div class="table-wrap"><table><tr><th>班级</th><th>负责教师</th><th>儿童数</th><th>调整教师</th></tr>
    ${classes.map(c => `<tr><td>${esc(c.name)}</td><td>${esc(c.teacher_name || '未分配')}</td><td>${c.child_count}</td>
      <td><select id="cls-teacher-${c.id}"><option value="">未分配</option>${opts(teachers, c.teacher_id)}</select>
      <button class="secondary" onclick="updateClass(${c.id})">保存</button></td></tr>`).join('')}</table></div>
    <div class="row"><div><label>新班级名称</label><input id="ncls-name"></div>
    <div><label>负责教师</label><select id="ncls-teacher"><option value="">未分配</option>${opts(teachers)}</select></div></div>
    <button onclick="createClass()">新建班级</button>
  </div>

  <div class="card"><h2>用户管理</h2>
    <div class="table-wrap"><table><tr><th>用户名</th><th>姓名</th><th>角色</th><th>操作</th></tr>
    ${users.map(u => `<tr><td>${esc(u.username)}</td><td>${esc(u.display_name)}</td><td>${roleName[u.role]}</td>
      <td><button class="secondary" onclick="resetPassword(${u.id},'${esc(u.username)}')">重置密码</button></td></tr>`).join('')}</table></div>
    <h3>新建账号</h3>
    <div class="row"><div><label>用户名</label><input id="nu-username"></div>
    <div><label>姓名</label><input id="nu-display"></div>
    <div><label>角色</label><select id="nu-role"><option value="teacher">教师</option><option value="parent">家长</option><option value="admin">管理员</option></select></div>
    <div><label>初始密码（至少8位）</label><input id="nu-password" type="text"></div></div>
    <button onclick="createUser()">创建账号</button>
  </div>

  <div class="card"><h2>审计日志（最近 200 条）</h2>
    <div class="table-wrap"><table><tr><th>时间</th><th>用户</th><th>操作</th><th>详情</th></tr>
    ${logs.map(l => `<tr><td>${esc(l.created_at)}</td><td>${esc(l.username)}</td><td>${esc(l.action)}</td><td>${esc(l.detail)}</td></tr>`).join('')}</table></div>
  </div>`;
}
function filterChildren() {
  const q = val('child-q'), cls = document.getElementById('child-class-filter').value;
  let shown = 0;
  document.querySelectorAll('#child-grid .child-item').forEach(el => {
    const ok = (!q || el.dataset.name.includes(q) || el.dataset.code.includes(q)) && (!cls || el.dataset.class === cls);
    el.style.display = ok ? '' : 'none'; if (ok) shown++;
  });
  $('#child-filter-count').textContent = `显示 ${shown} 名儿童`;
}
function loadImportFile() {
  const f = document.getElementById('import-file').files[0]; if (!f) return;
  const reader = new FileReader();
  reader.onload = () => { document.getElementById('import-csv').value = reader.result; };
  reader.readAsText(f, 'utf-8');
}
async function importChildren() {
  try {
    const r = await api('POST', '/api/children/import', { csv: document.getElementById('import-csv').value });
    $('#import-result').innerHTML = `<p><b>导入完成：成功 ${r.success} / 共 ${r.total} 行，失败 ${r.failed} 行</b>
      ${r.created_classes.length ? `；自动新建班级：${r.created_classes.map(esc).join('、')}（记得给班级分配教师）` : ''}</p>
      <div class="table-wrap"><table><tr><th>行号</th><th>编号</th><th>姓名</th><th>结果</th></tr>
      ${r.results.map(x => `<tr><td>${x.row}</td><td>${esc(x.code)}</td><td>${esc(x.name)}</td>
        <td>${x.ok ? '<span class="badge">成功</span>' : `<span class="badge warn">失败：${esc(x.error)}</span>`}</td></tr>`).join('')}
      </table></div>
      <button class="secondary" onclick="goView('system')">刷新档案列表</button>`;
    toast(`导入成功 ${r.success} 行`);
  } catch (e) { toast(e.message); }
}
async function createChild() {
  try { await api('POST', '/api/children', { code: val('nc-code'), name: val('nc-name'), gender: val('nc-gender'),
    birth_date: val('nc-birth'), class_id: val('nc-class') || null, parent_id: val('nc-parent') || null,
    diagnosis_category: val('nc-cat'), developmental_stage: val('nc-stage') }); toast('建档成功'); goView('system'); }
  catch (e) { toast(e.message); }
}
async function createClass() {
  try { await api('POST', '/api/classes', { name: val('ncls-name'), teacher_id: val('ncls-teacher') || null }); toast('班级已创建'); goView('system'); }
  catch (e) { toast(e.message); }
}
async function updateClass(id) {
  try { await api('PUT', '/api/classes/' + id, { teacher_id: document.getElementById('cls-teacher-' + id).value || null }); toast('已保存'); goView('system'); }
  catch (e) { toast(e.message); }
}
async function createUser() {
  try { await api('POST', '/api/users', { username: val('nu-username'), display_name: val('nu-display'),
    role: val('nu-role'), password: document.getElementById('nu-password').value }); toast('账号已创建'); goView('system'); }
  catch (e) { toast(e.message); }
}
async function resetPassword(id, username) {
  const p = prompt(`为 ${username} 设置新密码（至少 8 位），请当面告知本人并要求其登录后修改：`);
  if (!p) return;
  try { await api('POST', `/api/users/${id}/reset-password`, { password: p }); toast('密码已重置'); } catch (e) { toast(e.message); }
}

// ---------- Child list / detail ----------
async function renderChildList() {
  const children = await api('GET', '/api/children');
  $('#app').innerHTML = `<div class="card"><h2>${me.role === 'teacher' ? '本班儿童' : '我的孩子'}</h2>
    <div class="grid">${children.map(c => `<div class="child-item" onclick="openChild(${c.id})">
      ${avatarHtml(c.name)}<div class="child-main">
      <b>${esc(c.name)}</b> <span class="badge">${esc(c.code)}</span><br>
      <span class="muted">${esc(c.class_name || '')} · ${esc(c.developmental_stage || '')}</span></div></div>`).join('')
      || '<p class="muted empty">暂无可访问的儿童档案，请联系管理员分配班级/绑定。</p>'}</div></div>`;
}
let currentChild = null, currentWeek = mondayStr(), currentMonth = todayStr().slice(0, 7);
const TAG_GROUPS = [
  { field: 'emotion', label: '情绪状态', options: ['开心', '平稳', '兴奋', '烦躁', '哭闹', '疲倦'] },
  { field: 'cooperation', label: '配合度', options: ['主动配合', '提示后配合', '部分配合', '抗拒'] },
  { field: 'highlight', label: '进步亮点', options: ['主动表达', '独立完成', '眼神接触增加', '轮流等待进步', '新词/新动作'] },
  { field: 'follow_up', label: '需跟进问题', options: ['发音不清', '注意力短', '情绪波动', '手部精细弱', '需家长配合练习'] },
];
const selectedTags = {};
function toggleTag(field, value, el) {
  if (selectedTags[field] === value) { delete selectedTags[field]; el.classList.remove('on'); }
  else {
    selectedTags[field] = value;
    el.parentElement.querySelectorAll('.chip').forEach(x => x.classList.remove('on'));
    el.classList.add('on');
  }
}
async function openChild(id) {
  currentChild = await api('GET', '/api/children/' + id);
  renderChildDetail();
}
async function renderChildDetail() {
  const c = currentChild;
  const [plans, records, suggestions, practice, messages, monthly, templates] = await Promise.all([
    api('GET', `/api/children/${c.id}/plans?week_start=${currentWeek}`),
    api('GET', `/api/children/${c.id}/records`),
    api('GET', `/api/children/${c.id}/suggestions`),
    api('GET', `/api/children/${c.id}/home-practice`),
    api('GET', `/api/children/${c.id}/messages`),
    api('GET', `/api/children/${c.id}/monthly-summary?month=${currentMonth}`),
    me.role === 'parent' ? Promise.resolve([]) : api('GET', '/api/goal-templates')]);
  const repliesOf = id => messages.filter(m => m.parent_message_id === id);
  const topMessages = messages.filter(m => !m.parent_message_id);
  const canEdit = me.role !== 'parent';
  const scoreOpts = v => ['', 0, 1, 2, 3].map(x => `<option value="${x}" ${String(v ?? '') === String(x) ? 'selected' : ''}>${x === '' ? '—' : x}</option>`).join('');
  const dayNames = ['周一', '周二', '周三', '周四', '周五'], dayFields = ['mon', 'tue', 'wed', 'thu', 'fri'];
  const trend = dayFields.map((d, i) => {
    const vals = plans.map(p => p[d]).filter(v => v !== null);
    const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    return `<div class="bar-row"><span style="width:36px">${dayNames[i]}</span>
      <div class="bar" style="width:${avg === null ? 2 : avg / 3 * 180}px"></div>
      <span>${avg === null ? '未记录' : avg.toFixed(2)}</span></div>`;
  }).join('');
  $('#app').innerHTML = `
  <button class="secondary" onclick="renderHome()">← 返回</button>
  <div class="card"><div class="row" style="align-items:center;flex-wrap:nowrap">
    ${avatarHtml(c.name, 'lg')}<div style="flex:1;min-width:0">
    <h2 style="margin:0">${esc(c.name)} <span class="badge">${esc(c.code)}</span>
    <span class="muted">${esc(c.class_name || '未分班')}</span></h2></div></div>
    <p class="muted">一生一档 · 档案完整度 ${c.completeness ?? '—'}% ·
    课程 ${c.course_summary ? c.course_summary.course_count : 0} 门 ·
    剩余课时 ${c.course_summary ? c.course_summary.remaining_lessons : 0}</p>
    <div class="progress"><div style="width:${c.completeness || 0}%"></div></div>
    <div class="row"><div><label>症状类别</label><input id="f-cat" value="${esc(c.diagnosis_category)}"></div>
    <div><label>发育阶段</label><input id="f-stage" value="${esc(c.developmental_stage)}"></div>
    <div><label>性别</label><input id="f-gender" value="${esc(c.gender)}"></div>
    <div><label>出生日期</label><input id="f-birth" type="date" value="${esc(c.birth_date)}"></div></div>
    <label>能力情况</label><textarea id="f-abilities">${esc(c.abilities)}</textarea>
    <label>行为习惯</label><textarea id="f-habits">${esc(c.habits)}</textarea>
    <label>家长期望</label><textarea id="f-expect">${esc(c.parent_expectations)}</textarea>
    ${canEdit ? `<div class="row"><div><label>能力标签（逗号分隔）</label><input id="f-tags" value="${esc(c.ability_tags || '')}" placeholder="如：语言表达,生活自理"></div>
    <div><label>当前训练重点</label><input id="f-focus" value="${esc(c.training_focus || '')}"></div>
    <div><label>档案状态</label><select id="f-status">${['在读','暂停','结业'].map(x => `<option ${c.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div></div>
    <label>教师备注（家长可见范围外请勿填写敏感信息）</label><textarea id="f-notes">${esc(c.notes)}</textarea>` : ''}
    <button onclick="saveProfile()">${me.role === 'parent' ? '保存孩子基本情况' : '保存档案'}</button>
  </div>

  <div class="card"><h2>周计划（个别化康复计划）</h2>
    <div class="row"><div><label>周起始（周一）</label><input id="week" type="date" value="${currentWeek}" onchange="changeWeek()"></div></div>
    ${canEdit ? `<button class="secondary" onclick="copyLastWeek()">一键复制上周计划到本周（评分清空）</button>` : ''}
    <p class="muted">评分：3 独立完成 · 2 监督或口头提示 · 1 部分身体协助 · 0 不会 · 留空表示未记录</p>
    <h3>本周评分趋势（各服务项目平均）</h3>${trend}
    <div class="table-wrap"><table><tr><th>服务内容</th><th>康复目标</th>${dayNames.map(d => `<th>${d}</th>`).join('')}<th>教师总结</th>${canEdit ? '<th>操作</th>' : ''}</tr>
    ${plans.map(p => `<tr>
      <td>${canEdit ? `<input id="plan-service-${p.id}" value="${esc(p.service_content)}">` : esc(p.service_content)}</td>
      <td>${canEdit ? `<input id="plan-goal-${p.id}" value="${esc(p.goal)}">` : esc(p.goal)}</td>
      ${dayFields.map(d => `<td>${canEdit ? `<select class="score" id="plan-${d}-${p.id}">${scoreOpts(p[d])}</select>` : (p[d] === null ? '—' : p[d])}</td>`).join('')}
      <td>${canEdit ? `<input id="plan-summary-${p.id}" value="${esc(p.teacher_summary)}">` : esc(p.teacher_summary)}</td>
      ${canEdit ? `<td><button class="secondary" onclick="savePlan(${p.id})">保存</button>
        <div class="batch-score"><select id="batch-${p.id}"><option value="3">整行 3</option><option value="2">整行 2</option>
        <option value="1">整行 1</option><option value="0">整行 0</option></select>
        <button class="secondary" onclick="batchScore(${p.id})">整行设分</button></div>
        <button class="secondary" onclick="saveAsTemplate(${p.id})">存为我的模板</button>
        <button class="danger" onclick="deletePlan(${p.id})">删除</button></td>` : ''}
    </tr>`).join('') || '<tr><td colspan="9" class="muted">本周暂无计划</td></tr>'}</table></div>
    ${canEdit ? `<h3>从模板库一键套用</h3>
    <div class="row"><div><label>常用康复目标模板（套用后可改字）</label>
    <select id="template-select">${templates.map(t => `<option value="${t.id}">[${esc(t.category)}] ${esc(t.service_content)} · ${esc(t.goal)}${t.is_preset ? '' : '（我的）'}</option>`).join('')}</select></div></div>
    <button onclick="applyTemplate()">套用模板新增一行</button>
    <h3>手动新增计划行</h3>
    <div class="row"><div><label>服务内容</label><input id="np-service" placeholder="如：语言训练"></div>
    <div><label>康复目标</label><input id="np-goal"></div></div>
    <button onclick="addPlan()">新增</button>
    <button class="secondary" onclick="saveNewAsTemplate()">把上面目标存为我的模板</button>` : ''}
    <div style="margin-top:10px">
      <a href="/api/children/${c.id}/export.csv?week_start=${currentWeek}"><button class="secondary">导出本周 CSV</button></a>
      <a href="/api/children/${c.id}/print?week_start=${currentWeek}" target="_blank"><button class="secondary">打印版周计划</button></a>
    </div>
  </div>

  <div class="card"><h2>每日记录</h2>
    ${canEdit ? `<div class="row"><div><label>日期</label><input id="rec-date" type="date" value="${todayStr()}"></div>
    <div><label>课程类型</label><select id="rec-course">${courseTypeOpts('语言训练')}</select></div>
    <div><label>配合度（1-5）</label><select id="rec-level"><option value="">不填</option><option>5</option><option>4</option><option>3</option><option>2</option><option>1</option></select></div></div>
    ${TAG_GROUPS.map(g => `<label>${g.label}（点选，可不打字）</label>
      <div class="chips">${g.options.map(o => `<button type="button" class="chip" onclick="toggleTag('${g.field}','${o}',this)">${o}</button>`).join('')}</div>`).join('')}
    <label>补充记录（可留空，只点标签也能保存）</label><textarea id="rec-content" placeholder="如：今天主动说了两次“要水”"></textarea>
    <button onclick="addRecord()">添加记录</button>` : ''}
    ${records.map(r => `<p><b>${esc(r.record_date)}</b>
      ${[r.emotion, r.cooperation, r.highlight, r.follow_up].filter(Boolean).map(t => `<span class="badge grey">${esc(t)}</span>`).join(' ')}
      <br>${esc(r.content)}</p>`).join('') || '<p class="muted empty">暂无记录</p>'}
  </div>

  <div class="card"><h2>家庭练习打卡</h2>
    ${me.role === 'parent' ? `<div class="row"><div><label>练习日期</label><input id="hp-date" type="date" value="${todayStr()}"></div></div>
    <label>练习内容</label><textarea id="hp-content" placeholder="如：亲子跟读双音节词 10 分钟"></textarea>
    <label>孩子表现简述</label><textarea id="hp-performance" placeholder="如：能跟读，主动表达了两次"></textarea>
    <button onclick="addHomePractice()">提交打卡</button>` : '<p class="muted">家长提交的家庭练习会显示在这里。</p>'}
    ${practice.map(p => `<p><b>${esc(p.practice_date)}</b> ${esc(p.content)}${p.performance ? `<br><span class="muted">表现：${esc(p.performance)}</span>` : ''}</p>`).join('') || '<p class="muted empty">暂无打卡</p>'}
  </div>

  <div class="card"><h2>家校留言</h2>
    ${topMessages.map(m => `<div class="msg">
      <p><span class="badge ${m.author_role === 'parent' ? '' : 'grey'}">${roleName[m.author_role] || ''}</span>
      <b>${esc(m.author_name || '')}</b> <span class="muted">${esc(m.created_at)}</span><br>${esc(m.content)}</p>
      ${repliesOf(m.id).map(r => `<p class="msg-reply"><span class="badge grey">${roleName[r.author_role] || ''}</span>
        <b>${esc(r.author_name || '')}</b> <span class="muted">${esc(r.created_at)}</span><br>${esc(r.content)}</p>`).join('')}
      <div class="row"><div><input id="reply-${m.id}" placeholder="${me.role === 'parent' ? '补充回复…' : '回复家长…'}"></div></div>
      <button class="secondary" onclick="replyMessage(${m.id})">回复</button>
    </div>`).join('') || '<p class="muted empty">暂无留言</p>'}
    <label>${me.role === 'parent' ? '向老师提问/留言' : '给家长留言'}</label>
    <textarea id="msg-content" placeholder="${me.role === 'parent' ? '如：这周在家重点练什么？' : '如：本周请在家多练跟读'}"></textarea>
    <button onclick="addMessage()">发送留言</button>
  </div>

  <div class="card"><h2>月度成长小结</h2>
    <div class="row"><div><label>月份</label><input id="month" type="month" value="${currentMonth}" onchange="changeMonth()"></div></div>
    <p>本月每日记录 <b>${monthly.record_count}</b> 条 · 家庭打卡 <b>${monthly.home_practice_count}</b> 次 · 已确认建议 <b>${monthly.confirmed_suggestions}</b> 条</p>
    <div class="table-wrap"><table><tr><th>服务内容</th><th>康复目标</th><th>评分均值</th><th>趋势</th><th>各周均值</th></tr>
    ${monthly.goals.map(g => `<tr><td>${esc(g.service_content)}</td><td>${esc(g.goal)}</td>
      <td>${g.avg === null ? '未记录' : g.avg}</td><td>${esc(g.trend)}</td>
      <td>${g.weekly.map(w => `${esc(w.week_start)}：${w.avg === null ? '—' : w.avg}`).join('<br>')}</td></tr>`).join('')
      || '<tr><td colspan="5" class="muted">本月暂无周计划</td></tr>'}</table></div>
    ${monthly.teacher_summaries.length ? `<h3>教师总结汇总</h3>${monthly.teacher_summaries.map(t => `<p>${esc(t.week_start)} 起：${esc(t.summary)}</p>`).join('')}` : ''}
    ${monthly.highlights.length ? `<p><b>进步亮点：</b>${monthly.highlights.map(esc).join('；')}</p>` : ''}
    ${monthly.follow_ups.length ? `<p><b>需跟进：</b>${monthly.follow_ups.map(esc).join('；')}</p>` : ''}
    <a href="/api/children/${c.id}/monthly-summary/print?month=${currentMonth}" target="_blank"><button class="secondary">打印版月度小结</button></a>
  </div>

  <div class="card"><h2>${me.role === 'parent' ? '老师确认的每日建议' : '智能建议草稿（须教师确认后家长才可见）'}</h2>
    ${canEdit ? `<button onclick="generateSuggestion()">生成建议草稿</button>
      <span class="muted">未配置智能接口时为规则生成并已标注；不做诊断，仅供教师参考。</span>` : ''}
    ${suggestions.map(s => `<div class="doc-item">
      <span class="badge ${s.status === 'confirmed' ? '' : 'warn'}">${{ draft: '草稿·待确认', confirmed: '已确认发送', withdrawn: '已撤回' }[s.status]}</span>
      <span class="badge grey">${s.source === 'ai' ? '智能生成' : s.source === 'manual' ? '教师手动' : '规则生成'}</span>
      <span class="muted">${esc(s.suggestion_date)}</span>
      ${canEdit && s.status !== 'confirmed' ? `<textarea id="sug-${s.id}">${esc(s.content)}</textarea>
        <button class="secondary" onclick="editSuggestion(${s.id})">保存修改</button>
        <button onclick="confirmSuggestion(${s.id})">确认发送给家长</button>` : `<pre>${esc(s.content)}</pre>`}
      ${canEdit && s.status === 'confirmed' ? `<button class="danger" onclick="withdrawSuggestion(${s.id})">撤回</button>` : ''}
    </div>`).join('') || '<p class="muted empty">暂无建议</p>'}
  </div>`;
}
function changeWeek() { currentWeek = document.getElementById('week').value || mondayStr(); renderChildDetail(); }
async function saveProfile() {
  const body = { diagnosis_category: val('f-cat'), developmental_stage: val('f-stage'), gender: val('f-gender'),
    birth_date: val('f-birth'), abilities: val('f-abilities'), habits: val('f-habits'), parent_expectations: val('f-expect') };
  if (me.role !== 'parent') { body.notes = val('f-notes'); body.ability_tags = val('f-tags');
    body.training_focus = val('f-focus'); body.status = val('f-status'); }
  try { await api('PUT', '/api/children/' + currentChild.id, body); toast('已保存'); openChild(currentChild.id); }
  catch (e) { toast(e.message); }
}
async function addPlan() {
  try { await api('POST', `/api/children/${currentChild.id}/plans`,
    { week_start: currentWeek, service_content: val('np-service'), goal: val('np-goal') }); toast('已新增'); renderChildDetail(); }
  catch (e) { toast(e.message); }
}
async function savePlan(id) {
  const g = x => document.getElementById(x).value;
  try { await api('PUT', `/api/children/${currentChild.id}/plans/${id}`, { week_start: currentWeek,
    service_content: g('plan-service-' + id), goal: g('plan-goal-' + id), teacher_summary: g('plan-summary-' + id),
    mon: g('plan-mon-' + id), tue: g('plan-tue-' + id), wed: g('plan-wed-' + id), thu: g('plan-thu-' + id), fri: g('plan-fri-' + id) });
    toast('周计划已保存'); renderChildDetail(); }
  catch (e) { toast(e.message); }
}
async function deletePlan(id) {
  if (!confirm('确定删除这一行周计划？')) return;
  await api('DELETE', `/api/children/${currentChild.id}/plans/${id}`); renderChildDetail();
}
async function addRecord() {
  try { await api('POST', `/api/children/${currentChild.id}/records`,
    { record_date: val('rec-date'), content: val('rec-content'),
      course_type: val('rec-course'), cooperation_level: val('rec-level') || null, ...selectedTags });
    Object.keys(selectedTags).forEach(k => delete selectedTags[k]);
    toast('记录已添加'); renderChildDetail(); }
  catch (e) { toast(e.message); }
}
async function copyLastWeek() {
  try {
    const r = await api('POST', `/api/children/${currentChild.id}/plans/copy-last-week`, { week_start: currentWeek });
    toast(`已复制上周 ${r.copied} 行计划，评分已清空`); renderChildDetail();
  } catch (e) {
    if (/已有/.test(e.message) && confirm(e.message + '\n确定要追加复制吗？')) {
      const r = await api('POST', `/api/children/${currentChild.id}/plans/copy-last-week`, { week_start: currentWeek, force: true });
      toast(`已追加复制 ${r.copied} 行`); renderChildDetail();
    } else toast(e.message);
  }
}
async function batchScore(id) {
  const score = Number(document.getElementById('batch-' + id).value);
  try { await api('POST', `/api/children/${currentChild.id}/plans/${id}/batch-score`, { score });
    toast(`整行已设为 ${score} 分，可逐日微调后保存`); renderChildDetail(); }
  catch (e) { toast(e.message); }
}
async function applyTemplate() {
  try { await api('POST', `/api/children/${currentChild.id}/plans/from-template`,
    { template_id: Number(document.getElementById('template-select').value), week_start: currentWeek });
    toast('已套用模板，可改字后保存'); renderChildDetail(); }
  catch (e) { toast(e.message); }
}
async function saveAsTemplate(planId) {
  const g = x => document.getElementById(x).value.trim();
  try { await api('POST', '/api/goal-templates',
    { category: '我的模板', service_content: g('plan-service-' + planId), goal: g('plan-goal-' + planId) });
    toast('已存为我的模板'); renderChildDetail(); }
  catch (e) { toast(e.message); }
}
async function saveNewAsTemplate() {
  try { await api('POST', '/api/goal-templates',
    { category: '我的模板', service_content: val('np-service'), goal: val('np-goal') });
    toast('已存为我的模板'); renderChildDetail(); }
  catch (e) { toast(e.message); }
}
async function addHomePractice() {
  try { await api('POST', `/api/children/${currentChild.id}/home-practice`,
    { practice_date: val('hp-date'), content: val('hp-content'), performance: val('hp-performance') });
    toast('打卡已提交，老师能看到了'); renderChildDetail(); }
  catch (e) { toast(e.message); }
}
async function addMessage() {
  try { await api('POST', `/api/children/${currentChild.id}/messages`, { content: val('msg-content') });
    toast('留言已发送'); renderChildDetail(); }
  catch (e) { toast(e.message); }
}
async function replyMessage(id) {
  try { await api('POST', `/api/children/${currentChild.id}/messages`,
    { content: val('reply-' + id), parent_message_id: id });
    toast('回复已发送'); renderChildDetail(); }
  catch (e) { toast(e.message); }
}
function changeMonth() { currentMonth = document.getElementById('month').value || todayStr().slice(0, 7); renderChildDetail(); }
async function generateSuggestion() {
  try { await api('POST', `/api/children/${currentChild.id}/suggestions/generate`, { week_start: currentWeek });
    toast('草稿已生成，请审核后确认发送'); renderChildDetail(); }
  catch (e) { toast(e.message); }
}
async function editSuggestion(id) {
  await api('PUT', `/api/children/${currentChild.id}/suggestions/${id}`, { content: document.getElementById('sug-' + id).value });
  toast('已保存修改'); renderChildDetail();
}
async function confirmSuggestion(id) {
  await api('POST', `/api/children/${currentChild.id}/suggestions/${id}/confirm`); toast('已发送，家长可见'); renderChildDetail();
}
async function withdrawSuggestion(id) {
  await api('POST', `/api/children/${currentChild.id}/suggestions/${id}/withdraw`); toast('已撤回'); renderChildDetail();
}

// ---------- v1.2 七色光模块 ----------
const COURSE_TYPES = ['语言训练', '认知训练', '社交游戏', '生活自理', '感统训练', '行为训练', '沟通训练', '其他'];
const courseTypeOpts = sel => COURSE_TYPES.map(t => `<option ${t === sel ? 'selected' : ''}>${t}</option>`).join('');
const weekdayName = w => ['—', '周一', '周二', '周三', '周四', '周五', '周六'][w] || '未排课';
let navView = 'workbench';
function navItems() {
  const staff = [['workbench', '工作台'], ['children', '儿童档案'], ['quick', '快速归档'], ['records', '课堂记录'],
    ['courses', '课表与课时'], ['plans', '方案与发布'], ['growth', '成长报告']];
  if (me.role === 'admin') staff.push(['people', '人员台账'], ['system', '系统管理']);
  if (me.role === 'parent') return [['workbench', '工作台'], ['children', '儿童档案'], ['plans', '方案与发布'], ['growth', '成长报告']];
  return staff;
}
function renderNav() {
  const el = document.getElementById('mainnav');
  if (!el) return;
  el.innerHTML = me ? navItems().map(([k, label]) =>
    `<button class="nav-btn ${navView === k ? 'on' : ''}" onclick="goView('${k}')" aria-label="${label}">${navIcon(k)}<span>${label}</span></button>`).join('') : '';
  const onBtn = el.querySelector('.nav-btn.on');
  if (onBtn) onBtn.scrollIntoView({ block: 'nearest', inline: 'center' });
}
function goView(view) {
  navView = view; renderNav(); window.scrollTo(0, 0);
  ({ workbench: renderWorkbench, children: renderChildrenView, quick: renderQuickArchive,
     records: renderClassRecords, courses: renderCourses, plans: renderPlansPublish,
     growth: renderGrowth, people: renderPeople, system: renderSystem }[view] || renderWorkbench)();
}

async function renderWorkbench() {
  const w = await api('GET', '/api/workbench');
  const o = w.overview;
  $('#app').innerHTML = `
  <div class="card"><h2>工作台 · ${me.role === 'admin' ? '全局总览' : me.role === 'teacher' ? '本班总览' : '我的孩子'}（${w.date}）</h2>
    <div class="steps">${w.steps.map((s, i) => `<span class="step">${i + 1}. ${esc(s)}</span>`).join('<span class="step-arrow">→</span>')}</div>
    <div class="grid" style="margin-top:12px">
      <div class="todo-stat"><div class="stat">${o.children}</div><div class="muted">儿童档案</div></div>
      <div class="todo-stat"><div class="stat">${o.classes}</div><div class="muted">班级</div></div>
      ${o.teachers !== null ? `<div class="todo-stat"><div class="stat">${o.teachers} / ${o.parents}</div><div class="muted">教师 / 家长</div></div>` : ''}
      <div class="todo-stat"><div class="stat">${o.records_today}</div><div class="muted">今日已归档</div></div>
      <div class="todo-stat"><div class="stat">${o.week_completion_rate}%</div><div class="muted">本周评分完成率</div></div>
      <div class="todo-stat"><div class="stat">${o.pending_suggestions}</div><div class="muted">方案草稿待审核</div></div>
      <div class="todo-stat"><div class="stat">${o.published_plans}</div><div class="muted">已发布方案</div></div>
      <div class="todo-stat"><div class="stat">${o.renewal_alerts}</div><div class="muted">课时续费提醒</div></div>
    </div>
    ${me.role !== 'parent' ? `<h3>待办事项</h3>
    <p>今日未写课堂记录 <b>${w.todos.missing_records.length}</b> 名 ·
       方案草稿待审核 <b>${w.todos.pending_suggestions}</b> 条 ·
       家长留言待回复 <b>${w.todos.unreplied_messages}</b> 条</p>
    ${w.todos.missing_records.map(c => `<div class="todo-item" onclick="openChild(${c.id})">
      ${avatarHtml(c.name, 'sm')}<div class="todo-main"><b>${esc(c.name)}</b>
      <span class="badge">${esc(c.code)}</span> <span class="muted">${esc(c.class_name || '')} · 今日未归档</span></div>
      <span class="todo-go">去录入 →</span></div>`).join('')}
    ${w.todos.renewal_alerts.length ? `<h3>续费提醒（剩余课时 ≤ 5）</h3>
      ${w.todos.renewal_alerts.map(c => `<p><span class="badge warn">剩余 ${c.remaining_lessons} 课时</span>
        ${esc(c.child_name)}（${esc(c.child_code)}）· ${esc(c.course_type)}</p>`).join('')}` : ''}` : ''}
    <h3>最近课堂动态</h3>
    ${w.recent_records.map(r => `<p><b>${esc(r.record_date)}</b> ${esc(r.child_name)}
      ${r.course_type ? `<span class="badge">${esc(r.course_type)}</span>` : ''}
      ${r.micro_progress ? `<span class="badge grey">${esc(r.micro_progress)}</span>` : ''}<br>${esc(r.content)}</p>`).join('')
      || '<p class="muted empty">暂无课堂记录</p>'}
  </div>`;
}

async function renderChildrenView() {
  const [children, classes] = await Promise.all([api('GET', '/api/children'), api('GET', '/api/classes')]);
  window._childrenCache = children;
  $('#app').innerHTML = `<div class="card"><h2>儿童档案（${children.length}）</h2>
    <div class="row"><div><label>搜索姓名/编号</label><input id="cv-q" oninput="filterChildrenView()"></div>
    <div><label>班级</label><select id="cv-class" onchange="filterChildrenView()"><option value="">全部班级</option>
      ${classes.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}<option value="none">未分班</option></select></div>
    <div><label>状态</label><select id="cv-status" onchange="filterChildrenView()"><option value="">全部状态</option>
      <option>在读</option><option>暂停</option><option>结业</option></select></div></div>
    <div class="grid" id="cv-grid" style="margin-top:12px"></div></div>
    ${me.role === 'admin' ? '<p class="muted">新建档案、CSV 批量导入、班级与账号管理在「系统管理」中。</p>' : ''}`;
  filterChildrenView();
}
function filterChildrenView() {
  const q = val('cv-q'), cls = document.getElementById('cv-class').value, st = document.getElementById('cv-status').value;
  const list = (window._childrenCache || []).filter(c =>
    (!q || c.name.includes(q) || c.code.includes(q)) &&
    (!cls || String(c.class_id || 'none') === cls) && (!st || c.status === st));
  document.getElementById('cv-grid').innerHTML = list.map(c => `
    <div class="child-item" onclick="openChild(${c.id})">
      ${avatarHtml(c.name)}<div class="child-main">
      <b>${esc(c.name)}</b> <span class="badge">${esc(c.code)}</span>
      <span class="badge ${c.status === '在读' ? '' : 'grey'}">${esc(c.status || '在读')}</span><br>
      <span class="muted">${esc(c.class_name || '未分班')}${c.age !== null && c.age !== undefined ? ' · ' + c.age + '岁' : ''}
      · ${esc(c.developmental_stage || '')}</span><br>
      ${(c.tags || []).map(t => `<span class="badge grey">${esc(t)}</span>`).join(' ')}
      ${c.training_focus ? `<br><span class="muted">训练重点：${esc(c.training_focus)}</span>` : ''}
      <div class="progress"><div style="width:${c.completeness}%"></div></div>
      <span class="muted">档案完整度 ${c.completeness}% · 课程 ${c.course_summary.course_count} 门 ·
      剩余课时 ${c.course_summary.remaining_lessons}</span><br>
      <span class="todo-go">进入一生一档 →</span></div></div>`).join('')
    || '<p class="muted empty">没有符合条件的儿童档案</p>';
}

async function renderQuickArchive() {
  const children = await api('GET', '/api/children');
  window._quickToken = 'qa-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
  $('#app').innerHTML = `<div class="card"><h2>快速归档（批量课堂记录）</h2>
    <p class="muted">一节课勾选多名孩子，填一次统一说明，一次生成多条课堂记录；每名孩子可单独补一句微小进步。重复点击不会重复写入。</p>
    <div class="row"><div><label>日期</label><input id="qa-date" type="date" value="${todayStr()}"></div>
    <div><label>课程类型</label><select id="qa-course">${courseTypeOpts('语言训练')}</select></div>
    <div><label>配合度评分（1-5）</label><select id="qa-level"><option value="">不填</option>
      <option value="5">5 主动配合</option><option value="4">4 提示后配合</option>
      <option value="3">3 部分配合</option><option value="2">2 较少配合</option><option value="1">1 抗拒</option></select></div></div>
    <label>统一表现说明</label><textarea id="qa-content" placeholder="如：本节课练习双音节词跟读，整体配合较好"></textarea>
    <label>统一微小进步（可留空）</label><input id="qa-micro" placeholder="如：主动表达次数增加">
    <h3>勾选孩子（${children.length}）</h3>
    ${children.map(c => `<div class="qa-row">
      <label class="qa-check"><input type="checkbox" class="qa-child" value="${c.id}">
      ${avatarHtml(c.name, 'sm')}<b>${esc(c.name)}</b> <span class="badge">${esc(c.code)}</span>
      <span class="muted">${esc(c.class_name || '')}</span></label>
      <input id="qa-override-${c.id}" placeholder="该孩子单独的微小进步（可留空）"></div>`).join('')
      || '<p class="muted empty">暂无可归档的儿童</p>'}
    <button id="qa-submit" onclick="submitQuickArchive()">一次生成课堂记录</button>
    <div id="qa-result"></div></div>`;
}
async function submitQuickArchive() {
  const ids = [...document.querySelectorAll('.qa-child:checked')].map(x => Number(x.value));
  if (!ids.length) return toast('请至少勾选一名孩子');
  const overrides = {};
  for (const id of ids) {
    const v = document.getElementById('qa-override-' + id).value.trim();
    if (v) overrides[id] = { micro_progress: v };
  }
  const btn = document.getElementById('qa-submit'); btn.disabled = true;
  try {
    const r = await api('POST', '/api/quick-archive', { record_date: val('qa-date'),
      course_type: val('qa-course'), content: val('qa-content'), micro_progress: val('qa-micro'),
      cooperation_level: val('qa-level') || null, child_ids: ids, overrides,
      client_token: window._quickToken });
    document.getElementById('qa-result').innerHTML = r.duplicate
      ? `<p><span class="badge warn">已提交过，未重复写入</span></p>`
      : `<p><span class="badge">已生成 ${r.created} 条课堂记录</span>
         <button class="secondary" onclick="goView('records')">查看课堂记录</button>
         <button class="secondary" onclick="renderQuickArchive()">再归档一节课</button></p>`;
    toast(r.duplicate ? '已提交过，未重复写入' : `已生成 ${r.created} 条记录`);
  } catch (e) { toast(e.message); btn.disabled = false; }
}

async function renderClassRecords() {
  const children = await api('GET', '/api/children');
  $('#app').innerHTML = `<div class="card"><h2>课堂记录</h2>
    <div class="row"><div><label>日期</label><input id="cr-date" type="date" onchange="loadClassRecords()"></div>
    <div><label>孩子</label><select id="cr-child" onchange="loadClassRecords()"><option value="">全部孩子</option>
      ${children.map(c => `<option value="${c.id}">${esc(c.name)}（${esc(c.code)}）</option>`).join('')}</select></div>
    <div><label>课程类型</label><select id="cr-course" onchange="loadClassRecords()"><option value="">全部课程</option>
      ${courseTypeOpts('')}</select></div></div>
    <div id="cr-list" style="margin-top:10px"></div></div>
    <div class="card"><h2>新增单条记录</h2>
    <div class="row"><div><label>孩子</label><select id="cr-new-child">
      ${children.map(c => `<option value="${c.id}">${esc(c.name)}（${esc(c.code)}）</option>`).join('')}</select></div>
    <div><label>日期</label><input id="cr-new-date" type="date" value="${todayStr()}"></div>
    <div><label>课程类型</label><select id="cr-new-course">${courseTypeOpts('语言训练')}</select></div>
    <div><label>配合度（1-5）</label><select id="cr-new-level"><option value="">不填</option>
      <option>5</option><option>4</option><option>3</option><option>2</option><option>1</option></select></div></div>
    <label>表现说明</label><textarea id="cr-new-content"></textarea>
    <label>微小进步</label><input id="cr-new-micro">
    <button onclick="addClassRecord()">添加记录</button></div>`;
  loadClassRecords();
}
async function loadClassRecords() {
  const qs = new URLSearchParams();
  if (val('cr-date')) qs.set('date', val('cr-date'));
  if (val('cr-child')) qs.set('child_id', val('cr-child'));
  if (val('cr-course')) qs.set('course_type', val('cr-course'));
  const rows = await api('GET', '/api/class-records?' + qs.toString());
  document.getElementById('cr-list').innerHTML = rows.map(r => `<p><b>${esc(r.record_date)}</b>
    ${esc(r.child_name)} <span class="badge">${esc(r.child_code)}</span>
    ${r.course_type ? `<span class="badge">${esc(r.course_type)}</span>` : ''}
    ${r.cooperation_level ? `<span class="badge grey">配合度 ${r.cooperation_level}/5</span>` : ''}
    ${r.teacher_name ? `<span class="muted">授课：${esc(r.teacher_name)}</span>` : ''}<br>
    ${esc(r.content)}${(r.micro_progress || r.highlight) ? `<br><span class="muted">微小进步：${esc(r.micro_progress || r.highlight)}</span>` : ''}</p>`).join('')
    || '<p class="muted empty">暂无符合条件的课堂记录</p>';
}
async function addClassRecord() {
  try {
    await api('POST', `/api/children/${val('cr-new-child')}/records`, { record_date: val('cr-new-date'),
      course_type: val('cr-new-course'), content: val('cr-new-content'),
      micro_progress: val('cr-new-micro'), highlight: val('cr-new-micro'),
      cooperation_level: val('cr-new-level') || null });
    toast('记录已添加'); loadClassRecords();
  } catch (e) { toast(e.message); }
}

async function renderCourses() {
  const children = await api('GET', '/api/children');
  window._courseChildren = children;
  $('#app').innerHTML = `<div class="card"><h2>课表与课时</h2>
    <div class="row"><div><label>按孩子筛选</label><select id="co-child" onchange="loadCourses()">
      <option value="">全部孩子</option>
      ${children.map(c => `<option value="${c.id}">${esc(c.name)}（${esc(c.code)}）</option>`).join('')}</select></div></div>
    <div id="co-list" style="margin-top:10px"></div>
    <h3>按周课表（周一至周六）</h3><div id="co-week" class="table-wrap"></div></div>
    <div class="card"><h2>登记课程</h2>
    <div class="row"><div><label>孩子</label><select id="co-new-child">
      ${children.map(c => `<option value="${c.id}">${esc(c.name)}（${esc(c.code)}）</option>`).join('')}</select></div>
    <div><label>课程类型</label><select id="co-new-type">${courseTypeOpts('语言训练')}</select></div>
    <div><label>总课时</label><input id="co-new-total" type="number" min="0" value="20"></div>
    <div><label>已上课时</label><input id="co-new-used" type="number" min="0" value="0"></div>
    <div><label>排课星期</label><select id="co-new-weekday"><option value="">未排课</option>
      ${[1,2,3,4,5,6].map(w => `<option value="${w}">${weekdayName(w)}</option>`).join('')}</select></div>
    <div><label>上课时间</label><input id="co-new-time" type="time"></div></div>
    <button onclick="addCourse()">登记课程</button></div>`;
  loadCourses();
}
async function loadCourses() {
  const qs = val('co-child') ? '?child_id=' + val('co-child') : '';
  const rows = await api('GET', '/api/courses' + qs);
  window._coursesCache = rows;
  document.getElementById('co-list').innerHTML = `<div class="table-wrap"><table>
    <tr><th>孩子</th><th>课程</th><th>教师</th><th>总/已上/剩余</th><th>排课</th><th>状态</th><th>操作</th></tr>
    ${rows.map(c => `<tr><td>${esc(c.child_name)}<br><span class="muted">${esc(c.child_code)}</span></td>
      <td>${esc(c.course_type)}</td><td>${esc(c.teacher_name || '未分配')}</td>
      <td>${c.total_lessons} / <input id="co-used-${c.id}" type="number" min="0" value="${c.used_lessons}" style="width:64px;display:inline-block">
      / <b class="${c.renewal_alert ? 'alert-text' : ''}">${c.remaining_lessons}</b>
      ${c.renewal_alert ? '<span class="badge warn">续费提醒</span>' : ''}</td>
      <td>${weekdayName(c.weekday)} ${esc(c.start_time || '')}</td><td>${esc(c.status)}</td>
      <td><button class="secondary" onclick="saveCourseUsed(${c.id})">保存已上</button>
      <button class="danger" onclick="deleteCourse(${c.id})">删除</button></td></tr>`).join('')
      || '<tr><td colspan="7" class="muted">暂无课程登记</td></tr>'}</table></div>`;
  const byDay = [1,2,3,4,5,6].map(w => rows.filter(c => c.weekday === w && c.status === '在读'));
  document.getElementById('co-week').innerHTML = `<table><tr>${[1,2,3,4,5,6].map(w => `<th>${weekdayName(w)}</th>`).join('')}</tr>
    <tr>${byDay.map(list => `<td>${list.map(c => `${esc(c.start_time || '')} ${esc(c.child_name)}<br><span class="muted">${esc(c.course_type)}</span>`).join('<hr>') || '<span class="muted">—</span>'}</td>`).join('')}</tr></table>`;
}
async function addCourse() {
  try {
    await api('POST', '/api/courses', { child_id: Number(val('co-new-child')), course_type: val('co-new-type'),
      total_lessons: Number(val('co-new-total')), used_lessons: Number(val('co-new-used')),
      weekday: val('co-new-weekday') || null, start_time: val('co-new-time') });
    toast('课程已登记'); loadCourses();
  } catch (e) { toast(e.message); }
}
async function saveCourseUsed(id) {
  const c = (window._coursesCache || []).find(x => x.id === id);
  try {
    await api('PUT', '/api/courses/' + id, { ...c, used_lessons: Number(document.getElementById('co-used-' + id).value) });
    toast('课时已更新'); loadCourses();
  } catch (e) { toast(e.message); }
}
async function deleteCourse(id) {
  if (!confirm('确定删除这条课程登记？')) return;
  await api('DELETE', '/api/courses/' + id); toast('已删除'); loadCourses();
}

const PLAN_KINDS = ['家庭训练方案', '档案小结', '阶段评估', 'IEP草稿', '每日建议'];
async function renderPlansPublish() {
  const children = await api('GET', '/api/children');
  $('#app').innerHTML = `<div class="card"><h2>方案与发布</h2>
    <p class="muted">${me.role === 'parent' ? '这里是老师审核确认后发布给您的方案与小结。'
      : '智能建议草稿须教师审核修改后发布，发布前家长不可见。'}</p>
    ${me.role !== 'parent' ? `<div class="row">
      <div><label>状态</label><select id="pp-status" onchange="loadPlansPublish()"><option value="">全部状态</option>
        <option value="draft">待审核草稿</option><option value="confirmed">已发布</option>
        <option value="withdrawn">已撤回</option></select></div>
      <div><label>类型</label><select id="pp-kind" onchange="loadPlansPublish()"><option value="">全部类型</option>
        ${PLAN_KINDS.map(k => `<option>${k}</option>`).join('')}</select></div></div>` : ''}
    <div id="pp-list" style="margin-top:10px"></div></div>
    ${me.role !== 'parent' ? `<div class="card"><h2>生成智能建议草稿 / 手动新建方案</h2>
    <div class="row"><div><label>孩子</label><select id="pp-child">
      ${children.map(c => `<option value="${c.id}">${esc(c.name)}（${esc(c.code)}）</option>`).join('')}</select></div>
    <div><label>类型</label><select id="pp-new-kind">${PLAN_KINDS.map(k => `<option>${k}</option>`).join('')}</select></div>
    <div><label>标题（可留空）</label><input id="pp-title"></div></div>
    <button onclick="generatePlanDoc()">生成草稿（待审核）</button>
    <label>手动方案内容</label><textarea id="pp-content" placeholder="手动填写家庭训练方案，保存为草稿或直接发布"></textarea>
    <button class="secondary" onclick="createPlanDoc(false)">保存为草稿</button>
    <button onclick="createPlanDoc(true)">直接发布给家长</button></div>` : ''}`;
  loadPlansPublish();
}
async function loadPlansPublish() {
  const qs = new URLSearchParams();
  if (me.role !== 'parent') {
    if (val('pp-status')) qs.set('status', val('pp-status'));
    if (val('pp-kind')) qs.set('kind', val('pp-kind'));
  }
  const rows = await api('GET', '/api/plans-publish?' + qs.toString());
  const statusBadge = s => ({ draft: '<span class="badge warn">待审核</span>',
    confirmed: '<span class="badge">已发布</span>', withdrawn: '<span class="badge grey">已撤回</span>' }[s] || '');
  document.getElementById('pp-list').innerHTML = rows.map(s => `<div class="doc-item">
    ${statusBadge(s.status)} <span class="badge grey">${esc(s.kind || '家庭训练方案')}</span>
    <b>${esc(s.child_name)}</b> <span class="muted">${esc(s.child_code)} · ${esc(s.suggestion_date)}</span>
    <div><b>${esc(s.title || '')}</b></div>
    ${me.role !== 'parent' && s.status !== 'confirmed'
      ? `<textarea id="pp-edit-${s.id}">${esc(s.content)}</textarea>
         <button class="secondary" onclick="editPlanDoc(${s.child_id},${s.id})">保存修改</button>
         <button onclick="confirmPlanDoc(${s.child_id},${s.id})">审核通过并发布</button>`
      : `<pre>${esc(s.content)}</pre>`}
    ${me.role !== 'parent' && s.status === 'confirmed'
      ? `<button class="danger" onclick="withdrawPlanDoc(${s.child_id},${s.id})">撤回</button>` : ''}
    </div>`).join('') || '<p class="muted empty">暂无方案</p>';
}
async function generatePlanDoc() {
  try {
    await api('POST', `/api/children/${val('pp-child')}/suggestions/generate`,
      { kind: val('pp-new-kind'), title: val('pp-title') || undefined });
    toast('草稿已生成，请审核后发布'); loadPlansPublish();
  } catch (e) { toast(e.message); }
}
async function createPlanDoc(publish) {
  try {
    await api('POST', `/api/children/${val('pp-child')}/suggestions`,
      { kind: val('pp-new-kind'), title: val('pp-title'), content: val('pp-content'),
        status: publish ? 'confirmed' : 'draft' });
    toast(publish ? '已发布，家长可见' : '草稿已保存'); loadPlansPublish();
  } catch (e) { toast(e.message); }
}
async function editPlanDoc(childId, id) {
  await api('PUT', `/api/children/${childId}/suggestions/${id}`,
    { content: document.getElementById('pp-edit-' + id).value });
  toast('已保存修改'); loadPlansPublish();
}
async function confirmPlanDoc(childId, id) {
  await api('POST', `/api/children/${childId}/suggestions/${id}/confirm`);
  toast('已发布，家长可见'); loadPlansPublish();
}
async function withdrawPlanDoc(childId, id) {
  await api('POST', `/api/children/${childId}/suggestions/${id}/withdraw`);
  toast('已撤回'); loadPlansPublish();
}

async function renderGrowth() {
  const children = await api('GET', '/api/children');
  $('#app').innerHTML = `<div class="card"><h2>成长报告</h2>
    <div class="row"><div><label>孩子</label><select id="gr-child" onchange="loadGrowth()">
      ${children.map(c => `<option value="${c.id}">${esc(c.name)}（${esc(c.code)}）</option>`).join('')}</select></div>
    <div><label>时间范围</label><select id="gr-range" onchange="loadGrowth()">
      <option value="all">全部</option><option value="month">本月</option>
      <option value="3m">近三月</option><option value="6m">近半年</option></select></div></div>
    <div id="gr-body" style="margin-top:10px"></div></div>`;
  if (children.length) loadGrowth();
  else document.getElementById('gr-body').innerHTML = '<p class="muted empty">暂无可查看的儿童档案</p>';
}
async function loadGrowth() {
  const childId = val('gr-child'), range = val('gr-range');
  const r = await api('GET', `/api/children/${childId}/growth-report?range=${range}`);
  document.getElementById('gr-body').innerHTML = `
    <div class="grid">
      <div class="todo-stat"><div class="stat">${r.record_count}</div><div class="muted">课堂记录</div></div>
      <div class="todo-stat"><div class="stat">${r.avg_cooperation ?? '—'}</div><div class="muted">平均配合度（满分5）</div></div>
      <div class="todo-stat"><div class="stat">${r.micro_progress_count}</div><div class="muted">微小进步次数</div></div>
      <div class="todo-stat"><div class="stat">${r.home_practice_count}</div><div class="muted">家庭打卡</div></div>
      <div class="todo-stat"><div class="stat">${r.course_summary.remaining_lessons}</div><div class="muted">剩余课时</div></div>
    </div>
    <h3>周计划评分趋势</h3>
    ${r.weekly_trend.map(w => `<div class="bar-row"><span style="width:92px">${esc(w.week_start)}</span>
      <div class="bar" style="width:${w.avg === null ? 2 : w.avg / 3 * 180}px"></div>
      <span>${w.avg === null ? '未记录' : w.avg}</span></div>`).join('') || '<p class="muted empty">暂无周计划评分</p>'}
    ${r.micro_progress.length ? `<p><b>微小进步：</b>${r.micro_progress.map(esc).join('；')}</p>` : ''}
    <h3>教师已发布的档案小结 / 阶段评估 / IEP / 家庭方案</h3>
    ${r.documents.map(d => `<div class="doc-item">
      <span class="badge grey">${esc(d.kind)}</span> <b>${esc(d.title || '')}</b><pre>${esc(d.content)}</pre></div>`).join('')
      || '<p class="muted empty">暂无已发布内容（草稿须教师审核发布后才显示）</p>'}
    ${me.role !== 'parent' ? `<button class="secondary" onclick="generateGrowthDoc('档案小结')">生成档案小结草稿</button>
    <button class="secondary" onclick="generateGrowthDoc('阶段评估')">生成阶段评估草稿</button>
    <button class="secondary" onclick="generateGrowthDoc('IEP草稿')">生成 IEP 草稿</button>` : ''}
    <a href="/api/children/${childId}/growth-report/print?range=${range}" target="_blank">
      <button class="secondary">家长版报告打印/导出</button></a>`;
}
async function generateGrowthDoc(kind) {
  try {
    await api('POST', `/api/children/${val('gr-child')}/suggestions/generate`, { kind });
    toast(kind + '草稿已生成，去「方案与发布」审核发布');
  } catch (e) { toast(e.message); }
}

async function renderPeople() {
  $('#app').innerHTML = `<div class="card"><h2>人员台账</h2>
    <div class="row"><div><label>搜索姓名/用户名</label><input id="pe-q" oninput="loadPeople()"></div></div>
    <div id="pe-body" style="margin-top:10px"></div></div>`;
  loadPeople();
}
async function loadPeople() {
  const r = await api('GET', '/api/people?q=' + encodeURIComponent(val('pe-q')));
  document.getElementById('pe-body').innerHTML = `
    <h3>教师（${r.teachers.length}）</h3>
    <div class="table-wrap"><table><tr><th>姓名</th><th>用户名</th><th>负责班级</th><th>在读孩子</th><th>在读课程</th></tr>
    ${r.teachers.map(t => `<tr><td>${esc(t.display_name)}</td><td>${esc(t.username)}</td>
      <td>${t.classes.map(c => esc(c.name)).join('、') || '未分配'}</td><td>${t.child_count}</td><td>${t.course_count}</td></tr>`).join('')}
    </table></div>
    <h3>家长（${r.parents.length}）</h3>
    <div class="table-wrap"><table><tr><th>姓名</th><th>用户名</th><th>绑定孩子数</th><th>绑定孩子</th></tr>
    ${r.parents.map(p => `<tr><td>${esc(p.display_name)}</td><td>${esc(p.username)}</td><td>${p.child_count}</td>
      <td>${p.children.map(c => `${esc(c.name)}（${esc(c.code)}）`).join('、') || '未绑定'}</td></tr>`).join('')}
    </table></div>
    <p class="muted">新建账号、重置密码、班级分配在「系统管理」中。</p>`;
}

async function renderSystem() {
  const settings = await api('GET', '/api/settings');
  $('#app').innerHTML = `<div class="card"><h2>系统管理</h2>
    <label>机构名称</label><input id="sys-name" value="${esc(settings.institution_name)}">
    <label>系统说明</label><textarea id="sys-desc">${esc(settings.institution_desc)}</textarea>
    <button onclick="saveSettings()">保存机构信息</button>
    <h3>三端权限说明</h3>
    <div class="table-wrap"><table><tr><th>身份</th><th>可见范围</th><th>可操作</th></tr>
    <tr><td>管理员（管理后台）</td><td>全部儿童、教师、家长与课程</td><td>建档、导入、账号班级、人员台账、系统设置、全部业务</td></tr>
    <tr><td>教师（教师端）</td><td>仅负责班级的儿童</td><td>周计划评分、快速归档、课堂记录、课表课时、方案草稿审核发布</td></tr>
    <tr><td>家长（家长端）</td><td>仅自家绑定的孩子</td><td>填写基本情况、家庭打卡、留言、查看已发布方案与成长报告</td></tr></table></div>
    <h3>数据隔离说明</h3>
    <p class="muted">权限在服务端校验：教师只能访问负责班级的儿童，家长只能访问绑定孩子，
    未审核的智能建议草稿家长不可见。数据保存在本系统数据库中，按账号隔离；
    正式录入真实儿童数据前请关闭演示数据、设置强管理员密码并启用 HTTPS，详见 README 上线检查。</p></div>
    <div id="admin-area"></div>`;
  renderAdmin('#admin-area');
}
async function saveSettings() {
  try {
    const r = await api('PUT', '/api/settings',
      { institution_name: val('sys-name'), institution_desc: val('sys-desc') });
    const _bn = document.querySelector('.brand-name');
    if (_bn) _bn.textContent = r.institution_name;
    toast('机构信息已保存');
  } catch (e) { toast(e.message); }
}

boot();
