/**
 * บัญชีครู — สคริปต์เก็บข้อมูลใน Google Sheets และรับสลิปจากคำสั่งลัด iPhone
 *
 * วิธีติดตั้ง
 * 1. สร้าง Google Sheets ใหม่ (sheets.new) ตั้งชื่อเช่น "บัญชีครู"
 * 2. เมนู ส่วนขยาย → Apps Script → ลบโค้ดเดิม แล้ววางไฟล์นี้ทั้งหมด → บันทึก
 * 3. กด การทำให้ใช้งานได้ (Deploy) → การทำให้ใช้งานได้รายการใหม่ → ประเภท: เว็บแอป
 *    ดำเนินการในฐานะ: ฉัน · ผู้ที่มีสิทธิ์เข้าถึง: ทุกคน → ทำให้ใช้งานได้ → อนุญาตสิทธิ์
 * 4. คัดลอก URL ของเว็บแอป (ลงท้ายด้วย /exec) ไปวางในแอพบัญชีครู หน้าตั้งค่า
 *
 * ความปลอดภัย: แอพจะสร้างรหัสลับตอนเชื่อมต่อครั้งแรก สคริปต์จำรหัสนั้นไว้
 * คำขอที่ไม่มีรหัสถูกต้องจะถูกปฏิเสธ (ล้างรหัสได้ด้วยฟังก์ชัน resetKey)
 */

const SHEET = 'รายการ';
const RULES = 'กฎหมวดหมู่';
const PENDING = 'รอจัดหมวด';
const COLS = ['id', 't', 'a', 'c', 'd', 'tm', 'n', 'cl', 'ts', 'src', 'ref', 'p', 'upd'];
const HEAD = ['รหัส', 'ประเภท', 'จำนวนเงิน', 'หมวดหมู่', 'วันที่', 'เวลา', 'บันทึก', 'เบิกคืน', 'สร้างเมื่อ', 'ที่มา', 'เลขอ้างอิงสลิป', 'ผู้รับเงิน', 'แก้ไขล่าสุด'];
const NUM = { a: 1, cl: 1, ts: 1, upd: 1 };
const TZ = 'Asia/Bangkok';

/* ---------- ผู้ใช้หลายคน (ครอบครัว) ----------
 * เจ้าของใช้รหัส KEY เดิม สมาชิกแต่ละคนมีรหัส ชีต รายชื่อร้าน งบ และการแจ้งเตือนของตัวเอง ไม่เห็นข้อมูลกัน
 * ใส่ชื่อจริงเฉพาะในสคริปต์ของตัวเอง อย่าใส่ในไฟล์บน GitHub
 */
const SELF_NAMES = []; // ชื่อบัญชีของเจ้าของ เขียนติดกันไม่มีคำนำหน้า เช่น ['สมชายใจดี'] โอนให้ชื่อนี้ไม่ต้องแจ้งเตือน
const MEMBERS = [];    // สมาชิกเริ่มต้น เช่น [{ name: 'แม่', self: 'สมศรี ใจดี' }] หรือเพิ่มจากหน้าตั้งค่าในแอพก็ได้
const OWNER = { pre: '', sheet: SHEET, rules: RULES, self: SELF_NAMES, name: '', owner: true };
let U = OWNER;
function props_() { return PropertiesService.getScriptProperties(); }
function getP_(n) { return props_().getProperty(U.pre + n); }
function setP_(n, v) { props_().setProperty(U.pre + n, v); }
function members_() {
  let a = [];
  try { a = JSON.parse(props_().getProperty('FAMILY') || '[]'); } catch (e) {}
  const n = a.length;
  MEMBERS.forEach(m => { if (!a.some(x => x.name === m.name)) a.push(newMember_(m.name, m.self, a)); });
  if (a.length !== n) props_().setProperty('FAMILY', JSON.stringify(a));
  return a;
}
function newMember_(name, self, a) {
  let i = 1;
  while (a.some(x => x.id === 'm' + i)) i++;
  return { id: 'm' + i, name: name, self: self || '', k: (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '') };
}
function asMember_(m) {
  return { pre: m.id + '_', sheet: SHEET + ' ' + m.name, rules: RULES + ' ' + m.name, self: m.self ? [normP_(m.self)] : [], name: m.name, owner: false };
}
function me_() { return { owner: U.owner, name: U.name }; }

