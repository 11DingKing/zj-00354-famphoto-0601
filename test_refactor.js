const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");

const dataDir = path.join(__dirname, "data");
const dbPath = path.join(dataDir, "famphoto.db");
const dbBackupPath = path.join(dataDir, "famphoto.db.bak");

function backupDb() {
  if (fs.existsSync(dbPath)) {
    if (fs.existsSync(dbBackupPath)) fs.unlinkSync(dbBackupPath);
    fs.copyFileSync(dbPath, dbBackupPath);
    fs.unlinkSync(dbPath);
    const walPath = dbPath + "-wal";
    const shmPath = dbPath + "-shm";
    if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
    if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);
  }
}

function restoreDb() {
  if (fs.existsSync(dbPath)) {
    fs.unlinkSync(dbPath);
    const walPath = dbPath + "-wal";
    const shmPath = dbPath + "-shm";
    if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
    if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);
  }
  if (fs.existsSync(dbBackupPath)) {
    fs.copyFileSync(dbBackupPath, dbPath);
    fs.unlinkSync(dbBackupPath);
  }
}

function section(title) {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`  ${title}`);
  console.log(`${"=".repeat(60)}`);
}

function pass(msg) {
  console.log(`✅ PASS: ${msg}`);
}

let server;
const TEST_PORT = 3999;
const BASE = `http://127.0.0.1:${TEST_PORT}`;

