// rawBarcodeTemplate.js — format ของ Raw Barcode ที่ระบบสร้างเอง (ไม่ได้มาจากการสแกน) เช่น Manual Receive ในโหมด SMT ของหน้า Lots
// key = คำขึ้นต้นของ description ของ printer/template (ไม่สนตัวพิมพ์) — ตอนนี้มีแค่ "SMT"
// ${field} = ค่าจาก data ที่ส่งเข้า buildRawBarcode() — ค่าว่าง / ไม่มี = "-"
//
// ตัวอย่าง SMT:
//   5509571930{25{PCS{SMT{23102026{06{19926487206{19926403989{SMT-20261023000021
//   5509571930{25{PCS{SMT{23102026{06{19926487206{-{SMT-20261023000021   (ไม่มี Main W/O)

const RAW_BARCODE_TEMPLATES = {
    SMT: '${partNo}{${quantity}{${unit}{${vendor}{${dateCode}{${tradingCode}{${subWorkder}{${mainWorkOrder}{${barcodeSerial}',
}

// Trading Code ที่เลือกได้ใน format SMT
const RAW_BARCODE_SMT_TRADING_CODES = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14']
// ชื่อ Line/Vendor ของแต่ละ T/C — ใช้แสดงใน dropdown เท่านั้น ค่าที่ส่งยังเป็นตัวเลข
const RAW_BARCODE_SMT_TRADING_NAMES = {
    '01': 'A', '02': 'B', '03': 'C', '04': 'D', '05': 'E', '06': 'F', '07': 'G', '08': 'H',
    '09': 'Forth', '10': 'Tatung', '11': 'Salom', '12': 'Garvitech', '13': 'Hunwha', '14': 'Onetec'
}

// key ของ template ที่ description ขึ้นต้นด้วย key นั้น — ไม่ match = null
function rawBarcodeTemplateKey(description) {
    const d = String(description ?? '').trim().toUpperCase()
    return Object.keys(RAW_BARCODE_TEMPLATES).find(k => d.startsWith(k.toUpperCase())) ?? null
}

// สร้าง Raw Barcode จาก template ของ key — ไม่มี template = null
function buildRawBarcode(key, data) {
    const tpl = RAW_BARCODE_TEMPLATES[key]
    if (!tpl) return null
    return tpl.replace(/\$\{(\w+)\}/g, (_, f) => {
        const v = String(data?.[f] ?? '').trim()
        return v || '-'
    })
}

// ลำดับช่องของ format SMT (ตรงกับ RAW_BARCODE_TEMPLATES.SMT)
const RAW_BARCODE_SMT_FIELDS = ['partNo', 'quantity', 'unit', 'vendor', 'dateCode', 'tradingCode', 'subWorkder', 'mainWorkOrder', 'barcodeSerial']

// raw format SMT = แยกด้วย "{" ได้ 9 ช่อง + ช่องที่ 2 เป็นตัวเลข → คืน array ของช่อง / ไม่ใช่ (เช่น บาร์โค้ดผู้ขาย) = null
function rawBarcodeSmtParts(raw) {
    const parts = String(raw ?? '').split('{')
    return parts.length === RAW_BARCODE_SMT_FIELDS.length && /^\d+(\.\d+)?$/.test(parts[1].trim()) ? parts : null
}

// พิมพ์ label ใหม่ (Re-Print / Split / Merge): แก้ช่อง quantity ของ raw format SMT ให้ตรงกับ lot ที่จะพิมพ์
// patch = ช่องอื่นที่ต้องแก้ด้วย เช่น { barcodeSerial: lotNo ลูก } — ช่องที่ไม่ได้ระบุเหมือนเดิม
// ไม่ใช่ format SMT / qty ไม่ใช่ตัวเลข = คืน raw เดิม — แก้แค่ค่าที่พิมพ์ raw ใน DB ของ lot ไม่เปลี่ยน
function rawBarcodeWithQty(raw, qty, patch = {}) {
    const n = parseFloat(qty)
    if (!rawBarcodeSmtParts(raw) || !isFinite(n)) return String(raw ?? '')
    return rawBarcodePatch(raw, { ...patch, quantity: String(n) })   // 25 / 25.5 (ไม่เติมทศนิยมที่เป็น 0)
}

// แก้ช่องของ raw format SMT ตาม patch (key = ชื่อใน RAW_BARCODE_SMT_FIELDS, ค่าว่าง = ไม่แก้) — ไม่ใช่ format SMT = คืน raw เดิม
// เช่น { subWorkder: MO ที่แสดง, barcodeSerial: lotNo } — แก้แค่ค่าที่แสดง/พิมพ์ raw ใน DB ไม่เปลี่ยน
function rawBarcodePatch(raw, patch = {}) {
    const parts = rawBarcodeSmtParts(raw)
    if (!parts) return String(raw ?? '')
    Object.entries(patch).forEach(([k, v]) => {
        const i = RAW_BARCODE_SMT_FIELDS.indexOf(k)
        if (i >= 0 && String(v ?? '').trim()) parts[i] = String(v).trim()
    })
    return parts.join('{')
}

// DDMMYYYY → YYYYMMDD (ไว้เทียบเก่า/ใหม่) — รูปแบบไม่ตรง = null
function rawBarcodeDateKey(dc) {
    const m = String(dc ?? '').trim().match(/^(\d{2})(\d{2})(\d{4})$/)
    return m ? m[3] + m[2] + m[1] : null
}

// Merge: ใช้ raw format SMT ของ lot ที่ DateCode เก่าที่สุดเป็นฐาน + quantity = รวม + barcodeSerial = lot ใหม่
// คืน { raw, dateCode } / ไม่มี lot ไหนเป็น format SMT = null (ใช้วิธีเดิม)
function rawBarcodeForMerge(raws, qty, lotNo) {
    const smt = raws.map(r => ({ r, p: rawBarcodeSmtParts(r) })).filter(x => x.p)
    if (!smt.length) return null
    const key  = x => rawBarcodeDateKey(x.p[4]) ?? '99999999'   // DateCode อ่านไม่ได้ = ถือว่าใหม่สุด
    const base = smt.reduce((a, b) => key(b) < key(a) ? b : a)
    return { raw: rawBarcodeWithQty(base.r, qty, { barcodeSerial: lotNo }), dateCode: base.p[4] }
}

// วันที่แบบ DDMMYYYY (เวลาท้องถิ่นของเครื่อง) จาก ISO string / Date
function rawBarcodeDateCode(value) {
    const d = value instanceof Date ? value : new Date(value)
    if (isNaN(d)) return ''
    const p = n => String(n).padStart(2, '0')
    return `${p(d.getDate())}${p(d.getMonth() + 1)}${d.getFullYear()}`
}