function doGet(e) { return handle_(Object.assign({}, e.parameter)); }
function doPost(e) {
  let body = {};
  try { body = JSON.parse((e.postData && e.postData.contents) || '{}'); } catch (err) {
    body = { text: (e.postData && e.postData.contents) || '' };
  }
  return handle_(Object.assign({}, e.parameter, body));
}

function handle_(q) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const props = props_();
    U = OWNER;
    let key = props.getProperty('KEY');
    const k = String(q.k || '');
    if (!key) {
      if (q.op === 'hello' && k.length >= 16) { props.setProperty('KEY', k); key = k; }
      else return json_({ ok: false, err: 'not_setup' });
    }
    if (k !== key) {
      const m = k.length >= 32 ? members_().find(x => x.k === k) : null;
      if (m) U = asMember_(m);
    }
    if (k !== key && U.owner) return q.text != null ? text_('รหัสไม่ถูกต้อง ตรวจลิงก์ในคำสั่งลัดอีกครั้ง') : json_({ ok: false, err: 'bad_key' });
    ensure_();
    if (q.op === 'hello') return json_({ ok: true, me: me_() });
    if (q.op === 'family' || q.op === 'family_add') {
      if (!U.owner) return json_({ ok: false, err: 'owner_only' });
      const a = members_(), name = String(q.name || '').replace(/[\[\]*?:\/\\']/g, '').trim().slice(0, 30);
      if (q.op === 'family_add') {
        if (!name) return json_({ ok: false, err: 'no_name' });
        if (a.some(x => x.name === name)) return json_({ ok: false, err: 'dup_name' });
        a.push(newMember_(name, String(q.self || '').trim().slice(0, 60), a));
        props.setProperty('FAMILY', JSON.stringify(a));
      }
      return json_({ ok: true, members: a.map(x => ({ name: x.name, k: x.k, push: !!props.getProperty(x.id + '_PUSH') })) });
    }
    if (q.op === 'pushsub') { addSub_(q.sub); return json_({ ok: true }); }
    if (q.op === 'latest') {
      const last = readAll_().filter(x => x.src === 'slip').sort((a, b) => (b.ts || 0) - (a.ts || 0))[0] || null;
      let note = null;
      try { note = JSON.parse(getP_('NOTE') || 'null'); } catch (e) {}
      if (note && Date.now() - note.ts > 3 * 3600e3) note = null;
      return json_({ ok: true, item: last, note: note });
    }
    if (q.op === 'sync') {
      applyOps_(q.ops || []);
      if (q.budget != null && q.budget !== '') setP_('BUDGET', String(Number(q.budget) || 0));
      if (q.cb && typeof q.cb === 'object') setP_('CB', JSON.stringify(q.cb));
      if (q.shops && typeof q.shops === 'object') setP_('SHOPS', JSON.stringify(q.shops));
      return json_({ ok: true, me: me_(), items: readAll_(), budget: Number(getP_('BUDGET') || 0), cb: JSON.parse(getP_('CB') || 'null') });
    }
    if (q.text != null) return text_(q.mode === 'scan' ? scan_(String(q.text)) : slip_(String(q.text)));
    return json_({ ok: false, err: 'bad_op' });
  } finally {
    lock.releaseLock();
  }
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function text_(s) { return ContentService.createTextOutput(s).setMimeType(ContentService.MimeType.TEXT); }

/* ---------- ชีต ---------- */
function ensure_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(U.sheet);
  if (!sh) {
    sh = U.owner ? ss.insertSheet(U.sheet, 0) : ss.insertSheet(U.sheet);
    sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold').setBackground('#eaf0ff');
    sh.setFrozenRows(1);
    sh.getRange('A:Z').setNumberFormat('@'); // เก็บเป็นข้อความ กัน Sheets แปลงวันที่/เวลาเอง
    const s1 = ss.getSheetByName('Sheet1') || ss.getSheetByName('ชีต1');
    if (s1 && s1.getLastRow() === 0) ss.deleteSheet(s1);
  }
  let r = ss.getSheetByName(U.rules);
  if (!r) {
    r = ss.insertSheet(U.rules);
    r.getRange(1, 1, 1, 2).setValues([['ผู้รับเงิน (ตามสลิป)', 'หมวดหมู่']]).setFontWeight('bold').setBackground('#eaf0ff');
    r.setFrozenRows(1);
    r.getRange('A:B').setNumberFormat('@');
  }
  return sh;
}

