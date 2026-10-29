// async function api(url, method = "GET", body){

//     let token = localStorage.getItem("token")

//     let res = await fetch(`/api${url}`, {
//         method: method,
//         headers: {
//             "Content-Type":"application/json",
//             "Authorization":"Bearer " + token
//         },
//         body: body ? JSON.stringify(body) : null
//     })

//     return res
// }

// async function api(url, method = "GET", body){
//     let token = localStorage.getItem("token");

//     // 🔥 เช็กว่าถ้า url มี http อยู่แล้ว ให้ใช้ url นั้นตรงๆ เลย
//     // แต่ถ้าไม่มี (เป็นแค่ path สั้นๆ) ค่อยเติม CONFIG.INVENTORY_API เข้าไป
//     let finalUrl = url.startsWith("http") ? url : (CONFIG.INVENTORY_API + url);

//     let res = await fetch(finalUrl, { // ใช้ finalUrl แทน
//         method: method,
//         headers: {
//             "Content-Type":"application/json",
//             "Authorization":"Bearer " + token
//         },
//         body: body ? JSON.stringify(body) : null
//     });

//     return res;
// }

// controller.signal -> ส่งให้ fetch ดักฟัง
// controller.abort() -> method ที่เรียกแล้วจะสั่ง "ยกเลิก" สัญญาณ

// ดึงข้อความ error จาก response ที่ res.ok เป็น false — ใช้ร่วมกับ apiForm.js ด้วย
// พยายามอ่านเป็น JSON ก่อน ถ้า response ไม่ใช่ JSON (เช่น 403 จาก auth middleware ที่ไม่มี body
// หรือคืนเป็น text/html เปล่าๆ) ให้ fallback ไปโชว์ raw text แทน "HTTP {status}" เฉยๆ ที่ไม่บอกอะไรเลย
//
// รูปแบบ permission-denied เฉพาะของ backend นี้ (PascalCase, ไม่ใช่ ProblemDetails ปกติ):
//   { "Message": "Permission denied", "RequiredPermissions": ["WMS.Lot.Split"], "UserPermissions": [...] }
// ดึงมาโชว์แค่ Message + RequiredPermissions (UserPermissions ยาวเกินไป ไม่มีประโยชน์กับ user ปลายทาง)
async function _extractErrorMessage(res) {
    // 413 มักไม่มี body ที่มีประโยชน์ (IIS/Kestrel/reverse proxy ตัดทิ้งก่อนถึง body เรา)
    // เลยแปลเป็นข้อความที่บอกสาเหตุจริง (รูปภาพ/ไฟล์แนบใหญ่เกินไป) แทน "HTTP 413" เฉยๆ
    if (res.status === 413) return 'ไฟล์/รูปภาพที่แนบมีขนาดรวมใหญ่เกินไป กรุณาลดจำนวนหรือขนาดรูปแล้วลองใหม่อีกครั้ง';

    const raw = await res.text().catch(() => '');
    if (!raw) return `HTTP ${res.status}`;
    try {
        const errorData = JSON.parse(raw);
        if (typeof errorData === 'string') return errorData;

        const requiredPerms = errorData?.RequiredPermissions ?? errorData?.requiredPermissions;
        if (Array.isArray(requiredPerms) && requiredPerms.length) {
            const msg = errorData?.Message ?? errorData?.message ?? 'Permission denied';
            return `${msg} — Required: ${requiredPerms.join(', ')}`;
        }

        return errorData?.detail ?? errorData?.message ?? errorData?.title
            ?? errorData?.Message ?? `HTTP ${res.status}`;
    } catch {
        return raw.length <= 300 ? raw : `HTTP ${res.status}`;
    }
}

