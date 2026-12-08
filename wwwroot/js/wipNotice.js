// wipNotice.js — แจ้งเตือน DOC ของหน้า WIP (เหมือน Consume Stock): เสียงดังวน + Modal + แจ้งเตือนมุมจอ (Web Notification) + จุดแดงที่เมนู
//   โหลดใน _Layout.cshtml ต่อจาก js/consumeStock.config.js (ใช้ consumeAudioCtx / consumeMyLocationCodes ร่วมกัน)
//   _Layout เรียก wipNoticeInit(user) → Poll ทุก WIP_NOTICE_INTERVAL ทุกหน้า (รวมหน้า WIP เอง)
//
// ── กติกา: ใครต้องได้แจ้งเตือนอะไร (ดูจาก permission — Admin ได้ทุกแบบ) ──
//   Provider (WMS.UI.Wip.Provider)
//     - WIP IN  status Assigned → Customer ส่งงานแล้ว รอ Provider รับงาน (Transfer)
//     - WIP OUT status Pending  → Customer สั่งเอาของออก รอ Provider ส่งงาน (Assign กล่อง)
//   Customer (WMS.UI.Wip.Customer)
//     - WIP OUT status Assigned → Provider ส่งกล่องมาแล้ว รอ Customer รับของเข้า Line — เฉพาะ DOC ของ user เอง:
//       user เป็นคนสั่ง (requestedBy) หรือ Line ปลายทาง (reserveLocation) อยู่ใน My Location ของ user — กันได้แจ้งเตือนของ Line อื่น
//   (WIP IN Pending ไม่เตือน Customer — เป็น DOC ที่ Customer สร้างเองแล้วทำต่อเองอยู่แล้ว)
//
//   นับเป็น DOC (sessionNo) ไม่ใช่ Request · กด "ปิดเสียง" = รับทราบ DOC ที่แสดงอยู่ (จำใน localStorage) — DOC ใหม่ / DOC เดิมที่เปลี่ยนสถานะ = เตือนใหม่
const WIP_NOTICE_INTERVAL = 30 * 1000   // เช็คทุก 30 วินาที
const WIP_NOTICE_REPEAT   = 3000        // เสียงดังซ้ำทุก 3 วินาที จนกว่าจะกดปิดเสียง
const WIP_NOTICE_PAGE_PERM = 'WMS.UI.Page.WIP'
const WIP_NOTICE_IN_TYPE   = 2           // ต้องตรงกับ WIP_MR_TYPE ใน WIP.cshtml
const WIP_NOTICE_OUT_TYPE  = 2           // ต้องตรงกับ WIP_OUT_MR_TYPE ใน WIP.cshtml — IN / OUT type เดียวกัน แยกด้วย _wnKindOf
// IN / OUT แยกด้วย Location Type ของ reserveLocation: WIP = in / Production = out (ต้องตรงกับ wipKindOf ใน WIP.cshtml)
function _wnKindOf(m) {
    const code = m?.reserveLocation?.locationCode
    const map  = typeof _locNameMap !== 'undefined' ? _locNameMap : null
    const t = String(m?.reserveLocation?.type || m?.reserveLocation?.typeName
        || (code && map ? (map.get(code)?.typeName || map.get(code)?.type) : '') || '').trim().toLowerCase()
    return t === 'wip' ? 'in' : t === 'production' ? 'out' : null
}
const WIP_NOTICE_RULES = [
    { perm: 'WMS.UI.Wip.Provider', kind: 'in',  type: WIP_NOTICE_IN_TYPE,  status: 'Assigned',
      th: 'รอรับงาน', en: 'Waiting for you to receive (Transfer)' },
    { perm: 'WMS.UI.Wip.Provider', kind: 'out', type: WIP_NOTICE_OUT_TYPE, status: 'Pending',
      th: 'รอส่งงาน (สแกนกล่อง)', en: 'Waiting for you to Assign boxes' },
    // Customer: เสียงปิดไว้เป็นค่าเริ่มต้น (quiet) — ยังได้ Modal / แจ้งเตือนมุมจอ / แท็บกระพริบ · เปิดเสียงเองได้ที่ปุ่มลำโพงหน้า WIP
    { perm: 'WMS.UI.Wip.Customer', kind: 'out', type: WIP_NOTICE_OUT_TYPE, status: 'Assigned', byLocation: true, quiet: true,
      th: 'กล่องมาส่งแล้ว รอรับของเข้า Line', en: 'Boxes delivered — receive them into the Line' },
]
const WIP_NOTICE_MUTED_KEY    = 'wipNotice.mutedDocs'
const WIP_NOTICE_MUTE_ALL_KEY = 'wipNotice.muteAll'   // Admin: ปิดแจ้งเตือนตลอด ('1') — เปิดกลับได้ที่ปุ่มกระดิ่งหน้า WIP

