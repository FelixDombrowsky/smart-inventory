// ── Location picker (.locpick) — ส่วนที่ใช้ร่วมกันระหว่างหน้า Lots และ Dashboard ─────────────────────────────────────
//   1) รายการ location แบบ tree (จัดกลุ่มตาม parentLocationId) กดลูกศรกาง/หุบลูกได้
//   2) Location Type แบบ drop-down ในแผง (แทน chip)
//   3) นับ location ลูกทุกชั้น — ไว้บอกบนปุ่มว่าผลรวมลูกด้วย (API ส่ง includeChildLocations)
// ต้องโหลดหลัง locationTypeMeta.js (locHierTypeIcon / locTypeMeta / locTypeBadgeStyle) — CSS อยู่ใน site.css (.locpick-*)

const _lptEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const locTypeOfLoc = l => l?.typeName ?? l?.locationTypeName ?? l?.type ?? ''

// tree ของ location ที่ active + มี code + ผ่าน match (เช่น filter ประเภท)
// parent ของแถว = บรรพบุรุษตัวที่ใกล้ที่สุดที่ "อยู่ในรายการ" — ข้าม parent ต่างประเภทได้ ไม่งั้นลูกหลุดไปเป็น root หมด
// คืน { pool, parent: Map(id → parentId|null), kids: Map(parentId|null → [location]) } — id เป็น string เสมอ
function locTreeBuild(src, match) {
    src = src || []
    const pool = src.filter(l => l.isActive !== false && l.locationCode && (!match || match(l)))
    const allById = new Map(src.filter(l => l.id != null).map(l => [String(l.id), l]))
    const inPool = new Set(pool.filter(l => l.id != null).map(l => String(l.id)))
    const parentOf = l => {
        let p = l.parentLocationId
        const seen = new Set()
        while (p != null && !seen.has(String(p))) {
            const k = String(p)
            seen.add(k)
            if (inPool.has(k)) return k
            p = allById.get(k)?.parentLocationId
        }
        return null
    }
    const parent = new Map(), kids = new Map()
    pool.forEach(l => {
        const p = l.id != null ? parentOf(l) : null
        if (l.id != null) parent.set(String(l.id), p)
        if (!kids.has(p)) kids.set(p, [])
        kids.get(p).push(l)
    })
    const name = l => l.displayName || l.locationCode
    kids.forEach(arr => arr.sort((a, b) => name(a).localeCompare(name(b), undefined, { numeric: true })))
    return { pool, parent, kids }
}

// แถวที่มองเห็นตามลำดับ (กางเฉพาะ id ใน openSet) — q = คำค้น (ตัวเล็ก)
// ตอนค้นหา: แสดงตัวที่ตรง + บรรพบุรุษ (ในรายการ) ทุกชั้น กางให้หมด / บรรพบุรุษที่ไม่ตรงคำค้น dim = true
// แถว = { code, loc, id, depth, n (จำนวนลูกที่มองเห็น), open, dim }
function locTreeRows(tree, q, openSet) {
    const { pool, parent, kids } = tree
    const hit = l => (l.displayName || '').toLowerCase().includes(q) || l.locationCode.toLowerCase().includes(q)
    let show = null
    if (q) {
        show = new Set()
        pool.filter(hit).forEach(l => {
            let id = l.id != null ? String(l.id) : null
            while (id != null && !show.has(id)) { show.add(id); id = parent.get(id) }
        })
    }
    const visible = l => !show || (l.id != null ? show.has(String(l.id)) : hit(l))
    const rows = [], seen = new Set()
    const walk = (pid, depth) => {
        for (const l of kids.get(pid) || []) {
            if (!visible(l)) continue
            const id = l.id != null ? String(l.id) : null
            if (id != null) { if (seen.has(id)) continue; seen.add(id) }
            const ch = id != null ? (kids.get(id) || []).filter(visible) : []
            const open = ch.length > 0 && (!!show || openSet.has(id))
            rows.push({ code: l.locationCode, loc: l, id, depth, n: ch.length, open, dim: !!show && !hit(l) })
            if (open) walk(id, depth + 1)
        }
    }
    walk(null, 0)
    return rows
}

// กางบรรพบุรุษของ location ที่เลือกอยู่ (code) ลงใน openSet — เปิดแผงมาแล้วเห็นแถวที่เลือก
function locTreeReveal(tree, code, openSet) {
    if (!code) return
    const l = tree.pool.find(x => x.locationCode === code)
    let p = l?.id != null ? tree.parent.get(String(l.id)) : null
    while (p != null && !openSet.has(p)) { openSet.add(p); p = tree.parent.get(p) }
}

// จำนวน location ลูกทุกชั้น (active ทุกประเภท) ใต้ loc
function locDescCount(src, loc) {
    if (loc?.id == null) return 0
    const kids = new Map()
    ;(src || []).forEach(x => {
        if (x.parentLocationId == null || x.isActive === false) return
        const k = String(x.parentLocationId)
        if (!kids.has(k)) kids.set(k, [])
        kids.get(k).push(String(x.id))
    })
    const seen = new Set([String(loc.id)]), queue = [String(loc.id)]
    while (queue.length) (kids.get(queue.shift()) || []).forEach(id => { if (!seen.has(id)) { seen.add(id); queue.push(id) } })
    return seen.size - 1
}

