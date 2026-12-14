// 健康空间后端入口：只组装 action，逻辑按 refresh（拉取）/ query（读与
// 小写入）/ ai（分析）拆分。训记凭据只存在于安全连接代理，空间里
// 永远不出现 Key。
import type { ActionsModule } from "@hatch/space-sdk";
import { analyzeHealth, judgeDuplicates } from "./ai";
import {
  addBodyLog,
  deleteBodyLog,
  getDashboard,
  getFoodDetail,
  getTrainingDetail,
  setDedupeDecision,
  setSleepGoal,
} from "./query";
import { refreshAll, saveAppleSnapshot, saveXunjiSnapshot } from "./refresh";

export const Actions = {
  getDashboard,
  refreshAll,
  saveAppleSnapshot,
  saveXunjiSnapshot,
  setSleepGoal,
  addBodyLog,
  deleteBodyLog,
  setDedupeDecision,
  judgeDuplicates,
  analyzeHealth,
  getTrainingDetail,
  getFoodDetail,
} satisfies ActionsModule;