function readAll_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(U.sheet);
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, COLS.length).getDisplayValues()
    .filter(r => r[0])
    .map(r => {
      const o = {};
      COLS.forEach((c, i) => { if (r[i] !== '') o[c] = NUM[c] ? Number(r[i]) : r[i]; });
      return o;
    });
}

function applyOps_(ops) {
  const sh = SpreadsheetApp.getActive().getSheetByName(U.sheet);
  const n = sh.getLastRow() - 1;
  const ids = n > 0 ? sh.getRange(2, 1, n, 1).getValues().map(r => String(r[0])) : [];
  const rowOf = {};
  ids.forEach((id, i) => { if (id) rowOf[id] = i + 2; });
  const now = Date.now(), add = [], del = [];
  ops.forEach(op => {
    if (op.op === 'del' && rowOf[op.id]) del.push(rowOf[op.id]);
    if (op.op === 'put' && op.item && op.item.id) {
      const it = Object.assign({}, op.item, { upd: now });
      const row = COLS.map(c => it[c] == null ? '' : String(it[c]));
      if (rowOf[it.id]) sh.getRange(rowOf[it.id], 1, 1, COLS.length).setValues([row]);
      else { add.push(row); rowOf[it.id] = -1; }
      if (it.p && it.c && it.c !== PENDING && it.t === 'out') setRule_(it.p, it.c);
    }
  });
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, COLS.length).setNumberFormat('@').setValues(add);
  del.sort((x, y) => y - x).forEach(r => sh.deleteRow(r));
}

function rules_() {
  const r = SpreadsheetApp.getActive().getSheetByName(U.rules);
  const n = r.getLastRow() - 1;
  const m = {};
  if (n > 0) r.getRange(2, 1, n, 2).getDisplayValues().forEach(x => { if (x[0]) m[norm_(x[0])] = x[1]; });
  return m;
}
function setRule_(name, cat) {
  const r = SpreadsheetApp.getActive().getSheetByName(U.rules);
  const n = r.getLastRow() - 1;
  const key = norm_(name);
  if (n > 0) {
    const v = r.getRange(2, 1, n, 1).getDisplayValues();
    for (let i = 0; i < v.length; i++) if (norm_(v[i][0]) === key) { r.getRange(i + 2, 2).setValue(cat); return; }
  }
  r.appendRow([name, cat]);
}
// โอนเข้าบัญชีตัวเอง ไม่ต้องแจ้งเตือน (รองรับชื่อที่ธนาคารย่อหรือปิดบางตัว)
function normP_(s) { return String(s || '').replace(/^(นาย|นางสาว|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.|MRS?\.?|MS\.?|MISS)\s*/i, '').replace(/\s+/g, '').toLowerCase(); }
function isSelf_(p) { const n = normP_(p); return n.length >= 3 && U.self.some(x => n.indexOf(x.slice(0, Math.min(5, n.length))) === 0 && (x.indexOf(n.replace(/[x*]+$/i, '')) === 0 || n.indexOf(x) === 0)); }
function knownShop_(p) {
  if (!p) return false;
  let shops = {};
  try { shops = JSON.parse(getP_('SHOPS') || '{}'); } catch (e) {}
  return !!shops[normP_(p)] || !!rules_()[norm_(p)];
}
function norm_(s) { return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase(); }