const _wnTh  = () => (typeof getCurrentLang === 'function' ? getCurrentLang() : 'th') === 'th'
const _wnT   = (th, en) => (_wnTh() ? th : en)
const _wnEsc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const _wnOnPage = () => /\/inventory\/(wiporder|wip)(\/|$|\?)/i.test(window.location.pathname + '/')
const _wnPageHref = kind => 'Inventory/WipOrder' + (kind ? `?tab=${kind}` : '')

function _wnUser() { try { return JSON.parse(localStorage.getItem('user') || '{}') } catch (_) { return {} } }
// ตัวตนของ user (เทียบกับ requestedBy ของ Order ซึ่งเป็น userName หรือ employeeId)
function _wnMe(user = _wnUser()) {
    return new Set([user?.username, user?.userName, user?.employeeId, user?.empId, user?.id]
        .filter(v => v != null && v !== '').map(String))
}
function wipNoticeIsAdmin(user = _wnUser()) { return (Array.isArray(user?.roles) ? user.roles : []).includes('Admin') }
// กติกาที่ user คนนี้ต้องได้แจ้งเตือน ([] = ไม่ต้องเตือน)
function wipNoticeRules(user = _wnUser()) {
    const perms = Array.isArray(user?.permissions) ? user.permissions : []
    const admin = wipNoticeIsAdmin(user)
    if (!admin && !perms.includes(WIP_NOTICE_PAGE_PERM)) return []
    return WIP_NOTICE_RULES.filter(r => admin || perms.includes(r.perm))
}
// ปิดแจ้งเตือนตลอด — ทุกคนที่ได้แจ้งเตือน WIP ใช้ได้ (เดิม Admin เท่านั้น) · จำต่อเครื่อง · เปิดกลับได้ที่ปุ่มกระดิ่งหน้า WIP
function wipNoticeMuteAll() {
    try { return localStorage.getItem(WIP_NOTICE_MUTE_ALL_KEY) === '1' } catch (_) { return false }
}
function wipNoticeCanMuteAll() { return wipNoticeRules().length > 0 }
function wipNoticeSetMuteAll(on) {
    try { on ? localStorage.setItem(WIP_NOTICE_MUTE_ALL_KEY, '1') : localStorage.removeItem(WIP_NOTICE_MUTE_ALL_KEY) } catch (_) {}
    if (on) wipNoticeMute()
    window.dispatchEvent(new CustomEvent('wip-notice-muteall', { detail: on }))
    if (!on) wipNoticeCheck()
}
// เสียงของกติกาแบบ quiet (Customer) — ปิดเป็นค่าเริ่มต้น เปิดเองได้ ('1' = เปิด) จำต่อเครื่อง
const WIP_NOTICE_QUIET_SOUND_KEY = 'wipNotice.customerSound'
function wipNoticeQuietSoundOn() { try { return localStorage.getItem(WIP_NOTICE_QUIET_SOUND_KEY) === '1' } catch (_) { return false } }
function wipNoticeSetQuietSound(on) {
    try { on ? localStorage.setItem(WIP_NOTICE_QUIET_SOUND_KEY, '1') : localStorage.removeItem(WIP_NOTICE_QUIET_SOUND_KEY) } catch (_) {}
    if (!on && _wnTimer && !_wnDocs.some(_wnSounds)) { clearInterval(_wnTimer); _wnTimer = null }   // ที่ดังอยู่เป็นของ Customer ล้วน → หยุด
    if (on && !_wnTimer && _wnDocs.some(_wnSounds)) { wipNoticePlaySound(); _wnTimer = setInterval(wipNoticePlaySound, WIP_NOTICE_REPEAT) }
    if (_wnDocs.length) _wnRender()   // ปุ่มใน Modal: ปิดเสียง ↔ รับทราบ
    window.dispatchEvent(new CustomEvent('wip-notice-sound', { detail: on }))
}
// user มีกติกาแบบ quiet ไหม (ไว้โชว์ปุ่มลำโพงหน้า WIP)
const wipNoticeHasQuiet = () => wipNoticeRules().some(r => r.quiet)
// DOC นี้ต้องมีเสียงไหม
const _wnSounds = d => !d.rule.quiet || wipNoticeQuietSoundOn()
function _wnMuted() { try { return new Set(JSON.parse(localStorage.getItem(WIP_NOTICE_MUTED_KEY) || '[]').map(String)) } catch (_) { return new Set() } }
function _wnSaveMuted(set) { try { localStorage.setItem(WIP_NOTICE_MUTED_KEY, JSON.stringify([...set])) } catch (_) {} }

