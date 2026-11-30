// layout3d-smt.js — ผัง "SMT E-WIP Stock" ใน 3D Layout ของ Dashboard (ES module) ตามสเปก smt-ewip-stock-3d-spec.md
// layout3d.js import ไฟล์นี้แบบ lazy ตอนเลือก "SMT E-WIP" ใน dropdown ผังครั้งแรก — มี renderer / กล้อง / controls ของตัวเอง
// วาดลง #l3dViewport ร่วมกับผัง Busrun (สลับกันโชว์) และใช้ #l3dPanel / #l3dLegend / #l3dTooltip / #l3dHint ร่วมกัน
// พิกัด: ใช้ pixel ของผัง 2D (≈1170×660) เป็น source of truth แล้วแปลงเป็น world ด้วย wx()/wz() — 1 unit ≈ 10 px, แกน y = ความสูง
// ต่างจากสเปก (ที่เป็นหน้าเดี่ยว three r128): ใช้ three ที่ vendor ไว้ใน lib/three + ป้ายเป็น CSS2DRenderer เหมือนผัง Busrun
// (ไม่ต้องรอฟอนต์ / ไม่ต้องทำ CanvasTexture) / แสงคูณ π เพราะ three รุ่นใหม่เลิก legacy lighting แล้ว
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js'

const L = {
    en: {
        hint: 'Drag: rotate · Right-drag: pan · Wheel: zoom · Click a cell to see its position',
        search: 'Find position e.g. B0123, FG020', labels: 'Labels', level: 'Level', slot: 'Slot', row: 'Row', col: 'Col',
        singleLevel: 'Single level', notFound: 'Position not found', clickHint: 'Click a cell on the map, or type a position code in the search box and press Enter.',
        positions: 'Positions', racks: 'Racks × levels', rackGroup: 'Racks R1–R8 (levels A–D)', zoneGroup: 'Single-level zones',
        flyTo: 'Fly to', clear: 'Clear selection', showLevel: 'Show / hide level',
        found: 'Stock Summary search', positionsWith: 'positions', lots: 'lots', onHand: 'on hand', unmark: 'Clear pins',
        views: { rack: 'Racks A–D', a229: 'Zone A0229–A0254', a255: 'Zone A0255–A0278', fg1: 'Zone FG001–FG048', fg2: 'Zone FG054–FG071' },
    },
    th: {
        hint: 'ลาก: หมุน · คลิกขวาลาก: เลื่อน · ล้อเมาส์: ซูม · คลิกช่องเพื่อดูตำแหน่ง',
        search: 'ค้นหาตำแหน่ง เช่น B0123, FG020', labels: 'ป้าย', level: 'ชั้น', slot: 'ช่อง', row: 'แถว', col: 'คอลัมน์',
        singleLevel: 'ชั้นเดียว', notFound: 'ไม่พบตำแหน่ง', clickHint: 'คลิกช่องบนผัง หรือพิมพ์รหัสตำแหน่งในช่องค้นหาแล้วกด Enter',
        positions: 'ตำแหน่ง', racks: 'ชั้นวาง × ชั้น', rackGroup: 'ชั้นวาง R1–R8 (ชั้น A–D)', zoneGroup: 'โซนชั้นเดียว',
        flyTo: 'ไปที่ตำแหน่ง', clear: 'ยกเลิกการเลือก', showLevel: 'แสดง / ซ่อนชั้น',
        found: 'ผลค้นหาจาก Stock Summary', positionsWith: 'ตำแหน่ง', lots: 'lot', onHand: 'คงคลัง', unmark: 'ล้างหมุด',
        views: { rack: 'ชั้นวาง A–D', a229: 'โซน A0229–A0254', a255: 'โซน A0255–A0278', fg1: 'โซน FG001–FG048', fg2: 'โซน FG054–FG071' },
    },
}
const tr = () => L[(typeof getCurrentLang === 'function' && getCurrentLang()) || 'en'] || L.en

// ── ระบบพิกัด (สเปก §2) ──
const S = 0.1, CX = 591, CZ = 328
const wx = p => (p - CX) * S
const wz = p => (p - CZ) * S
const pxRect = (x1, y1, x2, y2) => ({ x0: wx(x1), z0: wz(y1), x1: wx(x2), z1: wz(y2) })

// ── โครงอาคาร (สเปก §3) ──
const R_LEFT = pxRect(12, 12, 370, 642)
const R_MAIN = pxRect(429, 12, 1170, 645)
const R_RAISED = pxRect(813, 13, 1170, 477)
const R_WH = pxRect(429, 12, 811, 99)
const R_BLOCK = pxRect(429, 100, 811, 219)
const GREY_X = [[493, 510], [533, 550], [574, 591], [614, 631], [654, 671], [694, 711]]