// api.js
// นับ request ที่ค้างอยู่ให้ page loader (_Layout: sfNetBegin/sfNetEnd) — loader ปิดตอนหน้าโหลดเสร็จ "และ" API ชุดแรกตอบครบแล้ว
// ทุกหน้าที่เรียกผ่าน api() ได้พฤติกรรมนี้อัตโนมัติ ไม่ต้องแก้ทีละหน้า
async function api(url, method, body, timeoutMs) {
    window.sfNetBegin?.()
    try { return await _apiCore(url, method, body, timeoutMs) }
    finally { window.sfNetEnd?.() }
}
async function _apiCore(url, method = "GET", body, timeoutMs) {
    let token = localStorage.getItem("token");
    let finalUrl = url.startsWith("http") ? url : (CONFIG.INVENTORY_API + url);

    const controller = timeoutMs ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    let res;
    try {
        res = await fetch(finalUrl, {
            method: method,
            headers: {
                "Content-Type": "application/json",
                "Authorization": "Bearer " + token
            },
            body: body ? JSON.stringify(body) : null,
            signal: controller ? controller.signal : undefined
        });
    } catch (err) {
        // กรณีที่ Server ยังไม่ตอบกลับมาภายใน 10 วินาที เช่น เครื่องปริ้น offline จะตัดการรอทิ้ง
        if (err.name === 'AbortError') throw new Error('Connection Timed Out');
        throw err;
    } finally {
        if (timer) clearTimeout(timer);
    }

    // ตรวจสอบว่าถ้าหน้าบ้านดึงข้อมูลไม่สำเร็จ (เช่น 401 Unauthorized) ให้โยน Error ออกไป
    if (!res.ok) {
        const error = new Error(await _extractErrorMessage(res));
        error.status = res.status;
        throw error;
    }

    // คืนค่าเป็น JSON ข้อมูลจริงๆ ออกไปเลย
    // เช็ค body ว่าง (เช่น 200/204 ที่ไม่ส่ง body มา — พบบ่อยใน PUT/DELETE) ก่อน parse
    // ไม่งั้น res.json() จะ throw "Unexpected end of JSON input" ทั้งที่ request สำเร็จจริง
    const text = await res.text();
    if (!text) return null;
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}

// GET list ที่แบ่งหน้า (response { data, total, ... }) แล้ววนดึงจนครบทุกหน้า — คืน array รวมทุกหน้า
// จำนวนหน้าคำนวณจาก "จำนวนแถวที่ได้จริงในหน้าแรก" ไม่ใช่ pageSize ที่ขอ เพราะ backend อาจตัด pageSize ลงเอง (เช่น ขอ 500 ได้ 200)
// หน้าที่เหลือยิงพร้อมกันทีละ 4 หน้า; url ใส่ query อื่นมาได้ เช่น apiGetAllPages('/location?isActive=true')
async function apiGetAllPages(url, pageSize = 500, maxPages = 200) {
    const sep  = url.includes('?') ? '&' : '?'
    const page = n => api(`${url}${sep}page=${n}&pageSize=${pageSize}`, 'GET')
    const rows = r => Array.isArray(r) ? r : (r?.data ?? [])

    const first = await page(1)
    const all   = rows(first)
    if (Array.isArray(first)) return all
    const total = Number(first?.total ?? first?.totalCount ?? 0)
    const per   = all.length
    if (!per || !total || per >= total) return all

    const pages = Math.min(Math.ceil(total / per), maxPages)
    for (let p = 2; p <= pages; p += 4) {
        const nums  = Array.from({ length: Math.min(4, pages - p + 1) }, (_, i) => p + i)
        const batch = await Promise.all(nums.map(page))
        batch.forEach(r => all.push(...rows(r)))
    }
    return all
}

// ── Location cache (location master + สิทธิ์ location ของ user) ──
// ดึงครั้งแรกหลัง login แล้วเก็บใน localStorage ใช้ร่วมกันทุกหน้า/ทุกแท็บ — ไม่มีวันหมดอายุ และไม่ refresh เองแม้จะมีการแก้ location/สิทธิ์
// ล้างทิ้งตอน logout() ใน _Layout (รวมกรณี token หมดอายุ/idle แล้วโดนเตะออก) และตอน login สำเร็จใน Login.cshtml
// → อยากได้ location/สิทธิ์ใหม่ ต้อง logout แล้ว login ใหม่เท่านั้น
// key ทุกตัวขึ้นต้นด้วย "sf_loc_" (clearLocationCache / Login.cshtml ลบตาม prefix นี้)
// หมายเหตุ: ใช้แค่ function declaration ในส่วนนี้ เพราะบางหน้าโหลด api.js ซ้ำ 2 รอบ (_Layout + หน้าเอง) — let/const ระดับบนสุดจะชนกัน
function _locMasterKey() { return 'sf_loc_master:' + CONFIG.INVENTORY_API }

