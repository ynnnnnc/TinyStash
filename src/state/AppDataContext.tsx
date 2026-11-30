import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  createCategory,
  createContainer,
  clearAllManualRanks,
  deleteContainer,
  deleteItem,
  getCategories,
  getContainers,
  getEvents,
  getConsumableBatchSummaries,
  getItemBatches,
  getItems,
  getUser,
  getExpiryWindowDays,
  getDustDays,
  getLowStockThreshold,
  getAchievementsUnlocked,
  initDatabase,
  mergeAchievementsUnlocked,
  setItemsManualRank,
  seedBaseData,
  setDustDays as persistDustDays,
  setExpiryWindowDays as persistExpiryWindowDays,
  setLowStockThreshold as persistLowStockThreshold,
  updateItemExpectedCpu,
  updateItemDisposalClosure,
  patchItemTimestamps as persistItemTimestamps,
  updateUserProfile as persistUserProfile,
} from "../db/database";
import { deletePersistedAvatarFile, persistPickedAvatar } from "../utils/persistAvatar";
import { AppUser, Batch, BatchSummary, Item, Container, EventLog, ItemStatus, Category } from "../types";
import {
  changeItemStatus,
  createItemWithEvent,
  disposeItemWithClosure,
  openItem,
  relocateItem,
  replenishItemWithEvent,
  undoServiceUse as applyUndoServiceUse,
  useItem,
  updateItemWithEvent,
  patchItemTimestampsWithEvent,
} from "../services/events";
import { computeEligibleAchievementIds } from "../services/achievements";

interface AppDataState {
  items: Item[];
  containers: Container[];
  categories: Category[];
  events: EventLog[];
  batchSummaries: BatchSummary[];
  /** 临期关注窗口（天），用于首页与摘要 */
  expiryWindowDays: number;
  setExpiryWindowDays: (days: number) => Promise<number>;
  /** 低库存阈值（剩余量 ≤ 该值）；0 表示关闭 */
  lowStockThreshold: number;
  setLowStockThreshold: (n: number) => Promise<number>;
  /** 吃灰天数（耐用品开封后从未记录使用 ≥ 该天数）；0 表示关闭 */
  dustDays: number;
  setDustDays: (n: number) => Promise<number>;
  /** 当前用户（本地 id=1） */
  user: AppUser | null;
  /** 更新昵称；可选更换头像（相册 URI）或清除头像 */
  updateProfile: (input: {
    username?: string;
    pickedImageUri?: string;
    clearAvatar?: boolean;
  }) => Promise<void>;
  loading: boolean;
  /** 冷启动初始化失败时的错误信息 */
  bootError: string | null;
  retryBootstrap: () => void;
  refresh: () => Promise<void>;
  addContainer: (name: string, type: string) => Promise<number>;
  removeContainer: (containerId: number) => Promise<void>;
  addCategory: (name: string) => Promise<number>;
  addItem: (input: {
    name: string;
    original_price: number;
    buy_date: string;
    is_durable: number;
    item_type?: number | null;
    expected_cpu?: number | null;
    category_id?: number | null;
    container_id?: number | null;
    image_path?: string | null;
    icon_emoji?: string | null;
    barcode?: string | null;
    pao_months?: number | null;
    status?: ItemStatus;
    residual_estimate?: number;
    quantity_total?: number | null;
    unit_label?: string | null;
    is_misc_bundle?: number;
    misc_tags?: string | null;
    disposal_recovery?: number | null;
    disposal_note?: string | null;
    service_start_date?: string | null;
  }) => Promise<void>;
  markOpen: (itemId: number) => Promise<void>;
  markUse: (itemId: number, amount?: number) => Promise<void>;
  /** 服务（按次）：撤销已记录次数 */
  undoServiceUse: (itemId: number, amount?: number) => Promise<void>;
  markStatus: (itemId: number, status: ItemStatus) => Promise<void>;
  /** 已处置 + 可选回血/备注（写入闭环与时间线） */
  disposeItem: (itemId: number, recovery: number | null, note: string | null) => Promise<void>;
  move: (itemId: number, containerId: number | null) => Promise<void>;
  removeItem: (itemId: number) => Promise<void>;
  setItemTargetCpu: (itemId: number, expectedCpu: number | null) => Promise<void>;
  replenishItem: (
    itemId: number,
    amount: number,
    purchaseCost?: number | null,
    options?: { buyDate?: string }
  ) => Promise<void>;
  getBatchesForItem: (itemId: number) => Promise<Batch[]>;
  setManualOrder: (orderedItemIds: number[]) => Promise<void>;
  clearManualOrder: () => Promise<void>;
  updateExistingItem: (
    itemId: number,
    input: {
      name: string;
      original_price: number;
      buy_date: string;
      is_durable: number;
      item_type?: number | null;
      status: ItemStatus;
      image_path?: string | null;
      icon_emoji?: string | null;
      barcode?: string | null;
      category_id?: number | null;
      container_id?: number | null;
      pao_months?: number | null;
      residual_estimate?: number;
      quantity_total?: number | null;
      quantity_remaining?: number | null;
      unit_label?: string | null;
      is_misc_bundle?: number;
      misc_tags?: string | null;
      disposal_recovery?: number | null;
      disposal_note?: string | null;
      service_start_date?: string | null;
    }
  ) => Promise<void>;
  saveDisposalClosure: (itemId: number, recovery: number | null, note: string | null) => Promise<void>;
  /** 修正购买日期、启用/开封日期（如服务按次） */
  patchItemTimestamps: (itemId: number, patch: { buy_date?: string; opened_date?: string | null }) => Promise<void>;
  newlyUnlockedAchievementIds: string[];
  acknowledgeNewAchievements: () => void;
}

