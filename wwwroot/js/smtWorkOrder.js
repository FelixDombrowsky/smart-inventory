// smtWorkOrder.js — MO / Main MO / Raw Barcode ของ lot SMT (ใช้ร่วมกัน: Lots, Split, Print QR > Reprint, LotDetail)
// ต้องโหลดหลัง api.js และ rawBarcodeTemplate.js — กฎทั้งหมดดู docs/rawData_create.md 1.3.1 / 1.4
//
// ค่าที่ Receive ลง DB (qrcvReceiveOne หน้า Lots):
//   มี Main (Green)       → workOrder = MO          / initialWorkOrder = Main
//   ไม่มี Main (Single)   → workOrder = "UNASSIGN"  / initialWorkOrder = MO
//
// การแสดง (smtWoMo) — init = initialWorkOrder, wo = workOrder ปัจจุบัน:
//   wo = UNASSIGN / ว่าง                  → MO = init / Main MO = "-"                     (น้ำเงิน)
//   wo = init                             → MO = init / Main MO = "-"                     (น้ำเงิน — Main กรอกเป็น MO / ข้อมูลเก่า)
//   wo อยู่ใน Family Tree ของ init        → MO = wo   / Main MO = init                    (เขียว — init คือ Main, Change W/O ในสายเดิมก็ยังเขียว)
//   wo ไม่อยู่ใน Family Tree ของ init     → MO = init / Main MO = wo (other = true)       (น้ำเงิน — Single ที่ Change W/O ไปแล้ว)
//   Family Tree = GET /workorder/tree/{init} (โหลดไม่ได้ = ถือว่าไม่อยู่ใน tree)
//
// ใช้ 2 ขั้น: smtLoadFamily(lots) (async — เรียก API, cache ตลอดอายุหน้า) แล้ว smtWoMo(lot) (sync — คำนวณจาก cache)

const smtHas = v => { const s = String(v ?? '').trim(); return !!s && s !== '-' }
const smtIsWo = v => !!v && v !== '-' && v !== '—'
// lot SMT = เลข Lot ขึ้นต้น "SMT-" — เรียก API Family Tree เฉพาะ lot แบบนี้ (smtLoadFamily(lots, { onlySmtLots }))
const smtIsLot = lot => String(lot?.lotNo ?? '').trim().toUpperCase().startsWith('SMT-')
// Single W/O (MO ไม่มี Main) Receive ลง workOrder = "UNASSIGN" + initialWorkOrder = MO
const SMT_UNASSIGN_WO = 'UNASSIGN'
const smtIsUnassigned = v => String(v ?? '').trim().toUpperCase() === SMT_UNASSIGN_WO
const smtCurWo  = lot => String(lot?.workOrder ?? lot?.workOrderNo ?? '').trim()
const smtInitWo = lot => String(lot?.initialWorkOrder ?? '').trim() || (smtIsUnassigned(smtCurWo(lot)) ? '' : smtCurWo(lot))
const smtRawOf  = lot => String(lot?.rawBarcode ?? lot?.rawBarCode ?? '').trim()

// Main W/O ของ W/O detail — mainWorkOrder รองรับ null / "" / string / { moNumber } / array
function smtMainsOf(detail) {
    const v = detail?.mainWorkOrder
    return [...new Set((Array.isArray(v) ? v : [v])
        .map(x => String((typeof x === 'object' ? x?.moNumber ?? x?.workOrder : x) ?? '').trim())
        .filter(smtHas))]
}

// root W/O → Promise<Map(mo → parent mo | '')> — parent = node ที่ซ้อนอยู่ข้างบน (children) ไม่งั้น parentMoNumber
// fresh = ข้าม cache / พลาด = ลบออกจาก cache ครั้งหน้าลองใหม่ (ใช้ที่ WorkSelective ด้วย)
const _woTreeCache = new Map()
function woTreeParents(root, fresh = false) {
    root = String(root ?? '').trim()
    if (!fresh && _woTreeCache.has(root)) return _woTreeCache.get(root)
    const p = (async () => {
        const res   = await api(`/workorder/tree/${encodeURIComponent(root)}`, 'GET')
        const roots = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : []
        const map   = new Map()
        const walk  = (n, parent) => {
            const mo = String(n?.moNumber ?? '').trim()
            if (!mo || map.has(mo)) return
            map.set(mo, parent || String(n?.parentMoNumber ?? '').trim())
            ;(n?.children || []).forEach(c => walk(c, mo))
        }
        roots.forEach(r => walk(r, ''))
        return map
    })()
    _woTreeCache.set(root, p)
    p.catch(() => { if (_woTreeCache.get(root) === p) _woTreeCache.delete(root) })
    return p
}

