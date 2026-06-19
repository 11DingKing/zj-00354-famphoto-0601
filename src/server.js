const express = require("express");
const cors = require("cors");
const bodyParser = require("body-parser");
const path = require("path");
const fs = require("fs");

const { initSchema } = require("./db");
const { seedData } = require("./init");

const photoTypesRouter = require("./routes/photoTypes");
const ordersRouter = require("./routes/orders");
const statisticsRouter = require("./routes/statistics");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

initSchema();
const dataDir = path.join(__dirname, "..", "data");
const dbPath = path.join(dataDir, "famphoto.db");
if (!fs.existsSync(dbPath)) {
  seedData();
}

app.get("/", (req, res) => {
  res.json({
    name: "FamPhoto Backend API",
    version: "1.0.0",
    endpoints: {
      photo_types: "GET /api/photo-types",
      orders: {
        list: "GET /api/orders",
        detail: "GET /api/orders/:id",
        create: "POST /api/orders",
        update_status: "PUT /api/orders/:id/status",
        upload_samples: "POST /api/orders/:id/samples",
        select_photos: "PUT /api/orders/:id/select",
        add_extra: "POST /api/orders/:id/extra",
        pay: "PUT /api/orders/:id/pay",
        ship: "POST /api/orders/:id/ship (寄送订单-标记发货)",
        update_logistics:
          "PUT /api/orders/:id/logistics (寄送订单-更新物流状态)",
        receive: "POST /api/orders/:id/receive (寄送订单-标记签收)",
        generate_pickup_code:
          "POST /api/orders/:id/generate-pickup-code (自取订单-生成取件码)",
        verify_pickup:
          "POST /api/orders/:id/verify-pickup (自取订单-凭码核销取件)",
      },
      statistics: {
        overview: "GET /api/statistics/overview (含交付方式占比与平均交付天数)",
        by_type: "GET /api/statistics/by-type",
        by_month: "GET /api/statistics/by-month",
        by_type_month: "GET /api/statistics/by-type-month",
        delivery:
          "GET /api/statistics/delivery (交付方式占比、平均交付时长、物流/取件进度分布)",
      },
    },
  });
});

app.use("/api/photo-types", photoTypesRouter);
app.use("/api/orders", ordersRouter);
app.use("/api/statistics", statisticsRouter);

app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ code: 1, message: err.message || "服务器内部错误" });
});

app.listen(PORT, () => {
  console.log(`\n影楼订单管理后端服务已启动`);
  console.log(`运行地址: http://localhost:${PORT}`);
  console.log(`API 文档:   http://localhost:${PORT}/`);
  console.log(``);
});