// ── ชั้นวางหลัก R1–R8 (สเปก §4) ──
// ⚠ R2–R7 ยังเป็นค่าเฉลี่ยให้ครบ 228 — รู้แน่แค่ R1 = 36, R8 = 30 (รอยืนยันกับหน้างาน สเปก §10)
const RACKS = [36, 27, 27, 27, 27, 27, 27, 30]
const P = 1.1, BH = 0.88, SW = 1.06, D = 0.9, AISLE = 1.0
const H = 4 * P + 0.15
const LV = ['A', 'B', 'C', 'D']
const GROUPS = [[0], [1, 2], [3, 4], [5, 6], [7]]   // R2+R3, R4+R5, R6+R7 หลังชนหลัง / R1, R8 ยืนเดี่ยว
const X0 = wx(429) + 0.4
const MAXL = Math.max(...RACKS) * SW
const RACK_START = RACKS.map((_, i) => 1 + RACKS.slice(0, i).reduce((a, b) => a + b, 0))

// ── โซนชั้นเดียว (สเปก §5) — เรียงเลขซ้าย → ขวา แล้วลงแถวถัดไป ──
const ZONES = [
    { key: 'a229', prefix: 'A', start: 229, count: 26, box: [429, 218, 679, 262], cols: 13, rows: 2 },
    { key: 'a255', prefix: 'A', start: 255, count: 24, box: [743, 261, 811, 375], cols: 4, rows: 6 },
    { key: 'fg1', prefix: 'FG', start: 1, count: 48, box: [429, 282, 519, 375], cols: 6, rows: 8 },
    { key: 'fg2', prefix: 'FG', start: 54, count: 18, box: [278, 343, 370, 437], cols: 3, rows: 6 },
]
ZONES.forEach(z => { z.rect = pxRect(...z.box); z.name = `${codeOf(z.prefix, z.start)}–${codeOf(z.prefix, z.start + z.count - 1)}` })
const TOTAL = RACKS.reduce((a, b) => a + b, 0) * 4 + ZONES.reduce((a, z) => a + z.count, 0)   // = 1028

// ── สี (สเปก §7) — สีกล่อง cell คงที่ทุกธีม / สีฉากอ่านจาก CSS var --smt-* บน #l3dCard (Dashboard.cshtml) ──
const LEVEL_COLORS = ['#8fc0ee', '#66a5e3', '#4488d0', '#2b6cb3']   // A, B, C, D (อ่อน→เข้ม)
const FG_COLOR = '#7fd08f'
const MARK_COLOR = '#e11d48'   // ตำแหน่งที่มีของของ Part ที่ค้นใน Stock Summary (กระพริบ) — แยกจากสีส้ม = ตำแหน่งที่เลือก
const POS_RE = /^\s*(FG|[A-D])\s*0*(\d{1,4})\s*$/i

function pad(n, w) { return String(n).padStart(w, '0') }
function codeOf(prefix, n) { return prefix === 'FG' ? 'FG' + pad(n, 3) : prefix + pad(n, 4) }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])) }
function num(n) { return Number(n || 0).toLocaleString() }
const $ = id => document.getElementById(id)

// ─────────────────────────────────────────────────────────────────────────────
let inited = false, active = false, fitted = false
let renderer, labelRenderer, scene, camera, controls, raycaster, viewport, labels, pins, HI, MARK
let marked = new Map(), markQuery = ''   // cell → { lots, onHand, parts } ของ Part ที่ค้นใน Stock Summary (ดู mark())
const pointer = new THREE.Vector2()
const BOX = new THREE.BoxGeometry(1, 1, 1)                                  // geometry เดียวใช้ทุกกล่อง แล้วปรับด้วย mesh.scale
const PLANE = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
const cells = [], byKey = new Map(), nearLabels = [], viewBox = {}
const levelOn = [true, true, true, true]
const T = {}   // token สี (--smt-xxx) → [material | Color] ที่ต้องเปลี่ยนสีตามธีม
let pickables = [], hov = null, sel = null, notFound = ''
let flight = null, downAt = null, hoverDirty = false, rafId = 0, onScreen = true

function tm(token, m) { (T[token] ||= []).push(m); return m }
function lam(token, opts = {}) { return tm(token, new THREE.MeshLambertMaterial(opts)) }
function cellMats(color) {
    const c = new THREE.Color(color)
    return { base: new THREE.MeshLambertMaterial({ color: c }), hov: new THREE.MeshLambertMaterial({ color: c.clone().lerp(new THREE.Color('#ffffff'), 0.4) }) }
}

