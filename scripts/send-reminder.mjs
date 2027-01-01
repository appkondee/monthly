// ส่งแจ้งเตือน "บันทึกค่าอาหารรึยัง" ไปยัง iPhone ที่เปิดการแจ้งเตือนไว้
// อ่านรหัสจาก secret PUSH_CONFIG (คัดลอกมาจากหน้าตั้งค่าในแอพ) — ใส่ได้หลายเครื่อง คั่นด้วยการขึ้นบรรทัดใหม่
import webpush from "web-push";

const raw = (process.env.PUSH_CONFIG || "").trim();
if (!raw) {
  console.log("ยังไม่ได้ตั้ง secret PUSH_CONFIG — ข้ามการส่ง");
  process.exit(0);
}

// เลือกมื้อจากเวลาปัจจุบัน (เวลาไทย) หรือจากค่าที่ส่งมาตอนกดรันเอง
function mealNow() {
  const forced = (process.env.MEAL || "").trim();
  if (forced) return forced;
  const h = (new Date().getUTCHours() + 7) % 24;
  if (h < 11) return "breakfast";
  if (h < 16) return "lunch";
  if (h >= 21) return "daily";
  return "dinner";
}

const meal = mealNow();
const configs = raw.split(/\n+/).map(s => s.trim()).filter(Boolean);
let ok = 0, failed = 0;

for (const [i, line] of configs.entries()) {
  let c;
  try { c = JSON.parse(line); } catch { console.log(`เครื่องที่ ${i + 1}: รหัสไม่ถูกต้อง (ไม่ใช่ JSON)`); failed++; continue; }
  try {
    webpush.setVapidDetails("https://github.com/appkondee/monthly", c.pub, c.priv);
    const res = await webpush.sendNotification(c.s, JSON.stringify({ meal }), { TTL: 3 * 3600, urgency: "high" });
    console.log(`เครื่องที่ ${i + 1}: ส่งแล้ว (${res.statusCode})`);
    ok++;
  } catch (e) {
    const code = e.statusCode || "-";
    console.log(`เครื่องที่ ${i + 1}: ส่งไม่สำเร็จ (${code}) ${code === 404 || code === 410 ? "— รหัสหมดอายุ ให้สร้างรหัสใหม่ในแอพแล้ววางใน GitHub อีกครั้ง" : (e.body || e.message)}`);
    failed++;
  }
}
console.log(`มื้อ: ${meal} · สำเร็จ ${ok} · ไม่สำเร็จ ${failed}`);
if (ok === 0 && failed > 0) process.exit(1);
