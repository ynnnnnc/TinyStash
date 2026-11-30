export type ItemStatus = "stock" | "using" | "wish" | "disposed" | "idle";

/** 物品类型（产品维度）：0 易耗品 / 1 耐用品 / 2 服务 */
export type ItemType = "consumable" | "durable" | "service";

/** 本地单用户资料（USERS.id = 1） */
export interface AppUser {
  id: number;
  username: string;
  avatar_path: string | null;
}

export interface Item {
  id: number;
  user_id: number;
  category_id: number | null;
  container_id: number | null;
  name: string;
  image_path: string | null;
  /** 无实物图时的代表 emoji（如 📱） */
  icon_emoji?: string | null;
  /** 可选条码（用于扫码唤醒/快速补货） */
  barcode?: string | null;
  /** 手动排序（优先关注列表等）；数值越小越靠前 */
  manual_rank?: number | null;
  original_price: number;
  buy_date: string;
  usage_count: number;
  expected_cpu: number | null;
  /**
   * 兼容字段：旧版本只区分“耐用品/易耗品”
   * - 1 = 耐用品
   * - 0 = 易耗品
   */
  is_durable: number;
  /**
   * 新字段：三分类型
   * - 0 = 易耗品
   * - 1 = 耐用品
   * - 2 = 服务
   */
  item_type?: number | null;
  pao_months: number | null;
  opened_date: string | null;
  status: ItemStatus;
  residual_estimate: number;
  /**
   * 易耗品：入库总数量。
   * 服务（item_type=2）：权益有效总天数（如年卡 360），用于「总价÷天数」日均平摊底线；与按次记录无关。
   */
  quantity_total?: number | null;
  quantity_remaining?: number | null;
  unit_label?: string | null;
  /** 1 = 杂物堆打包收纳：不计入精细 FIFO/优先预警，仅总价+清单标签 */
  is_misc_bundle?: number;
  /** JSON 数组字符串，如 ["中性笔x5","橡皮x2"] */
  misc_tags?: string | null;
  /** 处置时可选：回血金额（元） */
  disposal_recovery?: number | null;
  /** 处置备注/闭环感言 */
  disposal_note?: string | null;
  /** 服务开始日期（仅服务模式） */
  service_start_date?: string | null;
}

export interface Container {
  id: number;
  user_id: number;
  parent_id: number | null;
  name: string;
  capacity_total: number;
  type: string;
}

export interface Category {
  id: number;
  name: string;
  icon_name: string | null;
}

export interface EventLog {
  id: number;
  item_id: number;
  event_type: string;
  note: string;
  created_at: string;
}

export interface Batch {
  id: number;
  item_id: number;
  container_id: number | null;
  quantity_total: number;
  quantity_remaining: number;
  buy_date: string;
  opened_date: string | null;
  pao_months: number | null;
  status: ItemStatus;
  unit_label: string | null;
  created_at: string;
}

export interface BatchSummary {
  item_id: number;
  batch_count: number;
  active_batch_label: string | null;
  active_batch_index: number | null;
  active_batch_remaining: number;
  active_batch_total: number;
}

export interface ServiceUsageRecord {
  id: number;
  item_id: number;
  usage_date: string;
  note: string | null;
  created_at: string;
}
