// แคชไฟล์ของแอพไว้ในเครื่อง เพื่อให้เปิดได้แม้ไม่มีอินเทอร์เน็ต
const CACHE = "teacher-ledger-v48";
const CORE = ["./", "./index.html", "./salary.html", "./manifest.webmanifest", "./icons/apple-touch-icon.png", "./icons/icon-192.png", "./icons/icon-512.png"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("teacher-ledger-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // หน้าแอพ: ลองโหลดเวอร์ชันใหม่ก่อน ถ้าไม่มีเน็ตใช้ของที่แคชไว้
  if (req.mode === "navigate") {
    e.respondWith(fetch(req, {cache: "no-store"}).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(url.pathname.endsWith("salary.html") ? "./salary.html" : "./index.html", c)); return r; })
      .catch(() => caches.match(url.pathname.endsWith("salary.html") ? "./salary.html" : "./index.html")));
    return;
  }
  // ตัวอ่านสลิป: ไฟล์ใหญ่ เก็บแยก ไม่โหลดใหม่ทุกครั้งที่แอพอัปเดต (scan.js เอาของใหม่ก่อน)
  if (url.origin === location.origin && url.pathname.includes("/ocr/")) {
    e.respondWith(caches.open("slip-ocr-v1").then(async c => {
      const fresh = url.pathname.endsWith("scan.js"), hit = await c.match(req);
      if (hit && !fresh) return hit;
      try { const r = await fetch(req, fresh ? { cache: "no-store" } : undefined); if (r.ok) c.put(req, r.clone()); return r; } catch (x) { if (hit) return hit; throw x; }
    }));
    return;
  }
  // ไฟล์อื่นและฟอนต์: ใช้ของในแคชก่อน
  if (url.origin === location.origin || url.hostname.endsWith("fonts.googleapis.com") || url.hostname.endsWith("fonts.gstatic.com")) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => {
      if (r.ok || r.type === "opaque") { const c = r.clone(); caches.open(CACHE).then(x => x.put(req, c)); }
      return r;
    })));
  }
});

// ---------- แจ้งเตือนบันทึกค่าอาหาร ----------
const MEALS = {
  breakfast: { name: "มื้อเช้า", from: "00:00", to: "10:59" },
  lunch: { name: "มื้อกลางวัน", from: "11:00", to: "15:59" },
  dinner: { name: "มื้อเย็น", from: "16:00", to: "23:59" }
};
function bkkToday() {
  const d = new Date(Date.now() + 7 * 3600e3);
  return d.toISOString().slice(0, 10);
}
// ---------- สรุปรายจ่ายประจำวัน (ส่งตอน 22:00) ----------
const FIXED0 = ["บัตรเครดิต","เงินกลุ่ม","เงินโรงเรียน","ผ่อนบ้าน/ค่าเช่า","ผ่อนรถ","สหกรณ์ออมทรัพย์ครู","ช.พ.ค./ช.พ.ส.","ประกัน/เงินออม"];
const baht = n => Math.round(n).toLocaleString("th-TH");
async function dailyNote() {
  const t = bkkToday();
  let title = "สรุปวันนี้", body = "แตะเพื่อดูรายจ่ายวันนี้ในแอพบัญชีครู";
  try {
    const c = await caches.open("teacher-state");
    let b = {};
    try { const br = await c.match("./__budget"); if (br) b = await br.json(); } catch (_) {}
    const fixed = b.fixed || FIXED0;
    let items = null;
    const sr = await c.match("./__sync");
    if (sr) {
      const s = await sr.json();
      const res = await fetch(s.url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ op: "sync", k: s.k, ops: [] }) });
      const j = await res.json();
      if (j.ok) items = j.items || [];
    }
    if (!items) {
      const fr = await c.match("./__food-today");
      if (fr) { const f = await fr.json(); if (f.d === t) items = (f.f || []).map(x => ({ t: "out", c: "ของกิน", a: x.a, d: t })); }
    }
    if (items) {
      const out = items.filter(x => x.t === "out");
      const today = out.filter(x => x.d === t);
      const all = today.reduce((a, x) => a + Number(x.a || 0), 0);
      const vr = today.filter(x => !fixed.includes(x.c)), v = vr.reduce((a, x) => a + Number(x.a || 0), 0);
      const by = {};
      vr.forEach(x => by[x.c] = (by[x.c] || 0) + Number(x.a || 0));
      const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => k + " " + baht(n)).join(" · ");
      // ค่าเฉลี่ย 30 วันก่อนหน้า (ไม่รวมค่าผ่อน)
      const d0 = new Date(t + "T00:00:00Z"), from = new Date(d0 - 30 * 864e5).toISOString().slice(0, 10);
      const avg = out.filter(x => x.d >= from && x.d < t && !fixed.includes(x.c)).reduce((a, x) => a + Number(x.a || 0), 0) / 30;
      if (!today.length) { title = "วันนี้ยังไม่มีรายจ่าย 🎉"; body = "ถ้ามีรายการที่ยังไม่ได้จด แตะเพื่อบันทึก"; }
      else {
        const goal = b.dg > 0 && b.dm !== "food" ? b.dg : avg;
        const mark = goal > 0 ? (v <= goal ? " ✅" : " 🔺") : "";
        title = "วันนี้ใช้ไป " + baht(v) + " บาท" + mark;
        const parts = [];
        if (top) parts.push(top);
        if (goal > 0) parts.push((b.dg > 0 && b.dm !== "food" ? "เป้า " : "เฉลี่ย ") + baht(goal) + " · " + (v <= goal ? "ต่ำกว่า " + baht(goal - v) : "เกิน " + baht(v - goal)));
        if (all > v) parts.push("ไม่รวมค่าผ่อน/หนี้ " + baht(all - v));
        body = parts.join("\n");
      }
    }
  } catch (_) {}
  await self.registration.showNotification(title, { body, icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "daily-" + t, data: { url: "./" } });
}