function init() {
    viewport = $('l3dViewport')
    if (!viewport) return false
    try {
        renderer = new THREE.WebGLRenderer({ antialias: true })
    } catch (e) {
        return false
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.domElement.classList.add('l3d-canvas')
    viewport.prepend(renderer.domElement)
    labelRenderer = new CSS2DRenderer()
    labelRenderer.domElement.className = 'l3d-labels'
    renderer.domElement.after(labelRenderer.domElement)

    scene = new THREE.Scene()
    scene.background = tm('scene', new THREE.Color())
    camera = new THREE.PerspectiveCamera(45, 2, 0.1, 500)
    scene.add(new THREE.AmbientLight(0xffffff, 0.68 * Math.PI))
    const sun = new THREE.DirectionalLight(0xffffff, 0.55 * Math.PI)
    sun.position.set(-30, 80, 40)
    scene.add(sun)

    controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.09
    controls.screenSpacePanning = false
    controls.maxPolarAngle = Math.PI * 0.48
    controls.minDistance = 3
    controls.maxDistance = 170
    controls.addEventListener('start', () => { flight = null })   // ผู้ใช้เริ่มลาก → ยกเลิกการบินกล้อง

    raycaster = new THREE.Raycaster()
    labels = new THREE.Group()
    scene.add(labels)
    pins = new THREE.Group()
    scene.add(pins)
    HI = lam('hi')
    MARK = new THREE.MeshLambertMaterial({ color: MARK_COLOR, emissive: MARK_COLOR, emissiveIntensity: 0.4 })
    build()
    if (cells.length !== TOTAL) console.warn('[Layout3D SMT] cell count', cells.length, '!=', TOTAL)
    updatePickables()

    const el = renderer.domElement
    el.addEventListener('pointerdown', e => { downAt = { x: e.clientX, y: e.clientY } })
    el.addEventListener('pointerup', e => {
        if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) >= 6) return   // ขยับเกิน 6 px = ลาก ไม่ใช่คลิก
        downAt = null
        setPointer(e)
        const c = pick()
        if (c) select(c)
    })
    el.addEventListener('pointermove', e => {
        if (e.pointerType !== 'mouse' || e.buttons !== 0) return
        setPointer(e)
        hoverDirty = true
    })
    el.addEventListener('pointerleave', () => { setHover(null); hideTip() })

    new ResizeObserver(() => { if (active) resize() }).observe(viewport)
    new IntersectionObserver(es => { onScreen = es[0].isIntersecting; onScreen ? start() : stop() }).observe(viewport)
    document.addEventListener('visibilitychange', () => { document.hidden ? stop() : start() })
    new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    window.matchMedia?.('(prefers-color-scheme: dark)')?.addEventListener?.('change', applyTheme)
    wireUi()
    return true
}

// ── Scene ──
function boxAt(material, w, h, d, x, y, z) {
    const m = new THREE.Mesh(BOX, material)
    m.scale.set(w, h, d)
    m.position.set(x, y, z)
    scene.add(m)
    return m
}
// พื้นแบน — ไล่ระดับ y กัน z-fighting: พื้นห้อง 0 / footprint โซน 0.05 / ทางเดิน 0.07 / เส้นขอบ 0.12
function plane(material, r, y) {
    const m = new THREE.Mesh(PLANE, material)
    m.scale.set(r.x1 - r.x0, 1, r.z1 - r.z0)
    m.position.set((r.x0 + r.x1) / 2, y, (r.z0 + r.z1) / 2)
    scene.add(m)
    return m
}
function outline(r, material, y = 0.12) {
    const pts = [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]].map(([x, z]) => new THREE.Vector3(x, y, z))
    scene.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), material))
}
function wall(material, x0, z0, x1, z1) {
    const t = 0.3
    boxAt(material, Math.max(Math.abs(x1 - x0), t), 1.4, Math.max(Math.abs(z1 - z0), t), (x0 + x1) / 2, 0.7, (z0 + z1) / 2)
}
function walls(material, r) {
    wall(material, r.x0, r.z0, r.x1, r.z0); wall(material, r.x0, r.z1, r.x1, r.z1)
    wall(material, r.x0, r.z0, r.x0, r.z1); wall(material, r.x1, r.z0, r.x1, r.z1)
}
function label(title, sub, x, y, z, { mini = false } = {}) {
    const div = document.createElement('div')
    div.className = 'smt-lbl' + (mini ? ' mini' : '')
    div.innerHTML = `<b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}`
    const o = new CSS2DObject(div)
    o.position.set(x, y, z)
    labels.add(o)
    if (mini) nearLabels.push(o)
    return o
}
function addCell(c) {
    const m = new THREE.Mesh(BOX, c.mats.base)
    m.scale.set(c.w, c.h, c.d)
    m.position.set(c.x, c.y, c.z)
    m.userData.cell = c
    scene.add(m)
    c.code = codeOf(c.prefix, c.n)
    c.mesh = m
    cells.push(c)
    byKey.set(c.prefix + c.n, c)   // key ไม่ pad (B123, FG20) — ค้นหา b123 / B0123 เจอทั้งคู่
}