// ── เสียง: "ติ๊ง-ต่อง-ติ๊ง" (คนละโทนกับ Consume Stock จะได้แยกออก) — ใช้ AudioContext ตัวเดียวกับ consumeStock.config.js ──
function wipNoticePlaySound() {
    try {
        const ctx = typeof consumeAudioCtx === 'function' ? consumeAudioCtx() : null
        if (!ctx) return
        const t0 = ctx.currentTime + 0.02
        ;[[660, 0], [990, 0.16], [1320, 0.32], [660, 0.75], [990, 0.91], [1320, 1.07]].forEach(([freq, at]) => {
            const osc = ctx.createOscillator(), gain = ctx.createGain()
            osc.type = 'triangle'
            osc.frequency.value = freq
            gain.gain.setValueAtTime(0.0001, t0 + at)
            gain.gain.exponentialRampToValueAtTime(0.35, t0 + at + 0.02)
            gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.28)
            osc.connect(gain).connect(ctx.destination)
            osc.start(t0 + at)
            osc.stop(t0 + at + 0.3)
        })
    } catch (err) { console.warn('[WipNotice] sound', err?.message) }
}

// ── แจ้งเตือนมุมจอ (OS) — HTTPS / localhost เท่านั้น + user ต้องกดอนุญาต (ขอตอนแตะหน้าเว็บครั้งแรก) ──
const _wnNotified = new Set()
const _wnNotifySupported = () => 'Notification' in window && window.isSecureContext
;['click', 'keydown', 'touchstart'].forEach(ev => document.addEventListener(ev, () => {
    try {
        if (_wnNotifySupported() && Notification.permission === 'default' && wipNoticeRules().length) Notification.requestPermission().catch(() => {})
    } catch (_) {}
}, { once: true, capture: true }))
function _wnDesktopNotify(docs) {
    if (!_wnNotifySupported() || Notification.permission !== 'granted') return
    const fresh = docs.filter(d => !_wnNotified.has(d.key))
    if (!fresh.length) return
    fresh.forEach(d => _wnNotified.add(d.key))
    const body = fresh.slice(0, 4).map(d => `${d.docId} · ${d.kind === 'out' ? 'WIP OUT' : 'WIP IN'} · ${_wnT(d.rule.th, d.rule.en)}`).join('\n')
        + (fresh.length > 4 ? '\n' + _wnT(`และอีก ${fresh.length - 4} DOC`, `and ${fresh.length - 4} more`) : '')
    try {
        const n = new Notification(_wnT(`WMS WIP — มีงาน ${fresh.length} DOC`, `WMS WIP — ${fresh.length} DOC(s) need action`), {
            body, tag: 'wms-wip-notice', renotify: true, requireInteraction: true,
            icon: document.querySelector('link[rel~="icon"]')?.href,
        })
        n.onclick = () => {
            window.focus()
            n.close()
            if (!_wnOnPage()) window.location.href = _wnPageHref(fresh[0].kind)
            else if (typeof switchWipTab === 'function') switchWipTab(fresh[0].kind)
        }
    } catch (err) { console.warn('[WipNotice] desktop notify', err?.message) }
}

