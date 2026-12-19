
/**
 * Dữ liệu mẫu cho Frontend G1GO-24.
 * Dùng để kiểm thử giao diện trước khi tích hợp API.
 */

export type Condition =
  | "UNKNOWN"
  | "GOOD"
  | "DEGRADED"
  | "BROKEN";

export type Lifecycle =
  | "IN_STOCK"
  | "IN_USE"
  | "RETIRED"
  | "LOST";

export type Asset = {
  id: string;
  asset_code: string;
  asset_name: string;

  parent_category: string;
  category_id: number;
  category_name: string;

  model_id: number;
  model_name: string;
  manufacturer: string;

  serial_number: string | null;

  condition_status: Condition;
  lifecycle_status: Lifecycle;

  location_id: number | null;
  location_name: string | null;
  department_name: string | null;
  custodian_name: string | null;

  specifications: Record<string, string>;

  created_by: string;
  created_at: string;
};

export const conditionLabels: Record<Condition, string> = {
  UNKNOWN: "Chưa đánh giá",
  GOOD: "Bình thường",
  DEGRADED: "Cần kiểm tra",
  BROKEN: "Hư hỏng",
};


export const lifecycleLabels: Record<Lifecycle, string> = {
  IN_STOCK: "Chưa phân bổ",
  IN_USE: "Đang sử dụng",
  RETIRED: "Ngừng sử dụng",
  LOST: "Thất lạc",
};

export const specLabels: Record<string, string> = {
  resolution: "Độ phân giải",
  connection_type: "Phương thức kết nối",
  ip_address: "Địa chỉ IP",
  mac_address: "Địa chỉ MAC",
  codec: "Chuẩn nén hình ảnh",

  detection_type: "Đại lượng / Sự kiện phát hiện",
  detection_range: "Phạm vi phát hiện",
  power_source: "Nguồn cấp / Loại pin",

  transmission_type: "Phương thức truyền / Kết nối chính",
  port_count: "Số cổng kết nối",
  frequency_band: "Băng tần hoạt động",

  storage_capacity: "Dung lượng lưu trữ tổng",
  cpu_model: "Cấu hình CPU",
  ram_size: "Dung lượng RAM",
  channel_or_bay_count: "Số kênh / Số khay",

  auth_method: "Phương thức xác thực chính",
  voltage: "Điện áp hoạt động",
  interface_protocol: "Chuẩn giao tiếp ngoại vi",
};