// HTML แถวรายการ: แถว "All …" (r.all) หรือแถว location (ลูกศรกาง/หุบ + badge ประเภท + code + จำนวนลูก)
function locTreeRowHtml(r, i, on, act, allTxt) {
    const cls = `locpick-row${r.all ? ' locpick-all' : ''}${on ? ' on' : ''}${act ? ' act' : ''}`
    const check = on ? '<i class="bi bi-check2 locpick-check"></i>' : ''
    if (r.all) return `<div class="${cls}" role="option" aria-selected="${on}" data-i="${i}">
        <i class="bi bi-grid-3x3-gap"></i><span>${_lptEsc(allTxt)}</span>${check}</div>`
    const lt = locTypeOfLoc(r.loc)
    const tw = r.n
        ? `<span class="locpick-tw${r.open ? ' open' : ''}" data-tw="${_lptEsc(r.id)}" role="button" aria-label="${r.open ? 'Collapse' : 'Expand'}"><i class="bi bi-chevron-right"></i></span>`
        : '<span class="locpick-tw none"></span>'
    return `<div class="${cls}" role="option" aria-selected="${on}"${r.n ? ` aria-expanded="${r.open}"` : ''} data-i="${i}"
             style="padding-left:${6 + r.depth * 18}px${r.dim ? ';opacity:.6' : ''}">
        ${tw}<span class="loc-type-badge" style="${locTypeBadgeStyle(lt)}">${locHierTypeIcon(lt)}${_lptEsc(r.loc.displayName || r.code)}</span>
        <small>${_lptEsc(r.code)}</small>${r.n ? `<span class="locpick-cnt" title="${r.n} sub-locations">${r.n}</span>` : ''}${check}</div>`
}

// ← บนแถวที่หุบอยู่ = ไปที่ parent: คืน index ของแถว parent (หรือ -1)
function locTreeParentIndex(rows, i) {
    const r = rows[i]
    if (!r || !(r.depth > 0)) return -1
    for (let j = i - 1; j >= 0; j--) if (rows[j].depth === r.depth - 1) return j
    return -1
}

// ── Location Type drop-down ──
// HTML ปุ่ม + เมนู (เมนูลอยทับรายการ location ภายในแผง) — types = [{ name, displayName }], cur = name ที่เลือก ('' = ทั้งหมด)
function locTypeDdHtml(ids, types, cur, allTxt) {
    const typeHtml = t => {
        const label = t.displayName || t.name
        return `${locHierTypeIcon(label)}<span style="color:${locTypeMeta(label).color}">${_lptEsc(label)}</span>`
    }
    const allHtml = `<i class="bi bi-grid-3x3-gap" style="color:var(--t2)"></i><span>${_lptEsc(allTxt)}</span>`
    const curT = types.find(t => t.name === cur)
    const item = (val, inner) => `<div class="locpick-tdd-item${cur === val ? ' on' : ''}" role="option" aria-selected="${cur === val}"
        data-val="${_lptEsc(val)}">${inner}${cur === val ? '<i class="bi bi-check2 locpick-check"></i>' : ''}</div>`
    return `<button type="button" class="locpick-tdd-btn" id="${ids.btn}" aria-haspopup="listbox" aria-expanded="false">
            <span class="t-cap">Type</span>
            <span class="t-lbl">${!cur ? allHtml : curT ? typeHtml(curT) : _lptEsc(cur)}</span>
            <i class="bi bi-chevron-down"></i>
        </button>
        <div class="locpick-tdd-menu" id="${ids.menu}" role="listbox" hidden>
            ${item('', allHtml)}${types.map(t => item(t.name, typeHtml(t))).join('')}
        </div>`
}
function locTypeDdToggle(ids, force) {
    const menu = document.getElementById(ids.menu), btn = document.getElementById(ids.btn)
    if (!menu || !btn) return
    const open = force ?? menu.hidden
    menu.hidden = !open
    btn.setAttribute('aria-expanded', String(open))
    if (open) menu.querySelector('.locpick-tdd-item.on')?.scrollIntoView({ block: 'nearest' })
}
function locTypeDdIsOpen(ids) { const m = document.getElementById(ids.menu); return !!m && !m.hidden }
// ผูก event ครั้งเดียวต่อแผง: กดปุ่ม = เปิด/ปิด / เลือกรายการ → onPick(name) / คลิกที่อื่นในแผง หรือ Esc = ปิดเมนู
// box = element ที่ใส่ locTypeDdHtml (วาดใหม่ได้เรื่อยๆ ไม่ต้องผูกใหม่), panel = แผงทั้งอัน
function locTypeDdBind(box, panel, ids, onPick) {
    box.addEventListener('click', e => { if (e.target.closest('.locpick-tdd-btn')) locTypeDdToggle(ids) })
    box.addEventListener('mousedown', e => {
        const it = e.target.closest('.locpick-tdd-item')
        if (!it) return
        e.preventDefault()
        locTypeDdToggle(ids, false)
        onPick(it.dataset.val)
    })
    box.addEventListener('keydown', e => {
        if (e.key === 'Escape' && locTypeDdIsOpen(ids)) { e.stopPropagation(); locTypeDdToggle(ids, false) }
    })
    panel.addEventListener('mousedown', e => { if (!box.contains(e.target)) locTypeDdToggle(ids, false) })
}
