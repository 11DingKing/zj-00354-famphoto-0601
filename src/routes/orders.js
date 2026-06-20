const express = require("express");
const { db } = require("../db");

const router = express.Router();

const VALID_STATUSES = [
  "ordered",
  "to_shoot",
  "selecting",
  "producing",
  "to_pickup",
  "delivered",
];
const STATUS_FLOW = {
  ordered: ["to_shoot"],
  to_shoot: ["selecting"],
  selecting: ["producing"],
  producing: ["to_pickup"],
  to_pickup: ["delivered"],
  delivered: [],
};

const VALID_LOGISTICS_STATUSES = [
  "pending",
  "shipped",
  "in_transit",
  "delivered",
];

function generateOrderNo() {
  const now = new Date();
  const dateStr =
    now.getFullYear().toString() +
    (now.getMonth() + 1).toString().padStart(2, "0") +
    now.getDate().toString().padStart(2, "0");
  const random = Math.floor(Math.random() * 9000 + 1000);
  return `DD${dateStr}${random}`;
}

function generatePickupCode() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function getOrderById(id) {
  const order = db
    .prepare(
      `
    SELECT o.*, pt.name as photo_type_name, pt.base_cost, pt.extra_print_price, pt.included_count,
      od.spec, od.bg_color, od.print_copies, od.people_count, od.outfit_count,
      od.need_album, od.need_frame, od.album_price, od.frame_price
    FROM orders o
    LEFT JOIN photo_types pt ON o.photo_type_code = pt.code
    LEFT JOIN order_details od ON o.id = od.order_id
    WHERE o.id = ?
  `,
    )
    .get(id);
  return order;
}

function recalculateOrderTotal(orderId) {
  const order = getOrderById(orderId);
  if (!order) return;

  const baseAmount =
    order.base_cost + (order.album_price || 0) + (order.frame_price || 0);

  const samples = db
    .prepare("SELECT * FROM sample_photos WHERE order_id = ?")
    .all(orderId);

  const includedCount = order.included_count || 0;
  let selectedCount = 0;
  let extraPrintFromSelection = 0;

  samples.forEach((s) => {
    if (s.is_selected) {
      selectedCount++;
      if (s.print_count > 1) {
        extraPrintFromSelection += s.print_count - 1;
      }
    }
  });

  const selectionExtra = Math.max(0, selectedCount - includedCount);
  const selectionExtraCount = selectionExtra + extraPrintFromSelection;
  const manualExtra = order.manual_extra_count || 0;
  const totalExtraCount = selectionExtraCount + manualExtra;
  const extraAmount = totalExtraCount * order.extra_print_price;
  const totalAmount = baseAmount + extraAmount;

  let paidAmount = order.paid_amount;
  if (paidAmount > totalAmount) {
    paidAmount = totalAmount;
  }

  db.prepare(
    `
    UPDATE orders SET
      base_amount = ?, extra_print_count = ?, extra_amount = ?, total_amount = ?,
      paid_amount = ?, updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `,
  ).run(
    baseAmount,
    totalExtraCount,
    extraAmount,
    totalAmount,
    paidAmount,
    orderId,
  );
}

