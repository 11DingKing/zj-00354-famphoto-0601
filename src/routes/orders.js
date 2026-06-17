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

function generateOrderNo() {
  const now = new Date();
  const dateStr =
    now.getFullYear().toString() +
    (now.getMonth() + 1).toString().padStart(2, "0") +
    now.getDate().toString().padStart(2, "0");
  const random = Math.floor(Math.random() * 9000 + 1000);
  return `DD${dateStr}${random}`;
}

function getOrderById(id) {
  const order = db
    .prepare(
      `
    SELECT o.*, pt.name as photo_type_name, pt.extra_print_price,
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

function calculateAmount(photoTypeCode, detail) {
  const pt = db
    .prepare("SELECT * FROM photo_types WHERE code = ?")
    .get(photoTypeCode);
  if (!pt) return { baseAmount: 0, extraPrintPrice: 0 };

  let baseAmount = pt.base_cost;
  if (detail) {
    baseAmount += (detail.album_price || 0) + (detail.frame_price || 0);
  }
  return { baseAmount, extraPrintPrice: pt.extra_print_price };
}

router.get("/", (req, res) => {
  const {
    status,
    photo_type_code,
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
  if (keyword) {
    where.push(
      "(o.customer_name LIKE ? OR o.customer_phone LIKE ? OR o.order_no LIKE ?)",
    );
    params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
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

  const pt = db
    .prepare("SELECT * FROM photo_types WHERE code = ?")
    .get(photo_type_code);
  if (!pt) {
    return res.status(400).json({ code: 1, message: "照片类型不存在" });
  }

  const { baseAmount } = calculateAmount(photo_type_code, detail);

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

    const d = detail || {};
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
    if (status === "delivered") {
      sets += ", delivery_date = datetime('now', 'localtime')";
    }

    db.prepare(`UPDATE orders SET status = ?, ${sets} WHERE id = ?`).run(
      ...params,
      orderId,
    );

    db.prepare(
      `
      INSERT INTO order_logs (order_id, from_status, to_status, remark)
      VALUES (?, ?, ?, ?)
    `,
    ).run(orderId, order.status, status, remark || null);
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

  if (order.status !== "selecting" && order.status !== "producing") {
    return res.status(400).json({ code: 1, message: "当前状态不可选片" });
  }

  const includedCount = order.photo_type_code === "id_photo" ? 1 : 6;
  const extraPrintPrice = order.extra_print_price;

  const tx = db.transaction(() => {
    let totalSelected = 0;
    let extraPrintCount = 0;

    selections.forEach((sel) => {
      db.prepare(
        "UPDATE sample_photos SET is_selected = ?, print_count = ? WHERE id = ? AND order_id = ?",
      ).run(sel.selected ? 1 : 0, sel.print_count || 0, sel.id, orderId);

      if (sel.selected) {
        totalSelected++;
        if (sel.print_count > 1) {
          extraPrintCount += sel.print_count - 1;
        }
      }
    });

    const extraPhotos = Math.max(0, totalSelected - includedCount);
    const totalExtraCount = extraPhotos + extraPrintCount;
    const extraAmount = totalExtraCount * extraPrintPrice;
    const totalAmount = order.base_amount + extraAmount;

    db.prepare(
      `
      UPDATE orders SET extra_print_count = ?, extra_amount = ?, total_amount = ?,
        updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `,
    ).run(totalExtraCount, extraAmount, totalAmount, orderId);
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

  if (order.status !== "selecting" && order.status !== "producing") {
    return res.status(400).json({ code: 1, message: "当前状态不可追加服务" });
  }

  const tx = db.transaction(() => {
    let addExtraCount = 0;
    let addAlbumPrice = 0;
    let addFramePrice = 0;

    if (extra_items) {
      if (extra_items.extra_print_count) {
        addExtraCount = extra_items.extra_print_count;
      }
      if (extra_items.album_price) {
        addAlbumPrice = extra_items.album_price;
        db.prepare(
          "UPDATE order_details SET need_album = 1, album_price = album_price + ? WHERE order_id = ?",
        ).run(addAlbumPrice, orderId);
      }
      if (extra_items.frame_price) {
        addFramePrice = extra_items.frame_price;
        db.prepare(
          "UPDATE order_details SET need_frame = 1, frame_price = frame_price + ? WHERE order_id = ?",
        ).run(addFramePrice, orderId);
      }
      if (extra_items.spec_change_price) {
        addAlbumPrice += extra_items.spec_change_price;
      }
    }

    const newExtraCount = order.extra_print_count + addExtraCount;
    const newExtraAmount = newExtraCount * order.extra_print_price;
    const newBaseAmount = order.base_amount + addAlbumPrice + addFramePrice;
    const newTotal = newBaseAmount + newExtraAmount;

    db.prepare(
      `
      UPDATE orders SET
        base_amount = ?, extra_print_count = ?, extra_amount = ?, total_amount = ?,
        updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `,
    ).run(newBaseAmount, newExtraCount, newExtraAmount, newTotal, orderId);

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

  const newPaid = Math.min(order.paid_amount + amount, order.total_amount);

  db.prepare(
    `
    UPDATE orders SET paid_amount = ?, updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `,
  ).run(newPaid, orderId);

  res.json({ code: 0, data: getOrderById(orderId) });
});

module.exports = router;