function build() {
    const floor = lam('floor'), floor2 = lam('floor2'), zblue = lam('zblue'), zgreen = lam('zgreen'), aisle = lam('aisle')
    const wallMat = lam('wall', { transparent: true, opacity: 0.5, depthWrite: false })
    const line = tm('wall', new THREE.LineBasicMaterial())
    const post = lam('post'), board = lam('board'), obj = lam('obj')

    // พื้น + ผนังเตี้ยโปร่ง (ห้องซ้าย / ห้องขวา / พื้นยกระดับ — พื้นยกระดับลากเฉพาะขอบที่ไม่ซ้อนกับห้องขวา)
    plane(floor, R_LEFT, 0)
    plane(floor, R_MAIN, 0)
    plane(floor2, R_RAISED, 0.05)
    plane(floor2, R_WH, 0.05)
    outline(R_WH, line)
    walls(wallMat, R_LEFT)
    walls(wallMat, R_MAIN)
    wall(wallMat, R_RAISED.x0, R_RAISED.z0, R_RAISED.x0, R_RAISED.z1)
    wall(wallMat, R_RAISED.x0, R_RAISED.z1, R_RAISED.x1, R_RAISED.z1)
    label('WH Stock', '', (R_WH.x0 + R_WH.x1) / 2, 0.6, (R_WH.z0 + R_WH.z1) / 2)

    // แท่งสีเทา 6 แท่ง (เครื่องจักร / ไลน์ — ไม่มีรหัสตำแหน่ง)
    GREY_X.forEach(([a, b]) => boxAt(obj, (b - a) * S, 1.2, 150 * S, wx((a + b) / 2), 0.6, wz(501)))

    // ชั้นวางหลัก — วางไล่ z จากขอบบนของ main block: กลุ่มละ 1–2 ชุด (หลังชนหลัง) คั่นด้วยทางเดิน
    plane(zblue, R_BLOCK, 0.05)
    outline(R_BLOCK, line)
    const rackZ = [], aisles = []
    let cur = wz(100) + 0.35
    GROUPS.forEach((g, gi) => {
        g.forEach(ri => { rackZ[ri] = cur + D / 2; cur += D })
        if (gi < GROUPS.length - 1) {
            aisles.push({ n: gi + 1, z0: cur, z1: cur + AISLE, cz: cur + AISLE / 2 })
            cur += AISLE
        }
    })
    aisles.forEach(a => {
        plane(aisle, { x0: X0 - 0.5, z0: a.z0, x1: X0 + MAXL + 0.5, z1: a.z1 }, 0.07)
        label(`AISLE ${a.n}`, '', X0 + 1.4, 0.2, a.cz, { mini: true })
    })
    const levelMats = LEVEL_COLORS.map(cellMats)
    RACKS.forEach((cnt, ri) => {
        const z = rackZ[ri], len = cnt * SW, n0 = RACK_START[ri]
        for (let lv = 0; lv <= 4; lv++) boxAt(board, len, 0.07, D, X0 + len / 2, lv * P + 0.035, z)   // แผ่นชั้น A–D + หลังคา
        const xs = []
        for (let s = 0; s <= cnt; s += 3) xs.push(s)
        if (cnt % 3) xs.push(cnt)
        xs.forEach(s => [-1, 1].forEach(side => boxAt(post, 0.1, H, 0.1, X0 + s * SW, H / 2, z + side * (D / 2 - 0.05))))
        for (let s = 0; s < cnt; s++) {
            for (let lv = 0; lv < 4; lv++) {
                addCell({ prefix: LV[lv], n: n0 + s, lv, rack: ri + 1, slot: s + 1, mats: levelMats[lv],
                    x: X0 + (s + 0.5) * SW, y: lv * P + 0.07 + BH / 2, z, w: SW - 0.12, h: BH, d: D - 0.14 })
            }
        }
        label(`R${ri + 1}`, `${pad(n0, 4)}–${pad(n0 + cnt - 1, 4)}`, X0 - 1.3, 1.6, z)
        viewBox[`r${ri + 1}`] = { x0: X0 - 1, z0: z - D / 2 - 2.5, x1: X0 + len + 1, z1: z + D / 2 + 2.5 }
    })
    label('MAIN RACK', 'A0001–A0228 · A–D', X0 + MAXL / 2, H + 1.2, wz(100) + 0.35)
    viewBox.rack = R_BLOCK

    // โซนชั้นเดียว — กล่องเดียวสูง 0.9 วางบนพื้น ไม่มีโครงเสา
    const fgMats = cellMats(FG_COLOR)
    ZONES.forEach(zn => {
        const r = zn.rect, fg = zn.prefix === 'FG'
        plane(fg ? zgreen : zblue, r, 0.05)
        outline(r, line)
        const cw = (r.x1 - r.x0) / zn.cols, cd = (r.z1 - r.z0) / zn.rows
        for (let k = 0; k < zn.count; k++) {
            const row = Math.floor(k / zn.cols), col = k % zn.cols
            addCell({ prefix: zn.prefix, n: zn.start + k, lv: null, zone: zn, row: row + 1, col: col + 1, mats: fg ? fgMats : levelMats[0],
                x: r.x0 + (col + 0.5) * cw, y: 0.05 + 0.45, z: r.z0 + (row + 0.5) * cd, w: cw - 0.12, h: 0.9, d: cd - 0.12 })
        }
        label(zn.name, '', (r.x0 + r.x1) / 2, 1.6, (r.z0 + r.z1) / 2)
        viewBox[zn.key] = r
    })
}