// ── จุดแดงที่เมนู: ปุ่มกลุ่ม WIP (wipBtn — เห็นตอนแผงย่อยปิดอยู่) + WIP → Order ──
function _wnSetNavDot(n) {
    ;['wipBtn', 'wipNav', 'wipNavMobile'].forEach(id => {
        const icon = document.querySelector(`#${id} > i`)
        if (!icon) return
        let dot = icon.querySelector('.sf-nav-dot')
        if (n > 0 && !dot) { dot = document.createElement('span'); dot.className = 'sf-nav-dot'; icon.appendChild(dot) }
        if (!(n > 0)) dot?.remove()
        if (dot && n > 0) dot.title = _wnT(`มีงาน WIP รอดำเนินการ ${n} DOC`, `${n} WIP DOC(s) need action`)
    })
}

// ── Modal ──
let _wnTimer = null
let _wnDocs  = []   // DOC ที่ยังไม่ได้ปิดเสียง (แสดงใน Modal)
function _wnEl() {
    let el = document.getElementById('wipNoticeAlert')
    if (el) return el
    const css = document.createElement('style')
    css.textContent = `
#wipNoticeAlert { position:fixed; inset:0; z-index:2001; display:none; align-items:center; justify-content:center; padding:16px; background:rgba(15,23,42,.45); }
#wipNoticeAlert.open { display:flex; }
#wipNoticeAlert .wn-box { width:100%; max-width:540px; max-height:calc(100vh - 32px); display:flex; flex-direction:column; background:var(--card, #fff); color:var(--navy, #0f172a); border-radius:16px; box-shadow:0 20px 50px rgba(0,0,0,.3); overflow:hidden; font-family:inherit; }
#wipNoticeAlert .wn-head { display:flex; align-items:center; gap:12px; padding:16px 18px; background:#ecfeff; border-bottom:1px solid #a5f3fc; }
#wipNoticeAlert .wn-ico { width:42px; height:42px; border-radius:12px; display:flex; align-items:center; justify-content:center; background:#0891b2; color:#fff; font-size:20px; animation:wnRing 1s ease-in-out infinite; flex-shrink:0; }
@keyframes wnRing { 0%,100% { transform:rotate(0) } 20% { transform:rotate(-14deg) } 40% { transform:rotate(12deg) } 60% { transform:rotate(-8deg) } 80% { transform:rotate(5deg) } }
#wipNoticeAlert .wn-title { font-size:16px; font-weight:800; color:#155e75; margin:0; }
#wipNoticeAlert .wn-sub { font-size:12.5px; color:#0e7490; }
#wipNoticeAlert .wn-list { overflow-y:auto; padding:10px 14px; display:flex; flex-direction:column; gap:8px; }
#wipNoticeAlert .wn-item { border:1px solid var(--border, #e5e7eb); border-radius:12px; padding:10px 12px; font-size:13px; cursor:pointer; }
#wipNoticeAlert .wn-item:hover { border-color:#0891b2; }
#wipNoticeAlert .wn-item .r1 { display:flex; align-items:center; gap:8px; font-weight:700; }
#wipNoticeAlert .wn-item .r2 { display:flex; flex-wrap:wrap; gap:4px 14px; margin-top:4px; color:var(--t2, #475569); font-size:12.5px; }
#wipNoticeAlert .wn-item .act { margin-top:6px; font-size:12px; font-weight:700; color:#0e7490; }
#wipNoticeAlert .wn-kind { font-size:10.5px; font-weight:700; padding:2px 8px; border-radius:20px; white-space:nowrap; }
#wipNoticeAlert .wn-kind.in  { background:#dcfce7; color:#15803d; }
#wipNoticeAlert .wn-kind.out { background:#dbeafe; color:#1d4ed8; }
#wipNoticeAlert .wn-item .loc { color:#7c3aed; font-weight:700; }
#wipNoticeAlert .wn-foot { display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap; padding:12px 16px; border-top:1px solid var(--border, #e5e7eb); }
#wipNoticeAlert .wn-btn { border:1.5px solid var(--border, #e5e7eb); background:var(--card, #fff); color:var(--navy, #0f172a); border-radius:10px; padding:9px 16px; font:inherit; font-size:13px; font-weight:700; cursor:pointer; display:inline-flex; align-items:center; gap:6px; text-decoration:none; }
#wipNoticeAlert .wn-btn.primary { background:#0891b2; border-color:#0891b2; color:#fff; }`
    document.head.appendChild(css)
    el = document.createElement('div')
    el.id = 'wipNoticeAlert'
    el.setAttribute('role', 'alertdialog')
    el.setAttribute('aria-modal', 'true')
    document.body.appendChild(el)
    return el
}
function _wnRender() {
    const el = _wnEl()
    const onPage = _wnOnPage()
    const locName = c => (typeof _locNameMap !== 'undefined' && _locNameMap.get?.(c)?.displayName) || c
    el.innerHTML = `<div class="wn-box">
        <div class="wn-head">
            <span class="wn-ico"><i class="bi bi-bell-fill"></i></span>
            <div style="min-width:0">
                <h4 class="wn-title">${_wnT(`มีงาน WIP รอดำเนินการ ${_wnDocs.length} DOC`, `${_wnDocs.length} WIP DOC(s) need your action`)}</h4>
                <div class="wn-sub">${_wnT('กดที่รายการเพื่อเปิดดู', 'Click an item to open it')}</div>
            </div>
        </div>
        <div class="wn-list">${_wnDocs.map((d, i) => `
            <div class="wn-item" onclick="wipNoticeOpen(${i})">
                <div class="r1">
                    <span style="font-family:ui-monospace,monospace">${_wnEsc(d.docId)}</span>
                    <span class="wn-kind ${d.kind}">${d.kind === 'out' ? 'WIP OUT' : 'WIP IN'}</span>
                    <span style="margin-left:auto;color:var(--t2,#475569);font-weight:600;font-size:12px">${d.items.length} ${_wnT('รายการ', 'item(s)')}</span>
                </div>
                <div class="r2">
                    ${d.locs.length ? `<span><i class="bi bi-geo-alt-fill"></i> <span class="loc">${d.locs.map(c => _wnEsc(locName(c))).join(', ')}</span></span>` : ''}
                    ${d.wos.length ? `<span>W/O <b>${d.wos.map(_wnEsc).join(', ')}</b></span>` : ''}
                    ${d.by ? `<span><i class="bi bi-person"></i> ${_wnEsc(d.by)}</span>` : ''}
                    <span>${d.createdAt ? _wnEsc(new Date(d.createdAt).toLocaleString('th-TH-u-ca-gregory')) : ''}</span>
                </div>
                <div class="act"><i class="bi bi-arrow-right-circle"></i> ${_wnEsc(_wnT(d.rule.th, d.rule.en))}</div>
            </div>`).join('')}</div>
        <div class="wn-foot">
            ${onPage ? '' : `<a class="wn-btn" href="${_wnEsc(_wnPageHref(_wnDocs[0]?.kind))}"><i class="bi bi-box-arrow-up-right"></i>${_wnT('ไปหน้า WIP', 'Open WIP')}</a>`}
            ${wipNoticeCanMuteAll() ? `<button type="button" class="wn-btn" onclick="wipNoticeSetMuteAll(true)" title="${_wnT('ไม่แจ้งเตือน WIP อีก (เปิดกลับได้ที่ปุ่มกระดิ่งหน้า WIP)', 'Stop WIP alerts (turn back on with the bell button on the WIP page)')}"><i class="bi bi-bell-slash-fill"></i>${_wnT('ปิดแจ้งเตือนตลอด', 'Always mute')}</button>` : ''}
            ${_wnDocs.some(_wnSounds)
                ? `<button type="button" class="wn-btn primary" onclick="wipNoticeMute()"><i class="bi bi-volume-mute-fill"></i>${_wnT('ปิดเสียง', 'Mute')}</button>`
                : `<button type="button" class="wn-btn primary" onclick="wipNoticeMute()"><i class="bi bi-check-lg"></i>${_wnT('รับทราบ', 'OK')}</button>`}
        </div>
    </div>`
}

