const express = require("express");
const { db } = require("../db");

const router = express.Router();

router.get("/", (req, res) => {
  const types = db.prepare("SELECT * FROM photo_types ORDER BY id").all();
  res.json({ code: 0, data: types });
});

router.get("/:code", (req, res) => {
  const type = db
    .prepare("SELECT * FROM photo_types WHERE code = ?")
    .get(req.params.code);
  if (!type) {
    return res.status(404).json({ code: 1, message: "照片类型不存在" });
  }
  res.json({ code: 0, data: type });
});

module.exports = router;