// อ่านจาก localStorage ถ้ามี ไม่งั้นเรียก fetcher แล้วเก็บผลไว้ — ในหน้าเดียวกันเรียกซ้ำกี่ครั้งก็ได้ promise ตัวเดิม
// (กันยิงซ้ำตอนหลายจุดเรียกพร้อมกันก่อนโหลดเสร็จ) / fetcher พัง = ไม่เก็บอะไร ครั้งหน้าลองใหม่
function _localCached(key, fetcher) {
    const mem = (window._sfLocCache ??= {})
    if (!mem[key]) {
        let cached = null
        try { cached = JSON.parse(localStorage.getItem(key) || 'null') } catch (_) {}
        if (cached && 'data' in cached) {
            mem[key] = Promise.resolve(cached.data)
        } else {
            const p = fetcher().then(data => {
                try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), data })) } catch (_) {}
                return data
            })
            p.catch(() => { if (mem[key] === p) delete mem[key] })
            mem[key] = p
        }
    }
    return mem[key]
}

function _slimLocation(l) {
    return {
        id: l.id, locationCode: l.locationCode, displayName: l.displayName, locationName: l.locationName, name: l.name,
        typeName: l.typeName, type: l.type, isActive: l.isActive, parentLocationId: l.parentLocationId,
    }
}

// location ทั้งหมด (เฉพาะ field ที่หน้าต่างๆ ใช้จริง) — คืน array ใหม่ทุกครั้ง กันหน้าไหน push/sort แล้วไปกระทบคนอื่น
async function getLocationMaster() {
    const data = await _localCached(_locMasterKey(), async () => (await apiGetAllPages('/location')).map(_slimLocation))
    return data.slice()
}

// ล้าง cache location ทั้งหมด (master + สิทธิ์) ทั้งใน localStorage และในหน้าปัจจุบัน
function clearLocationCache() {
    window._sfLocCache = {}
    try {
        Object.keys(localStorage).filter(k => k.startsWith('sf_loc_')).forEach(k => localStorage.removeItem(k))
    } catch (_) {}
}

// GET /workorder/{wo}/detail แต่ auto re-sync ให้ถ้าเจอ W/O แล้วแต่ BOM (items) ว่าง — เผื่อ W/O เพิ่ง sync เข้ามาแต่ BOM ยังไม่มา
// resync แค่ครั้งเดียวแล้วดึงซ้ำ ถ้าดึงมาแล้ว items ยังว่างอยู่ก็คืนค่าที่ได้ไปตามปกติ ไม่ throw เพิ่ม ปล่อยให้ flow เดิมจัดการต่อเอง
async function getWorkOrderDetail(wo) {
    let detail = await api(`/workorder/${encodeURIComponent(wo)}/detail`, 'GET');
    if (Array.isArray(detail?.items) && detail.items.length === 0) {
        console.log(`[getWorkOrderDetail] "${wo}" พบ W/O แต่ BOM (items) ว่าง — เริ่ม auto re-sync…`);
        try {
            const resyncRes = await api('/workorder/re-sync/workorders', 'POST', [wo]);
            console.log(`[getWorkOrderDetail] "${wo}" re-sync ตอบกลับ:`, resyncRes);
            detail = await api(`/workorder/${encodeURIComponent(wo)}/detail`, 'GET');
            console.log(`[getWorkOrderDetail] "${wo}" ดึง detail ซ้ำหลัง re-sync — items:`, detail?.items?.length ?? 0, 'รายการ');
        } catch (err) {
            console.log(`[getWorkOrderDetail] "${wo}" re-sync ไม่สำเร็จ:`, err);
        }
    }
    return detail;
}