// กดรายการ: อยู่หน้า WIP → ปิดเสียง + สลับไปแท็บนั้น + เปิด DOC (ถ้าอยู่ในตาราง) / หน้าอื่น → ไปหน้า WIP แท็บนั้น
function wipNoticeOpen(i) {
    const d = _wnDocs[i]
    if (!d) return
    wipNoticeMute()
    if (!_wnOnPage()) { window.location.href = _wnPageHref(d.kind); return }
    if (typeof switchWipTab === 'function') switchWipTab(d.kind)
    // เปิดตามบทบาทของกติกา (Provider / Customer) — user ที่มีทั้ง 2 สิทธิ์จะสลับโหมดให้ตรงกับงานนั้น
    const mode = /provider/i.test(d.rule.perm) ? 'provider' : 'customer'
    if (typeof wipSetMode === 'function' && typeof _wipMode !== 'undefined' && _wipMode !== mode && WIP_IS_CUSTOMER && WIP_IS_PROVIDER) wipSetMode(mode)
    if (typeof wipOpenByMode === 'function' && typeof wipGroupByDoc === 'function') wipOpenByMode(wipGroupByDoc(d.items, d.kind)[0], mode)
}

// ปุ่มปิดเสียง — รับทราบ DOC ที่แสดงอยู่ทั้งหมด
function wipNoticeMute() {
    const muted = _wnMuted()
    _wnDocs.forEach(d => muted.add(d.key))
    _wnSaveMuted(muted)
    _wnDocs = []
    clearInterval(_wnTimer); _wnTimer = null
    document.getElementById('wipNoticeAlert')?.classList.remove('open')
}