// สายจาก mo ขึ้นไปถึง root: [mo, parent, ปู่, …] — mo ไม่อยู่ใน tree = [mo]
function woChainUp(parents, mo) {
    const chain = [mo]
    for (let cur = parents.get(mo); smtHas(cur) && !chain.includes(cur); cur = parents.get(cur)) chain.push(cur)
    return chain
}

// lot ต้องรู้ Family Tree ของ init ไหม — แค่ตอน wo เป็น W/O จริงที่ไม่ใช่ init (นอกนั้นตัดสินได้เลย)
const _smtNeedsTree = lot => {
    const wo = smtCurWo(lot), init = String(lot?.initialWorkOrder ?? '').trim()
    return !!init && smtHas(wo) && !smtIsUnassigned(wo) && wo !== init
}

// init → Set(mo ทั้งหมดใน Family Tree ของ init) (null = โหลดไม่สำเร็จ = ถือว่า wo ไม่อยู่ใน tree)
const _smtFamily = new Map()
// opts.onlySmtLots = เรียก API เฉพาะ lot SMT- (Split / Reprint / LotDetail / Re-Print หน้า Lots)
async function smtLoadFamily(lots, { onlySmtLots = false } = {}) {
    const inits = [...new Set((lots || []).filter(l => l && (!onlySmtLots || smtIsLot(l)) && _smtNeedsTree(l))
        .map(l => String(l.initialWorkOrder).trim())
        .filter(wo => !_smtFamily.has(wo) || _smtFamily.get(wo) === null))]   // null = เคยพลาด → ลองใหม่
    await Promise.all(inits.map(async wo => {
        try { _smtFamily.set(wo, new Set((await woTreeParents(wo)).keys())) }
        catch (_) { _smtFamily.set(wo, null) }
    }))
}

// { mo, mainMo, related, other } — related = เขียว (init คือ Main ของ wo) / other = Main MO เป็น W/O ที่ Change ไป (Single W/O)
// null = ยังไม่ได้โหลด Family Tree ของ init (smtLoadFamily)
function smtWoMo(lot) {
    const wo   = smtCurWo(lot)
    const init = String(lot?.initialWorkOrder ?? '').trim()
    const single = mo => ({ mo: mo || '—', mainMo: '-', related: false, other: false })
    if (!_smtNeedsTree(lot)) return single(init || (smtIsUnassigned(wo) ? '' : wo))
    if (!_smtFamily.has(init)) return null
    if (_smtFamily.get(init)?.has(wo)) return { mo: wo, mainMo: init, related: true, other: false }
    return { mo: init, mainMo: wo, related: false, other: true }
}

// ช่องของ raw (format SMT) ที่แสดง/พิมพ์ต่างจาก DB — ใช้กับ rawBarcodeWithQty / rawBarcodePatch (raw ไม่ใช่ format SMT = ไม่แก้)
//  - barcodeSerial = lotNo (ค่าเริ่มต้น = เลข Lot ของ lot นั้น / Split ส่งเลข Lot ลูกมา)
//  - subWorkder    = MO ที่แสดง เมื่อเป็นเขียว (Change W/O ในสายเดิม เช่น {837{839 → {838{839) — ช่อง Main ไม่แตะ
function smtRawPatch(lot, m = smtWoMo(lot), lotNo = lot?.lotNo) {
    return { barcodeSerial: String(lotNo ?? '').trim(), ...(m?.related && smtIsWo(m.mo) ? { subWorkder: m.mo } : {}) }
}

// field สำหรับ label (Re-Print / Split / Reprint): _curWo / _initWo / _mainWo ให้ applyWorkOrderByLayout (zplBuilder.js) + rawBarCode
//  - lot SMT- ที่โหลด Family แล้ว = MO / Main MO ตามกฎด้านบน / อื่นๆ = init / current แบบเดิม
//  - qty = quantity ใน raw (ไม่ส่ง = ไม่แก้) / lotNo = barcodeSerial (ไม่ส่ง = เลข Lot ของ lot)
// sync — เรียก smtLoadFamily([lot], { onlySmtLots: true }) ก่อน
function smtLabelFields(lot, { qty, lotNo } = {}) {
    const m   = smtIsLot(lot) ? smtWoMo(lot) : null
    const cur = smtCurWo(lot)
    const raw = smtRawOf(lot)
    const patch = smtRawPatch(lot, m, lotNo ?? lot?.lotNo)
    return {
        _curWo:  cur,
        _initWo: m && smtIsWo(m.mo) ? m.mo : smtInitWo(lot),
        ...(m ? { _mainWo: m.mainMo } : {}),
        rawBarCode: qty != null && qty !== '' ? rawBarcodeWithQty(raw, qty, patch) : rawBarcodePatch(raw, patch),
    }
}
