const PHOTO_TYPE_CONFIG = {
  id_photo: {
    code: "id_photo",
    name: "证件照",
    base_cost: 50,
    extra_print_price: 15,
    included_count: 2,
    description: "黑白/彩色证件照，含标准冲印",
    sample_count: 3,
    default_print_count_from_detail: true,
    detail_fields: {
      required: ["spec", "bg_color", "print_copies"],
      allowed: ["spec", "bg_color", "print_copies"],
    },
  },
  baby_photo: {
    code: "baby_photo",
    name: "宝宝百天照",
    base_cost: 399,
    extra_print_price: 30,
    included_count: 8,
    description: "宝宝百天照套餐，含服装2套",
    sample_count_offset: 5,
    detail_fields: {
      required: [],
      allowed: ["people_count", "outfit_count", "need_album", "need_frame", "album_price", "frame_price"],
    },
  },
  family_photo: {
    code: "family_photo",
    name: "全家福",
    base_cost: 599,
    extra_print_price: 40,
    included_count: 12,
    description: "全家福套餐，含服装3套",
    sample_count_offset: 5,
    detail_fields: {
      required: [],
      allowed: ["people_count", "outfit_count", "need_album", "need_frame", "album_price", "frame_price"],
    },
  },
};

function getAllPhotoTypes() {
  return Object.values(PHOTO_TYPE_CONFIG);
}

function getPhotoTypeConfig(code) {
  return PHOTO_TYPE_CONFIG[code] || null;
}

function getIncludedCount(code) {
  const cfg = getPhotoTypeConfig(code);
  return cfg ? cfg.included_count : 0;
}

function getSampleCount(code, includedCount) {
  const cfg = getPhotoTypeConfig(code);
  if (!cfg) return includedCount || 0;
  if (cfg.sample_count !== undefined) {
    return cfg.sample_count;
  }
  if (cfg.sample_count_offset !== undefined) {
    return (includedCount || cfg.included_count || 0) + cfg.sample_count_offset;
  }
  return includedCount || cfg.included_count || 0;
}

function getDefaultPrintCount(code, detailFieldValue) {
  const cfg = getPhotoTypeConfig(code);
  if (!cfg) return 1;
  if (cfg.default_print_count_from_detail && detailFieldValue) {
    return detailFieldValue;
  }
  return 1;
}

function getAllIncludedCounts() {
  const result = {};
  Object.entries(PHOTO_TYPE_CONFIG).forEach(([code, cfg]) => {
    result[code] = cfg.included_count;
  });
  return result;
}

module.exports = {
  PHOTO_TYPE_CONFIG,
  getAllPhotoTypes,
  getPhotoTypeConfig,
  getIncludedCount,
  getSampleCount,
  getDefaultPrintCount,
  getAllIncludedCounts,
};
