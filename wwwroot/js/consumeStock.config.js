// consumeStock.config.js — ค่ากลางของหน้า Consume Stock (โหลดใน _Layout ทุกหน้า)
// ใช้ร่วมกันระหว่าง Views/Inventory/ConsumeStock.cshtml และจุดแดงเมนู Consume Stock ใน sidebar (_Layout)
// เพิ่ม/เปลี่ยน Part หรือ W/O แก้ที่ไฟล์นี้ที่เดียว

// ── W/O ที่ใช้ตัดยอด — HARDCODE ไว้ก่อน ──
//    Receive ลง UNASSIGN (เลิกใช้ TEST1 แล้ว)
const CONSUME_WORK_ORDER = 'UNASSIGN'
// W/O ที่สลับได้จาก toggle บนหน้า Consume Stock (ตัวแรก = Default)
//    TEST1 เก็บไว้ให้ Admin สลับไปดู / เบิกของเก่าที่ค้างใน TEST1 — ของหมดแล้วเอาออกได้
const CONSUME_WORK_ORDERS = ['UNASSIGN', 'TEST1']
// W/O ที่ยังไม่เปิดใช้ — ปุ่มใน toggle แสดง "Coming Soon" กดไม่ได้ (เปิดใช้ = เอาออกจากรายการนี้)
const CONSUME_WO_COMING_SOON = []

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

// ── Material Request type ของหน้า Consume Stock (1 = Normal, 2 = WIP IN/OUT, 3 = Consume Stock) ──
//    ใช้ทั้งตอนสร้าง Order และตอนดึงรายการ (แท็บ Order / Issue Out / แจ้งเตือน) — ไม่ให้ Order ของหน้าอื่นที่ Part เดียวกันมาปน
const CONSUME_MR_TYPE = 3
// กรองซ้ำฝั่ง client เผื่อ backend ไม่รองรับ ?type= (ไม่มี field type = ปล่อยผ่าน)
const consumeIsMrType = x => x?.type == null || Number(x.type) === CONSUME_MR_TYPE

// ── Location type ของคลัง Spare (/location?type=) — dropdown Location บนหน้า = เฉพาะ Location ลูก (ไม่มีลูกต่อ) ของ type นี้ ──
//    ทุกคนเห็นเหมือนกัน (ไม่กรองตาม Location Permission)
const CONSUME_SPARE_LOC_TYPE = 14
// ค่า Default ของ dropdown Location (ตรงกับ displayName หรือ locationCode / ไม่เจอ = ทั้งหมด)
const CONSUME_DEFAULT_SPARE_LOC = 'Solder'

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
const CONSUME_PENDING_INTERVAL = 30 * 1000   // เช็คทุก 30 วินาที

// ── เสียงแจ้งเตือน Order ใหม่ (เฉพาะคนเตรียม = WMS.UI.Consume.Out / Admin) ──
//    ใช้ Web Audio สร้างเสียง (ไม่ต้องมีไฟล์) — browser ไม่ให้เล่นเสียงก่อน user แตะหน้าเว็บสักครั้ง
//    จึงปลดล็อก AudioContext ตอน click / keydown / touch ครั้งแรก
const CONSUME_SOUND_PERM = 'WMS.UI.Consume.Out'
let _consumeAudio = null
function consumeAudioCtx() {
    if (!_consumeAudio) {
        const AC = window.AudioContext || window.webkitAudioContext
        if (!AC) return null
        _consumeAudio = new AC()
    }
    if (_consumeAudio.state === 'suspended') _consumeAudio.resume().catch(() => {})
    return _consumeAudio
}
;['click', 'keydown', 'touchstart'].forEach(ev => document.addEventListener(ev, () => {
    try { consumeAudioCtx() } catch (_) {}
    try { consumeAskNotifyPermission() } catch (_) {}
}, { once: true, capture: true }))

