# Raw Barcode — โหมด SMT

สถานะ: ✅ ทำแล้ว · ⏳ ยังไม่ทำ · ❓ รอยืนยัน

ไฟล์ที่เกี่ยวข้อง
- `wwwroot/js/rawBarcodeTemplate.js` — format ของ Raw Barcode ที่ระบบสร้างเอง (ตอนนี้มีแค่ `SMT`) + ตัวเลือก T/C + `buildRawBarcode()`
- `wwwroot/js/zplBuilder.js` — `applyWorkOrderByLayout()` จัด W/O ตอน Re-Print
- `Views/Inventory/Lots.cshtml` — Quick Receive / Manual Receive / Re-Print

---

## Format SMT

```
${partNo}{${quantity}{${unit}{${vendor}{${dateCode}{${tradingCode}{${subWorkder}{${mainWorkOrder}{${barcodeSerial}
```

| # | field | ค่า |
|---|---|---|
| 1 | partNo | P/N |
| 2 | quantity | QTY |
| 3 | unit | UNIT |
| 4 | vendor | ค่าจากช่อง VENDOR (user แก้ได้) — default = `SMT` |
| 5 | dateCode | DDMMYYYY |
| 6 | tradingCode | T/C |
| 7 | subWorkder | MO |
| 8 | mainWorkOrder | Main W/O — ไม่มี = `-` |
| 9 | barcodeSerial | lotNo (ขึ้นต้นด้วย `SMT-`) |

- ช่องไม่มีค่า = `-`
- ไม่มี `{` นำหน้า

ตัวอย่าง
```
5509571930{25{PCS{SMT{23102026{06{19926487206{-{SMT-20261023000021
5509571930{25{PCS{SMT{23102026{06{19926487206{19926403989{SMT-20261023000021
```

---

## ส่วนที่ 1 — Receive ในหน้า Lots (โหมด SMT)

### 1.1 Quick Receive ✅
- ปุ่ม Quick Receive โชว์เฉพาะตอนเปิดโหมด SMT (กดปุ่ม SMT) + มีสิทธิ์ `WMS.UI.Lots.QuickReceive` — เดิมเห็นได้ทั้งที่ยังไม่ได้กด SMT
- ปิดโหมด SMT ตอนกล่องเปิดอยู่ = ปิดกล่องด้วย (รายการรอยืนยันยังอยู่)
- โหมด SMT = ปุ่ม SMT บนตาราง (`lotsIsSmt()`) ไม่ได้ดูจาก prefix ของ lot

### 1.2 สแกน ✅
- ใช้ raw ของบาร์โค้ดที่สแกนเป็น `rawBarCode` ตรงๆ (ไม่สร้างใหม่)
- เช็คซ้ำกับ raw ใน DB (`/scan/seach-raw-barcode`) + รายการรอยืนยัน
- สแกน Our Barcode (QR ของ label ที่ระบบพิมพ์ = JSON มี `lotNo` / `uniqueId`) → ปฏิเสธ "เคย Receive ไปแล้ว"
  - เงื่อนไข: template ต้องมี `lotNo` หรือ `uniqueId` อยู่ใน QR

### 1.3 Manual Receive ✅
ช่องบังคับกรอก: MO, P/N, QTY, UNIT, VENDOR, D/C, T/C

ค่าที่เติมให้ (เฉพาะช่องที่ยังว่าง)
- VENDOR = `SMT`
- D/C = DDMMYYYY จาก `/master/date-time-now`
- T/C = dropdown: `01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 13, 14`

W/O
- MO บังคับ — ช่อง MAIN W/O กรอกเองไม่ได้ (readonly): ระบบเติมจาก `mainWorkOrder` ของ MO (`/workorder/{MO}/detail`)
  - ไม่มี Main = แสดง `-` (ไม่ส่ง `-` เป็น W/O) / หลายตัว = เลือกจาก dropdown
- มี 2 แบบ: (1) sub มี, main `-` (2) sub มี, main มี

Raw Barcode
- ช่อง RAW BARCODE ว่าง → สร้างตาม Format SMT ตอนกด Receive (ต้องรอเลข Lot ใหม่ เพราะ barcodeSerial = lotNo `SMT-…`)
- กรอก RAW BARCODE เอง → ใช้ค่านั้น + เช็คซ้ำเหมือนตอนสแกน

### 1.3.1 ค่าที่เก็บตอน Receive ✅ (`qrcvReceiveOne`)
Main = `mainWorkOrder` ของ MO (`/workorder/{MO}/detail`) — ไม่ต้องหา parent ใน Family Tree แล้ว