const AppDataContext = createContext<AppDataState | null>(null);

export function AppDataProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const [containers, setContainers] = useState<Container[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [events, setEvents] = useState<EventLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [bootAttempt, setBootAttempt] = useState(0);
  const [batchSummaries, setBatchSummaries] = useState<BatchSummary[]>([]);
  const [expiryWindowDays, setExpiryWindowDaysState] = useState(60);
  const [lowStockThreshold, setLowStockThresholdState] = useState(3);
  const [dustDays, setDustDaysState] = useState(60);
  const [user, setUser] = useState<AppUser | null>(null);
  const [newlyUnlockedAchievementIds, setNewlyUnlockedAchievementIds] = useState<string[]>([]);

  const syncAchievements = useCallback(async (itemRows: Item[], eventRows: EventLog[]) => {
    const before = await getAchievementsUnlocked();
    await mergeAchievementsUnlocked(computeEligibleAchievementIds(itemRows, eventRows));
    const after = await getAchievementsUnlocked();
    const beforeSet = new Set(before);
    const newly = after.filter((id) => !beforeSet.has(id));
    if (newly.length > 0) setNewlyUnlockedAchievementIds(newly);
  }, []);

  /** 首屏必需：物品、空间、类目、用户与设置 */
  const refreshEssentials = useCallback(async () => {
    const [itemRows, containerRows, categoryRows, userRow, windowDays, lowStock, dust] = await Promise.all([
      getItems(),
      getContainers(),
      getCategories(),
      getUser(),
      getExpiryWindowDays(),
      getLowStockThreshold(),
      getDustDays(),
    ]);
    setItems(itemRows);
    setContainers(containerRows);
    setCategories(categoryRows);
    setUser(userRow);
    setExpiryWindowDaysState(windowDays);
    setLowStockThresholdState(lowStock);
    setDustDaysState(dust);
    return itemRows;
  }, []);

  /** 可延后：时间线、批次摘要、成就 */
  const refreshSecondary = useCallback(
    async (itemRows?: Item[]) => {
      const [eventRows, batchRows] = await Promise.all([getEvents(), getConsumableBatchSummaries()]);
      setEvents(eventRows);
      setBatchSummaries(batchRows);
      const itemsForAchievements = itemRows ?? (await getItems());
      await syncAchievements(itemsForAchievements, eventRows);
    },
    [syncAchievements]
  );

  const refresh = useCallback(async () => {
    const itemRows = await refreshEssentials();
    await refreshSecondary(itemRows);
  }, [refreshEssentials, refreshSecondary]);

  const retryBootstrap = useCallback(() => {
    setBootAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const BOOT_TIMEOUT_MS = 15000;

    async function bootstrap() {
      setBootError(null);
      setLoading(true);

      const timeout = new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error("数据加载超时，请检查存储空间后重试")), BOOT_TIMEOUT_MS);
      });

      try {
        await Promise.race([
          (async () => {
            await initDatabase();
            await seedBaseData();
            if (cancelled) return;
            const itemRows = await refreshEssentials();
            if (cancelled) return;
            void refreshSecondary(itemRows);
          })(),
          timeout,
        ]);
      } catch (e: unknown) {
        console.error("[bootstrap] failed", e);
        if (!cancelled) {
          const msg = e instanceof Error ? e.message : "数据初始化失败";
          setBootError(msg);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [bootAttempt, refreshEssentials, refreshSecondary]);

  const value = useMemo<AppDataState>(
    () => ({
      items,
      containers,
      categories,
      events,
      batchSummaries,
      expiryWindowDays,
      setExpiryWindowDays: async (days) => {
        const n = await persistExpiryWindowDays(days);
        setExpiryWindowDaysState(n);
        return n;
      },
      lowStockThreshold,
      setLowStockThreshold: async (n) => {
        const v = await persistLowStockThreshold(n);
        setLowStockThresholdState(v);
        return v;
      },
      dustDays,
      setDustDays: async (n) => {
        const v = await persistDustDays(n);
        setDustDaysState(v);
        return v;
      },
      user,
      updateProfile: async (input) => {
        const current = await getUser();
        let avatarPath = current?.avatar_path ?? null;
        if (input.clearAvatar) {
          await deletePersistedAvatarFile(avatarPath);
          avatarPath = null;
        } else if (input.pickedImageUri) {
          await deletePersistedAvatarFile(avatarPath);
          avatarPath = await persistPickedAvatar(input.pickedImageUri);
        }
        const name =
          input.username !== undefined
            ? input.username.trim().length > 0
              ? input.username.trim()
              : "主理人"
            : (current?.username ?? "主理人");
        await persistUserProfile(name, avatarPath);
        setUser(await getUser());
      },
      loading,
      bootError,
      retryBootstrap,
      refresh,
      addContainer: async (name, type) => {
        const id = await createContainer({ name, type, capacity_total: 100 });
        await refresh();
        return id;
      },
      removeContainer: async (containerId) => {
        await deleteContainer(containerId);
        await refresh();
      },
      addCategory: async (name) => {
        const id = await createCategory({ name });
        await refresh();
        return id;
      },
      addItem: async (input) => {
        await createItemWithEvent(input);
        await refresh();
      },
      markOpen: async (itemId) => {
        await openItem(itemId);
        await refresh();
      },
      markUse: async (itemId, amount) => {
        await useItem(itemId, amount);
        await refresh();
      },
      undoServiceUse: async (itemId, amount) => {
        await applyUndoServiceUse(itemId, amount);
        await refresh();
      },
      markStatus: async (itemId, status) => {
        await changeItemStatus(itemId, status);
        await refresh();
      },
      disposeItem: async (itemId, recovery, note) => {
        await disposeItemWithClosure(itemId, recovery, note);
        await refresh();
      },
      move: async (itemId, containerId) => {
        await relocateItem(itemId, containerId);
        await refresh();
      },
      removeItem: async (itemId) => {
        await deleteItem(itemId);
        await refresh();
      },
      setItemTargetCpu: async (itemId, expectedCpu) => {
        await updateItemExpectedCpu(itemId, expectedCpu);
        await refresh();
      },
      replenishItem: async (itemId, amount, purchaseCost, options) => {
        await replenishItemWithEvent(itemId, amount, purchaseCost, options);
        await refresh();
      },
      getBatchesForItem: async (itemId) => {
        return getItemBatches(itemId);
      },
      setManualOrder: async (orderedItemIds) => {
        const pairs = orderedItemIds.map((id, idx) => ({ itemId: id, manual_rank: idx }));
        await setItemsManualRank(pairs);
        await refresh();
      },
      clearManualOrder: async () => {
        await clearAllManualRanks();
        await refresh();
      },
      updateExistingItem: async (itemId, input) => {
        await updateItemWithEvent(itemId, input);
        await refresh();
      },
      saveDisposalClosure: async (itemId, recovery, note) => {
        await updateItemDisposalClosure(itemId, recovery, note);
        await refresh();
      },
      patchItemTimestamps: async (itemId, patch) => {
        await patchItemTimestampsWithEvent(itemId, patch);
        await refresh();
      },
      newlyUnlockedAchievementIds,
      acknowledgeNewAchievements: () => setNewlyUnlockedAchievementIds([]),
    }),
    [
      items,
      containers,
      categories,
      events,
      batchSummaries,
      expiryWindowDays,
      lowStockThreshold,
      dustDays,
      user,
      loading,
      bootError,
      newlyUnlockedAchievementIds,
      refresh,
      retryBootstrap,
    ]
  );

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useAppData() {
  const ctx = useContext(AppDataContext);
  if (!ctx) {
    throw new Error("useAppData must be used inside AppDataProvider");
  }
  return ctx;
}