function applyTheme() {
    const card = $('l3dCard')
    if (!card) return
    const cs = getComputedStyle(card)
    for (const k in T) {
        const v = cs.getPropertyValue('--smt-' + k).trim()
        if (v) T[k].forEach(m => (m.isColor ? m : m.color).set(v))
    }
}

// ── Picking / hover / selection ──
function updatePickables() { pickables = cells.filter(c => c.lv == null || levelOn[c.lv]).map(c => c.mesh) }
function setPointer(e) {
    const r = renderer.domElement.getBoundingClientRect()
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    pointer.clientX = e.clientX - r.left
    pointer.clientY = e.clientY - r.top
}
function pick() {
    raycaster.setFromCamera(pointer, camera)
    return raycaster.intersectObjects(pickables, false)[0]?.object.userData.cell || null
}
// สลับ mesh.material ทีละกล่อง (base / hov / HI) — ห้ามเปลี่ยนสีของ material ที่ใช้ร่วมกัน ไม่งั้นเปลี่ยนทั้งชั้น
function paint(c) { c.mesh.material = c === sel ? HI : c === hov ? c.mats.hov : marked.has(c) ? MARK : c.mats.base }
function cellOf(q) {
    const m = POS_RE.exec(String(q || ''))
    return m ? byKey.get(m[1].toUpperCase() + Number(m[2])) || null : null
}
function setHover(c) {
    if (c === hov) return
    const prev = hov
    hov = c
    if (prev) paint(prev)
    if (c) paint(c)
    if (renderer) renderer.domElement.style.cursor = c ? 'pointer' : ''
}
function doHover() {
    hoverDirty = false
    const c = pick()
    setHover(c)
    c ? showTip(`<b>${esc(c.code)}</b><div class="l3d-tip-sub">${esc(where(c))}</div>${markTipHtml(c)}`) : hideTip()
}
function markTipHtml(c) {
    const m = marked.get(c), d = tr()
    return m ? `<div class="l3d-tip-row"><b>${num(m.lots)}</b> ${esc(d.lots)} · ${esc(d.onHand)} <b>${num(m.onHand)}</b></div><div class="l3d-tip-sub">${esc(m.parts.join(', '))}</div>` : ''
}
function where(c, d = tr()) {
    return c.lv != null
        ? `R${c.rack} · ${d.level} ${LV[c.lv]} · ${d.slot} ${c.slot}/${RACKS[c.rack - 1]}`
        : `${c.zone.name} · ${d.row} ${c.row} · ${d.col} ${c.col} · ${d.singleLevel}`
}
function select(c, { fly = false } = {}) {
    const prev = sel
    sel = c
    if (prev) paint(prev)
    if (c) paint(c)
    notFound = ''
    if (fly && c) flyTo(c.mesh.position.clone().add(new THREE.Vector3(0, 7, 10)), c.mesh.position.clone())
    renderLegend()
    renderPanel()
}
function search(q) {
    q = String(q || '').trim()
    const c = cellOf(q)
    $('smtSearch')?.classList.toggle('bad', !!q && !c)
    if (!c) {
        if (q) { notFound = q; renderLegend() }
        return
    }
    if (c.lv != null && !levelOn[c.lv]) setLevel(c.lv, true)   // ช่องอยู่ในชั้นที่ซ่อนไว้ → เปิดชั้นนั้นกลับมา
    select(c, { fly: true })
}
// เลือก + บินไปตำแหน่งจากชื่อ location (ปุ่ม "3D" ใน Stock Summary) — คืน false ถ้าไม่มีบนผัง
function locate(name) {
    const c = inited && cellOf(name)
    if (!c) return false
    if (c.lv != null && !levelOn[c.lv]) setLevel(c.lv, true)
    select(c, { fly: true })
    return true
}
// ปักหมุดตำแหน่งที่มีของของ Part ที่ค้นใน Stock Summary — locs = [{ name: 'B0110', lots, onHand, parts: [partNo] }]
// กล่องเปลี่ยนเป็นสีแดงกระพริบ + ป้ายรหัส/จำนวน lot / กล้องซูมให้เห็นทุกหมุด — query ว่าง = ล้างหมุด / คืนจำนวนตำแหน่งที่เจอบนผัง
function mark(query, locs) {
    if (!inited) return 0
    const prev = [...marked.keys()]
    marked = new Map()
    prev.forEach(paint)
    pins.clear()   // CSS2DObject ถอด element ออกจาก DOM เองตอนโดน remove
    markQuery = query ? String(query) : ''
    if (markQuery) (locs || []).forEach(l => {
        const c = cellOf(l.name)
        if (!c) return
        const m = marked.get(c) || { lots: 0, onHand: 0, parts: [] }
        m.lots += Number(l.lots || 0)
        m.onHand += Number(l.onHand || 0)
        ;(l.parts || []).forEach(p => { if (!m.parts.includes(p)) m.parts.push(p) })
        marked.set(c, m)
    })
    let b = null
    marked.forEach((m, c) => {
        if (c.lv != null && !levelOn[c.lv]) setLevel(c.lv, true)
        paint(c)
        const p = c.mesh.position
        const div = document.createElement('div')
        div.className = 'smt-pin'
        div.innerHTML = `<b>${esc(c.code)}</b><span>${num(m.lots)}</span>`
        const o = new CSS2DObject(div)
        o.position.set(p.x, p.y + c.h / 2 + 0.5, p.z)
        pins.add(o)
        b = b ? { x0: Math.min(b.x0, p.x), z0: Math.min(b.z0, p.z), x1: Math.max(b.x1, p.x), z1: Math.max(b.z1, p.z) } : { x0: p.x, z0: p.z, x1: p.x, z1: p.z }
    })
    if (b && active) fit(padBox(b, 5))
    renderLegend()
    renderPanel()
    return marked.size
}
function setLevel(lv, on) {
    levelOn[lv] = on
    cells.forEach(c => { if (c.lv === lv) c.mesh.visible = on })
    if (!on && hov?.lv === lv) setHover(null)
    updatePickables()   // ไม่อัปเดต = raycast โดนกล่องที่ซ่อนอยู่
    document.querySelectorAll('#smtLevels [data-lv]').forEach(b => b.classList.toggle('active', levelOn[+b.dataset.lv]))
}

