using Microsoft.AspNetCore.Mvc;

namespace SmartFactory.Inventory.UI.Controllers;

public class InventoryController : Controller
{


    public IActionResult Dashboard()
    {
        return View();
    }

    public IActionResult Lots()
    {
        return View();
    }

    public IActionResult Receive()
    {
        return View();
    }

    public IActionResult Move()
    {
        return View();
    }

    public IActionResult Split()
    {
        return View();
    }

    public IActionResult Merge()
    {
        return View();
    }

    public IActionResult Assembly()
    {
        return View();
    }

    public IActionResult Order()
    {
        return View();
    }

    // WIP — เมนูมี 2 หน้าย่อย: Order (หน้าสั่ง/รับงาน WIP เดิม) / Dashboard
    // path เดิม /Inventory/WIP → ส่งต่อไป /Inventory/WipOrder (กัน bookmark / ลิงก์เก่าพัง)
    public IActionResult WIP()
    {
        return RedirectToAction(nameof(WipOrder));
    }

    public IActionResult WipOrder()
    {
        return View("WIP");
    }

    public IActionResult WipDashboard()
    {
        return View();
    }

    // Consume Stock — เบิกเข้า/เบิกออก ของ Part ที่สนใจ (ตอนนี้ hardcode Part + W/O ไว้ในหน้า view)
    public IActionResult ConsumeStock()
    {
        return View();
    }

    // Search — 3 หน้าย่อย: Lot Search (/inventory/lots) / Label Parse (/label/parse)
    // / Part No. Search (/workorder/search-workorders-by-parts เทียบกับ /workorder/workorders/recommend/{partNo})
    public IActionResult Search()
    {
        return View();
    }

    public IActionResult Reserve()
    {
        return View();
    }

    public IActionResult Transfer()
    {
        return View();
    }

    public IActionResult Transactions()
    {
        return View();
    }
    public IActionResult WorkOrders()
    {
        return View();
    }

    public IActionResult WorkOrderLots()
    {
        return View();
    }

    public IActionResult MasterManagement()
    {
        return View("Master/Locations");
    }

    public IActionResult MasterLocations()
    {
        return View("Master/Locations");
    }

    public IActionResult MasterItems()
    {
        return View("Master/Items");
    }

    public IActionResult MasterWorkOrders()
    {
        return View("Master/WorkOrders");
    }

    public IActionResult MasterBomProfiles()
    {
        return View("Master/BomProfiles");
    }

    public IActionResult MasterAmrLocations()
    {
        return View("Master/AmrLocations");
    }

    public IActionResult MasterPackages()
    {
        return View("Master/Packages");
    }

    public IActionResult MasterFlows()
    {
        return View("Master/Flows");
    }

    public IActionResult MasterModels()
    {
        return View("Master/Models");
    }

    public IActionResult MasterPrinters()
    {
        return View("Master/Printers");
    }

    public IActionResult MasterUsers()
    {
        return View("Master/Users");
    }

    public IActionResult MasterLabelLayouts()
    {
        return View("Master/LabelLayouts");
    }

    public IActionResult MasterConsumption()
    {
        return View("Master/Consumption");
    }

    public IActionResult OpDashboard()
    {
        return View();
    }

    // Line Status Board — แยกออกมาจากแท็บ Line Dashboard ใน Dashboard
    public IActionResult LineDashboard()
    {
        return View();
    }

    public IActionResult PrintQR()
    {
        return View();
    }

    // WorkSelective — clone มาจากหน้า Assembly (เดี๋ยวปรับ logic ตาม Detail ภายหลัง)
    public IActionResult WorkSelective()
    {
        return View();
    }

    public IActionResult LotDetail()
    {
        return View();
    }

    // เพิ่ม Action นี้เข้าไปในไฟล์ InventoryController
    [HttpGet]
    public IActionResult GetOnlineStatus()
    {
        // คืนค่าตัวเลข 1 ไปก่อนให้หน้าจอหายแดง
        return Ok(1);
    }


}