// ── แจ้งเตือนของระบบปฏิบัติการ (Web Notification) — ขึ้นมุมจอแม้ย่อ Chrome / อยู่แอปอื่น ──
//    ต้องเป็น HTTPS หรือ localhost เท่านั้น (http://IP เครื่อง browser จะไม่ให้ใช้) + user ต้องกดอนุญาต
//    ขอสิทธิ์ตอน user แตะหน้าเว็บครั้งแรก (คนเตรียมเท่านั้น) / แจ้งแต่ละ Order ครั้งเดียวต่อการเปิดหน้า
const _consumeNotified = new Set()
const consumeNotifySupported = () => 'Notification' in window && window.isSecureContext
function consumeAskNotifyPermission() {
    if (!consumeNotifySupported() || Notification.permission !== 'default' || !consumeCanHearNewOrder()) return
    Notification.requestPermission().catch(() => {})
}
function consumeDesktopNotify(rows) {
    if (!consumeNotifySupported() || Notification.permission !== 'granted') return
    const fresh = rows.filter(x => !_consumeNotified.has(String(x.materialRequestId)))
    if (!fresh.length) return
    fresh.forEach(x => _consumeNotified.add(String(x.materialRequestId)))
    const th   = (typeof getCurrentLang === 'function' ? getCurrentLang() : 'th') === 'th'
    const loc  = c => (typeof _locNameMap !== 'undefined' && _locNameMap.get?.(c)?.displayName) || c || '-'
    const body = fresh.slice(0, 4).map(x => `#${x.materialRequestId} · ${x.item?.partNo || '-'} · ${x.request?.qty ?? '-'} ${x.item?.baseUnit || ''} → ${loc(x.reserveLocation?.locationCode)}`).join('\n')
        + (fresh.length > 4 ? `\n${th ? `และอีก ${fresh.length - 4} รายการ` : `and ${fresh.length - 4} more`}` : '')
    try {
        const n = new Notification(th ? `WMS — Order มาแล้ว ${fresh.length} รายการ` : `WMS — ${fresh.length} new Order(s)`, {
            body, tag: 'wms-consume-order', renotify: true, requireInteraction: true,
            icon: document.querySelector('link[rel~="icon"]')?.href,
        })
        n.onclick = () => {
            window.focus()
            n.close()
            if (!window.location.pathname.toLowerCase().includes('/inventory/consumestock')) {
                const href = document.querySelector('#consumeStockNav')?.getAttribute('href')
                if (href) window.location.href = href
            }
        }
    } catch (err) { console.warn('[ConsumeNotice] desktop notify', err?.message) }
}
function consumeCanHearNewOrder(user) {
    try { user ??= JSON.parse(localStorage.getItem('user') || '{}') } catch (_) { user = {} }
    const roles = Array.isArray(user?.roles) ? user.roles : []
    const perms = Array.isArray(user?.permissions) ? user.permissions : []
    return roles.includes('Admin') || perms.includes(CONSUME_SOUND_PERM)
}
// เสียง "ติ๊ง-ต่อง" 2 จังหวะ × 2 รอบ
function consumePlayNewOrderSound() {
    try {
        const ctx = consumeAudioCtx()
        if (!ctx) return
        const t0 = ctx.currentTime + 0.02
        ;[[880, 0], [1320, 0.18], [880, 0.6], [1320, 0.78]].forEach(([freq, at]) => {
            const osc = ctx.createOscillator(), gain = ctx.createGain()
            osc.type = 'sine'
            osc.frequency.value = freq
            gain.gain.setValueAtTime(0.0001, t0 + at)
            gain.gain.exponentialRampToValueAtTime(0.35, t0 + at + 0.02)
            gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.32)
            osc.connect(gain).connect(ctx.destination)
            osc.start(t0 + at)
            osc.stop(t0 + at + 0.35)
        })
    } catch (err) { console.warn('[ConsumeNotice] sound', err?.message) }
}

