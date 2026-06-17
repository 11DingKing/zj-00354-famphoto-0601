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

  res.json({
    code: 0,
    data: {
      summary: stats,
      by_status: statusCounts,
      by_type: typeCounts,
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

module.exports = router;