| field | มี Main (🟢) | ไม่มี Main — Single W/O (🔵) |
|---|---|---|
| `workOrder` | MO | `UNASSIGN` |
| `initialWorkOrder` | Main | MO |
| `RawData` | `…{MO{Main{lotNo` | `…{MO{-{lotNo` |

ตัวอย่าง: 1.1) MO 300 ไม่มี Main → wo `UNASSIGN` / init 300 · 3.1) MO 837 (Main 839) → wo 837 / init 839

ปุ่ม รวม = ใช้ Main W/O ที่เลือกในหน้าต่างรวมแทน Main ของแถว (workOrder = MO, initialWorkOrder = Main ที่เลือก)

### 1.4 คอลัมน์ MO / Main MO / Raw Barcode ในตาราง (โหมด SMT) ✅ (`smtWoMo` ใน smtWorkOrder.js)
init = `initialWorkOrder`, wo = `workOrder` ปัจจุบัน, Family Tree = `GET /workorder/tree/{init}`

| เงื่อนไข | MO | Main MO | สี |
|---|---|---|---|
| wo = `UNASSIGN` / ว่าง / = init | init | `-` | 🔵 |
| wo อยู่ใน Family Tree ของ init (init คือ Main) | wo | init | 🟢 |
| wo ไม่อยู่ใน Family Tree ของ init (Single ที่ Change W/O ไป) | init | wo | 🔵 |

- เรียก tree เฉพาะแถวที่ wo เป็น W/O จริงและ ≠ init — โหลด tree ไม่ได้ = ถือว่าไม่อยู่ใน tree
- Raw Barcode ที่แสดง (lot `SMT-` + raw Format SMT เท่านั้น, DB ไม่เปลี่ยน): quantity = on-hand, subWorkder = MO ที่แสดง (เฉพาะ 🟢), barcodeSerial = เลข Lot ของ lot นั้น — ช่อง Main ไม่แตะ
- โค้ดกลาง: `wwwroot/js/smtWorkOrder.js` — `smtLoadFamily` (async, เรียก API + cache) / `smtWoMo` (sync) / `smtLabelFields` (field ของ label)
- ใช้กฎเดียวกันทุกหน้า: ตาราง Lots, Re-Print หน้า Lots, Split (Preview / ลูก / แม่), Print QR > Reprint, LotDetail (Raw Barcode), WorkSelective (คอลัมน์ W/O)
  - label: template มี `{subWorkOrder}` (`layoutUsesSubWorkOrder`) → `{subWorkOrder}` = MO, `{workOrder}` = Main MO (`_mainWo`) / ไม่มี = W/O ปัจจุบันตามปกติ
  - raw: แก้เฉพาะ raw Format SMT
  - เรียก Family Tree เฉพาะ lot `SMT-` (`onlySmtLots`) — lot อื่น = init / current แบบเดิม (ตาราง Lots โหมด SMT โหลดทุกแถวที่แสดง)

| Case | init / wo (DB) | MO | Main MO | Raw ที่แสดง |
|---|---|---|---|---|
| 1.1 | 300 / UNASSIGN | 🔵 300 | - | `{300{-` |
| 1.2 | 300 / 23808 | 🔵 300 | 23808 | `{300{-` |
| 3.1 | 839 / 837 | 🟢 837 | 839 | `{837{839` |
| 3.2 | 839 / 838 | 🟢 838 | 839 | `{838{839` |

---

## ส่วนที่ 2 — การพิมพ์ซ้ำ (Re-Print, Split)

หลักการ: raw ใน DB ของ lot = ค่าตอน Receive (ไม่แก้) — แก้เฉพาะค่าที่พิมพ์บน label / QR ไม่ update กลับเข้า DB

### 2.1 W/O บน label
เงื่อนไข: template มี `{subWorkOrder}` (labelFields.show หรือ qrFields.inQr)
- `{subWorkOrder}` = MO / `{workOrder}` = Main MO — เหมือนคอลัมน์ในตาราง Lots (ดู 1.4)
- lot ที่ไม่ใช่ `SMT-`: `{subWorkOrder}` = initialWorkOrder / `{workOrder}` = W/O ปัจจุบัน (เท่ากัน = `-`)

| หน้า | สถานะ |
|---|---|
| Re-Print หน้า Lots | ✅ |
| Print QR > Reprint | ✅ |
| Split (Preview + ลูก + แม่) | ✅ `spSmtFields()` + `applyWorkOrderByLayout` |