/* ---------- รับสลิปจากคำสั่งลัด ---------- */
function slip_(text, quiet) {
  const s = parseSlip(text);
  if (!s.ok) return s.msg;
  const items = readAll_();
  const nr = r => String(r || '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1');
  // เลขอ้างอิงใกล้กันมาก (อ่านผิด 1–2 ตัว) หรือสลิปไม่มีเลขอ้างอิง → ถือว่าเป็นสลิปเดียวกัน
  const near = (a, b) => {
    a = nr(a); b = nr(b);
    if (!a || !b) return false;
    if (a === b || a[0] === 'H' || b[0] === 'H') return true;
    if (a.length !== b.length) return false;
    let d = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
    return d <= 2;
  };
  const dup = items.some(x => x.src === 'slip' && (
    (x.ref && nr(x.ref) === nr(s.ref)) ||
    (Number(x.a) === s.a && x.d === s.d && x.tm && x.tm === s.tm && norm_(x.p) === norm_(s.p) && near(x.ref, s.ref))
  ));
  if (dup) return 'สลิปนี้บันทึกไปแล้ว (' + fmt_(s.a) + ' บาท)';
  const cat = (s.p && rules_()[norm_(s.p)]) || PENDING;
  const now = Date.now();
  const it = {
    id: 's' + now.toString(36) + Math.random().toString(36).slice(2, 6), t: 'out', a: s.a, c: cat, d: s.d, tm: s.tm,
    n: s.p ? 'โอนให้ ' + s.p : 'จากสลิป', cl: 0, ts: now, src: 'slip', ref: s.ref, p: s.p
  };
  applyOps_([{ op: 'put', item: it }]);
  const silent = isSelf_(s.p) || knownShop_(s.p);
  if (!quiet && !silent) try { pushAll_(); } catch (err) { console.log('push failed: ' + err); }
  return (silent ? '🔕 ' : '') + 'บันทึก ' + fmt_(s.a) + ' บาท' + (s.p ? ' · ' + s.p : '') + ' · ' + (cat === PENDING ? 'แตะในแอพเพื่อเลือกหมวด' : 'หมวด ' + cat);
}
// เช็คสลิปที่ขาด: รับข้อความหลายสลิปคั่นด้วย =====SLIP===== บันทึกเฉพาะใบที่ยังไม่มี แล้วสรุปผล
function scan_(text) {
  const parts = String(text).split(/=+\s*SLIP\s*=+/i).map(t => t.trim()).filter(Boolean);
  let dup = 0;
  const added = [];
  parts.forEach(t => {
    let r = slip_(t, true);
    if (r.indexOf('🔕 ') === 0) r = r.slice(3);
    if (r.indexOf('บันทึก ') === 0) added.push(r.replace(/^บันทึก /, '').split(' · ').slice(0, 2).join(' '));
    else if (r.indexOf('สลิปนี้บันทึกไปแล้ว') === 0) dup++;
  });
  if (added.length) try { pushAll_(); } catch (err) { console.log('push failed: ' + err); }
  const found = added.length + dup;
  if (!found) return 'ไม่พบสลิปในรูปที่ส่งมา (' + parts.length + ' รูป)';
  return 'เจอสลิป ' + found + ' ใบ · บันทึกไว้แล้ว ' + dup + ' ใบ' + (added.length ? ' · ขาด ' + added.length + ' ใบ บันทึกให้แล้ว: ' + added.join(', ') : ' · ครบแล้ว ไม่มีสลิปขาด');
}
function fmt_(n) { return Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }); }

