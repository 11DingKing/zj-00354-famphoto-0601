const express = require("express");
const { db } = require("../db");

const router = express.Router();

router.get("/overview", (req, res) => {
  const stats = db
    .prepare(
      `
    SELECT
      COUNT(*) as total_orders,
      COALESCE(SUM(total_amount), 0) as total_revenue,
      COALESCE(SUM(paid_amount), 0) as total_paid,
      COALESCE(SUM(extra_print_count), 0) as total_extra_prints,
      COALESCE(AVG(total_amount), 0) as avg_order_value
    FROM orders
  `,
    )
    .get();

  const statusCounts = db
    .prepare(
      `
    SELECT status, COUNT(*) as count
    FROM orders
    GROUP BY status
    ORDER BY status
  `,
    )
    .all();

  const typeCounts = db
    .prepare(
      `
    SELECT o.photo_type_code, pt.name, COUNT(*) as count,
      COALESCE(SUM(o.total_amount), 0) as revenue
    FROM orders o
    LEFT JOIN photo_types pt ON o.photo_type_code = pt.code
    GROUP BY o.photo_type_code
    ORDER BY count DESC
  `,
    )
    .all();

  const deliveryStats = db
    .prepare(
      `
    SELECT
      delivery_method,
      COUNT(*) as count,
      ROUND(CAST(COUNT(*) AS REAL) / CAST((SELECT COUNT(*) FROM orders) AS REAL) * 100, 2) as percentage
    FROM orders
    GROUP BY delivery_method
  `,
    )
    .all();

  const deliveryDurationStats = db
    .prepare(
      `
    SELECT
      COUNT(*) as completed_count,
      COALESCE(ROUND(AVG(
        CAST(julianday(COALESCE(delivery_date, picked_up_at, received_at)) AS REAL)
        - CAST(julianday(created_at) AS REAL)
      ), 2), 0) as avg_delivery_days,
      COALESCE(ROUND(AVG(CASE WHEN delivery_method = 'pickup' THEN
        CAST(julianday(COALESCE(delivery_date, picked_up_at)) AS REAL)
        - CAST(julianday(created_at) AS REAL)
      END), 2), 0) as avg_pickup_days,
      COALESCE(ROUND(AVG(CASE WHEN delivery_method = 'delivery' THEN
        CAST(julianday(COALESCE(delivery_date, received_at)) AS REAL)
        - CAST(julianday(created_at) AS REAL)
      END), 2), 0) as avg_shipping_days
    FROM orders
    WHERE status = 'delivered'
  `,
    )
    .get();

  res.json({
    code: 0,
    data: {
      summary: stats,
      by_status: statusCounts,
      by_type: typeCounts,
      delivery_method: deliveryStats,
      delivery_duration: deliveryDurationStats,
    },
  });
});