### 2.2 แก้ Raw Barcode ตอนพิมพ์ ✅
ฟังก์ชันใน `rawBarcodeTemplate.js`
- `rawBarcodeWithQty(raw, qty, patch)` — แก้ quantity + ช่องอื่นตาม `patch` (เช่น `{ barcodeSerial }`)
- `rawBarcodeForMerge(raws, qty, lotNo)` — Merge (ดูตารางด้านล่าง)

เงื่อนไข (แยกจาก 2.1 — ไม่ต้องมี `{subWorkOrder}`)
- raw ของ lot เป็น Format SMT: แยกด้วย `{` ได้ 9 ช่อง และช่องที่ 2 เป็นตัวเลข
  - ไม่ใช่ Format SMT (เช่น บาร์โค้ดผู้ขายภายนอกที่สแกนเข้ามาในโหมด SMT ซึ่ง lot ก็ขึ้นต้น `SMT-` เหมือนกัน) → พิมพ์ raw เดิม ไม่แก้
  - ไม่ใช้ prefix `SMT-` ของ lotNo เป็นเงื่อนไข เพราะแยก format ไม่ได้
- template ใช้ `rawBarCode` (qrFields.inQr หรือ labelFields.show) — แก้ทั้งใน QR และบน label

ช่องที่ไม่ได้ระบุในตาราง = เหมือน raw เดิม

| label | raw ฐาน | quantity | barcodeSerial | dateCode |
|---|---|---|---|---|
| Re-Print (หน้า Lots / Print QR > Reprint) | raw ของ lot | on-hand ปัจจุบัน | lotNo ของ lot | เดิม |
| Split — lot ลูก | raw ของ lot แม่ | จำนวนที่แบ่งออกมา | lotNo ของลูก | เดิม |
| Split — lot แม่ (พิมพ์ใหม่หลัง Split) | raw ของ lot แม่ | จำนวนที่เหลือ | lotNo ของแม่ (เดิม) | เดิม |
| Merge — lot ใหม่ | raw ของ lot ที่ DateCode เก่าที่สุด | รวมทุก lot | lotNo ใหม่ | เก่าที่สุด |

Merge
- เทียบ DateCode จากช่องที่ 5 ของ raw (DDMMYYYY) เช่น ใบ A `23102026` กับ ใบ B `10102026` → ใช้ raw ของใบ B
- ช่องอื่น (vendor, T/C, MO, Main W/O) มาจาก raw ของใบที่ DateCode เก่าที่สุด
- DateCode บน label = เก่าที่สุดด้วย
- ใช้เฉพาะ lot ที่ raw เป็น Format SMT — ไม่มีเลย = วิธีเดิม (ค่าเหมือนกันทุก lot ใช้ค่านั้น / ต่างกัน = ว่าง)
- Preview ก่อน Merge: barcodeSerial = `(Auto-Gen)` (หน้า Merge) / เลข Lot ใหม่ที่ขอไว้แล้ว (Quick Merge หน้า Lots)
- เลข Lot ใหม่ของ Split / Merge ขอด้วย prefix ของ lot ต้นทาง (`SMT-…` → `SMT-…`)
- ⚠️ raw ใน DB ของ lot ใหม่จาก Split / Merge = backend เป็นคนตั้ง (payload ไม่มี rawBarCode) — UI แก้ barcodeSerial ได้แค่บน label / ตาราง

รูปแบบตัวเลข: ไม่เติมทศนิยมที่เป็น 0 (`25`, `25.5`)

ข้อควรรู้: raw บน label ที่พิมพ์ใหม่จะไม่ตรงกับ raw ใน DB (ต่างที่ quantity) — ไม่กระทบการเช็คซ้ำ เพราะ label ของระบบถูกปฏิเสธเป็น Our Barcode ตั้งแต่ก่อนเช็ค raw (ดู 1.2)

### 2.3 ขอบเขตหน้า
| หน้า | สถานะ |
|---|---|
| Re-Print หน้า Lots (รวม Receive & Print) | ✅ `lrpBuildData` |
| Print QR > Reprint | ✅ `_Reprint.cshtml` |
| Split (Preview + ลูก + แม่) | ✅ `spSmtFields()` |
| Merge (Preview + lot ใหม่) | ✅ `mgRawAndDateCode()` |
| LotDetail (แสดง Raw Barcode) | ✅ `setRawBarcode` → `smtLabelFields` |
| Quick Merge หน้า Lots (Preview) | ✅ `rawBarcodeForMerge` |
| Assembly | Pending |