/* อ่านข้อความจากสลิปธนาคารไทย (ใช้ร่วมกับไฟล์ทดสอบได้ จึงไม่มีขีดล่างท้ายชื่อ) */
function parseSlip(text, todayIso) {
  const raw = String(text || '').replace(/\r/g, '');
  const T = raw.replace(/[๐-๙]/g, ch => String('๐๑๒๓๔๕๖๗๘๙'.indexOf(ch)));
  const lines = T.split('\n').map(l => l.trim()).filter(Boolean);
  const looksSlip = /โอน|สำเร็จ|รายการ|จำนวน|ชำระ|จ่าย|transfer|success|amount|payment|promptpay|พร้อมเพย์/i.test(T);
  // จำนวนเงิน: ตัวเลขทศนิยม 2 ตำแหน่ง ไม่เอาบรรทัดค่าธรรมเนียม/ยอดคงเหลือ
  const MONEY = /(\d{1,3}(?:,\d{3})+|\d+)\.\d{2}(?!\d)/g;
  const skip = /ธรรมเนียม|fee|คงเหลือ|balance|ส่วนลด/i;
  const prefer = /จำนวน|amount|ยอด|total|บาท|thb|฿/i;
  let best = null;
  lines.forEach((l, i) => {
    if (skip.test(l)) return;
    const m = l.match(MONEY);
    if (!m) return;
    const ctx = l + ' ' + (lines[i - 1] || '');
    m.forEach(v => {
      const a = Number(v.replace(/,/g, ''));
      if (!(a > 0)) return;
      const score = (prefer.test(ctx) ? 2 : 0) + (/บาท|thb|฿/i.test(l) ? 1 : 0);
      if (!best || score > best.score || (score === best.score && a > best.a)) best = { a, score };
    });
  });
  if (!looksSlip || !best) return { ok: false, msg: 'รูปล่าสุดไม่ใช่สลิปโอนเงิน ไม่ได้บันทึก' };

  // วันที่
  const TH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const THF = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const EN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const year = y => { y = Number(y); if (y > 2400) return y - 543; if (y >= 1900) return y; return y >= 40 ? 2500 + y - 543 : 2000 + y; };
  const pad = n => String(n).padStart(2, '0');
  let d = null;
  const flat = T.replace(/\s+/g, ' ');
  const mon = '(' + THF.concat(TH.map(x => x.replace(/\./g, '\\.?'))).join('|') + '|' + EN.join('|') + ')[a-z]*\\.?';
  let m = flat.match(new RegExp('(\\d{1,2})\\s*' + mon + '\\s*(\\d{2,4})', 'i'));
  if (m) {
    const w = m[2].toLowerCase().replace(/\./g, '');
    let mi = THF.indexOf(m[2]);
    if (mi < 0) mi = TH.findIndex(x => x.replace(/\./g, '') === w);
    if (mi < 0) mi = EN.indexOf(w.slice(0, 3));
    if (mi >= 0) d = year(m[3]) + '-' + pad(mi + 1) + '-' + pad(m[1]);
  }
  if (!d && (m = flat.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/))) d = year(m[3]) + '-' + pad(m[2]) + '-' + pad(m[1]);
  if (!d) d = todayIso || Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');

  // เวลา
  m = flat.match(/(?:^|[^\d])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?!\d)/) ||
      flat.match(/(?:^|[^\d,])([01]?\d|2[0-3])\.([0-5]\d)\s*น/);
  const tm = m ? pad(m[1]) + ':' + m[2] : '';

  // เลขอ้างอิง
  m = flat.match(/(?:เลขที่รายการ|รหัสอ้างอิง|เลขอ้างอิง|หมายเลขอ้างอิง|ref(?:erence)?(?:\s*no\.?)?|transaction\s*(?:id|no\.?))\s*[:：]?\s*([A-Za-z0-9]{8,})/i);
  let ref = m ? m[1] : '';
  if (!ref) {
    const key = best.a + '|' + d + '|' + tm + '|' + flat.replace(/[^A-Za-z0-9ก-๙]/g, '').slice(0, 200);
    ref = 'h' + hash_(key);
  }

  // ผู้รับเงิน
  const NAME = /^(นาย|นางสาว|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.|mr\.?|mrs\.?|ms\.?|miss|บจก|บริษัท|หจก|ห้าง|ร้าน|คุณ)\s*\S/i;
  const BAD = /\d{3}-\d|x{3}|xxx|บัญชี|account|ธนาคาร|bank|พร้อมเพย์|promptpay|โอนเงินสำเร็จ|สำเร็จ|จำนวน|ค่าธรรมเนียม|วันที่|เวลา|รายการ|บาท/i;
  let p = '';
  const toIdx = lines.findIndex(l => /^(ไปยัง|ถึง|ผู้รับ|to|ปลายทาง|โอนไป|ไปที่)\b|^(ไปยัง|ถึง|ผู้รับ|ปลายทาง)/i.test(l));
  if (toIdx >= 0) {
    const same = lines[toIdx].replace(/^(ไปยัง|ถึง|ผู้รับเงิน|ผู้รับ|to|ปลายทาง|โอนไป|ไปที่)\s*[:：]?\s*/i, '');
    if (same && !BAD.test(same)) p = same;
    for (let i = toIdx + 1; !p && i < Math.min(lines.length, toIdx + 4); i++) if (!BAD.test(lines[i]) && /[ก-๙A-Za-z]{2}/.test(lines[i])) p = lines[i];
  }
  if (!p) {
    const names = lines.filter(l => NAME.test(l) && !BAD.test(l));
    if (names.length >= 2) p = names[1]; else if (names.length === 1 && toIdx < 0) p = '';
  }
  p = p.replace(/\s+/g, ' ').slice(0, 60);
  return { ok: true, a: best.a, d, tm, ref, p };
}