router.get("/", (req, res) => {
  const {
    status,
    photo_type_code,
    delivery_method,
    keyword,
    page = 1,
    page_size = 20,
  } = req.query;
  const offset = (page - 1) * page_size;

  let where = [];
  let params = [];

  if (status) {
    where.push("o.status = ?");
    params.push(status);
  }
  if (photo_type_code) {
    where.push("o.photo_type_code = ?");
    params.push(photo_type_code);
  }
  if (delivery_method) {
    where.push("o.delivery_method = ?");
    params.push(delivery_method);
  }
  if (keyword) {
    where.push(
      "(o.customer_name LIKE ? OR o.customer_phone LIKE ? OR o.order_no LIKE ? OR o.pickup_code LIKE ? OR o.tracking_no LIKE ?)",
    );
    params.push(
      `%${keyword}%`,
      `%${keyword}%`,
      `%${keyword}%`,
      `%${keyword}%`,
      `%${keyword}%`,
    );
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const total = db
    .prepare(`SELECT COUNT(*) as cnt FROM orders o ${whereSql}`)
    .get(...params).cnt;

  const orders = db
    .prepare(
      `
    SELECT o.*, pt.name as photo_type_name
    FROM orders o
    LEFT JOIN photo_types pt ON o.photo_type_code = pt.code
    ${whereSql}
    ORDER BY o.created_at DESC
    LIMIT ? OFFSET ?
  `,
    )
    .all(...params, parseInt(page_size), parseInt(offset));

  res.json({
    code: 0,
    data: {
      list: orders,
      total,
      page: parseInt(page),
      page_size: parseInt(page_size),
    },
  });
});

router.get("/:id", (req, res) => {
  const order = getOrderById(req.params.id);
  if (!order) {
    return res.status(404).json({ code: 1, message: "订单不存在" });
  }

  const samples = db
    .prepare("SELECT * FROM sample_photos WHERE order_id = ? ORDER BY id")
    .all(req.params.id);
  const logs = db
    .prepare("SELECT * FROM order_logs WHERE order_id = ? ORDER BY created_at")
    .all(req.params.id);

  res.json({ code: 0, data: { ...order, samples, logs } });
});

router.post("/", (req, res) => {
  const {
    customer_name,
    customer_phone,
    photo_type_code,
    delivery_method,
    delivery_address,
    shooting_date,
    remark,
    detail,
  } = req.body;

  if (!customer_name || !customer_phone || !photo_type_code) {
    return res.status(400).json({ code: 1, message: "缺少必要参数" });
  }

  if (delivery_method === "delivery" && !delivery_address) {
    return res
      .status(400)
      .json({ code: 1, message: "寄送订单必须填写寄送地址" });
  }

  const pt = db
    .prepare("SELECT * FROM photo_types WHERE code = ?")
    .get(photo_type_code);
  if (!pt) {
    return res.status(400).json({ code: 1, message: "照片类型不存在" });
  }

  const d = detail || {};
  const baseAmount = pt.base_cost + (d.album_price || 0) + (d.frame_price || 0);

  const tx = db.transaction(() => {
    const orderNo = generateOrderNo();
    const info = db
      .prepare(
        `
      INSERT INTO orders (order_no, customer_name, customer_phone, photo_type_code, status,
        base_amount, extra_print_count, extra_amount, total_amount, paid_amount,
        delivery_method, delivery_address, shooting_date, remark)
      VALUES (?, ?, ?, ?, 'ordered', ?, 0, 0, ?, 0, ?, ?, ?, ?)
    `,
      )
      .run(
        orderNo,
        customer_name,
        customer_phone,
        photo_type_code,
        baseAmount,
        baseAmount,
        delivery_method || "pickup",
        delivery_address || null,
        shooting_date || null,
        remark || "",
      );

    const orderId = info.lastInsertRowid;

    db.prepare(
      `
      INSERT INTO order_details (order_id, spec, bg_color, print_copies,
        people_count, outfit_count, need_album, need_frame, album_price, frame_price)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      orderId,
      d.spec || null,
      d.bg_color || null,
      d.print_copies || null,
      d.people_count || null,
      d.outfit_count || null,
      d.need_album ? 1 : 0,
      d.need_frame ? 1 : 0,
      d.album_price || 0,
      d.frame_price || 0,
    );

    db.prepare(
      `
      INSERT INTO order_logs (order_id, from_status, to_status, remark)
      VALUES (?, NULL, 'ordered', '创建订单')
    `,
    ).run(orderId);

    return orderId;
  });

  try {
    const orderId = tx();
    const order = getOrderById(orderId);
    res.json({ code: 0, data: order });
  } catch (e) {
    res.status(500).json({ code: 1, message: e.message });
  }
});

router.put("/:id/status", (req, res) => {
  const { status, remark } = req.body;
  const orderId = req.params.id;

  if (!VALID_STATUSES.includes(status)) {
    return res.status(400).json({ code: 1, message: "无效的订单状态" });
  }

  const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId);
  if (!order) {
    return res.status(404).json({ code: 1, message: "订单不存在" });
  }

  if (status === order.status) {
    return res.json({ code: 0, data: getOrderById(orderId) });
  }

  if (!STATUS_FLOW[order.status].includes(status)) {
    return res.status(400).json({
      code: 1,
      message: `状态不能从 ${order.status} 直接变更为 ${status}，允许的状态: ${STATUS_FLOW[order.status].join(", ")}`,
    });
  }

  const tx = db.transaction(() => {
    let sets = "updated_at = datetime('now', 'localtime')";
    const params = [status];

    if (status === "to_pickup") {
      if (order.delivery_method === "pickup") {
        const pickupCode = order.pickup_code || generatePickupCode();
        sets += ", pickup_code = ?, logistics_status = 'pending'";
        params.push(pickupCode);
        db.prepare(
          `INSERT INTO order_logs (order_id, from_status, to_status, remark)
           VALUES (?, ?, ?, ?)`,
        ).run(
          orderId,
          order.status,
          status,
          `产品制作完成，生成取件码：${pickupCode}`,
        );
      } else {
        sets += ", logistics_status = 'pending'";
        db.prepare(
          `INSERT INTO order_logs (order_id, from_status, to_status, remark)
           VALUES (?, ?, ?, ?)`,
        ).run(orderId, order.status, status, "产品制作完成，待发货");
      }
    } else if (status === "delivered") {
      sets += ", delivery_date = datetime('now', 'localtime')";
      if (order.delivery_method === "pickup") {
        sets += ", picked_up_at = datetime('now', 'localtime')";
      } else {
        sets +=
          ", logistics_status = 'delivered', received_at = datetime('now', 'localtime')";
      }
      db.prepare(
        `INSERT INTO order_logs (order_id, from_status, to_status, remark)
         VALUES (?, ?, ?, ?)`,
      ).run(
        orderId,
        order.status,
        status,
        remark ||
          (order.delivery_method === "pickup" ? "客户已取件" : "客户已签收"),
      );
    } else {
      db.prepare(
        `INSERT INTO order_logs (order_id, from_status, to_status, remark)
         VALUES (?, ?, ?, ?)`,
      ).run(orderId, order.status, status, remark || null);
    }

    db.prepare(`UPDATE orders SET status = ?, ${sets} WHERE id = ?`).run(
      ...params,
      orderId,
    );
  });

  try {
    tx();
    res.json({ code: 0, data: getOrderById(orderId) });
  } catch (e) {
    res.status(500).json({ code: 1, message: e.message });
  }
});

router.post("/:id/ship", (req, res) => {
  const { tracking_no, shipping_company, remark } = req.body;
  const orderId = req.params.id;

  const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId);
  if (!order) {
    return res.status(404).json({ code: 1, message: "订单不存在" });
  }

  if (order.delivery_method !== "delivery") {
    return res.status(400).json({ code: 1, message: "仅寄送订单可标记发货" });
  }

  if (order.status !== "to_pickup") {
    return res
      .status(400)
      .json({ code: 1, message: "当前订单状态不可发货，请先确认产品制作完成" });
  }

  if (!tracking_no || !shipping_company) {
    return res
      .status(400)
      .json({ code: 1, message: "快递单号和快递公司为必填项" });
  }

  const tx = db.transaction(() => {
    db.prepare(
      `
      UPDATE orders SET
        tracking_no = ?,
        shipping_company = ?,
        logistics_status = 'shipped',
        shipped_at = datetime('now', 'localtime'),
        updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `,
    ).run(tracking_no, shipping_company, orderId);

    db.prepare(
      `
      INSERT INTO order_logs (order_id, from_status, to_status, remark)
      VALUES (?, ?, ?, ?)
    `,
    ).run(
      orderId,
      order.status,
      order.status,
      remark || `已发货：${shipping_company}，单号：${tracking_no}`,
    );
  });

  try {
    tx();
    res.json({ code: 0, data: getOrderById(orderId) });
  } catch (e) {
    res.status(500).json({ code: 1, message: e.message });
  }
});

router.put("/:id/logistics", (req, res) => {
  const { logistics_status, remark } = req.body;
  const orderId = req.params.id;

  if (!VALID_LOGISTICS_STATUSES.includes(logistics_status)) {
    return res.status(400).json({ code: 1, message: "无效的物流状态" });
  }

  const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId);
  if (!order) {
    return res.status(404).json({ code: 1, message: "订单不存在" });
  }

  if (order.delivery_method !== "delivery") {
    return res.status(400).json({ code: 1, message: "仅寄送订单有物流状态" });
  }

  const tx = db.transaction(() => {
    let sets =
      "logistics_status = ?, updated_at = datetime('now', 'localtime')";
    const params = [logistics_status];

    if (logistics_status === "delivered") {
      sets +=
        ", received_at = datetime('now', 'localtime'), status = 'delivered', delivery_date = datetime('now', 'localtime')";
    }

    db.prepare(`UPDATE orders SET ${sets} WHERE id = ?`).run(
      ...params,
      orderId,
    );

    const statusLabel = {
      pending: "待发货",
      shipped: "已发货",
      in_transit: "运输中",
      delivered: "已签收",
    };

    db.prepare(
      `
      INSERT INTO order_logs (order_id, from_status, to_status, remark)
      VALUES (?, ?, ?, ?)
    `,
    ).run(
      orderId,
      order.status,
      logistics_status === "delivered" ? "delivered" : order.status,
      remark || `物流状态更新为：${statusLabel[logistics_status]}`,
    );
  });

  try {
    tx();
    res.json({ code: 0, data: getOrderById(orderId) });
  } catch (e) {
    res.status(500).json({ code: 1, message: e.message });
  }
});

router.post("/:id/receive", (req, res) => {
  const { remark } = req.body;
  const orderId = req.params.id;

  const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId);
  if (!order) {
    return res.status(404).json({ code: 1, message: "订单不存在" });
  }

  if (order.delivery_method !== "delivery") {
    return res.status(400).json({ code: 1, message: "仅寄送订单可标记签收" });
  }

  if (order.logistics_status === "pending") {
    return res
      .status(400)
      .json({ code: 1, message: "该订单尚未发货，无法签收" });
  }

  if (order.status === "delivered") {
    return res.json({ code: 0, data: getOrderById(orderId) });
  }

  const tx = db.transaction(() => {
    db.prepare(
      `
      UPDATE orders SET
        status = 'delivered',
        logistics_status = 'delivered',
        received_at = datetime('now', 'localtime'),
        delivery_date = datetime('now', 'localtime'),
        updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `,
    ).run(orderId);

    db.prepare(
      `
      INSERT INTO order_logs (order_id, from_status, to_status, remark)
      VALUES (?, ?, ?, ?)
    `,
    ).run(orderId, order.status, "delivered", remark || "客户已签收");
  });

  try {
    tx();
    res.json({ code: 0, data: getOrderById(orderId) });
  } catch (e) {
    res.status(500).json({ code: 1, message: e.message });
  }
});

router.post("/:id/generate-pickup-code", (req, res) => {
  const orderId = req.params.id;

  const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId);
  if (!order) {
    return res.status(404).json({ code: 1, message: "订单不存在" });
  }

  if (order.delivery_method !== "pickup") {
    return res.status(400).json({ code: 1, message: "仅自取订单可生成取件码" });
  }

  if (order.status !== "to_pickup" && order.status !== "producing") {
    return res.status(400).json({ code: 1, message: "当前状态不可生成取件码" });
  }

  if (order.status === "delivered") {
    return res
      .status(400)
      .json({ code: 1, message: "订单已完成，无需生成取件码" });
  }

  const pickupCode = generatePickupCode();

  const tx = db.transaction(() => {
    db.prepare(
      `
      UPDATE orders SET
        pickup_code = ?,
        updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `,
    ).run(pickupCode, orderId);

    db.prepare(
      `
      INSERT INTO order_logs (order_id, from_status, to_status, remark)
      VALUES (?, ?, ?, ?)
    `,
    ).run(orderId, order.status, order.status, `生成取件码：${pickupCode}`);
  });

  try {
    tx();
    res.json({
      code: 0,
      data: { pickup_code: pickupCode, order: getOrderById(orderId) },
    });
  } catch (e) {
    res.status(500).json({ code: 1, message: e.message });
  }
});

router.post("/:id/verify-pickup", (req, res) => {
  const { pickup_code, remark } = req.body;
  const orderId = req.params.id;

  const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId);
  if (!order) {
    return res.status(404).json({ code: 1, message: "订单不存在" });
  }

  if (order.delivery_method !== "pickup") {
    return res.status(400).json({ code: 1, message: "仅自取订单可核销取件" });
  }

  if (order.status === "delivered") {
    return res.json({ code: 0, data: getOrderById(orderId) });
  }

  if (order.status !== "to_pickup") {
    return res
      .status(400)
      .json({ code: 1, message: "当前订单状态不可取件，请先确认产品制作完成" });
  }

  if (!order.pickup_code) {
    return res.status(400).json({ code: 1, message: "该订单尚未生成取件码" });
  }

  if (!pickup_code || pickup_code !== order.pickup_code) {
    return res.status(400).json({ code: 1, message: "取件码错误" });
  }

  const tx = db.transaction(() => {
    db.prepare(
      `
      UPDATE orders SET
        status = 'delivered',
        picked_up_at = datetime('now', 'localtime'),
        delivery_date = datetime('now', 'localtime'),
        updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `,
    ).run(orderId);

    db.prepare(
      `
      INSERT INTO order_logs (order_id, from_status, to_status, remark)
      VALUES (?, ?, ?, ?)
    `,
    ).run(
      orderId,
      order.status,
      "delivered",
      remark || "取件码核销成功，客户已取件",
    );
  });

  try {
    tx();
    res.json({ code: 0, data: getOrderById(orderId) });
  } catch (e) {
    res.status(500).json({ code: 1, message: e.message });
  }
});

router.post("/:id/samples", (req, res) => {
  const { samples } = req.body;
  const orderId = req.params.id;

  if (!Array.isArray(samples) || samples.length === 0) {
    return res.status(400).json({ code: 1, message: "请上传样片列表" });
  }

  const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId);
  if (!order) {
    return res.status(404).json({ code: 1, message: "订单不存在" });
  }

  const insert = db.prepare(
    "INSERT INTO sample_photos (order_id, photo_url) VALUES (?, ?)",
  );

  const tx = db.transaction(() => {
    samples.forEach((url) => insert.run(orderId, url));
  });

  try {
    tx();
    const result = db
      .prepare("SELECT * FROM sample_photos WHERE order_id = ? ORDER BY id")
      .all(orderId);
    res.json({ code: 0, data: result });
  } catch (e) {
    res.status(500).json({ code: 1, message: e.message });
  }
});

router.put("/:id/select", (req, res) => {
  const { selections } = req.body;
  const orderId = req.params.id;

  if (!Array.isArray(selections)) {
    return res.status(400).json({ code: 1, message: "参数格式错误" });
  }

  const order = getOrderById(orderId);
  if (!order) {
    return res.status(404).json({ code: 1, message: "订单不存在" });
  }

  if (order.status !== "selecting") {
    return res
      .status(400)
      .json({ code: 1, message: "订单已进入制作阶段，不可修改选片加印" });
  }

  const tx = db.transaction(() => {
    selections.forEach((sel) => {
      db.prepare(
        "UPDATE sample_photos SET is_selected = ?, print_count = ? WHERE id = ? AND order_id = ?",
      ).run(sel.selected ? 1 : 0, sel.print_count || 0, sel.id, orderId);
    });

    recalculateOrderTotal(orderId);
  });

  try {
    tx();
    res.json({ code: 0, data: getOrderById(orderId) });
  } catch (e) {
    res.status(500).json({ code: 1, message: e.message });
  }
});

router.post("/:id/extra", (req, res) => {
  const { extra_items, remark } = req.body;
  const orderId = req.params.id;

  const order = getOrderById(orderId);
  if (!order) {
    return res.status(404).json({ code: 1, message: "订单不存在" });
  }

  if (order.status !== "selecting") {
    return res
      .status(400)
      .json({ code: 1, message: "订单已进入制作阶段，不可追加服务" });
  }

  const tx = db.transaction(() => {
    if (extra_items) {
      if (extra_items.extra_print_count) {
        db.prepare(
          "UPDATE orders SET manual_extra_count = manual_extra_count + ? WHERE id = ?",
        ).run(extra_items.extra_print_count, orderId);
      }
      if (extra_items.album_price) {
        db.prepare(
          "UPDATE order_details SET need_album = 1, album_price = album_price + ? WHERE order_id = ?",
        ).run(extra_items.album_price, orderId);
      }
      if (extra_items.frame_price) {
        db.prepare(
          "UPDATE order_details SET need_frame = 1, frame_price = frame_price + ? WHERE order_id = ?",
        ).run(extra_items.frame_price, orderId);
      }
      if (extra_items.spec_change_price) {
        db.prepare(
          "UPDATE order_details SET album_price = album_price + ? WHERE order_id = ?",
        ).run(extra_items.spec_change_price, orderId);
      }
    }

    recalculateOrderTotal(orderId);

    db.prepare(
      `
      INSERT INTO order_logs (order_id, from_status, to_status, remark)
      VALUES (?, ?, ?, ?)
    `,
    ).run(orderId, order.status, order.status, remark || "追加服务/加印");
  });

  try {
    tx();
    res.json({ code: 0, data: getOrderById(orderId) });
  } catch (e) {
    res.status(500).json({ code: 1, message: e.message });
  }
});

router.put("/:id/pay", (req, res) => {
  const { amount } = req.body;
  const orderId = req.params.id;

  if (!amount || amount <= 0) {
    return res.status(400).json({ code: 1, message: "金额无效" });
  }

  const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId);
  if (!order) {
    return res.status(404).json({ code: 1, message: "订单不存在" });
  }

  const remaining = order.total_amount - order.paid_amount;
  if (remaining <= 0) {
    return res
      .status(400)
      .json({ code: 1, message: "订单已全额支付，无需再付" });
  }

  if (amount > remaining) {
    return res.status(400).json({
      code: 1,
      message: `支付金额超出剩余应付，剩余应付：${remaining}`,
    });
  }

  const newPaid = order.paid_amount + amount;

  db.prepare(
    `
    UPDATE orders SET paid_amount = ?, updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `,
  ).run(newPaid, orderId);

  res.json({ code: 0, data: getOrderById(orderId) });
});

module.exports = router;