function showTip(html) {
    const tip = $('l3dTooltip')
    if (!tip) return
    tip.innerHTML = html
    tip.style.display = 'block'
    const vr = viewport.getBoundingClientRect()
    tip.style.left = Math.max(6, Math.min(vr.width - tip.offsetWidth - 6, pointer.clientX + 14)) + 'px'
    tip.style.top = Math.max(6, Math.min(vr.height - tip.offsetHeight - 6, pointer.clientY + 14)) + 'px'
}
function hideTip() { const t = $('l3dTooltip'); if (t) t.style.display = 'none' }

// ── Camera ──
const BOX_ALL = { x0: R_LEFT.x0, z0: R_MAIN.z0, x1: R_MAIN.x1, z1: R_MAIN.z1 }
function fit(b, top = false, instant = false) {
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2
    const w = (b.x1 - b.x0) + 2, d = (b.z1 - b.z0) + 2
    const vf = THREE.MathUtils.degToRad(camera.fov) / 2, hf = Math.atan(Math.tan(vf) * camera.aspect)
    const dir = top ? new THREE.Vector3(0, 1, 0.0001) : new THREE.Vector3(0, 0.86, 0.5)
    const dist = Math.max((w / 2) / Math.tan(hf), (d / 2) / Math.tan(vf) * (top ? 1 : 0.9)) * 1.05 + (top ? 0 : 1)
    const target = new THREE.Vector3(cx, 0, cz + (top ? 0 : d * 0.04))
    flyTo(target.clone().add(dir.normalize().multiplyScalar(Math.max(dist, 5))), target, instant)
}
function flyTo(pos, target, instant = false) {
    if (instant) {
        camera.position.copy(pos)
        controls.target.copy(target)
        controls.update()
        return
    }
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    flight = { t0: performance.now(), dur: reduce ? 1 : 900, p0: camera.position.clone(), q0: controls.target.clone(), p1: pos, q1: target }
}
function stepFlight() {
    if (!flight) return
    const k = THREE.MathUtils.clamp((performance.now() - flight.t0) / flight.dur, 0, 1)
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2   // easeInOutQuad
    camera.position.lerpVectors(flight.p0, flight.p1, e)
    controls.target.lerpVectors(flight.q0, flight.q1, e)
    if (k >= 1) flight = null
}
function zoomBy(f) {
    const off = camera.position.clone().sub(controls.target)
    const len = THREE.MathUtils.clamp(off.length() * f, controls.minDistance, controls.maxDistance)
    flyTo(controls.target.clone().add(off.setLength(len)), controls.target.clone())
}
function padBox(b, m) { return { x0: b.x0 - m, z0: b.z0 - m, x1: b.x1 + m, z1: b.z1 + m } }
function view(v) {
    if (!inited) return
    if (v === 'in') zoomBy(0.7)
    else if (v === 'out') zoomBy(1.4)
    else if (v === 'all') fit(BOX_ALL)
    else if (v === 'top') fit(sel ? padBox({ x0: sel.mesh.position.x, z0: sel.mesh.position.z, x1: sel.mesh.position.x, z1: sel.mesh.position.z }, 6) : BOX_ALL, true)
    else if (viewBox[v]) fit(padBox(viewBox[v], 1.5))
}
function resize() {
    const w = viewport.clientWidth, h = viewport.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h)
    labelRenderer.setSize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
}
function loop() {
    rafId = requestAnimationFrame(loop)
    stepFlight()
    controls.update()
    const dist = camera.position.distanceTo(controls.target)
    nearLabels.forEach(o => { o.visible = dist < 45 })
    labelRenderer.domElement.classList.toggle('far', dist > 80)
    if (marked.size) MARK.emissiveIntensity = 0.3 + 0.3 * Math.sin(performance.now() / 260)   // หมุดกระพริบ
    if (hoverDirty) doHover()
    renderer.render(scene, camera)
    labelRenderer.render(scene, camera)
}
function start() { if (!rafId && active && onScreen && !document.hidden) rafId = requestAnimationFrame(loop) }
function stop() { cancelAnimationFrame(rafId); rafId = 0 }