router.get("/by-type", (req, res) => {
  const { start_date, end_date } = req.query;

  let where = [];
  let params = [];

  if (start_date) {
    where.push("DATE(o.created_at) >= DATE(?)");
    params.push(start_date);
  }
  if (end_date) {
    where.push("DATE(o.created_at) <= DATE(?)");
    params.push(end_date);
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const result = db
    .prepare(
      `
    SELECT
      o.photo_type_code,
      pt.name as type_name,
      COUNT(*) as order_count,
      COALESCE(SUM(o.total_amount), 0) as total_revenue,
      COALESCE(AVG(o.total_amount), 0) as avg_price,
      COALESCE(SUM(o.extra_print_count), 0) as total_extra_prints,
      ROUND(
        CAST(COALESCE(SUM(CASE WHEN o.extra_print_count > 0 THEN 1 ELSE 0 END), 0) AS REAL)
        / CAST(COUNT(*) AS REAL) * 100, 2
      ) as extra_print_rate
    FROM orders o
    LEFT JOIN photo_types pt ON o.photo_type_code = pt.code
    ${whereSql}
    GROUP BY o.photo_type_code
    ORDER BY order_count DESC
  `,
    )
    .all(...params);

  res.json({ code: 0, data: result });
});

router.get("/by-month", (req, res) => {
  const { year } = req.query;
  const targetYear = year || new Date().getFullYear();

  const result = db
    .prepare(
      `
    SELECT
      strftime('%Y-%m', o.created_at) as month,
      COUNT(*) as order_count,
      COALESCE(SUM(o.total_amount), 0) as total_revenue,
      COALESCE(AVG(o.total_amount), 0) as avg_price,
      COALESCE(SUM(o.extra_print_count), 0) as total_extra_prints,
      ROUND(
        CAST(COALESCE(SUM(CASE WHEN o.extra_print_count > 0 THEN 1 ELSE 0 END), 0) AS REAL)
        / CAST(COUNT(*) AS REAL) * 100, 2
      ) as extra_print_rate
    FROM orders o
    WHERE strftime('%Y', o.created_at) = ?
    GROUP BY strftime('%Y-%m', o.created_at)
    ORDER BY month
  `,
    )
    .all(targetYear.toString());

  res.json({ code: 0, data: result });
});

router.get("/by-type-month", (req, res) => {
  const { year } = req.query;
  const targetYear = year || new Date().getFullYear();

  const result = db
    .prepare(
      `
    SELECT
      strftime('%Y-%m', o.created_at) as month,
      o.photo_type_code,
      pt.name as type_name,
      COUNT(*) as order_count,
      COALESCE(SUM(o.total_amount), 0) as total_revenue,
      COALESCE(AVG(o.total_amount), 0) as avg_price,
      COALESCE(SUM(o.extra_print_count), 0) as total_extra_prints
    FROM orders o
    LEFT JOIN photo_types pt ON o.photo_type_code = pt.code
    WHERE strftime('%Y', o.created_at) = ?
    GROUP BY strftime('%Y-%m', o.created_at), o.photo_type_code
    ORDER BY month, order_count DESC
  `,
    )
    .all(targetYear.toString());

  res.json({ code: 0, data: result });
});

router.get("/delivery", (req, res) => {
  const { start_date, end_date } = req.query;

  let where = [];
  let params = [];

  if (start_date) {
    where.push("DATE(created_at) >= DATE(?)");
    params.push(start_date);
  }
  if (end_date) {
    where.push("DATE(created_at) <= DATE(?)");
    params.push(end_date);
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const deliveryMethod = db
    .prepare(
      `
    SELECT
      delivery_method,
      COUNT(*) as order_count,
      ROUND(CAST(COUNT(*) AS REAL) / CAST((SELECT COUNT(*) FROM orders ${whereSql}) AS REAL) * 100, 2) as percentage,
      COALESCE(SUM(total_amount), 0) as total_revenue
    FROM orders
    ${whereSql}
    GROUP BY delivery_method
    ORDER BY order_count DESC
  `,
    )
    .all(...params);

  const deliveryWhere = [...where];
  const deliveryParams = [...params];
  deliveryWhere.push("status = 'delivered'");
  const deliveryWhereSql = `WHERE ${deliveryWhere.join(" AND ")}`;

  const deliveryDuration = db
    .prepare(
      `
    SELECT
      COUNT(*) as completed_count,
      COALESCE(ROUND(AVG(
        CAST(julianday(COALESCE(delivery_date, picked_up_at, received_at)) AS REAL)
        - CAST(julianday(created_at) AS REAL)
      ), 2), 0) as avg_total_days,
      COALESCE(ROUND(AVG(CASE WHEN delivery_method = 'pickup' THEN
        CAST(julianday(COALESCE(delivery_date, picked_up_at)) AS REAL)
        - CAST(julianday(created_at) AS REAL)
      END), 2), 0) as avg_pickup_days,
      COALESCE(ROUND(AVG(CASE WHEN delivery_method = 'delivery' THEN
        CAST(julianday(COALESCE(delivery_date, received_at)) AS REAL)
        - CAST(julianday(created_at) AS REAL)
      END), 2), 0) as avg_shipping_days,
      COALESCE(ROUND(AVG(CASE WHEN delivery_method = 'delivery' AND shipped_at IS NOT NULL THEN
        CAST(julianday(COALESCE(delivery_date, received_at)) AS REAL)
        - CAST(julianday(shipped_at) AS REAL)
      END), 2), 0) as avg_transit_days
    FROM orders
    ${deliveryWhereSql}
  `,
    )
    .get(...deliveryParams);

  const logisticsBreakdown = db
    .prepare(
      `
    SELECT
      logistics_status,
      COUNT(*) as count
    FROM orders
    WHERE delivery_method = 'delivery'
    ${whereSql !== "" ? "AND " + whereSql.replace("WHERE ", "") : ""}
    GROUP BY logistics_status
  `,
    )
    .all(...params);

  const pickupBreakdown = db
    .prepare(
      `
    SELECT
      CASE
        WHEN status = 'delivered' THEN 'picked_up'
        WHEN pickup_code IS NOT NULL THEN 'pending_pickup'
        ELSE 'not_ready'
      END as pickup_status,
      COUNT(*) as count
    FROM orders
    WHERE delivery_method = 'pickup'
    ${whereSql !== "" ? "AND " + whereSql.replace("WHERE ", "") : ""}
    GROUP BY pickup_status
  `,
    )
    .all(...params);

  res.json({
    code: 0,
    data: {
      by_method: deliveryMethod,
      duration: deliveryDuration,
      logistics_breakdown: logisticsBreakdown,
      pickup_breakdown: pickupBreakdown,
    },
  });
});

module.exports = router;