// ── ดึง DOC ที่ต้องเตือนตามกติกา → [{ key, docId, kind, rule, items, locs, wos, by, createdAt }] (null = โหลดไม่ครบ) ──
async function wipNoticeLoad(rules = wipNoticeRules()) {
    let complete = true
    const lists = await Promise.all(rules.map(async rule => {
        try {
            const q = new URLSearchParams({ type: rule.type, status: rule.status, page: 1, pageSize: 200, sortBy: 'createdAt', sortOrder: 'desc' })
            const res  = await api(`/material-requests?${q}`, 'GET')
            const rows = (Array.isArray(res) ? res : (res?.data ?? [])).filter(x => String(x.status || '').toLowerCase() === rule.status.toLowerCase()
                && _wnKindOf(x) === rule.kind)
            // Customer: DOC ของฉัน = ฉันเป็นคนสั่ง (requestedBy) หรือ Line ปลายทางอยู่ใน My Location ของฉัน
            //   โหลด My Location ไม่ได้ → ใช้แค่ "ฉันเป็นคนสั่ง" (ไม่ทิ้งทั้งกติกา)
            let keep = rows
            if (rule.byLocation) {
                const me   = _wnMe()
                const locs = typeof consumeMyLocationCodes === 'function' ? await consumeMyLocationCodes().catch(() => null) : null
                keep = rows.filter(x => me.has(String(x.requestedBy ?? '')) || (locs && locs.has(x.reserveLocation?.locationCode)))
            }
            console.debug(`[WipNotice] ${rule.kind.toUpperCase()} ${rule.status}: ${rows.length} request → ${keep.length} ของฉัน`)
            // Group ตาม sessionNo (1 DOC) — ไม่มี sessionNo = ตาม createdAt (เหมือน wipDocKey ใน WIP.cshtml)
            const groups = new Map()
            keep.forEach(x => {
                const k = x.sessionNo ? 'S:' + x.sessionNo : 'T:' + (x.createdAt ?? '')
                if (!groups.has(k)) groups.set(k, [])
                groups.get(k).push(x)
            })
            const uniq = a => [...new Set(a.filter(Boolean))]
            return [...groups].map(([k, items]) => ({
                key: `${rule.kind}:${rule.status}:${k}`, docId: items[0].sessionNo || '-', kind: rule.kind, rule, items,
                locs: uniq(items.map(x => x.reserveLocation?.locationCode)),
                wos:  uniq(items.map(x => x.workOrder?.moNumber)),
                by:   uniq(items.map(x => x.requestedBy)).join(', '),
                createdAt: items.map(x => x.createdAt).filter(Boolean).sort()[0],
            }))
        } catch (err) { complete = false; console.warn('[WipNotice]', rule.kind, rule.status, err?.message); return [] }
    }))
    return { docs: lists.flat(), complete }
}