// Danh mục và thông số kỹ thuật dùng cho bản demo
export const categories = [
  {
    id: 11,
    parent: "Camera giám sát",
    name: "Camera IP",
    specs: [
      "resolution",
      "connection_type",
      "ip_address",
      "mac_address",
      "codec",
    ],
    required: ["resolution", "connection_type"],
  },
  {
    id: 12,
    parent: "Camera giám sát",
    name: "Camera PTZ",
    specs: [
      "resolution",
      "connection_type",
      "ip_address",
      "mac_address",
      "codec",
    ],
    required: ["resolution", "connection_type"],
  },
  {
    id: 13,
    parent: "Camera giám sát",
    name: "Camera nhiệt / thân trụ",
    specs: [
      "resolution",
      "connection_type",
      "ip_address",
      "mac_address",
      "codec",
    ],
    required: ["resolution", "connection_type"],
  },
  {
    id: 21,
    parent: "Cảm biến và thiết bị cảnh báo",
    name: "Cảm biến chuyển động / cửa",
    specs: [
      "detection_type",
      "connection_type",
      "detection_range",
      "power_source",
    ],
    required: ["detection_type", "connection_type"],
  },
  {
    id: 22,
    parent: "Cảm biến và thiết bị cảnh báo",
    name: "Cảm biến khói / nhiệt",
    specs: [
      "detection_type",
      "connection_type",
      "detection_range",
      "power_source",
    ],
    required: ["detection_type", "connection_type"],
  },
  {
    id: 23,
    parent: "Cảm biến và thiết bị cảnh báo",
    name: "Nút nhấn khẩn cấp / Còi báo",
    specs: [
      "detection_type",
      "connection_type",
      "detection_range",
      "power_source",
    ],
    required: ["detection_type", "connection_type"],
  },
  {
    id: 31,
    parent: "Thiết bị truyền tin",
    name: "Switch mạng / PoE Switch",
    specs: [
      "transmission_type",
      "port_count",
      "frequency_band",
      "ip_address",
    ],
    required: ["transmission_type"],
  },
  {
    id: 32,
    parent: "Thiết bị truyền tin",
    name: "Router / Firewall",
    specs: [
      "transmission_type",
      "port_count",
      "frequency_band",
      "ip_address",
    ],
    required: ["transmission_type"],
  },
  {
    id: 33,
    parent: "Thiết bị truyền tin",
    name: "Gateway / Bộ đàm",
    specs: [
      "transmission_type",
      "port_count",
      "frequency_band",
      "ip_address",
    ],
    required: ["transmission_type"],
  },
  {
    id: 41,
    parent: "Máy chủ và thiết bị lưu trữ",
    name: "Máy chủ (Server)",
    specs: [
      "storage_capacity",
      "cpu_model",
      "ram_size",
      "channel_or_bay_count",
    ],
    required: ["storage_capacity"],
  },
  {
    id: 42,
    parent: "Máy chủ và thiết bị lưu trữ",
    name: "Đầu ghi hình (NVR / DVR)",
    specs: [
      "storage_capacity",
      "cpu_model",
      "ram_size",
      "channel_or_bay_count",
    ],
    required: ["storage_capacity"],
  },
  {
    id: 43,
    parent: "Máy chủ và thiết bị lưu trữ",
    name: "Thiết bị lưu trữ (NAS / SAN)",
    specs: [
      "storage_capacity",
      "cpu_model",
      "ram_size",
      "channel_or_bay_count",
    ],
    required: ["storage_capacity"],
  },
  {
    id: 51,
    parent: "Thiết bị an ninh chuyên dụng",
    name: "Thiết bị kiểm soát ra vào (Access Control)",
    specs: [
      "auth_method",
      "voltage",
      "interface_protocol",
    ],
    required: ["auth_method"],
  },
  {
    id: 52,
    parent: "Thiết bị an ninh chuyên dụng",
    name: "Cổng từ / Thiết bị chuyên dụng khác",
    specs: [
      "auth_method",
      "voltage",
      "interface_protocol",
    ],
    required: ["auth_method"],
  },
];

export const baseModels = [
  {
    id: 101,
    categoryId: 11,
    name: "DS-2CD2043G2-I",
    manufacturer: "Hikvision",
  },
  {
    id: 102,
    categoryId: 11,
    name: "Model chung / Chưa xác định",
    manufacturer: "",
  },
  {
    id: 103,
    categoryId: 12,
    name: "SD6CE445XA-HNR",
    manufacturer: "Dahua",
  },
  {
    id: 104,
    categoryId: 12,
    name: "Model chung / Chưa xác định",
    manufacturer: "",
  },
  {
    id: 105,
    categoryId: 13,
    name: "Model chung / Chưa xác định",
    manufacturer: "",
  },
  {
    id: 201,
    categoryId: 21,
    name: "PIR Motion Sensor",
    manufacturer: "",
  },
  {
    id: 301,
    categoryId: 31,
    name: "Cisco PoE Switch",
    manufacturer: "Cisco",
  },
  {
    id: 401,
    categoryId: 41,
    name: "PowerEdge R740",
    manufacturer: "Dell",
  },
  {
    id: 501,
    categoryId: 51,
    name: "Model chung / Chưa xác định",
    manufacturer: "",
  },
];

// Thêm model mặc định cho loại thiết bị chưa có model mẫu
export const models = [
  ...baseModels,
  ...categories
    .filter(
      (category) =>
        !baseModels.some(
          (model) => model.categoryId === category.id
        )
    )
    .map((category) => ({
      id: 1000 + category.id,
      categoryId: category.id,
      name: "Model chung / Chưa xác định (demo)",
      manufacturer: "",
    })),
];

export const locations = [
  { id: 1, name: "Kho thiết bị" },
  { id: 2, name: "Phòng kỹ thuật" },
  { id: 3, name: "Cổng chính" },
];