// ── Modal แจ้งเตือน Order รอเตรียม (คนเตรียม) — เสียงดังวนจนกว่าจะกด "ปิดเสียง" ──
//    ปิดเสียง = รับทราบ Order ที่แสดงอยู่ → เก็บ materialRequestId ไว้ใน localStorage (CONSUME_MUTED_KEY)
//    Order ใหม่ที่ยังไม่เคยกดปิดเสียง → เด้ง Modal + ดังใหม่ / Order ที่ไม่ Pending แล้วจะถูกล้างออกจากรายการที่ปิดเสียง
//    ใช้ทั้ง _Layout (ทุกหน้า) และหน้า Consume Stock — เรียก consumeAlertUpdate(rows) ทุกรอบที่ Poll
const CONSUME_MUTED_KEY    = 'consumeStock.mutedOrders'
const CONSUME_MUTE_ALL_KEY = 'consumeStock.muteAll'   // Admin: ปิดแจ้งเตือนตลอด ('1') — เปิดกลับได้ที่ปุ่มกระดิ่งหน้า Consume Stock
function consumeIsAdmin() {
    try { const u = JSON.parse(localStorage.getItem('user') || '{}'); return (Array.isArray(u?.roles) ? u.roles : []).includes('Admin') } catch (_) { return false }
}
function consumeMuteAll() {
    try { return consumeIsAdmin() && localStorage.getItem(CONSUME_MUTE_ALL_KEY) === '1' } catch (_) { return false }
}
function consumeSetMuteAll(on) {
    try { on ? localStorage.setItem(CONSUME_MUTE_ALL_KEY, '1') : localStorage.removeItem(CONSUME_MUTE_ALL_KEY) } catch (_) {}
    if (on) consumeAlertMute()
    window.dispatchEvent(new CustomEvent('consume-muteall', { detail: on }))
}
const CONSUME_SOUND_REPEAT = 3000   // ดังซ้ำทุก 3 วินาที
let _consumeAlertTimer = null
let _consumeAlertRows  = []
const _cnEsc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const _cnTh  = () => (typeof getCurrentLang === 'function' ? getCurrentLang() : 'th') === 'th'
function consumeMutedIds() {
    try { return new Set(JSON.parse(localStorage.getItem(CONSUME_MUTED_KEY) || '[]').map(String)) } catch (_) { return new Set() }
}
function consumeSaveMuted(set) {
    try { localStorage.setItem(CONSUME_MUTED_KEY, JSON.stringify([...set])) } catch (_) {}
}
function _consumeAlertEl() {
    let el = document.getElementById('consumeAlert')
    if (el) return el
    const css = document.createElement('style')
    css.textContent = `
#consumeAlert { position:fixed; inset:0; z-index:2000; display:none; align-items:center; justify-content:center; padding:16px; background:rgba(15,23,42,.45); }
#consumeAlert.open { display:flex; }
#consumeAlert .cn-box { width:100%; max-width:520px; max-height:calc(100vh - 32px); display:flex; flex-direction:column; background:var(--card, #fff); color:var(--navy, #0f172a); border-radius:16px; box-shadow:0 20px 50px rgba(0,0,0,.3); overflow:hidden; font-family:inherit; }
#consumeAlert .cn-head { display:flex; align-items:center; gap:12px; padding:16px 18px; background:#fff7ed; border-bottom:1px solid #fed7aa; }
#consumeAlert .cn-ico { width:42px; height:42px; border-radius:12px; display:flex; align-items:center; justify-content:center; background:#ea580c; color:#fff; font-size:20px; animation:cnRing 1s ease-in-out infinite; flex-shrink:0; }
@keyframes cnRing { 0%,100% { transform:rotate(0) } 20% { transform:rotate(-14deg) } 40% { transform:rotate(12deg) } 60% { transform:rotate(-8deg) } 80% { transform:rotate(5deg) } }
#consumeAlert .cn-title { font-size:16px; font-weight:800; color:#9a3412; margin:0; }
#consumeAlert .cn-sub { font-size:12.5px; color:#c2410c; }
#consumeAlert .cn-list { overflow-y:auto; padding:10px 14px; display:flex; flex-direction:column; gap:8px; }
#consumeAlert .cn-item { border:1px solid var(--border, #e5e7eb); border-radius:12px; padding:10px 12px; font-size:13px; }
#consumeAlert .cn-item .r1 { display:flex; justify-content:space-between; gap:8px; font-weight:700; }
#consumeAlert .cn-item .r2 { display:flex; flex-wrap:wrap; gap:4px 14px; margin-top:4px; color:var(--t2, #475569); font-size:12.5px; }
#consumeAlert .cn-item .loc { color:#7c3aed; font-weight:700; }
#consumeAlert .cn-foot { display:flex; gap:8px; justify-content:flex-end; padding:12px 16px; border-top:1px solid var(--border, #e5e7eb); }
#consumeAlert .cn-btn { border:1.5px solid var(--border, #e5e7eb); background:var(--card, #fff); color:var(--navy, #0f172a); border-radius:10px; padding:9px 16px; font:inherit; font-size:13px; font-weight:700; cursor:pointer; display:inline-flex; align-items:center; gap:6px; text-decoration:none; }
#consumeAlert .cn-btn.primary { background:#ea580c; border-color:#ea580c; color:#fff; }`
    document.head.appendChild(css)
    el = document.createElement('div')
    el.id = 'consumeAlert'
    el.setAttribute('role', 'alertdialog')
    el.setAttribute('aria-modal', 'true')
    document.body.appendChild(el)
    return el
}
function _consumeAlertRender() {
    const el   = _consumeAlertEl()
    const th   = _cnTh()
    const rows = _consumeAlertRows
    const onPage = window.location.pathname.toLowerCase().includes('/inventory/consumestock')
    const locName = c => (typeof _locNameMap !== 'undefined' && _locNameMap.get?.(c)?.displayName) || c
    const who = x => (typeof _csUserNames !== 'undefined' && _csUserNames[String(x.requestedBy)]) || x.requestedBy || '-'
    el.innerHTML = `<div class="cn-box">
        <div class="cn-head">
            <span class="cn-ico"><i class="bi bi-bell-fill"></i></span>
            <div style="min-width:0">
                <h4 class="cn-title">${th ? `มี Order รอเตรียมของ ${rows.length} รายการ` : `${rows.length} Order(s) waiting to be prepared`}</h4>
                <div class="cn-sub">${th ? 'Order เข้ามาจาก Location ด้านล่าง' : 'Requested from the Locations below'}</div>
            </div>
        </div>
        <div class="cn-list">${rows.map(x => `
            <div class="cn-item">
                <div class="r1"><span>#${_cnEsc(x.materialRequestId)} · P/N ${_cnEsc(x.item?.partNo || '-')}</span>
                    <span style="color:#ea580c;white-space:nowrap">${_cnEsc(x.request?.qty ?? '-')} ${_cnEsc(x.item?.baseUnit || '')}</span></div>
                <div class="r2">
                    <span><i class="bi bi-geo-alt-fill"></i> <span class="loc">${_cnEsc(locName(x.reserveLocation?.locationCode) || '-')}</span></span>
                    <span>W/O <b>${_cnEsc(x.workOrder?.moNumber || '-')}</b></span>
                    <span><i class="bi bi-person"></i> ${_cnEsc(who(x))}</span>
                    <span>${x.createdAt ? _cnEsc(new Date(x.createdAt).toLocaleString('th-TH-u-ca-gregory')) : ''}</span>
                </div>
            </div>`).join('')}</div>
        <div class="cn-foot">
            ${onPage ? '' : `<a class="cn-btn" href="${_cnEsc((document.querySelector('#consumeStockNav')?.getAttribute('href')) || 'Inventory/ConsumeStock')}"><i class="bi bi-box-arrow-up-right"></i>${th ? 'ไปหน้า Consume Stock' : 'Open Consume Stock'}</a>`}
            ${consumeIsAdmin() ? `<button type="button" class="cn-btn" onclick="consumeSetMuteAll(true)" title="${th ? 'ไม่แจ้งเตือน Order ใหม่อีก (เปิดกลับได้ที่ปุ่มกระดิ่งหน้า Consume Stock)' : 'Stop alerting new Orders (turn back on with the bell button on Consume Stock)'}"><i class="bi bi-bell-slash-fill"></i>${th ? 'ปิดเสียงตลอด' : 'Always mute'}</button>` : ''}
            <button type="button" class="cn-btn primary" onclick="consumeAlertMute()"><i class="bi bi-volume-mute-fill"></i>${th ? 'ปิดเสียง' : 'Mute'}</button>
        </div>
    </div>`
}
// rows = Order (ทุก status ที่ดึงมา) รอบล่าสุด — เอาเฉพาะ Pending ที่ยังไม่ได้ปิดเสียง
// complete = โหลดครบทุก Part (ไม่ครบ = ห้ามล้างรายการปิดเสียง เพราะ Order ของ Part ที่โหลดไม่ได้จะหายไปจากผล)
function consumeAlertUpdate(rows, complete = true) {
    if (!consumeCanHearNewOrder()) return
    if (consumeMuteAll()) { consumeAlertMute(); return }   // Admin ปิดแจ้งเตือนตลอด
    const pending = (rows || []).filter(x => String(x.status || '').toLowerCase() === 'pending')
    const ids     = new Set(pending.map(x => String(x.materialRequestId)))
    const muted   = consumeMutedIds()
    // ล้าง id ที่ไม่ Pending แล้วออกจากรายการปิดเสียง (กัน localStorage โตไม่หยุด)
    const keep = complete ? new Set([...muted].filter(id => ids.has(id))) : muted
    if (keep.size !== muted.size) consumeSaveMuted(keep)
    _consumeAlertRows = pending.filter(x => !keep.has(String(x.materialRequestId)))
        .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
    const el = _consumeAlertEl()
    if (!_consumeAlertRows.length) {
        el.classList.remove('open')
        clearInterval(_consumeAlertTimer); _consumeAlertTimer = null
        return
    }
    _consumeAlertRender()
    el.classList.add('open')
    consumeDesktopNotify(_consumeAlertRows)   // แจ้งมุมจอ (OS) สำหรับ Order ที่ยังไม่เคยแจ้งในรอบเปิดหน้านี้
    if (!_consumeAlertTimer) {
        consumePlayNewOrderSound()
        _consumeAlertTimer = setInterval(consumePlayNewOrderSound, CONSUME_SOUND_REPEAT)
    }
}
// ปุ่มปิดเสียง — รับทราบ Order ที่แสดงอยู่ทั้งหมด
function consumeAlertMute() {
    const muted = consumeMutedIds()
    _consumeAlertRows.forEach(x => muted.add(String(x.materialRequestId)))
    consumeSaveMuted(muted)
    _consumeAlertRows = []
    clearInterval(_consumeAlertTimer); _consumeAlertTimer = null
    document.getElementById('consumeAlert')?.classList.remove('open')
}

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
                const q   = new URLSearchParams({ partNo: pn, type: CONSUME_MR_TYPE, status, page: 1, pageSize: 100, sortBy: 'createdAt', sortOrder: 'desc' })
                const res = await api(`/material-requests?${q}`, 'GET')
                const rows = Array.isArray(res) ? res : (res?.data ?? res?.items ?? [])
                const mine = byLoc(status) ? await consumeMyLocationCodes() : null
                return (Array.isArray(rows) ? rows : []).filter(x => (!x.item?.partNo || x.item.partNo === pn) && consumeIsMrType(x)
                    && String(x.status || '').toLowerCase() === status.toLowerCase()
                    && (!mine || mine.has(x.reserveLocation?.locationCode)))
            }))
            out[pn] = lists.flat()
        } catch (err) { console.warn('[ConsumePending]', pn, err?.message) }
    }))
    return out
}