// แจ้งเตือนจากสคริปต์ Google Sheets เมื่อบันทึกสลิป (ไม่มีเนื้อหา — ไปถามรายการล่าสุดเอง)
async function slipNote() {
  let title = "บันทึกสลิปแล้ว", body = "แตะเพื่อดูในแอพบัญชีครู", url = "./";
  try {
    const c = await caches.open("teacher-state");
    const r = await c.match("./__sync");
    if (r) {
      const s = await r.json();
      const res = await fetch(s.url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ op: "latest", k: s.k }) });
      const j = await res.json();
      // แจ้งเตือนตามเวลาจากสคริปต์: บอกแค่ว่าเป็นเรื่องอะไร แล้วแอพสรุปเอง
      if (j.ok && j.note) { await (j.note.kind === "daily" ? dailyNote() : mealNote(j.note.kind)); return; }
      if (j.ok && j.item) {
        const it = j.item;
        title = "บันทึกสลิป " + Number(it.a).toLocaleString("th-TH") + " บาท";
        body = (it.p || "จากสลิป") + " · " + (it.c === "รอจัดหมวด" ? "แตะเพื่อเลือกหมวด" : "หมวด " + it.c);
        url = "./?slip=" + encodeURIComponent(it.id);
        try {
          const br = await c.match("./__budget");
          if (br) {
            const b = await br.json(), lim = (b.cb || {})[it.c];
            if (lim > 0 && String(it.d || "").slice(0, 7) === b.ym) {
              const used = ((b.spent || {})[it.c] || 0) + Number(it.a), p = used / lim;
              if (p >= 1) body += " · " + it.c + " เกินงบเดือนนี้แล้ว";
              else if (p >= 0.8) body += " · " + it.c + " ใช้ไป " + Math.round(p * 100) + "% ของงบ";
            }
          }
        } catch (_) {}
      }
    }
  } catch (_) {}
  await self.registration.showNotification(title, { body, icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "slip", data: { url } });
}
self.addEventListener("push", e => {
  if (!e.data || !e.data.text()) { e.waitUntil(slipNote()); return; }
  let p = {};
  try { p = e.data ? e.data.json() : {}; } catch (_) {}
  if (p.meal === "daily") { e.waitUntil(dailyNote()); return; }
  e.waitUntil(mealNote(p.meal));
});
async function mealNote(kind) {
  const meal = MEALS[kind] || MEALS.lunch;
    let logged = [];
    try {
      const c = await caches.open("teacher-state");
      const r = await c.match("./__food-today");
      if (r) {
        const s = await r.json();
        if (s.d === bkkToday()) logged = (s.f || []).filter(x => x.tm >= meal.from && x.tm <= meal.to);
      }
    } catch (_) {}
    const sum = logged.reduce((a, x) => a + (x.a || 0), 0);
    const title = logged.length ? "บันทึก" + meal.name + "แล้ว" : "บันทึกค่าอาหาร" + meal.name + "รึยัง?";
    const body = logged.length
      ? meal.name + "วันนี้ " + sum.toLocaleString("th-TH") + " บาท แตะเพื่อเพิ่มรายการ"
      : "แตะเพื่อบันทึกค่าอาหาร" + meal.name + "ของวันนี้";
    await self.registration.showNotification(title, {
      body, icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "food-" + (kind || "meal"),
      data: { url: "./?add=food" }
    });
}
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "./", self.registration.scope).href;
  e.waitUntil((async () => {
    const all = await clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) {
      if (c.url.startsWith(self.registration.scope)) {
        await c.focus();
        if (url.includes("add=food")) c.postMessage({ add: "food" });
        const m = url.match(/[?&]slip=([^&]+)/);
        if (m) c.postMessage({ slip: decodeURIComponent(m[1]) });
        return;
      }
    }
    await clients.openWindow(url);
  })());
});