/* ---------- แจ้งเตือนเข้าแอพบัญชีครูเมื่อบันทึกสลิป (Web Push แบบไม่มีเนื้อหา) ---------- */
function subs_() { try { return JSON.parse(getP_('PUSH') || '[]'); } catch (e) { return []; } }
function saveSubs_(a) { setP_('PUSH', JSON.stringify(a.slice(-5))); }
function addSub_(s) {
  if (!s || !/^https:\/\//.test(s.endpoint || '') || !s.pub || !s.priv) return;
  const a = subs_().filter(x => x.endpoint !== s.endpoint);
  a.push({ endpoint: s.endpoint, pub: s.pub, priv: s.priv });
  saveSubs_(a);
}
// kind: ว่าง = แจ้งเรื่องสลิป, breakfast/lunch/dinner/daily = แจ้งเตือนตามเวลา (แอพมาถามว่าเป็นเรื่องอะไรตอนได้รับ)
function pushAll_(kind) {
  const a = subs_(), keep = [];
  if (!a.length) return;
  setP_('NOTE', kind ? JSON.stringify({ kind: kind, ts: Date.now() }) : 'null');
  a.forEach(s => {
    try {
      const aud = s.endpoint.match(/^https:\/\/[^\/]+/)[0];
      const r = UrlFetchApp.fetch(s.endpoint, {
        method: 'post', muteHttpExceptions: true,
        headers: { TTL: '3600', Urgency: 'high', Authorization: 'vapid t=' + vapidJwt_(aud, s.priv) + ', k=' + s.pub }
      });
      const c = r.getResponseCode();
      if (c !== 404 && c !== 410) keep.push(s);
      if (c >= 300) console.log('push ' + c + ' ' + r.getContentText());
    } catch (e) { keep.push(s); console.log('push error ' + e); }
  });
  if (keep.length !== a.length) saveSubs_(keep);
}
function b64u_(bytes) { return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, ''); }
function fromB64u_(s) { s = String(s); while (s.length % 4) s += '='; return Utilities.base64DecodeWebSafe(s); }
function vapidJwt_(aud, privB64u) {
  const enc = o => b64u_(Utilities.newBlob(JSON.stringify(o)).getBytes());
  const msg = enc({ typ: 'JWT', alg: 'ES256' }) + '.' + enc({ aud: aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://github.com/appkondee/monthly' });
  const z = big_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, msg, Utilities.Charset.UTF_8));
  const d = big_(fromB64u_(privB64u));
  const seed = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, privB64u + Utilities.getUuid() + Date.now(), Utilities.Charset.UTF_8);
  return msg + '.' + b64u_(ecSign_(z, d, big_(seed)));
}
// ECDSA P-256 (ES256) ด้วย BigInt — Apps Script ไม่มีฟังก์ชันนี้ให้ในตัว
const EC_P = BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff');
const EC_N = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
const EC_G = [BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')];
function big_(bytes) { let h = '0x'; for (let i = 0; i < bytes.length; i++) h += ((bytes[i] & 255) + 256).toString(16).slice(1); return BigInt(h); }
function bytes32_(x) { const h = x.toString(16).padStart(64, '0'), o = []; for (let i = 0; i < 64; i += 2) { const v = parseInt(h.slice(i, i + 2), 16); o.push(v > 127 ? v - 256 : v); } return o; }
function md_(a, m) { const r = a % m; return r < BigInt(0) ? r + m : r; }
function inv_(a, m) { let t = BigInt(0), nt = BigInt(1), r = m, nr = md_(a, m); while (nr !== BigInt(0)) { const q = r / nr; [t, nt] = [nt, t - q * nt]; [r, nr] = [nr, r - q * nr]; } return md_(t, m); }
function ecAdd_(P, Q) {
  if (!P) return Q; if (!Q) return P;
  const p = EC_P; let l;
  if (P[0] === Q[0]) {
    if (md_(P[1] + Q[1], p) === BigInt(0)) return null;
    l = md_((BigInt(3) * P[0] * P[0] - BigInt(3)) * inv_(BigInt(2) * P[1], p), p);
  } else l = md_((Q[1] - P[1]) * inv_(Q[0] - P[0], p), p);
  const x = md_(l * l - P[0] - Q[0], p);
  return [x, md_(l * (P[0] - x) - P[1], p)];
}
function ecMul_(k, P) { let R = null, A = P; while (k > BigInt(0)) { if (k & BigInt(1)) R = ecAdd_(R, A); A = ecAdd_(A, A); k >>= BigInt(1); } return R; }
function ecSign_(z, d, seed) {
  for (let i = 0; i < 16; i++) {
    const k = md_(seed + BigInt(i), EC_N - BigInt(1)) + BigInt(1);
    const r = md_(ecMul_(k, EC_G)[0], EC_N);
    if (r === BigInt(0)) continue;
    const s = md_(inv_(k, EC_N) * (z + r * d), EC_N);
    if (s === BigInt(0)) continue;
    return bytes32_(r).concat(bytes32_(s));
  }
  throw new Error('sign failed');
}

function hash_(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(36);
}

/* ---------- แจ้งเตือนตามเวลาให้สมาชิกครอบครัว ---------- */
function remindFamily_(kind) {
  members_().forEach(m => {
    U = asMember_(m);
    try { pushAll_(kind); } catch (e) { console.log(m.name + ' ' + e); }
  });
  U = OWNER;
}
function remindBreakfast() { remindFamily_('breakfast'); }
function remindLunch() { remindFamily_('lunch'); }
function remindDinner() { remindFamily_('dinner'); }
function remindDaily() { remindFamily_('daily'); }
/** กดเรียกใช้ฟังก์ชันนี้ 1 ครั้ง แล้วกดอนุญาต เพื่อเปิดแจ้งเตือนครอบครัว 08:30 · 12:30 · 19:00 · 22:00 */
function setupReminders() {
  const T = [['remindBreakfast', 8, 30], ['remindLunch', 12, 30], ['remindDinner', 19, 0], ['remindDaily', 22, 0]];
  ScriptApp.getProjectTriggers().forEach(t => { if (T.some(x => x[0] === t.getHandlerFunction())) ScriptApp.deleteTrigger(t); });
  T.forEach(x => ScriptApp.newTrigger(x[0]).timeBased().inTimezone(TZ).everyDays(1).atHour(x[1]).nearMinute(x[2]).create());
  console.log('ตั้งแจ้งเตือนครอบครัวแล้ว ' + T.length + ' เวลา');
}

/** ล้างรหัสลับ ใช้เมื่ออยากเชื่อมแอพใหม่ (เลือกฟังก์ชันนี้แล้วกด เรียกใช้) */
function resetKey() { PropertiesService.getScriptProperties().deleteProperty('KEY'); }

/** กดเรียกใช้ฟังก์ชันนี้ 1 ครั้งในหน้าแก้ไข เพื่อให้ Google ขอสิทธิ์ส่งแจ้งเตือนไปยัง iPhone */
function authorizePush() {
  UrlFetchApp.fetch('https://web.push.apple.com', { muteHttpExceptions: true });
  console.log('อนุญาตสิทธิ์เรียบร้อย ส่งแจ้งเตือนได้แล้ว');
}
