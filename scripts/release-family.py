#!/usr/bin/env python3
"""คัดลอกแอพหลักไปเป็นเวอร์ชันครอบครัวที่ family/ — รันเฉพาะตอนที่พร้อมปล่อยให้ครอบครัวใช้
   ข้อมูลในเครื่องใช้คนละชื่อ (family-…) จึงไม่ปนกับแอพหลัก และ manifest ไม่มี start_url
   เพื่อให้ไอคอนบนหน้าจอโฮมเปิดลิงก์ ?join= ของคนนั้น"""
import json, os, re, shutil
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(root)
os.makedirs("family", exist_ok=True)
def conv(t):
    t = t.replace('"teacher-', '"family-').replace("บัญชีรายรับรายจ่ายครู", "บัญชีบ้านเรา")
    return re.sub("(?<!ทรัพย์)บัญชีครู", "บัญชีบ้านเรา", t)
html = conv(open("index.html").read())
sw = conv(open("sw.js").read()).replace('"./salary.html", "./manifest', '"./manifest')
assert 'LKEY="family-ledger-v1"' in html and "teacher-" not in re.sub(r"[a-z]*teacher-ledger\b", "", sw)
open("family/index.html", "w").write(html); open("family/sw.js", "w").write(sw)
m = json.load(open("manifest.webmanifest")); m["name"] = m["short_name"] = "บัญชีบ้านเรา"; m.pop("start_url", None); m.pop("scope", None)
json.dump(m, open("family/manifest.webmanifest", "w"), ensure_ascii=False, indent=2)
shutil.copytree("icons", "family/icons", dirs_exist_ok=True)
print("family release:", re.search(r'CACHE = "([^"]+)"', sw).group(1))
