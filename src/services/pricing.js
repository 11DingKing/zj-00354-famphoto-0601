const { db } = require("../db");

function getOrderById(orderId) {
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
    .get(orderId);
  return order;
}

function getSamplePhotos(orderId) {
  return db
    .prepare("SELECT * FROM sample_photos WHERE order_id = ?")
    .all(orderId);
}

function calculateExtraPrintCount(samples, includedCount) {
  const inc = includedCount || 0;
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

  const selectionExtra = Math.max(0, selectedCount - inc);
  const selectionExtraCount = selectionExtra + extraPrintFromSelection;

  return {
    selectedCount,
    selectionExtra,
    extraPrintFromSelection,
    selectionExtraCount,
  };
}

function calculatePricing(order, samples) {
  const baseAmount =
    (order.base_cost || 0) +
    (order.album_price || 0) +
    (order.frame_price || 0);

  const includedCount = order.included_count || 0;
  const { selectionExtraCount } = calculateExtraPrintCount(
    samples,
    includedCount,
  );

  const manualExtra = order.manual_extra_count || 0;
  const totalExtraCount = selectionExtraCount + manualExtra;
  const extraAmount = totalExtraCount * (order.extra_print_price || 0);
  const totalAmount = baseAmount + extraAmount;

  let paidAmount = order.paid_amount || 0;
  if (paidAmount > totalAmount) {
    paidAmount = totalAmount;
  }

  return {
    baseAmount,
    selectionExtraCount,
    manualExtra,
    totalExtraCount,
    extraAmount,
    totalAmount,
    paidAmount,
  };
}

function recalculateOrderTotal(orderId) {
  const order = getOrderById(orderId);
  if (!order) return;

  const samples = getSamplePhotos(orderId);
  const { baseAmount, totalExtraCount, extraAmount, totalAmount, paidAmount } =
    calculatePricing(order, samples);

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

  return {
    orderId,
    baseAmount,
    totalExtraCount,
    extraAmount,
    totalAmount,
    paidAmount,
  };
}

module.exports = {
  getOrderById,
  getSamplePhotos,
  calculateExtraPrintCount,
  calculatePricing,
  recalculateOrderTotal,
};