let _wnBusy = false
let _wnAll  = []     // DOC ที่รออยู่ทั้งหมด รอบล่าสุด (หน้า WIP อ่านผ่าน wipNoticeDocs ตอน init)
const wipNoticeDocs = () => _wnAll
let _wnSeen = null   // key ของ DOC ที่เห็นรอบก่อน (หน้า WIP ใช้ตัดสินว่าต้องรีเฟรชตารางไหม)
async function wipNoticeCheck() {
    const rules = wipNoticeRules()
    if (!rules.length || _wnBusy) return
    _wnBusy = true
    try {
        const { docs, complete } = await wipNoticeLoad(rules)
        _wnSetNavDot(docs.length)
        // DOC ที่รออยู่ทั้งหมด (รวมที่ปิดเสียงแล้ว) → หน้า WIP ใช้ทำแท็บกระพริบ
        _wnAll = docs
        window.dispatchEvent(new CustomEvent('wip-notice-docs', { detail: docs }))
        // แจ้งหน้า WIP (ถ้าเปิดอยู่) ว่ามี DOC ใหม่ → รีเฟรชตาราง
        const keys = new Set(docs.map(d => d.key))
        if (_wnSeen && docs.some(d => !_wnSeen.has(d.key))) window.dispatchEvent(new CustomEvent('wip-notice-new', { detail: docs }))
        _wnSeen = keys
        if (wipNoticeMuteAll()) { wipNoticeMute(); return }
        // ล้าง DOC ที่ไม่ต้องเตือนแล้วออกจากรายการปิดเสียง (กัน localStorage โตไม่หยุด) — ทำเฉพาะตอนโหลดครบ
        const muted = _wnMuted()
        const keep  = complete ? new Set([...muted].filter(k => keys.has(k))) : muted
        if (keep.size !== muted.size) _wnSaveMuted(keep)
        _wnDocs = docs.filter(d => !keep.has(d.key)).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
        const el = _wnEl()
        if (!_wnDocs.length) {
            el.classList.remove('open')
            clearInterval(_wnTimer); _wnTimer = null
            return
        }
        _wnRender()
        el.classList.add('open')
        _wnDesktopNotify(_wnDocs)
        // เสียงดังวนเฉพาะเมื่อมี DOC ที่ต้องมีเสียง (Customer ปิดเสียงเป็นค่าเริ่มต้น — ได้แค่ Modal / มุมจอ)
        const loud = _wnDocs.some(_wnSounds)
        if (loud && !_wnTimer) {
            wipNoticePlaySound()
            _wnTimer = setInterval(wipNoticePlaySound, WIP_NOTICE_REPEAT)
        } else if (!loud && _wnTimer) { clearInterval(_wnTimer); _wnTimer = null }
    } finally { _wnBusy = false }
}

// เรียกจาก _Layout.cshtml หลังโหลด user — ไม่มีสิทธิ์ = ไม่ทำอะไร
let _wnStarted = false
function wipNoticeInit(user) {
    if (_wnStarted || !wipNoticeRules(user).length) return
    if (typeof getToken === 'function' && !getToken()) return
    _wnStarted = true
    wipNoticeCheck()
    setInterval(wipNoticeCheck, WIP_NOTICE_INTERVAL)
}
// เปลี่ยนภาษา → render Modal ใหม่ (ถ้าเปิดอยู่) — _Layout.cshtml applyLang เรียกให้
function wipNoticeRerender() { if (_wnDocs.length) _wnRender() }