// Sáu hồ sơ mẫu phục vụ màn hình danh sách và chi tiết
export const initialAssets: Asset[] = [
  {
    id: "1",
    asset_code: "TS-0001",
    asset_name: "Camera IP Hikvision",

    parent_category: "Camera giám sát",
    category_id: 11,
    category_name: "Camera IP",

    model_id: 101,
    model_name: "DS-2CD2043G2-I",
    manufacturer: "Hikvision",

    serial_number: "SN-CAM-0001",

    condition_status: "GOOD",
    lifecycle_status: "IN_STOCK",

    location_id: null,
    location_name: null,
    department_name: null,
    custodian_name: null,

    specifications: {
      resolution: "4 MP",
      connection_type: "PoE",
    },

    created_by: "Người dùng",
    created_at: "2026-11-20T06:00:00+07:00",
  },
  {
    id: "2",
    asset_code: "TS-0002",
    asset_name: "Camera PTZ Dahua",

    parent_category: "Camera giám sát",
    category_id: 12,
    category_name: "Camera PTZ",

    model_id: 103,
    model_name: "SD6CE445XA-HNR",
    manufacturer: "Dahua",

    serial_number: null,

    condition_status: "GOOD",
    lifecycle_status: "IN_USE",

    location_id: 3,
    location_name: "Cổng chính",
    department_name: "Bảo vệ",
    custodian_name: "Người phụ trách",

    specifications: {
      resolution: "4 MP",
      connection_type: "PoE",
    },

    created_by: "Người dùng",
    created_at: "2026-11-20T06:00:00+07:00",
  },
  {
    id: "3",
    asset_code: "TS-0003",
    asset_name: "Cảm biến chuyển động",

    parent_category: "Cảm biến và thiết bị cảnh báo",
    category_id: 21,
    category_name: "Cảm biến",

    model_id: 201,
    model_name: "PIR Motion Sensor",
    manufacturer: "",

    serial_number: null,

    condition_status: "GOOD",
    lifecycle_status: "IN_USE",

    location_id: 3,
    location_name: "Cổng chính",
    department_name: "Bảo vệ",
    custodian_name: null,

    specifications: {
      detection_type: "Chuyển động",
      connection_type: "Zigbee",
    },

    created_by: "Người dùng",
    created_at: "2026-11-20T06:00:00+07:00",
  },
  {
    id: "4",
    asset_code: "TS-0004",
    asset_name: "Máy chủ Dell R740",

    parent_category: "Máy chủ và thiết bị lưu trữ",
    category_id: 41,
    category_name: "Máy chủ",

    model_id: 401,
    model_name: "PowerEdge R740",
    manufacturer: "Dell",

    serial_number: null,

    condition_status: "DEGRADED",
    lifecycle_status: "IN_USE",

    location_id: 2,
    location_name: "Phòng kỹ thuật",
    department_name: "Kỹ thuật",
    custodian_name: null,

    specifications: {
      storage_capacity: "10 TB",
    },

    created_by: "Người dùng",
    created_at: "2026-11-20T06:00:00+07:00",
  },
  {
    id: "5",
    asset_code: "TS-0005",
    asset_name: "Bộ đàm Motorola",

    parent_category: "Thiết bị truyền tin",
    category_id: 33,
    category_name: "Bộ đàm",

    model_id: 1033,
    model_name: "Model chung / Chưa xác định (demo)",
    manufacturer: "Motorola",

    serial_number: null,

    condition_status: "UNKNOWN",
    lifecycle_status: "IN_STOCK",

    location_id: null,
    location_name: null,
    department_name: null,
    custodian_name: null,

    specifications: {
      transmission_type: "UHF/VHF",
    },

    created_by: "Người dùng",
    created_at: "2026-11-20T06:00:00+07:00",
  },
  {
    id: "6",
    asset_code: "TS-0006",
    asset_name: "Switch Cisco",

    parent_category: "Thiết bị truyền tin",
    category_id: 31,
    category_name: "Switch",

    model_id: 301,
    model_name: "Cisco PoE Switch",
    manufacturer: "Cisco",

    serial_number: null,

    condition_status: "BROKEN",
    lifecycle_status: "IN_USE",

    location_id: 2,
    location_name: "Phòng kỹ thuật",
    department_name: "Kỹ thuật",
    custodian_name: null,

    specifications: {
      transmission_type: "Gigabit Ethernet",
    },

    created_by: "Người dùng",
    created_at: "2026-11-20T06:00:00+07:00",
  },
];