// ── Panel / legend / header controls ──
function renderLegend() {
    const el = $('l3dLegend')
    if (!active || !el) return
    const d = tr()
    const sw = LV.map((l, i) => `<span><i class="l3d-dot" style="background:${LEVEL_COLORS[i]}"></i>${esc(d.level)} ${l}</span>`).join('')
        + `<span><i class="l3d-dot" style="background:${FG_COLOR}"></i>FG</span>`
        + (marked.size ? `<span><i class="l3d-dot" style="background:${MARK_COLOR}"></i>${esc(markQuery)} · ${num(marked.size)} ${esc(d.positionsWith)}</span>` : '')
    const info = sel ? `<div class="smt-info"><b>${esc(sel.code)}</b><span>${esc(where(sel, d))}</span></div>`
        : notFound ? `<div class="smt-info bad">${esc(d.notFound)}: <b>${esc(notFound)}</b></div>` : ''
    el.innerHTML = `${info}<div class="l3d-lg-row">${sw}</div>`
}
function rowHtml(code, viewKey, range, n) {
    return `<button class="l3d-zrow" data-act="smt-fly" data-view="${viewKey}">
        <span class="l3d-zcode smt-zc">${esc(code)}</span><span class="smt-range">${esc(range)}</span><span class="l3d-zn">${num(n)}</span></button>`
}
function renderPanel() {
    const el = $('l3dPanel')
    if (!active || !el) return
    const d = tr()
    const head = sel ? `
        <div class="l3d-p-nav">
            <button class="l3d-back" data-act="smt-cell"><i class="bi bi-crosshair"></i> ${esc(d.flyTo)}</button>
            <button class="l3d-back" data-act="smt-clear" title="${esc(d.clear)}"><i class="bi bi-x-lg"></i></button>
        </div>
        <div class="l3d-zhead smt-zhead"><div class="l3d-zhead-code">${esc(sel.code)}</div><div class="l3d-zhead-meta">${esc(where(sel, d))}</div></div>`
        : `<div class="l3d-p-hint" style="margin:0 0 10px"><i class="bi bi-hand-index"></i> ${esc(d.clickHint)}</div>`
    const marks = marked.size ? `
        <div class="l3d-p-group smt-mark-head"><i class="l3d-dot" style="background:${MARK_COLOR}"></i>${esc(d.found)}: ${esc(markQuery)}
            <button class="l3d-link-btn" data-act="smt-unmark">${esc(d.unmark)}</button></div>
        ${[...marked].sort((a, b) => a[0].code.localeCompare(b[0].code)).map(([c, m]) => `
            <button class="l3d-zrow" data-act="smt-goto" data-code="${esc(c.code)}">
                <span class="l3d-zcode smt-zc smt-zc-mark">${esc(c.code)}</span><span class="smt-range">${esc(m.parts.join(', '))}</span>
                <span class="l3d-zn">${num(m.lots)}</span></button>`).join('')}` : ''
    el.innerHTML = `${head}${marks}
        <div class="l3d-stats">
            <div class="w"><span>${num(cells.length)}</span>${esc(d.positions)}</div>
            <div class="w"><span>${RACKS.length} × ${LV.length}</span>${esc(d.racks)}</div>
        </div>
        <div class="l3d-p-group">${esc(d.rackGroup)}</div>
        ${RACKS.map((n, i) => rowHtml(`R${i + 1}`, `r${i + 1}`, `A–D ${pad(RACK_START[i], 4)}–${pad(RACK_START[i] + n - 1, 4)}`, n * LV.length)).join('')}
        <div class="l3d-p-group">${esc(d.zoneGroup)}</div>
        ${ZONES.map(z => rowHtml(z.prefix === 'FG' ? 'FG' : 'A', z.key, z.name, z.count)).join('')}`
}
function wireUi() {
    $('smtSearch')?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); search(e.target.value) } })
    $('smtSearch')?.addEventListener('input', e => e.target.classList.remove('bad'))
    $('smtLevels')?.addEventListener('click', e => {
        const b = e.target.closest('[data-lv]')
        if (b) setLevel(+b.dataset.lv, !levelOn[+b.dataset.lv])
    })
    $('smtLabels')?.addEventListener('change', e => { labels.visible = e.target.checked })
    $('l3dPanel')?.addEventListener('click', e => {
        const b = active && e.target.closest('[data-act^="smt-"]')
        if (!b) return
        const a = b.dataset.act
        if (a === 'smt-fly') view(b.dataset.view)
        else if (a === 'smt-cell' && sel) flyTo(sel.mesh.position.clone().add(new THREE.Vector3(0, 7, 10)), sel.mesh.position.clone())
        else if (a === 'smt-clear') select(null)
        else if (a === 'smt-goto') locate(b.dataset.code)
        else if (a === 'smt-unmark') mark('', [])
    })
}

function applyLang() {
    const d = tr()
    const s = $('smtSearch')
    if (s) s.placeholder = d.search
    const lb = $('smtLabelsText')
    if (lb) lb.textContent = d.labels
    const lv = $('smtLevels')
    if (lv) lv.title = d.showLevel
    document.querySelectorAll('#l3dCard [data-view].l3d-smt-only').forEach(b => { b.title = d.views[b.dataset.view] || '' })
    if (!active) return
    const h = $('l3dHint')
    if (h) h.textContent = d.hint
    renderLegend()
    renderPanel()
}

function show() {
    if (!inited) {
        if (!init()) return
        inited = true
    }
    active = true
    renderer.domElement.style.display = labelRenderer.domElement.style.display = ''
    resize()
    if (!fitted) { fit(BOX_ALL, false, true); fitted = true }
    applyTheme()
    applyLang()
    start()
}
function hide() {
    active = false
    stop()
    if (!inited) return
    setHover(null)
    hideTip()
    renderer.domElement.style.display = labelRenderer.domElement.style.display = 'none'
}

export default { show, hide, view, applyLang, search, locate, mark }
