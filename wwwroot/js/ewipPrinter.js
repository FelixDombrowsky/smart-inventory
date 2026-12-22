// ewipPrinter.js — โหมดเครื่องพิมพ์ "USB" (mode = 2 ใน /printer/all): เครื่องพิมพ์เสียบ USB อยู่กับเครื่อง PC ที่รัน EWIP API
// Chrome ของเครื่อง client ยิง POST http://<printerIp>:<printerPort|5000>/api/Printer/printtext เอง ไม่ผ่าน backend (/printer/send)
// ต้องโหลดหลัง js/api.js, js/printerCache.js (ใช้ getPrinterCache/isUsbPrinter) และ js/bluetoothPrinter.js
// (printerSend() ในไฟล์นั้นเป็นคนแยกทางมาเรียก ewipPrinterSend() ของไฟล์นี้ และใช้ recordClientPrintHistory() ร่วมกัน)
//
// WMS API — GET /printer/all ได้ printer แบบนี้ (printerIp = IP ของเครื่องที่รัน EWIP API, printerModel = ชื่อ printer ใน Windows)
//   { "id": 28, "printerName": "Test_SMT", "printerIp": "10.192.133.254", "printerPort": 5000, "locationId": 152,
//     "locationCode": "LOC-000152", "isActive": true, "dpi": 600, "mode": 2, "printerModel": "TSC TX610" }
//
// EWIP API
//   1) GET  http://${ipAddress}:5000/api/Printer/list
//   2) POST http://${ipAddress}:5000/api/Printer/printtext   body { "printerName": printer.printerModel, "printText": zpl }
//
// ข้อจำกัด: EWIP API ต้องเปิด CORS ให้ origin ของเว็บ (body เป็น JSON → browser ยิง preflight OPTIONS ก่อน)
// และหน้าเว็บที่เปิดด้วย https จะโดน Mixed Content เหมือนโหมด LocalLan

const EWIP_DEFAULT_PORT = 5000
const EWIP_TIMEOUT_MS   = 10000

// งานที่ไปเครื่องเดียวกันส่งทีละงาน ให้ label ออกตามลำดับ
const _ewipQueues = new Map()

// หาเครื่อง USB จาก printerIp ใน cache กลาง (printerCache.js) — คืน null ถ้าไม่ใช่เครื่อง mode = 2
function findEwipPrinter(printerIp) {
    if (!printerIp) return null
    const cached = typeof getPrinterCache === 'function' ? getPrinterCache() : null
    const p = cached?.printers?.find(x => x.printerIp === printerIp)
    return p && isUsbPrinter(p) ? p : null
}

function _ewipBaseUrl(printer) {
    return `http://${printer.printerIp}:${printer.printerPort || EWIP_DEFAULT_PORT}`
}

function _ewipEnqueue(key, job) {
    const run = (_ewipQueues.get(key) || Promise.resolve()).then(job)
    _ewipQueues.set(key, run.catch(() => {}))
    return run
}

// 1) GET Printer List — รายชื่อ printer ที่ต่ออยู่กับเครื่อง EWIP (เผื่อใช้ตรวจ/เลือก printerModel)
async function ewipGetPrinterList(ipAddress, port = EWIP_DEFAULT_PORT) {
    const res = await fetch(`http://${ipAddress}:${port}/api/Printer/list`, {
        method: 'GET',
        cache:  'no-store',
        targetAddressSpace: 'local',
        signal: AbortSignal.timeout(EWIP_TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`GetPrinterList failed (HTTP ${res.status})`)
    return res.json()
}

// 2) POST Printer Text — ส่ง ZPL ไปให้ EWIP สั่งพิมพ์ที่ printer ชื่อ printerModel — สำเร็จคืน response (ถ้ามี), ไม่สำเร็จ throw
async function ewipPrintText(printer, zpl) {
    const url = `${_ewipBaseUrl(printer)}/api/Printer/printtext`
    const payload = {
        printerName: printer.printerModel ?? '',
        printText:   zpl ?? '',
    }
    return _ewipEnqueue(_ewipBaseUrl(printer), async () => {
        let res
        try {
            res = await fetch(url, {
                method:  'POST',
                cache:   'no-store',
                headers: { 'Content-Type': 'application/json' },
                body:    JSON.stringify(payload),
                targetAddressSpace: 'local',
                signal:  AbortSignal.timeout(EWIP_TIMEOUT_MS),
            })
        } catch (err) {
            if (err?.name === 'TimeoutError') {
                throw new Error(`EWIP ${printer.printerIp} did not respond within ${EWIP_TIMEOUT_MS / 1000}s — check the EWIP PC and network`)
            }
            if (window.location.protocol === 'https:') {
                throw new Error(`Cannot reach EWIP ${printer.printerIp} — page is https but EWIP is http (Mixed Content), or EWIP CORS is not allowed`)
            }
            throw new Error(`Cannot reach EWIP ${printer.printerIp} — check IP/port, EWIP service and CORS (${err?.message || err})`)
        }

        const text = await res.text().catch(() => '')
        if (!res.ok) {
            throw new Error(`EWIP print failed (HTTP ${res.status})${text ? `: ${text.slice(0, 200)}` : ''}`)
        }
        try { return text ? JSON.parse(text) : null } catch (_) { return text }
    })
}

// ใช้แทน api('/printer/send') สำหรับเครื่อง USB (printerSend() ใน bluetoothPrinter.js เรียกให้)
// สำเร็จคืน null (ผู้เรียกเดิมเช็ค res?.problemDetails/statusCode อยู่แล้ว เลยผ่านเป็น success), ไม่สำเร็จ throw
// และบันทึกประวัติผ่าน POST /printer/histories ให้เองทั้งสองกรณี (แบบเดียวกับโหมด Bluetooth/LocalLan)
async function ewipPrinterSend(payload, printer) {
    const ip   = printer.printerIp
    const name = (printer.printerName || ip).replace(/[\r\n]+/g, ' ').trim()
    let errorMessage = null
    try {
        await ewipPrintText(printer, payload.zpl ?? '')
    } catch (err) {
        errorMessage = `USB: ${err?.message || err}`
    }
    try {
        await recordClientPrintHistory({ payload, printerIp: ip, printerName: name, mode: PRINT_MODE_USB, success: !errorMessage, errorMessage })
    } catch (err) {
        console.warn('[USB/EWIP] POST /printer/histories failed', { lotNo: payload.lotNo, error: err })
    }

    if (errorMessage) throw new Error(errorMessage)
    return null
}
