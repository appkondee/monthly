// แคชไฟล์ของแอพไว้ในเครื่อง เพื่อให้เปิดได้แม้ไม่มีอินเทอร์เน็ต
const CACHE = "teacher-ledger-v14";
const CORE = ["./", "./index.html", "./salary.html", "./manifest.webmanifest", "./icons/apple-touch-icon.png", "./icons/icon-192.png", "./icons/icon-512.png"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // หน้าแอพ: ลองโหลดเวอร์ชันใหม่ก่อน ถ้าไม่มีเน็ตใช้ของที่แคชไว้
  if (req.mode === "navigate") {
    e.respondWith(fetch(req, {cache: "no-store"}).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put("./index.html", "./salary.html", c)); return r; })
      .catch(() => caches.match("./index.html")));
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
  const meal = MEALS[p.meal] || MEALS.lunch;
  e.waitUntil((async () => {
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
      body, icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "food-" + (p.meal || "meal"),
      data: { url: "./?add=food" }
    });
  })());
});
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
