'use strict';
const express = require('express');
const Database = require('better-sqlite3');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DAY_FIELDS = ['mon', 'tue', 'wed', 'thu', 'fri'];
const ROLES = ['admin', 'teacher', 'parent'];

function hashPassword(password) {
const salt = crypto.randomBytes(16).toString('hex');
const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
return `${salt}:${hash}`;
}
function verifyPassword(password, stored) {
if (!stored ||!stored.includes(':')) return false;
const [salt, hash] = stored.split(':');
const candidate = crypto.scryptSync(String(password), salt, 64);
const expected = Buffer.from(hash, 'hex');
return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}
function sha256(s) { return crypto.createHash('sha256').update(String(s)).digest('hex');}
function esc(s) {
return String(s?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
}
function mondayOf(date = new Date()) {
const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
const day = d.getUTCDay() || 7;
d.setUTCDate(d.getUTCDate() - day + 1);
return d.toISOString().slice(0, 10);
}
function todayStr() { return new Date().toISOString().slice(0, 10);}
function addDays(dateStr, n) {
const d = new Date(dateStr + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
return d.toISOString().slice(0, 10);
}
function parseCsv(text) {
// 简易 CSV 解析：支持引号包裹、引号内逗号/换行、双引号转义、BOM
const rows = []; let row = [], cell = '', inQuotes = false;
const s = String(text || '').replace(/^\ufeff/, '');
for (let i = 0; i < s.length; i++) {
const c = s[i];
if (inQuotes) {
if (c === '"' && s[i + 1] === '"') { cell += '"'; i++;}
else if (c === '"') inQuotes = false;
else cell += c;
} else if (c === '"') inQuotes = true;
else if (c === ',') { row.push(cell); cell = '';}
else if (c === '\n' || c === '\r') {
if (c === '\r' && s[i + 1] === '\n') i++;
row.push(cell); cell = '';
if (row.some(x => String(x).trim() !== '')) rows.push(row);
row = [];
} else cell += c;
}
row.push(cell);
if (row.some(x => String(x).trim() !== '')) rows.push(row);
return rows;
}
function validDate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&!isNaN(Date.parse(s));}
function validScore(v) { return v === null || v === undefined || v === '' || [0, 1, 2, 3].includes(Number(v)) && String(Number(v)) === String(v).trim();}
function scoreVal(v) { return (v === null || v === undefined || v === '')? null: Number(v);}

function initDb(dbPath) {
if (dbPath!== ':memory:') fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true});
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS users(
id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL,
password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','teacher','parent')),
display_name TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS classes(
id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
teacher_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS children(
id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
gender TEXT NOT NULL DEFAULT '', birth_date TEXT NOT NULL DEFAULT '',
class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
parent_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
diagnosis_category TEXT NOT NULL DEFAULT '', developmental_stage TEXT NOT NULL DEFAULT '',
abilities TEXT NOT NULL DEFAULT '', habits TEXT NOT NULL DEFAULT '',
parent_expectations TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS weekly_plans(
id INTEGER PRIMARY KEY AUTOINCREMENT, child_id INTEGER NOT NULL REFERENCES children(id) ON DELETE CASCADE,
week_start TEXT NOT NULL, service_content TEXT NOT NULL DEFAULT '', goal TEXT NOT NULL DEFAULT '',
mon INTEGER, tue INTEGER, wed INTEGER, thu INTEGER, fri INTEGER,
teacher_summary TEXT NOT NULL DEFAULT '', created_by INTEGER REFERENCES users(id),
created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS daily_records(
id INTEGER PRIMARY KEY AUTOINCREMENT, child_id INTEGER NOT NULL REFERENCES children(id) ON DELETE CASCADE,
record_date TEXT NOT NULL, content TEXT NOT NULL DEFAULT '', mood TEXT NOT NULL DEFAULT '',
created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS ai_suggestions(
id INTEGER PRIMARY KEY AUTOINCREMENT, child_id INTEGER NOT NULL REFERENCES children(id) ON DELETE CASCADE,
suggestion_date TEXT NOT NULL, content TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'rule',
status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','confirmed','withdrawn')),
created_by INTEGER REFERENCES users(id), confirmed_at TEXT,
created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS sessions(
id INTEGER PRIMARY KEY AUTOINCREMENT, token_hash TEXT UNIQUE NOT NULL,
user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
csrf_token TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit_logs(
id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, username TEXT NOT NULL DEFAULT '',
action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS goal_templates(
id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
category TEXT NOT NULL DEFAULT '', service_content TEXT NOT NULL DEFAULT '', goal TEXT NOT NULL,
is_preset INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS home_practice(
id INTEGER PRIMARY KEY AUTOINCREMENT, child_id INTEGER NOT NULL REFERENCES children(id) ON DELETE CASCADE,
practice_date TEXT NOT NULL, content TEXT NOT NULL, performance TEXT NOT NULL DEFAULT '',
created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS messages(
id INTEGER PRIMARY KEY AUTOINCREMENT, child_id INTEGER NOT NULL REFERENCES children(id) ON DELETE CASCADE,
author_id INTEGER REFERENCES users(id), author_role TEXT NOT NULL DEFAULT '',
parent_message_id INTEGER REFERENCES messages(id) ON DELETE CASCADE,
content TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
`);
// v1.1 增量迁移：每日记录快捷标签字段（兼容已有库，旧数据不丢）
const recCols = db.prepare("PRAGMA table_info(daily_records)").all().map(c => c.name);
for (const col of ['emotion', 'cooperation', 'highlight', 'follow_up']) {
if (!recCols.includes(col)) db.exec(`ALTER TABLE daily_records ADD COLUMN ${col} TEXT NOT NULL DEFAULT ''`);
}
// v1.2 增量迁移：七色光模块字段与新表（兼容旧库，重复启动不重复写入）
const addCols = (table, cols) => {
const existing = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
for (const [name, def] of cols) if (!existing.includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`);
};
addCols('children', [['ability_tags', "TEXT NOT NULL DEFAULT ''"], ['training_focus', "TEXT NOT NULL DEFAULT ''"],
['status', "TEXT NOT NULL DEFAULT '在读'"]]);
addCols('daily_records', [['course_type', "TEXT NOT NULL DEFAULT ''"], ['micro_progress', "TEXT NOT NULL DEFAULT ''"],
['cooperation_level', 'INTEGER'], ['client_token', "TEXT NOT NULL DEFAULT ''"]]);
addCols('ai_suggestions', [['kind', "TEXT NOT NULL DEFAULT '家庭训练方案'"], ['title', "TEXT NOT NULL DEFAULT ''"]]);
db.exec(`
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS courses(
id INTEGER PRIMARY KEY AUTOINCREMENT, child_id INTEGER NOT NULL REFERENCES children(id) ON DELETE CASCADE,
teacher_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
course_type TEXT NOT NULL DEFAULT '', total_lessons INTEGER NOT NULL DEFAULT 0,
used_lessons INTEGER NOT NULL DEFAULT 0, weekday INTEGER, start_time TEXT NOT NULL DEFAULT '',
status TEXT NOT NULL DEFAULT '在读', notes TEXT NOT NULL DEFAULT '',
created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE UNIQUE INDEX IF NOT EXISTS idx_records_token_child ON daily_records(client_token, child_id) WHERE client_token<>'';
`);
db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES('institution_name','七色光 · 儿童成长档案管理系统')").run();
db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES('institution_desc','一生一档：家长填写基本情况，教师维护档案与康复记录，智能建议草稿经教师审核后发布给家长。')").run();
// 预置常用康复目标模板（通用类别，教师套用后改字即可）
const PRESET_TEMPLATES = [
['发音', '语言训练', '跟读目标音节/词语，发音清晰度逐步提高'],
['发音', '语言训练', '主动用词语表达需求（如要水、要玩具）'],
['组词造句', '语言训练', '用目标词组词并说完整短句'],
['组词造句', '语言训练', '看图说一句话（谁+做什么）'],
['命名指认', '认知训练', '指认并命名常见物品/图片'],
['命名指认', '认知训练', '按名称找出对应物品（听名指物）'],
['手势语', '沟通训练', '用手势/动作表达需求（指、挥手、点头摇头）'],
['手势语', '沟通训练', '模仿并独立完成常用手势动作'],
['功能配对', '认知训练', '按功能配对物品（如牙刷—牙膏、碗—勺子）'],
['功能配对', '认知训练', '相同物品/图片配对'],
['听指令', '行为训练', '听懂并执行一步指令'],
['听指令', '行为训练', '听懂并执行两步指令'],
['社交互动', '社交训练', '轮流等待并回应同伴'],
['社交互动', '社交训练', '主动打招呼/回应呼名并有眼神接触'],
['生活自理', '生活技能', '独立完成洗手步骤'],
['生活自理', '生活技能', '独立穿脱外套/鞋子并整理物品'],
];
const presetCount = db.prepare('SELECT COUNT(*) n FROM goal_templates WHERE is_preset=1').get().n;
if (!presetCount) {
const ins = db.prepare('INSERT INTO goal_templates(owner_id,category,service_content,goal,is_preset) VALUES(NULL,?,?,?,1)');
for (const t of PRESET_TEMPLATES) ins.run(...t);
}
return db;
}

function seed(db, env) {
const getUser = u => db.prepare('SELECT * FROM users WHERE username=?').get(u);
const createUser = (username, password, role, display) => {
const existing = getUser(username);
if (existing) return existing;
const info = db.prepare('INSERT INTO users(username,password_hash,role,display_name) VALUES(?,?,?,?)')
.run(username, hashPassword(password), role, display);
return db.prepare('SELECT * FROM users WHERE id=?').get(info.lastInsertRowid);
};
if (env.ADMIN_USERNAME && env.ADMIN_PASSWORD) {
createUser(env.ADMIN_USERNAME, env.ADMIN_PASSWORD, 'admin', '管理员');
}
if (String(env.SEED_DEMO || '').toLowerCase() === 'true') {
createUser('admin', 'AdminDemo123!', 'admin', '演示管理员');
const t1 = createUser('teacher1', 'TeacherDemo123!', 'teacher', '演示教师一');
const t2 = createUser('teacher2', 'TeacherDemo123!', 'teacher', '演示教师二');
const p1 = createUser('parent1', 'ParentDemo123!', 'parent', '演示家长一');
const p2 = createUser('parent2', 'ParentDemo123!', 'parent', '演示家长二');
let c1 = db.prepare('SELECT * FROM classes WHERE name=?').get('演示班一');
if (!c1) c1 = db.prepare('SELECT * FROM classes WHERE id=?').get(
db.prepare('INSERT INTO classes(name,teacher_id) VALUES(?,?)').run('演示班一', t1.id).lastInsertRowid);
let c2 = db.prepare('SELECT * FROM classes WHERE name=?').get('演示班二');
if (!c2) c2 = db.prepare('SELECT * FROM classes WHERE id=?').get(
db.prepare('INSERT INTO classes(name,teacher_id) VALUES(?,?)').run('演示班二', t2.id).lastInsertRowid);
const mkChild = (code, name, classId, parentId, cat, stage) => {
let ch = db.prepare('SELECT * FROM children WHERE code=?').get(code);
if (!ch) {
const info = db.prepare(`INSERT INTO children(code,name,gender,birth_date,class_id,parent_id,diagnosis_category,developmental_stage,abilities,habits,parent_expectations)
VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(code, name, '', '2020-01-01', classId, parentId, cat, stage,
'演示：能完成简单指令，喜欢积木类活动。', '演示：作息较规律，午睡后状态较好。', '演示：希望提升语言表达与自理能力。');
ch = db.prepare('SELECT * FROM children WHERE id=?').get(info.lastInsertRowid);
}
return ch;
};
const child1 = mkChild('DEMO-001', '演示儿童甲', c1.id, p1.id, '语言发育迟缓（演示）', '演示：词组表达阶段');
const child2 = mkChild('DEMO-002', '演示儿童乙', c2.id, p2.id, '社交沟通支持（演示）', '演示：短句表达阶段');
const week = mondayOf();
const seedPlan = (child, service, goal, scores, summary) => {
const exists = db.prepare('SELECT id FROM weekly_plans WHERE child_id=? AND week_start=? AND service_content=?').get(child.id, week, service);
if (!exists) db.prepare(`INSERT INTO weekly_plans(child_id,week_start,service_content,goal,mon,tue,wed,thu,fri,teacher_summary)
VALUES(?,?,?,?,?,?,?,?,?,?)`).run(child.id, week, service, goal,...scores, summary);
};
seedPlan(child1, '语言训练', '演示：跟读双音节词并尝试主动表达需求', [1, 2, 2, 2, 3], '演示：本周主动表达次数增加。');
seedPlan(child1, '生活自理', '演示：独立完成洗手步骤', [2, 2, 3, null, null], '');
seedPlan(child2, '社交游戏', '演示：轮流等待并回应同伴', [1, 1, 2, 2, null], '演示：轮流意识逐步建立。');
const recExists = db.prepare('SELECT id FROM daily_records WHERE child_id=? AND record_date=?').get(child1.id, todayStr());
if (!recExists) db.prepare('INSERT INTO daily_records(child_id,record_date,content,mood,created_by) VALUES(?,?,?,?,?)')
.run(child1.id, todayStr(), '演示记录：今日课堂配合度较好，能在提示下完成语言练习。', '平稳', t1.id);
if (!db.prepare('SELECT id FROM home_practice WHERE child_id=?').get(child1.id))
db.prepare('INSERT INTO home_practice(child_id,practice_date,content,performance,created_by) VALUES(?,?,?,?,?)')
.run(child1.id, todayStr(), '演示：亲子跟读双音节词 10 分钟', '演示：能跟读，主动说了两次', p1.id);
if (!db.prepare('SELECT id FROM messages WHERE child_id=?').get(child1.id))
db.prepare('INSERT INTO messages(child_id,author_id,author_role,content) VALUES(?,?,?,?)')
.run(child1.id, p1.id, 'parent', '演示留言：这周在家可以重点练什么？');
db.prepare("UPDATE children SET ability_tags='语言表达,生活自理',training_focus='演示：双音节词跟读与主动表达' WHERE id=? AND ability_tags=''").run(child1.id);
db.prepare("UPDATE children SET ability_tags='社交互动,认知配对',training_focus='演示：轮流等待与同伴回应' WHERE id=? AND ability_tags=''").run(child2.id);
db.prepare("UPDATE daily_records SET course_type='语言训练',micro_progress='演示：主动表达次数增加',cooperation_level=4 WHERE child_id=? AND course_type=''").run(child1.id);
const seedCourse = (child, teacher, type, total, used, weekday, time) => {
if (!db.prepare('SELECT id FROM courses WHERE child_id=? AND course_type=?').get(child.id, type))
db.prepare('INSERT INTO courses(child_id,teacher_id,course_type,total_lessons,used_lessons,weekday,start_time) VALUES(?,?,?,?,?,?,?)')
.run(child.id, teacher.id, type, total, used, weekday, time);
};
seedCourse(child1, t1, '语言训练', 20, 16, 1, '09:00');
seedCourse(child1, t1, '生活自理', 12, 5, 3, '10:30');
seedCourse(child2, t2, '社交游戏', 24, 8, 3, '09:30');
if (!db.prepare('SELECT id FROM ai_suggestions WHERE child_id=?').get(child1.id))
db.prepare(`INSERT INTO ai_suggestions(child_id,suggestion_date,content,source,kind,title,created_by)
VALUES(?,?,?,?,?,?,?)`).run(child1.id, todayStr(),
'演示家庭训练方案：每天 10-15 分钟亲子跟读双音节词，先示范、再提示、逐步减少协助；记录孩子主动表达次数，下次上课反馈给老师。本方案不做诊断，须经教师审核确认后发布。',
'rule', '家庭训练方案', '演示：本周家庭训练方案（草稿）', t1.id);
}
}

function createApp(options = {}) {
const env = options.env || process.env;
const dbPath = options.dbPath || env.DB_PATH || (env.DATA_DIR ? path.join(env.DATA_DIR, 'app.db') : path.join(__dirname, 'data', 'app.db'));
const db = initDb(dbPath);
seed(db, env);
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb'}));
app.use((req, res, next) => {
res.setHeader('X-Content-Type-Options', 'nosniff');
res.setHeader('X-Frame-Options', 'DENY');
res.setHeader('Referrer-Policy', 'same-origin');
next();
});

const audit = (user, action, detail = '') =>
db.prepare('INSERT INTO audit_logs(user_id,username,action,detail) VALUES(?,?,?,?)')
.run(user? user.id: null, user? user.username: '', action, String(detail).slice(0, 500));

function parseCookies(req) {
const out = {};
for (const part of String(req.headers.cookie || '').split(';')) {
const i = part.indexOf('=');
if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
}
return out;
}
function currentSession(req) {
const token = parseCookies(req).session;
if (!token) return null;
const row = db.prepare(`SELECT s.*, u.username, u.role, u.display_name FROM sessions s
JOIN users u ON u.id=s.user_id WHERE s.token_hash=?`).get(sha256(token));
if (!row || row.expires_at < Date.now()) return null;
return { user: { id: row.user_id, username: row.username, role: row.role, display_name: row.display_name}, csrf: row.csrf_token};
}
function requireAuth(req, res, next) {
const s = currentSession(req);
if (!s) return res.status(401).json({ error: '未登录'});
req.user = s.user; req.csrf = s.csrf;
if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
if (req.headers['x-csrf-token']!== s.csrf) return res.status(403).json({ error: 'CSRF 校验失败'});
}
next();
}
const requireRole = (...roles) => (req, res, next) =>
roles.includes(req.user.role)? next(): res.status(403).json({ error: '无权限'});

function accessibleChild(req, res) {
const child = db.prepare(`SELECT ch.*, c.name AS class_name, c.teacher_id AS class_teacher_id
FROM children ch LEFT JOIN classes c ON c.id=ch.class_id WHERE ch.id=?`).get(Number(req.params.id));
if (!child) { res.status(404).json({ error: '儿童档案不存在'}); return null;}
const u = req.user;
const ok = u.role === 'admin' || (u.role === 'teacher' && child.class_teacher_id === u.id) ||
(u.role === 'parent' && child.parent_id === u.id);
if (!ok) { res.status(403).json({ error: '无权访问该儿童档案'}); return null;}
return child;
}
const publicUser = u => ({ id: u.id, username: u.username, role: u.role, display_name: u.display_name});
function enrichChild(c) {
const fields = ['name','gender','birth_date','class_id','parent_id','diagnosis_category','developmental_stage',
'abilities','habits','parent_expectations','ability_tags','training_focus'];
const filled = fields.filter(f => c[f] !== null && c[f] !== undefined && String(c[f]).trim() !== '').length;
const course = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(total_lessons),0) total, COALESCE(SUM(used_lessons),0) used
FROM courses WHERE child_id=? AND status='在读'`).get(c.id);
let age = null;
if (c.birth_date && validDate(c.birth_date)) {
const b = new Date(c.birth_date + 'T00:00:00Z'), n = new Date();
age = n.getUTCFullYear() - b.getUTCFullYear() - ((n.getUTCMonth() < b.getUTCMonth() ||
(n.getUTCMonth() === b.getUTCMonth() && n.getUTCDate() < b.getUTCDate())) ? 1 : 0);
}
return { ...c, age, completeness: Math.round(filled / fields.length * 100),
tags: String(c.ability_tags || '').split(/[,，、]/).map(x => x.trim()).filter(Boolean),
course_summary: { course_count: course.n, total_lessons: course.total, used_lessons: course.used,
remaining_lessons: course.total - course.used } };
}
function childById(id) {
return db.prepare(`SELECT ch.*, c.name AS class_name, c.teacher_id AS class_teacher_id
FROM children ch LEFT JOIN classes c ON c.id=ch.class_id WHERE ch.id=?`).get(Number(id));
}
function canAccessChild(req, child) {
if (!child) return false;
const u = req.user;
return u.role === 'admin' || (u.role === 'teacher' && child.class_teacher_id === u.id) ||
(u.role === 'parent' && child.parent_id === u.id);
}
function scopedChildren(req) {
if (req.user.role === 'admin') return db.prepare(`SELECT ch.*, c.name AS class_name, c.teacher_id AS class_teacher_id
FROM children ch LEFT JOIN classes c ON c.id=ch.class_id ORDER BY ch.id`).all();
if (req.user.role === 'teacher') return db.prepare(`SELECT ch.*, c.name AS class_name, c.teacher_id AS class_teacher_id
FROM children ch JOIN classes c ON c.id=ch.class_id WHERE c.teacher_id=? ORDER BY ch.id`).all(req.user.id);
return db.prepare(`SELECT ch.*, c.name AS class_name, c.teacher_id AS class_teacher_id
FROM children ch LEFT JOIN classes c ON c.id=ch.class_id WHERE ch.parent_id=? ORDER BY ch.id`).all(req.user.id);
}

// ---- Auth ----
const loginAttempts = new Map();
app.post('/api/login', (req, res) => {
const { username, password} = req.body || {};
const key = `${req.ip}:${username || ''}`;
const now = Date.now();
const attempts = (loginAttempts.get(key) || []).filter(t => now - t < 10 * 60 * 1000);
if (attempts.length >= 10) return res.status(429).json({ error: '登录失败次数过多，请 10 分钟后再试'});
const user = db.prepare('SELECT * FROM users WHERE username=?').get(String(username || ''));
if (!user ||!verifyPassword(password || '', user.password_hash)) {
attempts.push(now); loginAttempts.set(key, attempts);
audit(user? publicUser(user): null, 'login_failed', username || '');
return res.status(401).json({ error: '用户名或密码错误'});
}
loginAttempts.delete(key);
const token = crypto.randomBytes(32).toString('hex');
const csrf = crypto.randomBytes(24).toString('hex');
db.prepare('INSERT INTO sessions(token_hash,user_id,csrf_token,expires_at) VALUES(?,?,?,?)')
.run(sha256(token), user.id, csrf, now + 7 * 24 * 3600 * 1000);
const secure = String(env.COOKIE_SECURE || '').toLowerCase() === 'true'? '; Secure': '';
res.setHeader('Set-Cookie', `session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${7 * 24 * 3600}${secure}`);
audit(publicUser(user), 'login');
res.json({ user: publicUser(user), csrfToken: csrf});
});
app.post('/api/logout', requireAuth, (req, res) => {
const token = parseCookies(req).session;
if (token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha256(token));
res.setHeader('Set-Cookie', 'session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
res.json({ ok: true});
});
app.get('/api/me', requireAuth, (req, res) => res.json({ user: req.user, csrfToken: req.csrf}));
app.post('/api/change-password', requireAuth, (req, res) => {
const { oldPassword, newPassword} = req.body || {};
if (!newPassword || String(newPassword).length < 8) return res.status(400).json({ error: '新密码至少 8 位'});
const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
if (!verifyPassword(oldPassword || '', user.password_hash)) return res.status(400).json({ error: '原密码不正确'});
db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hashPassword(newPassword), user.id);
db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(user.id, sha256(parseCookies(req).session || ''));
audit(req.user, 'change_password');
res.json({ ok: true});
});

// ---- Admin: users / classes / stats / audit ----
app.get('/api/users', requireAuth, requireRole('admin'), (req, res) => {
res.json(db.prepare('SELECT id,username,role,display_name,created_at FROM users ORDER BY role,username').all());
});
app.post('/api/users', requireAuth, requireRole('admin'), (req, res) => {
const { username, password, role, display_name} = req.body || {};
if (!username ||!password || String(password).length < 8 ||!ROLES.includes(role))
return res.status(400).json({ error: '用户名、至少8位密码、合法角色必填'});
try {
const info = db.prepare('INSERT INTO users(username,password_hash,role,display_name) VALUES(?,?,?,?)')
.run(String(username).trim(), hashPassword(password), role, display_name || '');
audit(req.user, 'create_user', `${username} (${role})`);
res.status(201).json({ id: info.lastInsertRowid});
} catch (e) { res.status(400).json({ error: '用户名已存在'});}
});
app.post('/api/users/:id/reset-password', requireAuth, requireRole('admin'), (req, res) => {
const { password} = req.body || {};
if (!password || String(password).length < 8) return res.status(400).json({ error: '密码至少 8 位'});
const info = db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hashPassword(password), Number(req.params.id));
if (!info.changes) return res.status(404).json({ error: '用户不存在'});
db.prepare('DELETE FROM sessions WHERE user_id=?').run(Number(req.params.id));
audit(req.user, 'reset_password', `user_id=${req.params.id}`);
res.json({ ok: true});
});
app.get('/api/classes', requireAuth, (req, res) => {
let rows = db.prepare(`SELECT c.*, u.display_name AS teacher_name,
(SELECT COUNT(*) FROM children WHERE class_id=c.id) AS child_count
FROM classes c LEFT JOIN users u ON u.id=c.teacher_id ORDER BY c.id`).all();
if (req.user.role === 'teacher') rows = rows.filter(r => r.teacher_id === req.user.id);
if (req.user.role === 'parent') rows = [];
res.json(rows);
});
app.post('/api/classes', requireAuth, requireRole('admin'), (req, res) => {
const { name, teacher_id} = req.body || {};
if (!name) return res.status(400).json({ error: '班级名称必填'});
const info = db.prepare('INSERT INTO classes(name,teacher_id) VALUES(?,?)').run(name, teacher_id || null);
audit(req.user, 'create_class', name);
res.status(201).json({ id: info.lastInsertRowid});
});
app.put('/api/classes/:id', requireAuth, requireRole('admin'), (req, res) => {
const { name, teacher_id} = req.body || {};
const info = db.prepare('UPDATE classes SET name=COALESCE(?,name), teacher_id=? WHERE id=?')
.run(name || null, teacher_id || null, Number(req.params.id));
if (!info.changes) return res.status(404).json({ error: '班级不存在'});
audit(req.user, 'update_class', `class_id=${req.params.id}`);
res.json({ ok: true});
});
app.get('/api/stats', requireAuth, requireRole('admin'), (req, res) => {
const week = mondayOf();
const plans = db.prepare('SELECT mon,tue,wed,thu,fri FROM weekly_plans WHERE week_start=?').all(week);
let filled = 0, total = 0;
for (const p of plans) for (const d of DAY_FIELDS) { total++; if (p[d]!== null) filled++;}
res.json({
children: db.prepare('SELECT COUNT(*) n FROM children').get().n,
classes: db.prepare('SELECT COUNT(*) n FROM classes').get().n,
teachers: db.prepare("SELECT COUNT(*) n FROM users WHERE role='teacher'").get().n,
parents: db.prepare("SELECT COUNT(*) n FROM users WHERE role='parent'").get().n,
week_start: week, week_filled: filled, week_total: total,
week_completion_rate: total? Math.round(filled / total * 100): 0,
pending_suggestions: db.prepare("SELECT COUNT(*) n FROM ai_suggestions WHERE status='draft'").get().n
});
});
app.get('/api/audit-logs', requireAuth, requireRole('admin'), (req, res) => {
res.json(db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 200').all());
});

// ---- 教师今日待办 ----
app.get('/api/teacher/todos', requireAuth, requireRole('admin', 'teacher'), (req, res) => {
const today = validDate(req.query.date)? req.query.date: todayStr();
const week = mondayOf(new Date(today + 'T00:00:00'));
const children = req.user.role === 'admin'
? db.prepare(`SELECT ch.id,ch.code,ch.name,c.name AS class_name FROM children ch
LEFT JOIN classes c ON c.id=ch.class_id ORDER BY ch.id`).all()
: db.prepare(`SELECT ch.id,ch.code,ch.name,c.name AS class_name FROM children ch
JOIN classes c ON c.id=ch.class_id WHERE c.teacher_id=? ORDER BY ch.id`).all(req.user.id);
const missingRecords = [], incompletePlans = [], pendingSuggestions = [];
let unrepliedMessages = 0;
for (const ch of children) {
const hasRecord = db.prepare('SELECT id FROM daily_records WHERE child_id=? AND record_date=?').get(ch.id, today);
if (!hasRecord) missingRecords.push(ch);
const plans = db.prepare('SELECT * FROM weekly_plans WHERE child_id=? AND week_start=?').all(ch.id, week);
let filled = 0, total = 0;
for (const p of plans) for (const d of DAY_FIELDS) { total++; if (p[d]!== null) filled++;}
if (!plans.length || filled < total)
incompletePlans.push({ ...ch, plan_rows: plans.length, filled, total});
const pending = db.prepare("SELECT COUNT(*) n FROM ai_suggestions WHERE child_id=? AND status='draft'").get(ch.id).n;
if (pending) pendingSuggestions.push({ ...ch, count: pending});
unrepliedMessages += db.prepare(`SELECT COUNT(*) n FROM messages m WHERE m.child_id=? AND m.author_role='parent'
AND m.parent_message_id IS NULL
AND NOT EXISTS (SELECT 1 FROM messages r WHERE r.parent_message_id=m.id)`).get(ch.id).n;
}
res.json({ date: today, week_start: week, child_count: children.length,
missing_records: missingRecords, incomplete_plans: incompletePlans,
pending_suggestions: pendingSuggestions,
pending_suggestion_count: pendingSuggestions.reduce((a, x) => a + x.count, 0),
unreplied_messages: unrepliedMessages});
});

// ---- Children ----
app.get('/api/children', requireAuth, (req, res) => {
let sql = `SELECT ch.*, c.name AS class_name, c.teacher_id AS class_teacher_id
FROM children ch LEFT JOIN classes c ON c.id=ch.class_id`;
const conds = [], params = [];
if (req.user.role === 'teacher') { conds.push('c.teacher_id=?'); params.push(req.user.id);}
if (req.user.role === 'parent') { conds.push('ch.parent_id=?'); params.push(req.user.id);}
const q = String(req.query.q || '').trim();
if (q) { conds.push('(ch.name LIKE ? OR ch.code LIKE ?)'); params.push(`%${q}%`, `%${q}%`);}
if (req.query.class_id) { conds.push('ch.class_id=?'); params.push(Number(req.query.class_id));}
if (req.query.status) { conds.push('ch.status=?'); params.push(String(req.query.status));}
if (conds.length) sql += ' WHERE ' + conds.join(' AND ');
sql += ' ORDER BY ch.id';
res.json(db.prepare(sql).all(...params).map(enrichChild));
});
// 管理员 CSV 批量导入儿童名单：表头支持中英文别名，逐行报告成功/失败
app.post('/api/children/import', requireAuth, requireRole('admin'), (req, res) => {
const rows = parseCsv((req.body || {}).csv);
if (rows.length < 2) return res.status(400).json({ error: 'CSV 至少需要表头和一行数据'});
const ALIAS = { code: ['code', '档案编号', '编号'], name: ['name', '姓名'], gender: ['gender', '性别'],
birth_date: ['birth_date', '出生日期'], class_name: ['class_name', '班级', '班级名称'],
parent_username: ['parent_username', '家长账号', '家长用户名'],
diagnosis_category: ['diagnosis_category', '症状类别', '类别'],
developmental_stage: ['developmental_stage', '发育阶段']};
const header = rows[0].map(h => String(h).trim());
const colIdx = {};
for (const [field, names] of Object.entries(ALIAS)) {
const i = header.findIndex(h => names.includes(h));
if (i >= 0) colIdx[field] = i;
}
if (colIdx.code === undefined || colIdx.name === undefined)
return res.status(400).json({ error: 'CSV 表头必须包含 档案编号(code) 和 姓名(name) 两列'});
const results = [], createdClasses = [];
let success = 0;
for (let r = 1; r < rows.length; r++) {
const get = f => colIdx[f] === undefined? '': String(rows[r][colIdx[f]] ?? '').trim();
const code = get('code'), name = get('name');
try {
if (!code ||!name) throw new Error('档案编号与姓名必填');
if (db.prepare('SELECT id FROM children WHERE code=?').get(code)) throw new Error('档案编号已存在');
let classId = null;
const className = get('class_name');
if (className) {
let cls = db.prepare('SELECT * FROM classes WHERE name=?').get(className);
if (!cls) {
const info = db.prepare('INSERT INTO classes(name) VALUES(?)').run(className);
cls = { id: info.lastInsertRowid}; createdClasses.push(className);
}
classId = cls.id;
}
let parentId = null;
const parentUsername = get('parent_username');
if (parentUsername) {
const p = db.prepare('SELECT * FROM users WHERE username=?').get(parentUsername);
if (!p) throw new Error(`家长账号 ${parentUsername} 不存在（请先建家长账号）`);
if (p.role !== 'parent') throw new Error(`账号 ${parentUsername} 不是家长角色`);
parentId = p.id;
}
const info = db.prepare(`INSERT INTO children(code,name,gender,birth_date,class_id,parent_id,diagnosis_category,developmental_stage)
VALUES(?,?,?,?,?,?,?,?)`).run(code, name, get('gender'), get('birth_date'), classId, parentId,
get('diagnosis_category'), get('developmental_stage'));
success++;
results.push({ row: r + 1, code, name, ok: true, id: info.lastInsertRowid});
} catch (e) {
results.push({ row: r + 1, code, name, ok: false, error: e.message});
}
}
audit(req.user, 'import_children', `成功${success} 失败${results.length - success}`);
res.json({ total: results.length, success, failed: results.length - success, created_classes: createdClasses, results});
});
app.post('/api/children', requireAuth, requireRole('admin'), (req, res) => {
const b = req.body || {};
if (!b.code ||!b.name) return res.status(400).json({ error: '档案编号与姓名必填'});
try {
const info = db.prepare(`INSERT INTO children(code,name,gender,birth_date,class_id,parent_id,diagnosis_category,developmental_stage,abilities,habits,parent_expectations,notes)
VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(b.code, b.name, b.gender || '', b.birth_date || '', b.class_id || null, b.parent_id || null,
b.diagnosis_category || '', b.developmental_stage || '', b.abilities || '', b.habits || '', b.parent_expectations || '', b.notes || '');
db.prepare('UPDATE children SET ability_tags=?,training_focus=?,status=? WHERE id=?')
.run(b.ability_tags || '', b.training_focus || '', ['在读','暂停','结业'].includes(b.status) ? b.status : '在读', info.lastInsertRowid);
audit(req.user, 'create_child', b.code);
res.status(201).json({ id: info.lastInsertRowid});
} catch (e) { res.status(400).json({ error: '档案编号已存在'});}
});
app.get('/api/children/:id', requireAuth, (req, res) => {
const child = accessibleChild(req, res); if (child) res.json(enrichChild(child));
});
app.put('/api/children/:id', requireAuth, (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
const b = req.body || {};
if (req.user.role === 'parent') {
// 家长只能更新基本情况类字段，不能改班级/绑定/编号
db.prepare(`UPDATE children SET gender=?,birth_date=?,diagnosis_category=?,developmental_stage=?,
abilities=?,habits=?,parent_expectations=?,updated_at=datetime('now') WHERE id=?`)
.run(b.gender?? child.gender, b.birth_date?? child.birth_date, b.diagnosis_category?? child.diagnosis_category,
b.developmental_stage?? child.developmental_stage, b.abilities?? child.abilities, b.habits?? child.habits,
b.parent_expectations?? child.parent_expectations, child.id);
} else {
db.prepare(`UPDATE children SET name=?,gender=?,birth_date=?,class_id=?,parent_id=?,diagnosis_category=?,
developmental_stage=?,abilities=?,habits=?,parent_expectations=?,notes=?,updated_at=datetime('now') WHERE id=?`)
.run(b.name?? child.name, b.gender?? child.gender, b.birth_date?? child.birth_date,
b.class_id === undefined? child.class_id: (b.class_id || null),
b.parent_id === undefined? child.parent_id: (b.parent_id || null),
b.diagnosis_category?? child.diagnosis_category, b.developmental_stage?? child.developmental_stage,
b.abilities?? child.abilities, b.habits?? child.habits, b.parent_expectations?? child.parent_expectations,
b.notes?? child.notes, child.id);
db.prepare('UPDATE children SET ability_tags=?,training_focus=?,status=? WHERE id=?')
.run(b.ability_tags?? child.ability_tags ?? '', b.training_focus?? child.training_focus ?? '',
['在读','暂停','结业'].includes(b.status) ? b.status : (child.status || '在读'), child.id);
}
audit(req.user, 'update_child', child.code);
res.json({ ok: true});
});

// ---- Weekly plans ----
app.get('/api/children/:id/plans', requireAuth, (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
const week = req.query.week_start;
const rows = week
? db.prepare('SELECT * FROM weekly_plans WHERE child_id=? AND week_start=? ORDER BY id').all(child.id, week)
: db.prepare('SELECT * FROM weekly_plans WHERE child_id=? ORDER BY week_start DESC,id').all(child.id);
res.json(rows);
});
function validatePlan(b, res) {
if (!validDate(b.week_start)) { res.status(400).json({ error: 'week_start 须为 YYYY-MM-DD（建议填周一）'}); return false;}
for (const d of DAY_FIELDS) if (!validScore(b[d])) { res.status(400).json({ error: `评分 ${d} 只能是 0/1/2/3 或留空`}); return false;}
return true;
}
app.post('/api/children/:id/plans', requireAuth, requireRole('admin', 'teacher'), (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
const b = req.body || {}; if (!validatePlan(b, res)) return;
const info = db.prepare(`INSERT INTO weekly_plans(child_id,week_start,service_content,goal,mon,tue,wed,thu,fri,teacher_summary,created_by)
VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(child.id, b.week_start, b.service_content || '', b.goal || '',
scoreVal(b.mon), scoreVal(b.tue), scoreVal(b.wed), scoreVal(b.thu), scoreVal(b.fri), b.teacher_summary || '', req.user.id);
audit(req.user, 'create_plan', `${child.code} ${b.week_start}`);
res.status(201).json({ id: info.lastInsertRowid});
});
app.put('/api/children/:id/plans/:planId', requireAuth, requireRole('admin', 'teacher'), (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
const b = req.body || {}; if (!validatePlan(b, res)) return;
const info = db.prepare(`UPDATE weekly_plans SET week_start=?,service_content=?,goal=?,mon=?,tue=?,wed=?,thu=?,fri=?,
teacher_summary=?,updated_at=datetime('now') WHERE id=? AND child_id=?`)
.run(b.week_start, b.service_content || '', b.goal || '', scoreVal(b.mon), scoreVal(b.tue), scoreVal(b.wed),
scoreVal(b.thu), scoreVal(b.fri), b.teacher_summary || '', Number(req.params.planId), child.id);
if (!info.changes) return res.status(404).json({ error: '周计划不存在'});
audit(req.user, 'update_plan', `${child.code} plan_id=${req.params.planId}`);
res.json({ ok: true});
});
app.delete('/api/children/:id/plans/:planId', requireAuth, requireRole('admin', 'teacher'), (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
db.prepare('DELETE FROM weekly_plans WHERE id=? AND child_id=?').run(Number(req.params.planId), child.id);
audit(req.user, 'delete_plan', `${child.code} plan_id=${req.params.planId}`);
res.json({ ok: true});
});

// 一键复制上周计划到本周：目标带过来，评分与总结清空
app.post('/api/children/:id/plans/copy-last-week', requireAuth, requireRole('admin', 'teacher'), (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
const targetWeek = (req.body && validDate(req.body.week_start))? req.body.week_start: mondayOf();
const sourceWeek = addDays(targetWeek, -7);
const source = db.prepare('SELECT * FROM weekly_plans WHERE child_id=? AND week_start=? ORDER BY id').all(child.id, sourceWeek);
if (!source.length) return res.status(404).json({ error: `上周（${sourceWeek} 起）没有计划可复制`});
const existing = db.prepare('SELECT COUNT(*) n FROM weekly_plans WHERE child_id=? AND week_start=?').get(child.id, targetWeek).n;
if (existing &&!(req.body && req.body.force))
return res.status(409).json({ error: `本周已有 ${existing} 行计划，确认覆盖式追加请带 force=true`, existing});
const ins = db.prepare(`INSERT INTO weekly_plans(child_id,week_start,service_content,goal,mon,tue,wed,thu,fri,teacher_summary,created_by)
VALUES(?,?,?,?,NULL,NULL,NULL,NULL,NULL,'',?)`);
const tx = db.transaction(() => { for (const p of source) ins.run(child.id, targetWeek, p.service_content, p.goal, req.user.id);});
tx();
audit(req.user, 'copy_last_week_plan', `${child.code} ${sourceWeek}->${targetWeek} 共${source.length}行`);
res.status(201).json({ copied: source.length, source_week: sourceWeek, week_start: targetWeek});
});
// 整行批量评分：周一至周五设为同一分数
app.post('/api/children/:id/plans/:planId/batch-score', requireAuth, requireRole('admin', 'teacher'), (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
const score = req.body ? req.body.score: undefined;
if (!validScore(score) || score === '' || score === null || score === undefined)
return res.status(400).json({ error: 'score 只能是 0/1/2/3'});
const v = Number(score);
const info = db.prepare(`UPDATE weekly_plans SET mon=?,tue=?,wed=?,thu=?,fri=?,updated_at=datetime('now')
WHERE id=? AND child_id=?`).run(v, v, v, v, v, Number(req.params.planId), child.id);
if (!info.changes) return res.status(404).json({ error: '周计划不存在'});
audit(req.user, 'batch_score', `${child.code} plan_id=${req.params.planId} score=${v}`);
res.json({ ok: true, score: v});
});

// ---- 康复目标模板库 ----
app.get('/api/goal-templates', requireAuth, requireRole('admin', 'teacher'), (req, res) => {
res.json(db.prepare(`SELECT * FROM goal_templates WHERE is_preset=1 OR owner_id=?
ORDER BY is_preset DESC, category, id`).all(req.user.id));
});
app.post('/api/goal-templates', requireAuth, requireRole('admin', 'teacher'), (req, res) => {
const b = req.body || {};
if (!b.goal) return res.status(400).json({ error: '目标内容必填'});
const info = db.prepare('INSERT INTO goal_templates(owner_id,category,service_content,goal,is_preset) VALUES(?,?,?,?,0)')
.run(req.user.id, b.category || '我的模板', b.service_content || '', b.goal);
audit(req.user, 'create_template', b.category || '');
res.status(201).json(db.prepare('SELECT * FROM goal_templates WHERE id=?').get(info.lastInsertRowid));
});
app.delete('/api/goal-templates/:tid', requireAuth, requireRole('admin', 'teacher'), (req, res) => {
const t = db.prepare('SELECT * FROM goal_templates WHERE id=?').get(Number(req.params.tid));
if (!t) return res.status(404).json({ error: '模板不存在'});
if (t.is_preset) return res.status(403).json({ error: '预置模板不能删除'});
if (req.user.role !== 'admin' && t.owner_id !== req.user.id) return res.status(403).json({ error: '只能删除自己的模板'});
db.prepare('DELETE FROM goal_templates WHERE id=?').run(t.id);
res.json({ ok: true});
});
// 一键套用模板生成一行周计划
app.post('/api/children/:id/plans/from-template', requireAuth, requireRole('admin', 'teacher'), (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
const b = req.body || {};
const week = validDate(b.week_start)? b.week_start: mondayOf();
const t = db.prepare('SELECT * FROM goal_templates WHERE id=? AND (is_preset=1 OR owner_id=?)')
.get(Number(b.template_id), req.user.id);
if (!t) return res.status(404).json({ error: '模板不存在或无权使用'});
const info = db.prepare(`INSERT INTO weekly_plans(child_id,week_start,service_content,goal,created_by)
VALUES(?,?,?,?,?)`).run(child.id, week, b.service_content ?? t.service_content, b.goal ?? t.goal, req.user.id);
audit(req.user, 'apply_template', `${child.code} template_id=${t.id}`);
res.status(201).json({ id: info.lastInsertRowid, service_content: b.service_content ?? t.service_content, goal: b.goal ?? t.goal});
});

// ---- Daily records ----
app.get('/api/children/:id/records', requireAuth, (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
res.json(db.prepare(`SELECT r.*, u.display_name AS teacher_name FROM daily_records r
LEFT JOIN users u ON u.id=r.created_by WHERE r.child_id=? ORDER BY r.record_date DESC,r.id DESC LIMIT 100`).all(child.id));
});
app.post('/api/children/:id/records', requireAuth, requireRole('admin', 'teacher'), (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
const b = req.body || {};
if (!validDate(b.record_date)) return res.status(400).json({ error: '日期必填（YYYY-MM-DD）'});
// 快捷标签可代替打字：只点标签也能保存，内容自动拼装
const tags = { emotion: b.emotion || b.mood || '', cooperation: b.cooperation || '',
highlight: b.highlight || '', follow_up: b.follow_up || ''};
let content = String(b.content || '').trim();
if (!content) {
content = [tags.emotion && `情绪：${tags.emotion}`, tags.cooperation && `配合度：${tags.cooperation}`,
tags.highlight && `进步亮点：${tags.highlight}`, tags.follow_up && `需跟进：${tags.follow_up}`]
.filter(Boolean).join('；');
}
if (!content) return res.status(400).json({ error: '请填写记录内容，或至少点选一个快捷标签'});
const level = b.cooperation_level === undefined || b.cooperation_level === '' || b.cooperation_level === null
? null : Number(b.cooperation_level);
if (level !== null && ![1,2,3,4,5].includes(level)) return res.status(400).json({ error: '配合度评分只能是 1-5' });
const info = db.prepare(`INSERT INTO daily_records(child_id,record_date,content,mood,emotion,cooperation,highlight,follow_up,created_by,course_type,micro_progress,cooperation_level)
VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(child.id, b.record_date, content, tags.emotion,
tags.emotion, tags.cooperation, tags.highlight, tags.follow_up, req.user.id,
b.course_type || '', b.micro_progress || tags.highlight || '', level);
audit(req.user, 'create_record', `${child.code} ${b.record_date}`);
res.status(201).json(db.prepare('SELECT * FROM daily_records WHERE id=?').get(info.lastInsertRowid));
});

// ---- AI suggestions ----
function ruleSuggestion(child, plans, records) {
const scores = [];
for (const p of plans) for (const d of DAY_FIELDS) if (p[d]!== null) scores.push(p[d]);
const avg = scores.length? (scores.reduce((a, b) => a + b, 0) / scores.length): null;
const trend = scores.length >= 2
? (scores[scores.length - 1] > scores[0]? '完成度呈上升趋势': scores[scores.length - 1] < scores[0]? '完成度有所波动，需要更多支持': '完成度保持稳定')
: '记录数据还较少，建议继续积累观察';
const goals = plans.map(p => p.goal).filter(Boolean).join('；') || '暂无本周目标';
const summary = plans.map(p => p.teacher_summary).filter(Boolean).join('；');
return [
``,
`孩子代号 ${child.code}，当前发育阶段：${child.developmental_stage || '未填写'}。`,
`本周目标：${goals}。`,
avg === null? '本周暂无评分记录。': `本周已记录评分平均 ${avg.toFixed(2)} 分（3=独立完成，2=口头提示，1=部分协助，0=不会），${trend}。`,
summary? `教师总结：${summary}`: '',
records[0]? `最近记录：${records[0].content}`: '',
`家庭练习建议：每天安排 10-15 分钟与本周目标相关的亲子练习，先示范、再提示、逐步减少协助；记录孩子主动表达或独立完成的次数，下次上课反馈给老师。`,
`说明：本建议不做诊断，仅供教师与家长参考，请教师确认修改后再发送。`
].filter(Boolean).join('\n');
}
async function aiSuggestion(child, plans, records) {
// 只传必要字段：代号、阶段、类别、目标、评分、总结；不传姓名/生日/联系方式等直接标识
const payload = {
child_code: child.code, category: child.diagnosis_category, stage: child.developmental_stage,
abilities: child.abilities, habits: child.habits,
plans: plans.map(p => ({ service: p.service_content, goal: p.goal, scores: DAY_FIELDS.map(d => p[d]), summary: p.teacher_summary})),
recent_records: records.slice(0, 3).map(r => r.content)
};
const resp = await fetch(`${String(env.AI_BASE_URL).replace(/\/$/, '')}/chat/completions`, {
method: 'POST',
headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.AI_API_KEY}`},
body: JSON.stringify({
model: env.AI_MODEL, temperature: 0.4,
messages: [
{ role: 'system', content: '你是特殊教育教师的辅助助手。根据儿童本周康复计划评分（3独立完成/2口头提示/1部分协助/0不会）与教师记录，生成给家长的每日建议草稿和下周目标建议。严格约束：不做诊断、不下医学结论、不替代专业判断；仅供教师参考，须经教师审核确认后才能发送给家长。用简体中文，语气温和具体，给出可执行的家庭练习。'},
{ role: 'user', content: JSON.stringify(payload)}
]
})
});
if (!resp.ok) throw new Error(`AI 接口返回 ${resp.status}`);
const data = await resp.json();
const text = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
if (!text) throw new Error('AI 接口未返回内容');
return text;
}
function ruleDocument(child, kind, plans, records) {
const scores = [];
for (const p of plans) for (const d of DAY_FIELDS) if (p[d] !== null) scores.push(p[d]);
const avg = scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2) : '暂无';
const goals = plans.map(p => `${p.service_content}：${p.goal}`).filter(x => x !== '：').join('；') || '暂无本周目标';
const highlights = records.map(r => r.micro_progress || r.highlight).filter(Boolean).join('；') || '暂无记录';
const head = [`【${kind}草稿】孩子代号 ${child.code}，发育阶段：${child.developmental_stage || '未填写'}，当前训练重点：${child.training_focus || '未填写'}。`,
`近期目标：${goals}。`, `周计划评分均值：${avg}（3=独立完成，2=口头提示，1=部分协助，0=不会）。`,
`微小进步：${highlights}。`];
if (kind === 'IEP草稿') head.push('IEP 目标草稿（须教师按评估结果改定）：1) 在提示逐步减少下完成近期目标，评分由 1-2 分提升至 2-3 分；2) 每周记录主动表达/独立完成次数；3) 家庭每周配合练习 3 次并打卡反馈。');
else if (kind === '阶段评估') head.push('阶段评估草稿：结合评分均值与课堂记录判断本阶段目标达成情况，未达标目标下阶段继续并调整提示方式；本评估不做诊断。');
else head.push('档案小结草稿：汇总本阶段档案、课堂记录与家庭打卡，供教师补充观察后发布给家长。');
head.push('说明：本草稿由规则生成，不做诊断、不替代专业判断，须经教师审核修改确认后家长才可见。');
return head.join('\n');
}
app.post('/api/children/:id/suggestions/generate', requireAuth, requireRole('admin', 'teacher'), async (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
const week = (req.body && validDate(req.body.week_start))? req.body.week_start: mondayOf();
const kind = ['家庭训练方案','档案小结','阶段评估','IEP草稿','每日建议'].includes(req.body && req.body.kind)
? req.body.kind : '家庭训练方案';
const plans = db.prepare('SELECT * FROM weekly_plans WHERE child_id=? AND week_start=? ORDER BY id').all(child.id, week);
const records = db.prepare('SELECT * FROM daily_records WHERE child_id=? ORDER BY record_date DESC,id DESC LIMIT 5').all(child.id);
let content, source = 'rule';
if (kind !== '家庭训练方案' && kind !== '每日建议') {
content = ruleDocument(child, kind, plans, records);
} else if (env.AI_BASE_URL && env.AI_API_KEY && env.AI_MODEL) {
try { content = await aiSuggestion(child, plans, records); source = 'ai';}
catch (e) { content = ruleSuggestion(child, plans, records) + `\n（注：智能接口调用失败，已回退规则生成：${e.message}）`;}
} else {
content = ruleSuggestion(child, plans, records);
}
const title = (req.body && req.body.title) || `${kind} · ${todayStr()}`;
const info = db.prepare('INSERT INTO ai_suggestions(child_id,suggestion_date,content,source,created_by,kind,title) VALUES(?,?,?,?,?,?,?)')
.run(child.id, todayStr(), content, source, req.user.id, kind, title);
audit(req.user, 'generate_suggestion', `${child.code} source=${source}`);
res.status(201).json(db.prepare('SELECT * FROM ai_suggestions WHERE id=?').get(info.lastInsertRowid));
});
app.get('/api/children/:id/suggestions', requireAuth, (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
if (req.user.role === 'parent') {
return res.json(db.prepare("SELECT * FROM ai_suggestions WHERE child_id=? AND status='confirmed' ORDER BY id DESC").all(child.id));
}
res.json(db.prepare('SELECT * FROM ai_suggestions WHERE child_id=? ORDER BY id DESC').all(child.id));
});
function suggestionAction(action) {
return (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
const s = db.prepare('SELECT * FROM ai_suggestions WHERE id=? AND child_id=?').get(Number(req.params.sid), child.id);
if (!s) return res.status(404).json({ error: '建议不存在'});
if (action === 'edit') {
if (!req.body ||!req.body.content) return res.status(400).json({ error: '内容不能为空'});
db.prepare("UPDATE ai_suggestions SET content=?,updated_at=datetime('now') WHERE id=?").run(req.body.content, s.id);
} else if (action === 'confirm') {
db.prepare("UPDATE ai_suggestions SET status='confirmed',confirmed_at=datetime('now'),updated_at=datetime('now') WHERE id=?").run(s.id);
} else if (action === 'withdraw') {
db.prepare("UPDATE ai_suggestions SET status='withdrawn',updated_at=datetime('now') WHERE id=?").run(s.id);
}
audit(req.user, `suggestion_${action}`, `${child.code} suggestion_id=${s.id}`);
res.json(db.prepare('SELECT * FROM ai_suggestions WHERE id=?').get(s.id));
};
}
app.put('/api/children/:id/suggestions/:sid', requireAuth, requireRole('admin', 'teacher'), suggestionAction('edit'));
app.post('/api/children/:id/suggestions/:sid/confirm', requireAuth, requireRole('admin', 'teacher'), suggestionAction('confirm'));
app.post('/api/children/:id/suggestions/:sid/withdraw', requireAuth, requireRole('admin', 'teacher'), suggestionAction('withdraw'));

// ---- 家庭练习打卡（家长提交，教师查看）----
app.get('/api/children/:id/home-practice', requireAuth, (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
res.json(db.prepare('SELECT * FROM home_practice WHERE child_id=? ORDER BY practice_date DESC,id DESC LIMIT 100').all(child.id));
});
app.post('/api/children/:id/home-practice', requireAuth, requireRole('parent'), (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
const b = req.body || {};
if (!validDate(b.practice_date) ||!String(b.content || '').trim())
return res.status(400).json({ error: '练习日期与练习内容必填'});
const info = db.prepare('INSERT INTO home_practice(child_id,practice_date,content,performance,created_by) VALUES(?,?,?,?,?)')
.run(child.id, b.practice_date, String(b.content).trim(), b.performance || '', req.user.id);
audit(req.user, 'home_practice', `${child.code} ${b.practice_date}`);
res.status(201).json(db.prepare('SELECT * FROM home_practice WHERE id=?').get(info.lastInsertRowid));
});

// ---- 家校留言（家长提问，教师回复）----
app.get('/api/children/:id/messages', requireAuth, (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
res.json(db.prepare(`SELECT m.*, u.display_name AS author_name FROM messages m
LEFT JOIN users u ON u.id=m.author_id WHERE m.child_id=? ORDER BY m.id`).all(child.id));
});
app.post('/api/children/:id/messages', requireAuth, (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
const b = req.body || {};
if (!String(b.content || '').trim()) return res.status(400).json({ error: '留言内容不能为空'});
let parentId = null;
if (b.parent_message_id) {
const parent = db.prepare('SELECT * FROM messages WHERE id=? AND child_id=?').get(Number(b.parent_message_id), child.id);
if (!parent) return res.status(404).json({ error: '要回复的留言不存在'});
parentId = parent.id;
}
const info = db.prepare('INSERT INTO messages(child_id,author_id,author_role,parent_message_id,content) VALUES(?,?,?,?,?)')
.run(child.id, req.user.id, req.user.role, parentId, String(b.content).trim());
audit(req.user, parentId? 'message_reply': 'message_create', child.code);
res.status(201).json(db.prepare('SELECT * FROM messages WHERE id=?').get(info.lastInsertRowid));
});

// ---- 月度成长小结 ----
function monthlySummary(child, month) {
const plans = db.prepare(`SELECT * FROM weekly_plans WHERE child_id=? AND substr(week_start,1,7)=?
ORDER BY week_start,id`).all(child.id, month);
const goalMap = new Map();
for (const p of plans) {
const key = `${p.service_content}|${p.goal}`;
if (!goalMap.has(key)) goalMap.set(key, { service_content: p.service_content, goal: p.goal, scores: [], weekly: []});
const g = goalMap.get(key);
const vals = DAY_FIELDS.map(d => p[d]).filter(v => v !== null);
g.scores.push(...vals);
g.weekly.push({ week_start: p.week_start, avg: vals.length? +(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2): null, filled: vals.length});
}
const goals = [...goalMap.values()].map(g => ({
service_content: g.service_content, goal: g.goal,
avg: g.scores.length? +(g.scores.reduce((a, b) => a + b, 0) / g.scores.length).toFixed(2): null,
score_count: g.scores.length, weekly: g.weekly,
trend: g.weekly.filter(w => w.avg !== null).length >= 2
? (g.weekly.filter(w => w.avg !== null).slice(-1)[0].avg > g.weekly.filter(w => w.avg !== null)[0].avg? '上升'
: g.weekly.filter(w => w.avg !== null).slice(-1)[0].avg < g.weekly.filter(w => w.avg !== null)[0].avg? '波动': '稳定')
: '数据不足'
}));
const records = db.prepare(`SELECT * FROM daily_records WHERE child_id=? AND substr(record_date,1,7)=?
ORDER BY record_date,id`).all(child.id, month);
const practice = db.prepare(`SELECT * FROM home_practice WHERE child_id=? AND substr(practice_date,1,7)=?
ORDER BY practice_date,id`).all(child.id, month);
return {
child: { id: child.id, code: child.code, name: child.name, class_name: child.class_name || '',
developmental_stage: child.developmental_stage},
month, goals,
record_count: records.length,
highlights: records.map(r => r.highlight).filter(Boolean),
follow_ups: records.map(r => r.follow_up).filter(Boolean),
home_practice_count: practice.length,
teacher_summaries: plans.filter(p => p.teacher_summary).map(p => ({ week_start: p.week_start, summary: p.teacher_summary})),
confirmed_suggestions: db.prepare(`SELECT COUNT(*) n FROM ai_suggestions
WHERE child_id=? AND status='confirmed' AND substr(suggestion_date,1,7)=?`).get(child.id, month).n
};
}
function validMonth(m) { return typeof m === 'string' && /^\d{4}-\d{2}$/.test(m);}
app.get('/api/children/:id/monthly-summary', requireAuth, (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
const month = validMonth(req.query.month)? req.query.month: todayStr().slice(0, 7);
res.json(monthlySummary(child, month));
});
app.get('/api/children/:id/monthly-summary/print', requireAuth, (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
const month = validMonth(req.query.month)? req.query.month: todayStr().slice(0, 7);
const s = monthlySummary(child, month);
const goalRows = s.goals.map(g => `<tr><td>${esc(g.service_content)}</td><td>${esc(g.goal)}</td>
<td>${g.avg === null? '未记录': g.avg}</td><td>${g.score_count}</td><td>${esc(g.trend)}</td>
<td>${g.weekly.map(w => `${esc(w.week_start)}：${w.avg === null? '—': w.avg}`).join('<br>')}</td></tr>`).join('');
res.setHeader('Content-Type', 'text/html; charset=utf-8');
res.send(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>月度成长小结</title>
<style>body{font-family:"Microsoft YaHei",sans-serif;margin:32px;color:#111}table{border-collapse:collapse;width:100%}
th,td{border:1px solid #333;padding:8px;text-align:left}h1{font-size:20px;text-align:center}@media print{button{display:none}}</style></head>
<body><h1>月度成长小结（${esc(month)}）</h1>
<p>儿童姓名：${esc(s.child.name)}　档案编号：${esc(s.child.code)}　班级：${esc(s.child.class_name)}　发育阶段：${esc(s.child.developmental_stage || '')}</p>
<p>本月每日记录 ${s.record_count} 条 · 家庭练习打卡 ${s.home_practice_count} 次 · 已确认建议 ${s.confirmed_suggestions} 条</p>
<table><thead><tr><th>服务内容</th><th>康复目标</th><th>评分均值</th><th>记录格数</th><th>趋势</th><th>各周均值</th></tr></thead>
<tbody>${goalRows || '<tr><td colspan="6">本月暂无周计划</td></tr>'}</tbody></table>
<p class="muted">评分：3 独立完成 · 2 口头提示 · 1 部分协助 · 0 不会</p>
<h3>教师总结汇总</h3>${s.teacher_summaries.map(t => `<p>${esc(t.week_start)} 起：${esc(t.summary)}</p>`).join('') || '<p>暂无</p>'}
<h3>进步亮点</h3><p>${s.highlights.map(esc).join('；') || '暂无'}</p>
<h3>需跟进</h3><p>${s.follow_ups.map(esc).join('；') || '暂无'}</p>
<button onclick="window.print()">打印</button></body></html>`);
});

// ---- v1.2 七色光模块：工作台 / 快速归档 / 课堂记录 / 课表课时 / 方案发布 / 成长报告 / 人员台账 / 系统管理 ----
const getSetting = k => (db.prepare('SELECT value FROM settings WHERE key=?').get(k) || {}).value || '';
app.get('/api/settings', requireAuth, (req, res) => res.json({
institution_name: getSetting('institution_name'), institution_desc: getSetting('institution_desc')}));
app.put('/api/settings', requireAuth, requireRole('admin'), (req, res) => {
const b = req.body || {};
if (b.institution_name !== undefined) {
if (!String(b.institution_name).trim()) return res.status(400).json({ error: '机构名称不能为空'});
db.prepare("INSERT INTO settings(key,value) VALUES('institution_name',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
.run(String(b.institution_name).trim());
}
if (b.institution_desc !== undefined)
db.prepare("INSERT INTO settings(key,value) VALUES('institution_desc',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
.run(String(b.institution_desc));
audit(req.user, 'update_settings', getSetting('institution_name'));
res.json({ institution_name: getSetting('institution_name'), institution_desc: getSetting('institution_desc')});
});

app.get('/api/workbench', requireAuth, (req, res) => {
const children = scopedChildren(req);
const ids = children.map(c => c.id);
const today = todayStr(), week = mondayOf();
const inIds = ids.length ? ids.map(() => '?').join(',') : 'NULL';
const recent = ids.length ? db.prepare(`SELECT r.*, ch.name AS child_name, ch.code AS child_code
FROM daily_records r JOIN children ch ON ch.id=r.child_id WHERE r.child_id IN (${inIds})
ORDER BY r.record_date DESC, r.id DESC LIMIT 10`).all(...ids) : [];
const missingToday = children.filter(c =>
!db.prepare('SELECT id FROM daily_records WHERE child_id=? AND record_date=?').get(c.id, today));
const pending = ids.length ? db.prepare(`SELECT COUNT(*) n FROM ai_suggestions
WHERE child_id IN (${inIds}) AND status='draft'`).get(...ids).n : 0;
const published = ids.length ? db.prepare(`SELECT COUNT(*) n FROM ai_suggestions
WHERE child_id IN (${inIds}) AND status='confirmed'`).get(...ids).n : 0;
const unreplied = ids.length ? db.prepare(`SELECT COUNT(*) n FROM messages m
WHERE m.child_id IN (${inIds}) AND m.author_role='parent' AND m.parent_message_id IS NULL
AND NOT EXISTS (SELECT 1 FROM messages r WHERE r.parent_message_id=m.id)`).get(...ids).n : 0;
const renewal = ids.length ? db.prepare(`SELECT co.*, ch.name AS child_name, ch.code AS child_code,
(co.total_lessons-co.used_lessons) AS remaining_lessons FROM courses co JOIN children ch ON ch.id=co.child_id
WHERE co.child_id IN (${inIds}) AND co.status='在读' AND (co.total_lessons-co.used_lessons)<=5
ORDER BY remaining_lessons`).all(...ids) : [];
const plans = ids.length ? db.prepare(`SELECT mon,tue,wed,thu,fri FROM weekly_plans
WHERE child_id IN (${inIds}) AND week_start=?`).all(...ids, week) : [];
let filled = 0, total = 0;
for (const p of plans) for (const d of DAY_FIELDS) { total++; if (p[d] !== null) filled++; }
res.json({
institution_name: getSetting('institution_name'), date: today, week_start: week,
steps: ['创建孩子', '完善一生一档', '登记课程', '生成档案小结', '发布计划', '家长查看'],
overview: { children: children.length,
classes: req.user.role === 'admin' ? db.prepare('SELECT COUNT(*) n FROM classes').get().n
: new Set(children.map(c => c.class_id).filter(Boolean)).size,
teachers: req.user.role === 'parent' ? null : db.prepare("SELECT COUNT(*) n FROM users WHERE role='teacher'").get().n,
parents: req.user.role === 'parent' ? null : db.prepare("SELECT COUNT(*) n FROM users WHERE role='parent'").get().n,
records_today: children.length - missingToday.length,
week_completion_rate: total ? Math.round(filled / total * 100) : 0,
pending_suggestions: pending, published_plans: published, renewal_alerts: renewal.length},
recent_records: recent,
todos: { missing_records: missingToday.map(c => ({ id: c.id, code: c.code, name: c.name, class_name: c.class_name })),
pending_suggestions: pending, unreplied_messages: unreplied, renewal_alerts: renewal}
});
});

// 快速归档：批量勾选多名孩子一次生成课堂记录；client_token 防重复提交，任一孩子越权则整批拒绝
app.post('/api/quick-archive', requireAuth, requireRole('admin', 'teacher'), (req, res) => {
const b = req.body || {};
if (!validDate(b.record_date)) return res.status(400).json({ error: '日期必填（YYYY-MM-DD）'});
if (!String(b.course_type || '').trim()) return res.status(400).json({ error: '课程类型必填'});
const childIds = [...new Set((Array.isArray(b.child_ids) ? b.child_ids : []).map(Number).filter(Boolean))];
if (!childIds.length) return res.status(400).json({ error: '请至少勾选一名孩子'});
const token = String(b.client_token || '').trim();
if (token) {
const existing = db.prepare('SELECT COUNT(*) n FROM daily_records WHERE client_token=?').get(token).n;
if (existing) return res.json({ duplicate: true, created: 0, existing,
message: '本次归档已提交过，未重复写入'});
}
const children = childIds.map(id => childById(id));
if (children.some(c => !c)) return res.status(404).json({ error: '有儿童档案不存在'});
if (children.some(c => !canAccessChild(req, c)))
return res.status(403).json({ error: '包含非本班儿童，整批已拒绝，未写入任何记录'});
const level = b.cooperation_level === undefined || b.cooperation_level === '' || b.cooperation_level === null
? null : Number(b.cooperation_level);
if (level !== null && ![1,2,3,4,5].includes(level)) return res.status(400).json({ error: '配合度评分只能是 1-5'});
const overrides = (b.overrides && typeof b.overrides === 'object') ? b.overrides : {};
const ins = db.prepare(`INSERT INTO daily_records(child_id,record_date,content,mood,emotion,cooperation,highlight,follow_up,created_by,course_type,micro_progress,cooperation_level,client_token)
VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`);
const created = [];
const tx = db.transaction(() => {
for (const child of children) {
const o = overrides[child.id] || overrides[String(child.id)] || {};
const content = String(o.content ?? b.content ?? '').trim() ||
`${b.course_type}课堂记录${(o.micro_progress ?? b.micro_progress) ? '：' + (o.micro_progress ?? b.micro_progress) : ''}`;
const oLevel = o.cooperation_level === undefined || o.cooperation_level === '' ? level : Number(o.cooperation_level);
const info = ins.run(child.id, b.record_date, content, o.emotion || b.emotion || '', o.emotion || b.emotion || '',
o.cooperation || b.cooperation || '', o.micro_progress ?? b.micro_progress ?? '', o.follow_up || b.follow_up || '',
req.user.id, String(b.course_type).trim(), o.micro_progress ?? b.micro_progress ?? '',
[1,2,3,4,5].includes(oLevel) ? oLevel : null, token);
created.push(info.lastInsertRowid);
}
});
tx();
audit(req.user, 'quick_archive', `${b.record_date} ${b.course_type} 共${created.length}名儿童`);
res.status(201).json({ duplicate: false, created: created.length, record_ids: created});
});

// 课堂记录总览（按日期/孩子/课程筛选，权限范围内）
app.get('/api/class-records', requireAuth, (req, res) => {
const ids = scopedChildren(req).map(c => c.id);
if (!ids.length) return res.json([]);
const conds = [`r.child_id IN (${ids.map(() => '?').join(',')})`], params = [...ids];
if (validDate(req.query.date)) { conds.push('r.record_date=?'); params.push(req.query.date);}
if (req.query.child_id) { conds.push('r.child_id=?'); params.push(Number(req.query.child_id));}
if (req.query.course_type) { conds.push('r.course_type=?'); params.push(String(req.query.course_type));}
res.json(db.prepare(`SELECT r.*, ch.name AS child_name, ch.code AS child_code, u.display_name AS teacher_name
FROM daily_records r JOIN children ch ON ch.id=r.child_id LEFT JOIN users u ON u.id=r.created_by
WHERE ${conds.join(' AND ')} ORDER BY r.record_date DESC, r.id DESC LIMIT 300`).all(...params));
});

// ---- 课表与课时 ----
function courseRow(co) {
const remaining = co.total_lessons - co.used_lessons;
return { ...co, remaining_lessons: remaining, renewal_alert: co.status === '在读' && remaining <= 5 };
}
function validateCourse(b, res) {
const total = Number(b.total_lessons), used = Number(b.used_lessons ?? 0);
if (!String(b.course_type || '').trim()) { res.status(400).json({ error: '课程类型必填'}); return null;}
if (!Number.isInteger(total) || total < 0 || !Number.isInteger(used) || used < 0 || used > total) {
res.status(400).json({ error: '课时须为非负整数且已上不能超过总课时'}); return null;}
const weekday = b.weekday === undefined || b.weekday === '' || b.weekday === null ? null : Number(b.weekday);
if (weekday !== null && ![1,2,3,4,5,6].includes(weekday)) {
res.status(400).json({ error: '排课星期只能是周一至周六（1-6）'}); return null;}
if (b.start_time && !/^\d{2}:\d{2}$/.test(b.start_time)) {
res.status(400).json({ error: '上课时间格式须为 HH:MM'}); return null;}
return { total, used, weekday };
}
app.get('/api/courses', requireAuth, (req, res) => {
const ids = scopedChildren(req).map(c => c.id);
if (!ids.length) return res.json([]);
const conds = [`co.child_id IN (${ids.map(() => '?').join(',')})`], params = [...ids];
if (req.query.child_id) { conds.push('co.child_id=?'); params.push(Number(req.query.child_id));}
if (req.query.teacher_id) { conds.push('co.teacher_id=?'); params.push(Number(req.query.teacher_id));}
if (req.query.weekday) { conds.push('co.weekday=?'); params.push(Number(req.query.weekday));}
res.json(db.prepare(`SELECT co.*, ch.name AS child_name, ch.code AS child_code, u.display_name AS teacher_name
FROM courses co JOIN children ch ON ch.id=co.child_id LEFT JOIN users u ON u.id=co.teacher_id
WHERE ${conds.join(' AND ')} ORDER BY co.weekday, co.start_time, co.id`).all(...params).map(courseRow));
});
app.post('/api/courses', requireAuth, requireRole('admin', 'teacher'), (req, res) => {
const b = req.body || {};
const child = childById(b.child_id);
if (!child) return res.status(404).json({ error: '儿童档案不存在'});
if (!canAccessChild(req, child)) return res.status(403).json({ error: '无权为非本班儿童登记课程'});
const v = validateCourse(b, res); if (!v) return;
const teacherId = req.user.role === 'teacher' ? req.user.id : (b.teacher_id || child.class_teacher_id || null);
const info = db.prepare(`INSERT INTO courses(child_id,teacher_id,course_type,total_lessons,used_lessons,weekday,start_time,status,notes)
VALUES(?,?,?,?,?,?,?,?,?)`).run(child.id, teacherId, String(b.course_type).trim(), v.total, v.used, v.weekday,
b.start_time || '', ['在读','暂停','结业'].includes(b.status) ? b.status : '在读', b.notes || '');
audit(req.user, 'create_course', `${child.code} ${b.course_type} 共${v.total}课时`);
res.status(201).json(courseRow(db.prepare('SELECT * FROM courses WHERE id=?').get(info.lastInsertRowid)));
});
function accessibleCourse(req, res) {
const co = db.prepare('SELECT * FROM courses WHERE id=?').get(Number(req.params.id));
if (!co) { res.status(404).json({ error: '课程登记不存在'}); return null;}
if (!canAccessChild(req, childById(co.child_id))) { res.status(403).json({ error: '无权操作该课程'}); return null;}
return co;
}
app.put('/api/courses/:id', requireAuth, requireRole('admin', 'teacher'), (req, res) => {
const co = accessibleCourse(req, res); if (!co) return;
const b = { ...co, ...(req.body || {})};
const v = validateCourse(b, res); if (!v) return;
db.prepare(`UPDATE courses SET teacher_id=?,course_type=?,total_lessons=?,used_lessons=?,weekday=?,start_time=?,status=?,notes=?,updated_at=datetime('now') WHERE id=?`)
.run(req.user.role === 'teacher' ? co.teacher_id : (b.teacher_id || null), String(b.course_type).trim(),
v.total, v.used, v.weekday, b.start_time || '',
['在读','暂停','结业'].includes(b.status) ? b.status : co.status, b.notes || '', co.id);
audit(req.user, 'update_course', `course_id=${co.id}`);
res.json(courseRow(db.prepare('SELECT * FROM courses WHERE id=?').get(co.id)));
});
app.delete('/api/courses/:id', requireAuth, requireRole('admin', 'teacher'), (req, res) => {
const co = accessibleCourse(req, res); if (!co) return;
db.prepare('DELETE FROM courses WHERE id=?').run(co.id);
audit(req.user, 'delete_course', `course_id=${co.id}`);
res.json({ ok: true});
});

// ---- 方案与发布（智能建议草稿 → 教师审核 → 发布给家长；无问答入口）----
app.get('/api/plans-publish', requireAuth, (req, res) => {
const ids = scopedChildren(req).map(c => c.id);
if (!ids.length) return res.json([]);
const conds = [`s.child_id IN (${ids.map(() => '?').join(',')})`], params = [...ids];
if (req.user.role === 'parent') conds.push("s.status='confirmed'");
else if (['draft','confirmed','withdrawn'].includes(req.query.status)) {
conds.push('s.status=?'); params.push(req.query.status);}
if (req.query.kind) { conds.push('s.kind=?'); params.push(String(req.query.kind));}
if (req.query.child_id) { conds.push('s.child_id=?'); params.push(Number(req.query.child_id));}
res.json(db.prepare(`SELECT s.*, ch.name AS child_name, ch.code AS child_code
FROM ai_suggestions s JOIN children ch ON ch.id=s.child_id
WHERE ${conds.join(' AND ')} ORDER BY s.id DESC LIMIT 300`).all(...params));
});
app.post('/api/children/:id/suggestions', requireAuth, requireRole('admin', 'teacher'), (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
const b = req.body || {};
if (!String(b.content || '').trim()) return res.status(400).json({ error: '方案内容不能为空'});
const kind = ['家庭训练方案','档案小结','阶段评估','IEP草稿','每日建议'].includes(b.kind) ? b.kind : '家庭训练方案';
const publish = b.status === 'confirmed';
const info = db.prepare(`INSERT INTO ai_suggestions(child_id,suggestion_date,content,source,created_by,kind,title,status,confirmed_at)
VALUES(?,?,?,?,?,?,?,?,?)`).run(child.id, todayStr(), String(b.content).trim(), 'manual', req.user.id, kind,
b.title || `${kind} · ${todayStr()}`, publish ? 'confirmed' : 'draft', publish ? new Date().toISOString() : null);
audit(req.user, 'create_plan_doc', `${child.code} ${kind} ${publish ? '已发布' : '草稿'}`);
res.status(201).json(db.prepare('SELECT * FROM ai_suggestions WHERE id=?').get(info.lastInsertRowid));
});

// ---- 成长报告 ----
function growthReport(child, range) {
const months = { month: 1, '3m': 3, '6m': 6 }[range];
let start = null;
if (months) { const d = new Date(); d.setMonth(d.getMonth() - months); start = d.toISOString().slice(0, 10);}
const records = start
? db.prepare('SELECT * FROM daily_records WHERE child_id=? AND record_date>=? ORDER BY record_date,id').all(child.id, start)
: db.prepare('SELECT * FROM daily_records WHERE child_id=? ORDER BY record_date,id').all(child.id);
const coopMap = { '主动配合': 5, '提示后配合': 4, '部分配合': 3, '抗拒': 1 };
const levels = records.map(r => r.cooperation_level ?? coopMap[r.cooperation]).filter(v => v);
const plans = start
? db.prepare('SELECT * FROM weekly_plans WHERE child_id=? AND week_start>=? ORDER BY week_start,id').all(child.id, addDays(start, -6))
: db.prepare('SELECT * FROM weekly_plans WHERE child_id=? ORDER BY week_start,id').all(child.id);
const weekMap = new Map();
for (const p of plans) {
if (!weekMap.has(p.week_start)) weekMap.set(p.week_start, []);
for (const d of DAY_FIELDS) if (p[d] !== null) weekMap.get(p.week_start).push(p[d]);
}
const weeklyTrend = [...weekMap.entries()].map(([week_start, vals]) => ({
week_start, avg: vals.length ? +(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2) : null, filled: vals.length}));
const practice = start
? db.prepare('SELECT COUNT(*) n FROM home_practice WHERE child_id=? AND practice_date>=?').get(child.id, start).n
: db.prepare('SELECT COUNT(*) n FROM home_practice WHERE child_id=?').get(child.id).n;
return { child: { id: child.id, code: child.code, name: child.name, class_name: child.class_name || '',
developmental_stage: child.developmental_stage, training_focus: child.training_focus || '' },
range: range || 'all', start_date: start,
record_count: records.length,
avg_cooperation: levels.length ? +(levels.reduce((a, b) => a + b, 0) / levels.length).toFixed(2) : null,
micro_progress_count: records.filter(r => (r.micro_progress || r.highlight || '').trim()).length,
micro_progress: records.map(r => r.micro_progress || r.highlight).filter(Boolean).slice(-20),
home_practice_count: practice, weekly_trend: weeklyTrend,
documents: db.prepare(`SELECT id,kind,title,content,suggestion_date,confirmed_at FROM ai_suggestions
WHERE child_id=? AND status='confirmed' ORDER BY id DESC`).all(child.id),
course_summary: enrichChild(child).course_summary };
}
app.get('/api/children/:id/growth-report', requireAuth, (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
const range = ['all','month','3m','6m'].includes(req.query.range) ? req.query.range : 'all';
res.json(growthReport(child, range));
});
app.get('/api/children/:id/growth-report/print', requireAuth, (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
const range = ['all','month','3m','6m'].includes(req.query.range) ? req.query.range : 'all';
const r = growthReport(child, range);
const rangeName = { all: '全部', month: '本月', '3m': '近三月', '6m': '近半年' }[range];
res.setHeader('Content-Type', 'text/html; charset=utf-8');
res.send(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>成长报告（家长版）</title>
<style>body{font-family:"Microsoft YaHei",sans-serif;margin:32px;color:#111}table{border-collapse:collapse;width:100%}
th,td{border:1px solid #333;padding:8px;text-align:left}h1{font-size:20px;text-align:center}
pre{white-space:pre-wrap;font-family:inherit}@media print{button{display:none}}</style></head>
<body><h1>${esc(getSetting('institution_name'))} · 成长报告（家长版）</h1>
<p>儿童姓名：${esc(r.child.name)}　档案编号：${esc(r.child.code)}　班级：${esc(r.child.class_name)}　范围：${rangeName}</p>
<p>发育阶段：${esc(r.child.developmental_stage || '')}　当前训练重点：${esc(r.child.training_focus || '')}</p>
<p>课堂记录 ${r.record_count} 条 · 平均配合度 ${r.avg_cooperation ?? '暂无'}（满分5） · 微小进步 ${r.micro_progress_count} 次 ·
家庭练习打卡 ${r.home_practice_count} 次 · 剩余课时 ${r.course_summary.remaining_lessons}</p>
<table><thead><tr><th>周起始（周一）</th><th>周计划评分均值</th><th>已填格数</th></tr></thead>
<tbody>${r.weekly_trend.map(w => `<tr><td>${esc(w.week_start)}</td><td>${w.avg ?? '未记录'}</td><td>${w.filled}</td></tr>`).join('')
|| '<tr><td colspan="3">暂无周计划评分</td></tr>'}</tbody></table>
<p>评分：3 独立完成 · 2 口头提示 · 1 部分协助 · 0 不会</p>
<h3>微小进步</h3><p>${r.micro_progress.map(esc).join('；') || '暂无'}</p>
<h3>教师已发布的方案与小结</h3>
${r.documents.map(d => `<h4>${esc(d.title || d.kind)}</h4><pre>${esc(d.content)}</pre>`).join('') || '<p>暂无已发布内容</p>'}
<button onclick="window.print()">打印</button></body></html>`);
});

// ---- 人员台账（管理员）----
app.get('/api/people', requireAuth, requireRole('admin'), (req, res) => {
const q = String(req.query.q || '').trim();
const match = u => !q || u.display_name.includes(q) || u.username.includes(q);
const teachers = db.prepare("SELECT id,username,display_name,created_at FROM users WHERE role='teacher' ORDER BY id").all()
.filter(match).map(u => ({ ...u,
classes: db.prepare('SELECT id,name FROM classes WHERE teacher_id=? ORDER BY id').all(u.id),
child_count: db.prepare(`SELECT COUNT(*) n FROM children ch JOIN classes c ON c.id=ch.class_id
WHERE c.teacher_id=? AND ch.status='在读'`).get(u.id).n,
course_count: db.prepare("SELECT COUNT(*) n FROM courses WHERE teacher_id=? AND status='在读'").get(u.id).n }));
const parents = db.prepare("SELECT id,username,display_name,created_at FROM users WHERE role='parent' ORDER BY id").all()
.filter(match).map(u => ({ ...u,
children: db.prepare('SELECT id,code,name,status FROM children WHERE parent_id=? ORDER BY id').all(u.id) }))
.map(u => ({ ...u, child_count: u.children.length }));
res.json({ teachers, parents });
});

// ---- Export / print ----
app.get('/api/children/:id/export.csv', requireAuth, (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
const week = req.query.week_start;
const plans = week
? db.prepare('SELECT * FROM weekly_plans WHERE child_id=? AND week_start=? ORDER BY id').all(child.id, week)
: db.prepare('SELECT * FROM weekly_plans WHERE child_id=? ORDER BY week_start,id').all(child.id);
const csvCell = v => `"${String(v?? '').replace(/"/g, '""')}"`;
const lines = [['档案编号', '姓名', '班级', '周起始(周一)', '服务内容', '康复目标', '周一', '周二', '周三', '周四', '周五', '教师总结'].join(',')];
for (const p of plans) lines.push([child.code, child.name, child.class_name || '', p.week_start, p.service_content, p.goal,
p.mon, p.tue, p.wed, p.thu, p.fri, p.teacher_summary].map(csvCell).join(','));
audit(req.user, 'export_csv', child.code);
res.setHeader('Content-Type', 'text/csv; charset=utf-8');
res.setHeader('Content-Disposition', `attachment; filename="weekly-plan-${child.code}.csv"`);
res.send('\ufeff' + lines.join('\r\n'));
});
app.get('/api/children/:id/print', requireAuth, (req, res) => {
const child = accessibleChild(req, res); if (!child) return;
const week = validDate(req.query.week_start)? req.query.week_start: mondayOf();
const plans = db.prepare('SELECT * FROM weekly_plans WHERE child_id=? AND week_start=? ORDER BY id').all(child.id, week);
const rows = plans.map(p => `<tr><td>${esc(p.service_content)}</td><td>${esc(p.goal)}</td>${DAY_FIELDS.map(d => `<td>${p[d] === null? '': p[d]}</td>`).join('')}<td>${esc(p.teacher_summary)}</td></tr>`).join('');
res.setHeader('Content-Type', 'text/html; charset=utf-8');
res.send(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>儿童个别化康复计划（周计划）</title>
<style>body{font-family:"Microsoft YaHei",sans-serif;margin:32px;color:#111}table{border-collapse:collapse;width:100%}th,td{border:1px solid #333;padding:8px;text-align:left}h1{font-size:20px;text-align:center}@media print{button{display:none}}</style></head>
<body><h1>儿童个别化康复计划（周计划）</h1>
<p>儿童姓名：${esc(child.name)}　档案编号：${esc(child.code)}　班级/组别：${esc(child.class_name || '')}　周起始（周一）：${esc(week)}</p>
<p>学习情况说明：3—独立完成　2—监督或口头提示　1—部分身体协助　0—不会</p>
<table><thead><tr><th>服务内容</th><th>康复目标</th><th>星期一</th><th>星期二</th><th>星期三</th><th>星期四</th><th>星期五</th><th>教师总结</th></tr></thead>
<tbody>${rows || '<tr><td colspan="8">本周暂无计划</td></tr>'}</tbody></table>
<p style="margin-top:24px">填表人签名：____________　填表日期：____________</p>
<button onclick="window.print()">打印</button></body></html>`);
});

app.get('/api/health', (req, res) => res.json({ ok: true}));
app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (req, res) => {
if (req.path.startsWith('/api/')) return res.status(404).json({ error: '接口不存在'});
res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: '服务器内部错误'});});
return { app, db};
}

if (require.main === module) {
const { app} = createApp();
const port = Number(process.env.PORT || 7860);
app.listen(port, '0.0.0.0', () => console.log(`七色光 · 儿童成长档案管理系统已启动: http://0.0.0.0:${port}`));
}
module.exports = { createApp, hashPassword, verifyPassword, mondayOf};
