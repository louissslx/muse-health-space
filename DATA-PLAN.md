# 健康空间数据计划

## 设计意图
借鉴 PeakWatch 的功能思路与深色卡片布局（底部五栏：今日/健康/日志/运动/趋势），
原创实现，不复制其代码、图标、文案或素材。用户用 Apple Watch Series 9，
苹果不提供准备指数，本空间用其真实数据自算并公开算法。

## 数据源
1. Apple Health（iPhone 同步）：`/opt/hatch/bin/health-cli --provider healthkit`
   - 2026-12-12 核查：daily-metrics 43103 条（2026-10-11 起）、睡眠 49 晚、运动 22 次。
   - 字段：步数、活动/基础能量、锻炼/站立分钟、步行跑步距离、HRV、静息心率、
     平均/最高心率、血氧、呼吸频率、睡眠腕温、VO2max、爬楼层数、步行心率。
   - 刷新：`refreshAll` 先走 privileged handler 直连 health-cli 拉近 120 天；
     失败则 spawnTask 让用户自己的 agent 跑同一命令并回写 `saveAppleSnapshot`。
   - 每日定时刷新（cron space_action，约 09:10 Asia/Shanghai）。
   - coverage 不完整时如实显示同步缺口提示，缺失不读作零。
2. 训记官方 API（用户经安全录入提供 4 个 Key，注册为 custom connector）：
   - custom.xunji-train → trains.xunjiapp.cn/api_trains_for_llm_v2（训练读取）
   - custom.xunji-food → eatings.xunjiapp.cn/open/food/query_gzip（饮食查询）
   - custom.xunji-body → api.xunjiapp.cn/open/body/query_gzip（身体指标）
   - custom.xunji-template → trains.xunjiapp.cn/api_agent_templates_sync_for_llm_v2（模板同步）
   - 均为 POST gzip、Bearer 鉴权。凭据只经安全连接代理使用，绝不写入空间代码或数据库。
   - 刷新时 spawnTask 检查 connector 是否已注册：未注册则回写 pending，
     界面显示“待接入训记”；已注册则经代理拉取、归一化后回写 `saveXunjiSnapshot`。
   - 2026-12-12 建空间时 Key 尚未录入，训记模块为待接入状态，无任何编造数据。

## 准备指数算法（透明、非医疗诊断）
以最近一次完整睡眠的起床日为锚点，基线为此前 30 天个人中位数：
睡眠时长 30（对用户可调的睡眠目标）、睡眠规律 10（入睡时刻偏离基线）、
HRV 20（对基线比值）、静息心率 15（对基线偏移）、腕温 10（对基线偏离）、
呼吸+血氧 10、昨日训练负荷 5。缺失项剔除并按剩余权重归一，逐项贡献可展开查看。
身体电能 = 起床准备指数减当日活动消耗；压力为 HRV/静息心率/呼吸偏移的估算；
体能输出 = 当日活动能量对近 30 天中位日的比例；训练疲劳度用 ATL/CTL 指数加权。

## 更新（2026-12-12 晚）
- 训记四个 Key 已全部安全接入并实测只读成功。只读助手：
  `python3 ~/workspace/custom-connectors/custom.xunji-train/bin/xunji.py {train|food|body|template} '<json>'`，
  凭据经安全连接代理注入。限频约 15 秒/次调用，刷新任务间隔 16 秒逐日补训练
  （只补未缓存日期 + 最近 3 天，分批回写），饮食按 90 天范围、身体按 365 天范围读。
  实测：训练/饮食/身体/模板四路只读成功（个人实测数值已去除）。写回本期不做。
- 准备指数改为个人基线 z-score 法：HRV ln 变换对 30 天基线（35%）、静息心率反向
  （20%）、睡眠时长对目标（20%）+规律（5%）、腕温（10%）、呼吸血氧（5%）、
  昨日训练负荷（10%）；正对基线约 68 分，绿≥70/黄 40–69/红<40。
  思路参考 Plews/Laursen HRV-guided training 与公开透明公式（如 miband-pulse
  权重结构），未复制代码；注明 Apple HRV 为 SDNN 口径。
- 代码结构：client/src/lib/model.ts 算法层（纯函数）、components/ 界面组件与图表、
  pages/ 五页、App.tsx 外壳；server 侧 schema/actions/privileged 分离。

## 更新（2026-12-12 同步 EnergyOS 新功能思路）
- 睡眠评分：移植 EnergyOS `SleepScore.swift` 五项拆解（时长40/深睡20/REM15/
  规律15/清醒10），空间未存年龄按成人段参照并标注；今日页出分、健康页出拆解、
  趋势页可看评分曲线。
