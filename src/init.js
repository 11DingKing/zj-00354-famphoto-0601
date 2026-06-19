const { db, initSchema } = require("./db");

function seedData() {
  initSchema();

  const photoTypeCount = db
    .prepare("SELECT COUNT(*) as cnt FROM photo_types")
    .get().cnt;
  if (photoTypeCount > 0) {
    console.log("数据已存在，跳过初始化");
    return;
  }

  const insertPhotoType = db.prepare(`
    INSERT INTO photo_types (code, name, base_cost, extra_print_price, included_count, description)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  insertPhotoType.run(
    "id_photo",
    "证件照",
    50,
    15,
    2,
    "黑白/彩色证件照，含标准冲印",
  );
  insertPhotoType.run(
    "baby_photo",
    "宝宝百天照",
    399,
    30,
    8,
    "宝宝百天照套餐，含服装2套",
  );
  insertPhotoType.run(
    "family_photo",
    "全家福",
    599,
    40,
    12,
    "全家福套餐，含服装3套",
  );

  const insertOrder = db.prepare(`
    INSERT INTO orders (order_no, customer_name, customer_phone, photo_type_code, status,
      base_amount, extra_print_count, extra_amount, total_amount, paid_amount,
      delivery_method, shooting_date, remark)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertDetail = db.prepare(`
    INSERT INTO order_details (order_id, spec, bg_color, print_copies,
      people_count, outfit_count, need_album, need_frame, album_price, frame_price)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertSample = db.prepare(`
    INSERT INTO sample_photos (order_id, photo_url, is_selected, print_count)
    VALUES (?, ?, ?, ?)
  `);

  const insertLog = db.prepare(`
    INSERT INTO order_logs (order_id, from_status, to_status, remark)
    VALUES (?, ?, ?, ?)
  `);

  const orders = [
    {
      order_no: "DD20260601001",
      customer_name: "张伟",
      customer_phone: "13800138001",
      photo_type_code: "id_photo",
      status: "ordered",
      base_amount: 50,
      extra_print_count: 0,
      extra_amount: 0,
      total_amount: 50,
      paid_amount: 50,
      delivery_method: "pickup",
      shooting_date: "2026-06-20 10:00",
      remark: "身份证用，要精神一点",
      detail: { spec: "一寸", bg_color: "白色", print_copies: 4 },
    },
    {
      order_no: "DD20260602001",
      customer_name: "李娜",
      customer_phone: "13800138002",
      photo_type_code: "id_photo",
      status: "to_shoot",
      base_amount: 80,
      extra_print_count: 0,
      extra_amount: 0,
      total_amount: 80,
      paid_amount: 80,
      delivery_method: "pickup",
      shooting_date: "2026-06-19 14:30",
      remark: "护照照片",
      detail: { spec: "二寸", bg_color: "蓝色", print_copies: 6 },
    },
    {
      order_no: "DD20260605001",
      customer_name: "王芳",
      customer_phone: "13800138003",
      photo_type_code: "baby_photo",
      status: "to_shoot",
      base_amount: 399,
      extra_print_count: 0,
      extra_amount: 0,
      total_amount: 399,
      paid_amount: 200,
      delivery_method: "delivery",
      shooting_date: "2026-06-18 09:00",
      remark: "宝宝100天纪念",
      detail: {
        people_count: 1,
        outfit_count: 3,
        need_album: 1,
        need_frame: 0,
        album_price: 199,
        frame_price: 0,
      },
    },
    {
      order_no: "DD20260608001",
      customer_name: "刘强",
      customer_phone: "13800138004",
      photo_type_code: "family_photo",
      status: "selecting",
      base_amount: 897,
      extra_print_count: 0,
      extra_amount: 0,
      total_amount: 897,
      paid_amount: 500,
      delivery_method: "pickup",
      shooting_date: "2026-06-15 15:00",
      remark: "父亲节拍的全家福",
      detail: {
        people_count: 5,
        outfit_count: 3,
        need_album: 1,
        need_frame: 1,
        album_price: 199,
        frame_price: 99,
      },
    },
    {
      order_no: "DD20260610001",
      customer_name: "陈静",
      customer_phone: "13800138005",
      photo_type_code: "baby_photo",
      status: "selecting",
      base_amount: 399,
      extra_print_count: 0,
      extra_amount: 0,
      total_amount: 399,
      paid_amount: 399,
      delivery_method: "pickup",
      shooting_date: "2026-06-16 10:30",
      remark: "",
      detail: {
        people_count: 1,
        outfit_count: 2,
        need_album: 0,
        need_frame: 0,
        album_price: 0,
        frame_price: 0,
      },
    },
    {
      order_no: "DD20260612001",
      customer_name: "赵磊",
      customer_phone: "13800138006",
      photo_type_code: "id_photo",
      status: "producing",
      base_amount: 50,
      extra_print_count: 7,
      extra_amount: 105,
      total_amount: 155,
      paid_amount: 155,
      delivery_method: "pickup",
      shooting_date: "2026-06-14 11:00",
      remark: "简历用证件照",
      detail: { spec: "一寸", bg_color: "白色", print_copies: 8 },
    },
    {
      order_no: "DD20260613001",
      customer_name: "孙丽",
      customer_phone: "13800138007",
      photo_type_code: "family_photo",
      status: "producing",
      base_amount: 798,
      extra_print_count: 5,
      extra_amount: 200,
      total_amount: 998,
      paid_amount: 998,
      delivery_method: "delivery",
      shooting_date: "2026-06-13 14:00",
      remark: "结婚十周年纪念",
      detail: {
        people_count: 3,
        outfit_count: 4,
        need_album: 1,
        need_frame: 0,
        album_price: 199,
        frame_price: 0,
      },
    },
    {
      order_no: "DD20260615001",
      customer_name: "周杰",
      customer_phone: "13800138008",
      photo_type_code: "baby_photo",
      status: "to_pickup",
      base_amount: 478,
      extra_print_count: 8,
      extra_amount: 240,
      total_amount: 718,
      paid_amount: 718,
      delivery_method: "pickup",
      shooting_date: "2026-06-12 09:30",
      remark: "宝宝半岁照",
      detail: {
        people_count: 1,
        outfit_count: 3,
        need_album: 0,
        need_frame: 1,
        album_price: 0,
        frame_price: 79,
      },
    },
    {
      order_no: "DD20260601002",
      customer_name: "吴敏",
      customer_phone: "13800138009",
      photo_type_code: "id_photo",
      status: "delivered",
      base_amount: 50,
      extra_print_count: 0,
      extra_amount: 0,
      total_amount: 50,
      paid_amount: 50,
      delivery_method: "pickup",
      shooting_date: "2026-06-03 10:00",
      delivery_date: "2026-06-04",
      remark: "",
      detail: { spec: "一寸", bg_color: "红色", print_copies: 4 },
    },
    {
      order_no: "DD20260603001",
      customer_name: "郑涛",
      customer_phone: "13800138010",
      photo_type_code: "family_photo",
      status: "delivered",
      base_amount: 897,
      extra_print_count: 10,
      extra_amount: 400,
      total_amount: 1297,
      paid_amount: 1297,
      delivery_method: "delivery",
      shooting_date: "2026-06-05 15:00",
      delivery_date: "2026-06-10",
      remark: "祖孙三代全家福",
      detail: {
        people_count: 7,
        outfit_count: 3,
        need_album: 1,
        need_frame: 1,
        album_price: 199,
        frame_price: 99,
      },
    },
  ];

  const statusFlow = {
    ordered: [],
    to_shoot: [["ordered", "to_shoot"]],
    selecting: [
      ["ordered", "to_shoot"],
      ["to_shoot", "selecting"],
    ],
    producing: [
      ["ordered", "to_shoot"],
      ["to_shoot", "selecting"],
      ["selecting", "producing"],
    ],
    to_pickup: [
      ["ordered", "to_shoot"],
      ["to_shoot", "selecting"],
      ["selecting", "producing"],
      ["producing", "to_pickup"],
    ],
    delivered: [
      ["ordered", "to_shoot"],
      ["to_shoot", "selecting"],
      ["selecting", "producing"],
      ["producing", "to_pickup"],
      ["to_pickup", "delivered"],
    ],
  };

  orders.forEach((order, idx) => {
    const info = insertOrder.run(
      order.order_no,
      order.customer_name,
      order.customer_phone,
      order.photo_type_code,
      order.status,
      order.base_amount,
      order.extra_print_count,
      order.extra_amount,
      order.total_amount,
      order.paid_amount,
      order.delivery_method,
      order.shooting_date,
      order.remark,
    );
    const orderId = info.lastInsertRowid;

    const d = order.detail;
    insertDetail.run(
      orderId,
      d.spec || null,
      d.bg_color || null,
      d.print_copies || null,
      d.people_count || null,
      d.outfit_count || null,
      d.need_album || 0,
      d.need_frame || 0,
      d.album_price || 0,
      d.frame_price || 0,
    );

    if (
      ["selecting", "producing", "to_pickup", "delivered"].includes(
        order.status,
      )
    ) {
      const pt = db
        .prepare("SELECT included_count FROM photo_types WHERE code = ?")
        .get(order.photo_type_code);
      const includedCount = pt ? pt.included_count : 0;
      const sampleCount =
        order.photo_type_code === "id_photo" ? 3 : includedCount + 5;
      for (let i = 1; i <= sampleCount; i++) {
        const isSelected = i <= includedCount;
        insertSample.run(
          orderId,
          `/samples/order_${orderId}_${i}.jpg`,
          isSelected ? 1 : 0,
          isSelected
            ? order.photo_type_code === "id_photo"
              ? d.print_copies || 4
              : 1
            : 0,
        );
      }
    }

    (statusFlow[order.status] || []).forEach(([from, to]) => {
      insertLog.run(orderId, from, to, null);
    });
  });

  console.log("初始化数据完成！");
  console.log(
    `插入 ${db.prepare("SELECT COUNT(*) as cnt FROM photo_types").get().cnt} 种照片类型`,
  );
  console.log(
    `插入 ${db.prepare("SELECT COUNT(*) as cnt FROM orders").get().cnt} 个订单`,
  );
}

if (require.main === module) {
  seedData();
}

module.exports = { seedData };
