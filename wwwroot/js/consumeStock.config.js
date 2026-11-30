// consumeStock.config.js — ค่ากลางของหน้า Consume Stock (โหลดใน _Layout ทุกหน้า)
// ใช้ร่วมกันระหว่าง Views/Inventory/ConsumeStock.cshtml และจุดแดงเมนู Consume Stock ใน sidebar (_Layout)
// เพิ่ม/เปลี่ยน Part หรือ W/O แก้ที่ไฟล์นี้ที่เดียว

// ── W/O ที่ใช้ตัดยอด — HARDCODE ไว้ก่อน ──
const CONSUME_WORK_ORDER = 'TEST1'

// ── Master ของ P/N (Min stock / อายุการใช้งาน) — HARDCODE ไว้ก่อน ──
// TODO: ย้ายไปเก็บที่ backend
//   minStock       = แจ้งเตือนเมื่อ Available ต่ำกว่าค่านี้
//   shelfLifeMonth = อายุการใช้งาน (เดือน นับจากวัน create lot) / 0 = ไม่มีวันหมดอายุ
const CONSUME_PART_MASTER = {
    '4090051800': { minStock: 25, shelfLifeMonth: 36 },
    '4090104100': { minStock: 5,  shelfLifeMonth: 36 },
    '4090104200': { minStock: 5,  shelfLifeMonth: 36 },
}
const CONSUME_PART_NOS = Object.keys(CONSUME_PART_MASTER)

// ── แจ้งเตือน Order (material request) รอดำเนินการ — แยกตามบทบาท (ดูจาก permission) ──
//   คนเตรียม (WMS.UI.Consume.Out)     → Order ที่ status = Pending  (1) — รอเตรียมของ (Issue Out / Assign)
//   คนสั่ง   (WMS.UI.Consume.Request) → Order ที่ status = Assigned (2) — เตรียมของแล้ว รอรับงาน
//   มีทั้งสองสิทธิ์ / Admin → เตือนทั้งสองแบบ
//   byLocation = เตือนเฉพาะ Order ที่ Reserve Location อยู่ใน myLocations ของ user (Location Permission) — คนสั่งเห็นแค่ Order ของ Line ตัวเอง
const CONSUME_NOTICE_RULES = [
    { perm: 'WMS.UI.Consume.Out',     status: 'Pending' },
    { perm: 'WMS.UI.Consume.Request', status: 'Assigned', byLocation: true },
]

// locationCode ที่ user มีสิทธิ์ (myLocations จาก js/loadLocation.js — cache จนกว่าจะ logout)
// หน้าไหนไม่ได้โหลด loadLocation.js ไว้ → โหลดเพิ่มให้ตอนต้องใช้ (รอ DOM โหลดเสร็จก่อน กันประกาศ myLocations ซ้ำกับหน้าที่ใส่ script ไว้เอง)
let _consumeLocReq = null
function consumeMyLocationCodes() {
    _consumeLocReq ??= (async () => {
        if (document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }))
        if (typeof loadPerLocation !== 'function') {
            await new Promise((ok, fail) => {
                const s = document.createElement('script')
                s.src = 'js/loadLocation.js'
                s.onload = ok
                s.onerror = () => fail(new Error('load loadLocation.js failed'))
                document.head.appendChild(s)
            })
        }
        if (!myLocations.length) await loadPerLocation()
        return new Set(myLocations.map(l => l.locationCode).filter(Boolean))
    })().catch(err => { _consumeLocReq = null; throw err })
    return _consumeLocReq
}
const CONSUME_PAGE_PERM        = 'WMS.UI.Page.Consume_Stock'
const CONSUME_PENDING_INTERVAL = 5 * 60 * 1000   // เช็คทุก 5 นาที

// status ที่ user คนนี้ต้องได้รับแจ้งเตือน ([] = ไม่ต้องเตือน) — user ไม่ส่งมาจะอ่านจาก localStorage
function consumeNoticeStatuses(user) {
    try { user ??= JSON.parse(localStorage.getItem('user') || '{}') } catch (_) { user = {} }
    const roles = Array.isArray(user?.roles) ? user.roles : []
    const perms = Array.isArray(user?.permissions) ? user.permissions : []
    const admin = roles.includes('Admin')
    if (!admin && !perms.includes(CONSUME_PAGE_PERM)) return []
    return CONSUME_NOTICE_RULES.filter(r => admin || perms.includes(r.perm)).map(r => r.status)
}

// ดึง Order ตาม status ที่ต้องเตือนของทุก Part → { partNo: rows[] } (Part ที่โหลดไม่สำเร็จจะไม่มี key นั้น)
async function consumeLoadPending(statuses = consumeNoticeStatuses()) {
    const out = {}
    if (!statuses.length) return out
    const byLoc = s => CONSUME_NOTICE_RULES.some(r => r.byLocation && r.status === s)
    await Promise.all(CONSUME_PART_NOS.map(async pn => {
        try {
            const lists = await Promise.all(statuses.map(async status => {
                const q   = new URLSearchParams({ partNo: pn, status, page: 1, pageSize: 100, sortBy: 'createdAt', sortOrder: 'desc' })
                const res = await api(`/material-requests?${q}`, 'GET')
                const rows = Array.isArray(res) ? res : (res?.data ?? res?.items ?? [])
                const mine = byLoc(status) ? await consumeMyLocationCodes() : null
                return (Array.isArray(rows) ? rows : []).filter(x => (!x.item?.partNo || x.item.partNo === pn)
                    && String(x.status || '').toLowerCase() === status.toLowerCase()
                    && (!mine || mine.has(x.reserveLocation?.locationCode)))
            }))
            out[pn] = lists.flat()
        } catch (err) { console.warn('[ConsumePending]', pn, err?.message) }
    }))
    return out
}