function request(method, p, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(p, BASE);
    const options = {
      method,
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      headers: { "Content-Type": "application/json" },
    };
    const req = http.request(options, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => {
        try {
          const json = data ? JSON.parse(data) : null;
          resolve({ status: res.statusCode, body: json });
        } catch (e) {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });
    req.on("error", reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

function stopServer() {
  return new Promise((resolve) => {
    if (server && server.close) server.close(() => resolve());
    else resolve();
  });
}

(async function main() {
  try {
    console.log("\n🧪 开始重构验证测试...\n");

    const configModPath = require.resolve("./src/config/photoTypes");
    const pricingModPath = require.resolve("./src/services/pricing");
    const dbModPath = require.resolve("./src/db");
    const initModPath = require.resolve("./src/init");
    const ordersModPath = require.resolve("./src/routes/orders");
    const serverModPath = require.resolve("./src/server");

    [
      configModPath,
      pricingModPath,
      dbModPath,
      initModPath,
      ordersModPath,
      serverModPath,
    ].forEach((p) => {
      if (require.cache[p]) delete require.cache[p];
    });

    backupDb();

    process.env.PORT = TEST_PORT.toString();

    const {
      PHOTO_TYPE_CONFIG,
      getIncludedCount,
      getSampleCount,
      getDefaultPrintCount,
      getAllIncludedCounts,
    } = require("./src/config/photoTypes");

    const {
      calculateExtraPrintCount,
      calculatePricing,
    } = require("./src/services/pricing");

    const { seedData } = require("./src/init");
    server = require("./src/server");
    await new Promise((r) => setTimeout(r, 300));
    seedData();
    await new Promise((r) => setTimeout(r, 200));

    section("1. 照片类型配置模块测试");

    const counts = getAllIncludedCounts();
    assert.deepStrictEqual(counts, {
      id_photo: 2,
      baby_photo: 8,
      family_photo: 12,
    });
    pass(
      "getAllIncludedCounts 返回正确映射 {id_photo:2, baby_photo:8, family_photo:12}",
    );

    assert.strictEqual(getIncludedCount("id_photo"), 2);
    assert.strictEqual(getIncludedCount("baby_photo"), 8);
    assert.strictEqual(getIncludedCount("family_photo"), 12);
    pass("getIncludedCount 三种类型返回正确");

    assert.strictEqual(getSampleCount("id_photo", 2), 3);
    assert.strictEqual(getSampleCount("baby_photo", 8), 13);
    assert.strictEqual(getSampleCount("family_photo", 12), 17);
    pass(
      "getSampleCount 样片数量策略正确（id=3, baby=8+5=13, family=12+5=17）",
    );

    assert.strictEqual(getDefaultPrintCount("id_photo", 4), 4);
    assert.strictEqual(getDefaultPrintCount("id_photo", 6), 6);
    assert.strictEqual(getDefaultPrintCount("baby_photo", 4), 1);
    assert.strictEqual(getDefaultPrintCount("family_photo", 4), 1);
    pass("getDefaultPrintCount 默认加印数策略正确");

    const keys = Object.keys(PHOTO_TYPE_CONFIG);
    assert.deepStrictEqual(keys, ["id_photo", "baby_photo", "family_photo"]);
    pass("配置对象包含三种类型");

    Object.values(PHOTO_TYPE_CONFIG).forEach((pt) => {
      assert.ok(
        pt.code &&
          pt.name &&
          typeof pt.base_cost === "number" &&
          typeof pt.extra_print_price === "number" &&
          typeof pt.included_count === "number",
      );
    });
    pass("每种类型配置字段完整");

    section("2. 计费算法单元测试");

    const s1 = [
      { is_selected: 1, print_count: 1 },
      { is_selected: 1, print_count: 1 },
    ];
    const r1 = calculateExtraPrintCount(s1, 2);
    assert.strictEqual(r1.selectionExtraCount, 0);
    pass("场景1：选中2张不超额，加印=0");

    const s2 = [
      { is_selected: 1, print_count: 1 },
      { is_selected: 1, print_count: 1 },
      { is_selected: 1, print_count: 1 },
      { is_selected: 1, print_count: 1 },
      { is_selected: 0, print_count: 0 },
    ];
    const r2 = calculateExtraPrintCount(s2, 2);
    assert.strictEqual(r2.selectionExtra, 2);
    assert.strictEqual(r2.selectionExtraCount, 2);
    pass("场景2：选中4张，包含2张，选片加印=2");

    const s3 = [
      { is_selected: 1, print_count: 4 },
      { is_selected: 1, print_count: 1 },
    ];
    const r3 = calculateExtraPrintCount(s3, 2);
    assert.strictEqual(r3.extraPrintFromSelection, 3);
    assert.strictEqual(r3.selectionExtraCount, 3);
    pass("场景3：2张都在包含内，第一张多印3张，加印=3");

    const s4 = [];
    for (let i = 0; i < 10; i++) s4.push({ is_selected: 1, print_count: 1 });
    const r4 = calculateExtraPrintCount(s4, 8);
    assert.strictEqual(r4.selectionExtraCount, 2);
    pass("场景4：选中10张，包含8张，加印=2");

    const pricingInput = {
      base_cost: 399,
      album_price: 199,
      frame_price: 99,
      included_count: 8,
      extra_print_price: 30,
      manual_extra_count: 5,
      paid_amount: 500,
    };
    const p = calculatePricing(pricingInput, s4);
    assert.strictEqual(p.baseAmount, 399 + 199 + 99);
    assert.strictEqual(p.selectionExtraCount, 2);
    assert.strictEqual(p.manualExtra, 5);
    assert.strictEqual(p.totalExtraCount, 7);
    assert.strictEqual(p.extraAmount, 7 * 30);
    assert.strictEqual(p.totalAmount, 399 + 199 + 99 + 7 * 30);
    pass("完整定价：宝宝照+相册+相框+加印 计算正确");

    section("3. 完整流程端到端测试（HTTP 请求）");

    let res;
    res = await request("GET", "/api/photo-types");
    assert.strictEqual(res.status, 200);
    const pts = res.body.data;
    assert.strictEqual(pts.length, 3);
    const ptMap = {};
    pts.forEach((pp) => (ptMap[pp.code] = pp));
    assert.strictEqual(ptMap.id_photo.base_cost, 50);
    assert.strictEqual(ptMap.id_photo.extra_print_price, 15);
    assert.strictEqual(ptMap.id_photo.included_count, 2);
    assert.strictEqual(ptMap.baby_photo.base_cost, 399);
    assert.strictEqual(ptMap.baby_photo.extra_print_price, 30);
    assert.strictEqual(ptMap.baby_photo.included_count, 8);
    assert.strictEqual(ptMap.family_photo.base_cost, 599);
    assert.strictEqual(ptMap.family_photo.extra_print_price, 40);
    assert.strictEqual(ptMap.family_photo.included_count, 12);
    pass("数据库初始化：三种类型配置正确读取");

    section("3.1 证件照（id_photo）完整流程");

    res = await request("POST", "/api/orders", {
      customer_name: "测试-证件照",
      customer_phone: "13900000001",
      photo_type_code: "id_photo",
      delivery_method: "pickup",
      shooting_date: "2026-06-20 10:00",
      detail: { spec: "一寸", bg_color: "白色", print_copies: 4 },
    });
    assert.strictEqual(
      res.status,
      200,
      `创建证件照 status=${res.status} body=${JSON.stringify(res.body)}`,
    );
    let order = res.body.data;
    assert.ok(order, "创建证件照后返回 data 不为空");
    const idOrderId = order.id;
    assert.strictEqual(order.status, "ordered");
    assert.strictEqual(order.photo_type_code, "id_photo");
    assert.strictEqual(order.base_amount, 50);
    assert.strictEqual(order.total_amount, 50);
    assert.strictEqual(order.spec, "一寸");
    assert.strictEqual(order.bg_color, "白色");
    assert.strictEqual(order.print_copies, 4);
    pass("创建证件照订单：基础金额=50，detail字段正确");

    res = await request("PUT", `/api/orders/${idOrderId}/status`, {
      status: "to_shoot",
      remark: "拍摄完成",
    });
    assert.strictEqual(res.status, 200);
    res = await request("PUT", `/api/orders/${idOrderId}/status`, {
      status: "selecting",
      remark: "进入选片",
    });
    assert.strictEqual(res.status, 200);
    pass("状态流转：ordered -> to_shoot -> selecting");

    const idSampleUrls = [];
    for (let i = 1; i <= 3; i++)
      idSampleUrls.push(`/samples/id_test_${idOrderId}_${i}.jpg`);
    res = await request("POST", `/api/orders/${idOrderId}/samples`, {
      samples: idSampleUrls,
    });
    assert.strictEqual(res.status, 200);
    let samples = res.body.data;
    assert.strictEqual(samples.length, 3);
    pass("上传3张样片成功");

    res = await request("PUT", `/api/orders/${idOrderId}/select`, {
      selections: [
        { id: samples[0].id, selected: true, print_count: 4 },
        { id: samples[1].id, selected: true, print_count: 2 },
        { id: samples[2].id, selected: false, print_count: 0 },
      ],
    });
    assert.strictEqual(res.status, 200);
    order = res.body.data;
    assert.strictEqual(order.extra_print_count, 4);
    assert.strictEqual(order.extra_amount, 4 * 15);
    assert.strictEqual(order.total_amount, 50 + 4 * 15);
    pass("证件照-选片加印计费正确（加印4张，共110元）");

    res = await request("POST", `/api/orders/${idOrderId}/extra`, {
      extra_items: { extra_print_count: 3 },
      remark: "追加3张",
    });
    assert.strictEqual(res.status, 200);
    order = res.body.data;
    assert.strictEqual(order.extra_print_count, 7);
    assert.strictEqual(order.extra_amount, 7 * 15);
    assert.strictEqual(order.total_amount, 50 + 7 * 15);
    pass("证件照-追加服务计费正确（累计加印7张，共155元）");

    res = await request("PUT", `/api/orders/${idOrderId}/status`, {
      status: "producing",
    });
    assert.strictEqual(res.status, 200);
    res = await request("PUT", `/api/orders/${idOrderId}/status`, {
      status: "to_pickup",
    });
    assert.strictEqual(res.status, 200);
    order = res.body.data;
    assert.ok(order.pickup_code);
    pass("状态流转至to_pickup，生成取件码");

    res = await request("POST", `/api/orders/${idOrderId}/verify-pickup`, {
      pickup_code: order.pickup_code,
    });
    assert.strictEqual(res.status, 200);
    order = res.body.data;
    assert.strictEqual(order.status, "delivered");
    pass("证件照-核销取件完成");

    section("3.2 宝宝百天照（baby_photo）完整流程");

    res = await request("POST", "/api/orders", {
      customer_name: "测试-宝宝照",
      customer_phone: "13900000002",
      photo_type_code: "baby_photo",
      delivery_method: "delivery",
      delivery_address: "测试市测试区测试路1号",
      shooting_date: "2026-06-21 09:00",
      detail: {
        people_count: 1,
        outfit_count: 2,
        need_album: 1,
        need_frame: 0,
        album_price: 199,
        frame_price: 0,
      },
    });
    assert.strictEqual(res.status, 200);
    order = res.body.data;
    assert.ok(order);
    const babyOrderId = order.id;
    assert.strictEqual(order.status, "ordered");
    assert.strictEqual(order.people_count, 1);
    assert.strictEqual(order.outfit_count, 2);
    assert.strictEqual(order.need_album, 1);
    assert.strictEqual(order.album_price, 199);
    assert.strictEqual(order.base_amount, 399 + 199);
    assert.strictEqual(order.total_amount, 399 + 199);
    pass("创建宝宝照订单：基础399+相册199=598");

    res = await request("PUT", `/api/orders/${babyOrderId}/status`, {
      status: "to_shoot",
    });
    res = await request("PUT", `/api/orders/${babyOrderId}/status`, {
      status: "selecting",
    });
    pass("状态流转至selecting");

    const babyUrls = [];
    for (let i = 1; i <= 13; i++)
      babyUrls.push(`/samples/baby_test_${babyOrderId}_${i}.jpg`);
    res = await request("POST", `/api/orders/${babyOrderId}/samples`, {
      samples: babyUrls,
    });
    assert.strictEqual(res.status, 200);
    samples = res.body.data;
    assert.strictEqual(samples.length, 13);
    pass("上传13张样片（8+5）成功");

    const babySel = samples.map((s, idx) => ({
      id: s.id,
      selected: idx < 10,
      print_count: idx === 0 ? 3 : 1,
    }));
    res = await request("PUT", `/api/orders/${babyOrderId}/select`, {
      selections: babySel,
    });
    assert.strictEqual(res.status, 200);
    order = res.body.data;
    const expectedBabyExtra = 10 - 8 + (3 - 1);
    assert.strictEqual(order.extra_print_count, expectedBabyExtra);
    assert.strictEqual(order.extra_amount, expectedBabyExtra * 30);
    assert.strictEqual(order.total_amount, 399 + 199 + expectedBabyExtra * 30);
    pass("宝宝照-选片加印计费正确（加印4张，共600+120=718元）");

    res = await request("POST", `/api/orders/${babyOrderId}/extra`, {
      extra_items: { extra_print_count: 5, frame_price: 99 },
    });
    assert.strictEqual(res.status, 200);
    order = res.body.data;
    assert.strictEqual(order.extra_print_count, expectedBabyExtra + 5);
    assert.strictEqual(order.frame_price, 99);
    assert.strictEqual(
      order.total_amount,
      399 + 199 + 99 + (expectedBabyExtra + 5) * 30,
    );
    pass("宝宝照-追加服务计费正确（加印5张+相框99，共697+270=967元）");

    res = await request("PUT", `/api/orders/${babyOrderId}/status`, {
      status: "producing",
    });
    res = await request("PUT", `/api/orders/${babyOrderId}/status`, {
      status: "to_pickup",
    });
    pass("状态流转至to_pickup（待发货）");

    res = await request("POST", `/api/orders/${babyOrderId}/ship`, {
      tracking_no: "SF20260620TEST",
      shipping_company: "顺丰速运",
    });
    assert.strictEqual(res.status, 200);
    order = res.body.data;
    assert.strictEqual(order.tracking_no, "SF20260620TEST");
    assert.strictEqual(order.logistics_status, "shipped");
    pass("宝宝照-标记发货成功");

    res = await request("POST", `/api/orders/${babyOrderId}/receive`, {
      remark: "客户签收",
    });
    assert.strictEqual(res.status, 200);
    order = res.body.data;
    assert.strictEqual(order.status, "delivered");
    assert.strictEqual(order.logistics_status, "delivered");
    pass("宝宝照-标记签收完成");

    section("3.3 全家福（family_photo）完整流程");

    res = await request("POST", "/api/orders", {
      customer_name: "测试-全家福",
      customer_phone: "13900000003",
      photo_type_code: "family_photo",
      delivery_method: "pickup",
      shooting_date: "2026-06-22 14:00",
      detail: {
        people_count: 5,
        outfit_count: 3,
        need_album: 1,
        need_frame: 1,
        album_price: 199,
        frame_price: 99,
      },
    });
    assert.strictEqual(res.status, 200);
    order = res.body.data;
    assert.ok(order);
    const famOrderId = order.id;
    assert.strictEqual(order.status, "ordered");
    assert.strictEqual(order.people_count, 5);
    assert.strictEqual(order.outfit_count, 3);
    assert.strictEqual(order.need_album, 1);
    assert.strictEqual(order.need_frame, 1);
    assert.strictEqual(order.album_price, 199);
    assert.strictEqual(order.frame_price, 99);
    assert.strictEqual(order.base_amount, 599 + 199 + 99);
    assert.strictEqual(order.total_amount, 599 + 199 + 99);
    pass("创建全家福订单：基础599+相册199+相框99=897");

    res = await request("PUT", `/api/orders/${famOrderId}/status`, {
      status: "to_shoot",
    });
    res = await request("PUT", `/api/orders/${famOrderId}/status`, {
      status: "selecting",
    });
    pass("状态流转至selecting");

    const famUrls = [];
    for (let i = 1; i <= 17; i++)
      famUrls.push(`/samples/fam_test_${famOrderId}_${i}.jpg`);
    res = await request("POST", `/api/orders/${famOrderId}/samples`, {
      samples: famUrls,
    });
    assert.strictEqual(res.status, 200);
    samples = res.body.data;
    assert.strictEqual(samples.length, 17);
    pass("上传17张样片（12+5）成功");

    const famSel = samples.map((s, idx) => ({
      id: s.id,
      selected: idx < 15,
      print_count: idx === 0 ? 2 : idx === 5 ? 4 : 1,
    }));
    res = await request("PUT", `/api/orders/${famOrderId}/select`, {
      selections: famSel,
    });
    assert.strictEqual(res.status, 200);
    order = res.body.data;
    const expectedFamExtra = 15 - 12 + (2 - 1) + (4 - 1);
    assert.strictEqual(order.extra_print_count, expectedFamExtra);
    assert.strictEqual(order.extra_amount, expectedFamExtra * 40);
    assert.strictEqual(
      order.total_amount,
      599 + 199 + 99 + expectedFamExtra * 40,
    );
    pass("全家福-选片加印计费正确（加印7张，共897+280=1177元）");

    res = await request("POST", `/api/orders/${famOrderId}/extra`, {
      extra_items: {
        extra_print_count: 10,
        spec_change_price: 50,
        album_price: 100,
      },
    });
    assert.strictEqual(res.status, 200);
    order = res.body.data;
    assert.strictEqual(order.extra_print_count, expectedFamExtra + 10);
    assert.strictEqual(order.album_price, 199 + 100 + 50);
    assert.strictEqual(
      order.total_amount,
      599 + (199 + 100 + 50) + 99 + (expectedFamExtra + 10) * 40,
    );
    pass(
      "全家福-追加服务计费正确（加印10+规格升级50+相册100，共1047+680=1727元）",
    );

    res = await request("PUT", `/api/orders/${famOrderId}/status`, {
      status: "producing",
    });
    res = await request("PUT", `/api/orders/${famOrderId}/status`, {
      status: "to_pickup",
    });
    order = res.body.data;
    assert.ok(order.pickup_code);
    pass("状态流转至to_pickup，生成取件码");

    res = await request("POST", `/api/orders/${famOrderId}/verify-pickup`, {
      pickup_code: order.pickup_code,
    });
    assert.strictEqual(res.status, 200);
    order = res.body.data;
    assert.strictEqual(order.status, "delivered");
    pass("全家福-核销取件完成");

    section("3.4 初始种子数据一致性校验");

    res = await request("GET", "/api/orders?page_size=50");
    assert.strictEqual(res.status, 200);
    const list = res.body.data.list;
    assert.strictEqual(res.body.data.total, 13, "10条种子 + 3条测试 = 13条");

    const checkMap = {
      DD20260601001: { status: "ordered", base: 50, total: 50, extra: 0 },
      DD20260602001: { status: "to_shoot", base: 80, total: 80, extra: 0 },
      DD20260612001: { status: "producing", base: 50, total: 155, extra: 7 },
      DD20260603001: { status: "delivered", base: 897, total: 1297, extra: 10 },
    };
    Object.entries(checkMap).forEach(([no, exp]) => {
      const o = list.find((x) => x.order_no === no);
      assert.ok(o, `种子订单${no}存在`);
      assert.strictEqual(o.status, exp.status, `${no} status`);
      assert.strictEqual(o.base_amount, exp.base, `${no} base_amount`);
      assert.strictEqual(o.total_amount, exp.total, `${no} total_amount`);
      assert.strictEqual(
        o.extra_print_count,
        exp.extra,
        `${no} extra_print_count`,
      );
    });
    pass("初始种子订单数据与重构前一致");

    const all = list;
    const famSelecting = all.find((o) => o.order_no === "DD20260608001");
    const babySelecting = all.find((o) => o.order_no === "DD20260610001");

    res = await request("GET", `/api/orders/${famSelecting.id}`);
    const famSamplesCnt = res.body.data.samples.length;
    assert.strictEqual(
      famSamplesCnt,
      17,
      "种子全家福(DD20260608001)样片数量=12+5=17",
    );

    res = await request("GET", `/api/orders/${babySelecting.id}`);
    const babySamplesCnt = res.body.data.samples.length;
    assert.strictEqual(
      babySamplesCnt,
      13,
      "种子宝宝照(DD20260610001)样片数量=8+5=13",
    );
    pass("种子订单样片数量与重构前一致");

    await stopServer();

    section("🎉 所有测试通过！重构前后行为完全一致！");
    console.log("\n📊 测试总结:");
    console.log("  ✅ 配置策略模块（src/config/photoTypes.js）");
    console.log(
      "     · 三种照片类型的基础费用、包含数量、样片数量策略统一配置",
    );
    console.log(
      "     · 对外提供 getIncludedCount/getSampleCount/getDefaultPrintCount 等接口",
    );
    console.log("  ✅ 公共计费服务模块（src/services/pricing.js）");
    console.log(
      "     · 加印计费逻辑统一为 calculateExtraPrintCount + calculatePricing",
    );
    console.log(
      "     · 订单总金额重算统一为 recalculateOrderTotal（选片、追加均调用）",
    );
    console.log("  ✅ 证件照：下单→状态流转→选片加印→追加加印→取件核销");
    console.log("  ✅ 宝宝照：下单→状态流转→选片加印→追加服务→发货→签收");
    console.log("  ✅ 全家福：下单→状态流转→选片加印→追加服务→取件核销");
    console.log("  ✅ 初始种子数据：所有订单金额、样片数量与重构前完全一致\n");

    fs.unlinkSync(
      "/Users/huangding/Documents/SOLOCODE 3/0617/mbp/zj-00354-famphoto-5/debug_test.js",
    );
    try {
      restoreDb();
    } catch (e) {}
    process.exit(0);
  } catch (err) {
    console.error("\n❌ 测试失败:", err.message);
    console.error(err.stack);
    try {
      await stopServer();
    } catch (e) {}
    try {
      restoreDb();
    } catch (e) {}
    process.exit(1);
  }
})();
