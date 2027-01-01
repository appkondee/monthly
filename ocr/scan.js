/* อ่านสลิปจากรูปในเครื่อง (ไม่ส่งรูปออกไปไหน) — ใช้ร่วมกันทั้งแอพหลักและแอพครอบครัว */
(root => {
  const TH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const THF = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const EN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const pad = n => String(n).padStart(2, '0');
  const NAME = /(นาย|นางสาว|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.|บจก|บมจ|บริษัท|หจก|ห้าง|ร้าน|คุณ|(?:^|\s)(?:mr|mrs|ms|miss)\b\.?)\s*\S/i;
  const BAD = /\d{3}-\d|[x%>*]{2,}|บัญชี|account|ธนาคาร|^ธ\.|bank|พร้อมเพย์|promptpay|สำเร็จ|จำนวน|ธรรมเนียม|วันที่|เวลา|รายการ|อ้างอิง|บาท|สแกน/i;
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(36); };
  function lev(a, b) {
    const d = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] !== b[j - 1] ? 1 : 0)); p = t; } }
    return d[b.length];
  }
  const nz = s => String(s || '').replace(/^(นาย|นางสาว|นาง|น\.ส\.|mr\.?|mrs\.?|ms\.?|miss)\s*/i, '').replace(/[\s.]+/g, '').toLowerCase();
  const similar = (a, b) => { a = nz(a); b = nz(b); if (!a || !b) return false; if (a === b) return true; return Math.min(a.length, b.length) >= 5 && lev(a, b) / Math.max(a.length, b.length) <= 0.2; };
  function parse(text) {
    const T = String(text || '').replace(/\r/g, '').replace(/\u0e4d([\u0e48-\u0e4b]?)\u0e32/g, '$1\u0e33').replace(/[๐-๙]/g, c => String('๐๑๒๓๔๕๖๗๘๙'.indexOf(c)));
    const lines = T.split('\n').map(l => l.trim().replace(/^(?:[^ก-๙A-Za-z0-9]+|[0-9oO]\s+(?=[ก-๙]*[ก-ฮ]))+/, '').trim()).filter(Boolean);
    const flat = lines.join(' ').replace(/\s+/g, ' ');
    if (!/โอน|สำเร[็ิ]|จำนวน|ชำระ|อ้างอิง|เลขที่รายการ|transfer|success|amount|payment|promptpay|พร้อมเพย์/i.test(flat)) return null;
    // จำนวนเงิน
    const MONEY = /(\d{1,3}(?:,\d{3})+|\d+)\.\d{2}(?!\d)/g, skip = /ธรรมเนียม|fee|คงเหลือ|balance|ส่วนลด/i;
    let best = null;
    lines.forEach((l, i) => {
      if (skip.test(l) || (skip.test(lines[i - 1] || '') && !/จำนวน/.test(l))) return;
      (l.replace(/(\d)\s*([.,])\s*(?=\d)/g, '$1$2').match(MONEY) || []).forEach(v => {
        const a = Number(v.replace(/,/g, '')); if (!(a > 0) || a > 5e6) return;
        const sc = (/จำนวน|amount|ยอด|total|บาท|thb|฿/i.test(l + ' ' + (lines[i - 1] || '')) ? 2 : 0) + (/บาท|thb|฿/i.test(l) ? 1 : 0);
        if (!best || sc > best.sc || (sc === best.sc && a > best.a)) best = { a, sc };
      });
    });
    // วันที่ เวลา
    const year = y => { y = Number(y); if (y > 2400) return y - 543; if (y >= 1900) return y; return y >= 40 ? 1957 + y : 2000 + y; };
    const clean = s => s.replace(/[.\sุู]/g, '');
    const mon = '(' + THF.concat(TH.map(x => x.replace(/\./g, '[.\\sุู]*'))).join('|') + '|' + EN.join('|') + ')[a-z]*[.\\s]*';
    let d = '', m = flat.match(new RegExp('(\\d{1,2})\\s*' + mon + '(\\d{4}|\\d{2})(?!\\d)', 'i'));
    if (m) {
      let mi = THF.indexOf(m[2].trim()); const w = clean(m[2]);
      if (mi < 0) mi = TH.findIndex(x => clean(x) === w);
      if (mi < 0) mi = EN.indexOf(w.slice(0, 3).toLowerCase());
      if (mi >= 0 && +m[1] >= 1 && +m[1] <= 31) d = year(m[3]) + '-' + pad(mi + 1) + '-' + pad(m[1]);
    } else if ((m = flat.match(/(?:^|\D)(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4}|\d{2})(?!\d)/)) && +m[2] <= 12 && +m[1] <= 31) d = year(m[3]) + '-' + pad(m[2]) + '-' + pad(m[1]);
    m = flat.match(/(?:^|[^\d])([01]?\d|2[0-3])\s?:\s?([0-5]\d)(?!\d)/) || flat.match(/(?:^|[^\d,])([01]?\d|2[0-3])\.([0-5]\d)\s*น/);
    const tm = m ? pad(m[1]) + ':' + m[2] : '';
    // เลขอ้างอิง
    m = flat.match(/(?:เลขที่รายการ|รหัสอ้างอิง|เลขอ้างอิง|หมายเลขอ้างอิง|ref(?:erence)?(?:\s*no\.?)?|transaction\s*(?:id|no\.?))\s*[:：]?\s*([A-Za-z0-9]{6,}(?:\s[A-Za-z0-9]*\d[A-Za-z0-9]*)?)/i);
    const ref = m ? m[1].replace(/\s/g, '') : '';
    // ผู้รับเงิน
    const nm = l => { const k = l.search(NAME); return k >= 0 && k <= 3 ? l.slice(k).trim() : ''; };
    const TO = /^(ไปยัง|ไปที่|ถึง|ผู้รับเงิน|ผู้รับ|ปลายทาง|โอนไป|to\b)\s*[:：]?\s*/i;
    let p = '', sure = false; const ti = lines.findIndex(l => TO.test(l));
    if (ti >= 0) for (const l of [lines[ti].replace(TO, ''), ...lines.slice(ti + 1, ti + 4)]) if (!BAD.test(l) && (l.match(/[ก-ฮA-Za-z]/g) || []).length >= 2) { p = nm(l) || l; break; }
    if (!p) { const n = lines.filter(l => !BAD.test(l)).map(nm).filter(Boolean); if (n.length >= 2) p = n[1]; }
    p = p.replace(/\s+/g, ' ').slice(0, 60); sure = NAME.test(p);
    return { a: best ? best.a : 0, d, tm, ref, p, sure };
  }
  function merge(A, B) {
    if (!A || !B) { const r = A || B; return r && { ...r, check: true }; }
    const a = A.a || B.a, p = A.sure || !B.p ? A.p : B.sure || !A.p ? B.p : A.p;
    return { a, d: A.d || B.d, tm: A.tm || B.tm, ref: A.ref.length >= B.ref.length ? A.ref : B.ref, p, check: !(A.a && A.a === B.a) };
  }
  /* ---------- OCR ---------- */
  let worker = null;
  const load = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  async function ready(base) {
    if (worker) return worker;
    base = new URL(base, location.href).href;
    if (!root.Tesseract) await load(base + 'tesseract.min.js');
    worker = await root.Tesseract.createWorker(['tha', 'eng'], 1, { workerPath: base + 'worker.min.js', corePath: base.replace(/\/$/, ''), langPath: base.replace(/\/$/, ''), workerBlobURL: false });
    return worker;
  }
  // ย่อ ทำเป็นขาวดำ และกลับสีถ้าพื้นมืด
  async function canvas(file, w) {
    const url = URL.createObjectURL(file);
    try {
      const im = new Image(); im.src = url; await im.decode();
      const k = Math.min(w / im.naturalWidth, 4000 / im.naturalHeight), c = document.createElement('canvas');
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
      const D = x.getImageData(0, 0, c.width, c.height), p = D.data, h = new Uint32Array(256);
      for (let i = 0; i < p.length; i += 4) { const g = (p[i] * 77 + p[i + 1] * 150 + p[i + 2] * 29) >> 8; p[i] = g; h[g]++; }
      const n = p.length / 4; let dark = 0; for (let i = 0; i < 100; i++) dark += h[i];
      let lo = 0, hi = 255, s = 0; while (lo < 255 && (s += h[lo]) < n * .01) lo++; s = 0; while (hi > 0 && (s += h[hi]) < n * .01) hi--;
      const inv = dark > n / 2, r = Math.max(1, hi - lo);
      for (let i = 0; i < p.length; i += 4) { let g = Math.max(0, Math.min(255, (p[i] - lo) * 255 / r)); if (inv) g = 255 - g; p[i] = p[i + 1] = p[i + 2] = g; }
      x.putImageData(D, 0, 0); return c;
    } finally { URL.revokeObjectURL(url); }
  }
  async function read(file, base) {
    const w = await ready(base), go = async (width, psm) => { await w.setParameters({ tessedit_pageseg_mode: psm, preserve_interword_spaces: '1' }); return parse((await w.recognize(await canvas(file, width))).data.text); };
    const r = merge(await go(1000, '3'), await go(660, '6'));
    if (!r || !r.a) return null;
    if (!r.ref) r.ref = 'h' + hash(r.a + '|' + r.d + '|' + r.tm + '|' + nz(r.p));
    return r;
  }
  root.SlipScan = { read, parse, merge, similar, ready };
})(typeof window === 'undefined' ? globalThis : window);