- 疲劳人话：移植 `FatigueHumanView` 四档（新鲜/正常/疲劳/过载）+ 状态条，
  指标用人话名（状态余额/近7天负荷/近42天体能底子/负荷比），缩写只放小字；
  今日页小卡与运动页共用，智能建议文案同步人话。
- 洞察折叠：移植 `Insights.tagInsights`（中位数差+小样本收缩+Bootstrap CI+
  三档可信度+同现提示），空间无手动行为标签，用自动标签（入睡偏晚/睡眠不足/
  力量训练/步数达标/久坐/爬楼/站立充足）对次日准备指数；日志页默认前 3 条、
  展开全部、状态记住。算不出的日子不进样本。
- AI 分析：不接外部 API、不存 Key。`analyzeHealth` action 用空间内置推理
  （ctx.inference）读库内真实数据摘要 + 客户端派生指标作答，快捷问题+自由提问，
  最新一次结果存 preferences 并随 dashboard 返回，今日页智能建议卡内展示。

## 更新（2026-12-12 同步 EnergyOS 0.4 思路：去重提示/饮食营养）
- 记录去重：训记与苹果健康同日同类型记录本地规则配对（时长比/开始时间），
  高置信（时长几乎一致或开始差≤10分钟）自动合并，中置信待确认；
  已合并/待确认负荷与次数只计一份，用户可合并/都保留/拆开/撤销，
  决定存 preferences `dedupe_decisions_json`，原始记录不删。
  `judgeDuplicates` 用空间内置推理、隔离提示词只发结构化字段给建议，
  不自动执行。训记同步任务新增带 detail.startAt/endAt 供比对，
  并写明 success/res 包装与限流不当成功空数据（0.4 P0 根因口径）。
- 饮食营养：日志页营养详情（三大宏量占比条、按体重 1.6–2.2g/kg 蛋白
  参考区间、分餐汇总、本地规则提示、近记录日平均），今日页能量卡
  同口径宏量条；微量元素训记未给则明说无数据不按 0，同步任务要求
  ntr 额外营养字段折算进 meals.micros 后自动展示。不做品牌库/AI 记餐，
  空间无此数据源，不编造。

## 更新（2026-12-14 同步 EnergyOS 0.9 口径优化，方案见 your_files/健康空间优化方案-2026-12-14.md）
- 定位不变：只读看板跟核心结论口径，不做记录编辑/账号同步/手表/新数据源/新指标，英文版缓。刷新保持每日定时 + 手动按钮。
- 曲线口径：原始日值直连不平滑（charts linear）、缺失断点不插值、训练负荷休息日=0（`dailyLoadSeries`：有手表日数据覆盖且无训练才记 0，没覆盖记 null；今天未过完不判休息），趋势页新增训练负荷曲线，注释防复发。图表右边距收紧（right 6→2）拉宽绘图区。
- 数据新鲜度：每卡标数据日期/拉取时间（`dateStamp`/`pulledStamp` + Card stamp），旧数据明确标「已旧」（手表日指标 >2 天、饮食 >7 天、体重 >30 天、拉取 >36 小时）。
- 长列表折叠统一：日志饮食/手动记录、运动训记/手表/已合并/都保留列表默认只显汇总，每次展开 10 条新到旧（共用 `usePaged`/`PagedToggle`），不再一次展开全部。
- 代码拆分：`model.ts` 拆 base/sleep/load/nutrition/readiness + model 派生汇总，纯函数与公式不变；`actions.ts` 拆 refresh（拉取）/query（读与小写入）/ai（分析），actions 只组装。共用组件补 MacroBar/PendingXunjiCard/xunjiPending，删页面重复实现。any 清零（本就无），存量 JSON 过 zod schema 校验降级，拉取失败人话报错并保留旧数据不装空。
- dashboard 瘦身：日/睡眠各近 110 天、训练/运动/饮食/身体各 90 条汇总；训练动作明细与饮食分餐明细不随 dashboard 下发，展开时 `getTrainingDetail`/`getFoodDetail` 按条拉；新增 counts 总条数供列表汇总。首屏骨架屏带加载文案。
- 单测：`client/src/lib/model.test.ts`（bun test，9 例）锁睡眠评分权重、准备指数基线、去重只计一份、休息日=0/断点、疲劳四档、蛋白区间、新鲜度标旧。
