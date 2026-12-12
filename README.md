# 健康空间 · 完整源代码包

一个 Muse TypeScript 空间（web artifact）：Apple Watch / Apple Health 数据 +
训记（力量训练、饮食、身体指标）合一的深色五栏健康看板
（今日 / 健康 / 日志 / 运动 / 趋势），自算睡眠准备度（准备指数）、身体电能、
压力、体能输出与训练疲劳度，算法透明可展开。

本包是空间的**完整源码**（不是规格说明书）：照下面步骤，另一台 Muse
可以重建出功能与界面一致的空间。包内**不含任何真实健康数据、训记 Key
或凭据、数据库文件**；重建后从空状态开始，数据由使用者自己的手表与训记账号填充。

## 目录结构

```
space.json                  空间元信息（slug: jian-kang，可改名）
package.json                依赖（React 19 / TanStack Query / Drizzle / Recharts / Zod / Tailwind 4）
bunfig.toml                 bun 安装配置
tsconfig.base.json          TS 基础配置
client/
  index.html                入口页
  build.mjs                 客户端打包（SDK buildClient）
  tsconfig.json
  src/
    App.tsx                 外壳：顶栏、刷新、底部五栏导航、空/错状态
    api.ts                  类型化 action 客户端
    main.tsx                React 入口（勿删 hatch-space-root 包裹）
    theme.css               深色主题 token（固定深色，不跟随系统）
    globals.d.ts
    lib/model.ts            算法层（纯函数）：准备度/电能/压力/疲劳度/趋势派生
    components/ui.tsx       图标与通用组件
    components/charts.tsx   图表组件
    pages/Today.tsx         今日：准备度圆环、电能、压力、建议
    pages/Health.tsx        健康：睡眠、HRV、静息心率、血氧、腕温
    pages/Log.tsx           日志：饮食、能量平衡、手动体重/体脂记录
    pages/Sport.tsx         运动：训记训练、周量、肌群、疲劳度
    pages/Trends.tsx        趋势：7/30/90 天曲线
server/
  tsconfig.json
  src/
    schema.ts               Drizzle 表结构（见下）
    actions.ts              全部 server actions（见下）
    privileged.ts           宿主能力：直连 health-cli 拉 Apple Health
drizzle/
  0001_initial.sql          脚手架初始表（entries，随后被 0002 删除）
  0002_health_dashboard_schema.sql   健康空间全部表
  meta/_journal.json        迁移日志
extras/xunji-helper/
  xunji.py                  训记只读助手（凭据经安全连接代理注入，文件内无 Key）
  connectors/custom.xunji-{train,food,body,template}/connector.yaml
                            四个 custom connector 描述文件模板
DATA-PLAN.md                数据源与算法说明（通用版）
```

未包含（重建时由平台生成或不需要）：`app.db` 数据库、`client/dist`、
`server/dist`、`server/.generated/`（privileged contract 构建时抽取）、
`node_modules`、图标、审计截图。

## 重建步骤（给另一台 Muse）

0. **先互动提问**：打开同目录 `SETUP.md`，先问使用者是否使用训记（Y/N），
   等回复后再动手。N = 无训记精简版（去训记页面与接入，只用 Apple Health），
   Y = 完整版。不要跳过这一步，不要替使用者决定。
1. 新建一个 TypeScript 空间，slug 建议 `jian-kang`（用别的 slug 时同步改
   `space.json` 的 `slug` 与 `package.json` 的 `name`，功能不受影响）。
2. 把本包文件按原目录结构覆盖进新空间目录（`extras/` 除外，见第 5 步）。
   不要手改构建产物，不要直接 `bun run build` 发布——走空间正常的
   build/audit 流程。
3. 迁移按顺序执行：`0001_initial.sql` → `0002_health_dashboard_schema.sql`
   （0002 会删掉脚手架的 entries 表并建健康表）。**没有任何种子数据**，
   所有表从空开始。
4. Apple Health 前置条件：使用者的 iPhone 已把 Apple Health 同步给 Muse，
   且有睡眠/心率等数据（Apple Watch 夜间佩戴效果最好）。
   `refreshAll` 先走 privileged handler 直连
   `/opt/hatch/bin/health-cli --provider healthkit` 拉近 120 天；
   直连失败时自动 spawnTask 让 agent 跑同一命令并回写 `saveAppleSnapshot`。
5. 训记（可选但推荐）：使用者在训记里开通 Agent 接口，拿到训练/饮食/身体/
   模板四个 Key，**逐个走 Muse 安全录入**注册为 custom connector，
   id 必须分别是 `custom.xunji-train`、`custom.xunji-food`、
   `custom.xunji-body`、`custom.xunji-template`
   （描述文件模板在 `extras/xunji-helper/connectors/`）。
   再把 `extras/xunji-helper/xunji.py` 放到
   `~/workspace/custom-connectors/custom.xunji-train/bin/xunji.py`
   （`server/src/actions.ts` 的刷新任务按这个路径调用）。
   Key 只经安全连接代理注入，绝不写进代码或数据库。
   没接入时空间照常工作，训记模块显示「待接入训记」。
6. 定时刷新：建一个空间自有的定时任务，每天早上约 **09:45（Asia/Shanghai）**
   静默调用 action `refreshAll`，参数 `{"includeXunji": true}`
   （space_action 类型，不发聊天消息）。时间可按使用者作息调整，
   建议在起床、手机完成夜间同步之后。
7. 首次打开：无数据时界面会自动触发一次刷新并显示同步中状态；
   训记训练是逐日回填近 90 天（接口限频约 15 秒/次，任务间隔 16 秒，
   分批入库），第一次可能要等二十多分钟，期间运动页显示同步中。
   之后每次刷新只补未缓存日期 + 最近 3 天。
8. 时区：代码多处写死 `Asia/Shanghai`（`client/src/App.tsx`、
   `client/src/lib/model.ts`、`server/src/privileged.ts`、
   `server/src/schema.ts` 默认值）。使用者不在该时区时全局替换为其 IANA 时区。

## Server actions

| action | 作用 |
|---|---|
| `getDashboard` | 返回全部看板数据（每日指标、睡眠、运动、训记四类、手动记录、同步状态、睡眠目标） |
| `refreshAll` | 拉 Apple Health（privileged 直连，失败转后台任务）+ spawnTask 拉训记 |
| `saveAppleSnapshot` | 后台任务回写 Apple Health 归一化快照（按日期/会话 id upsert） |
| `saveXunjiSnapshot` | 后台任务回写训记归一化数据或 pending/partial 状态（不带凭据） |
| `setSleepGoal` | 设置睡眠目标小时数（6–10，0.5 步进） |
| `addBodyLog` / `deleteBodyLog` | 手动体重/体脂记录增删 |

## 数据表结构

| 表 | 主键 | 内容 |
|---|---|---|
| `daily_metrics` | date | 每日步数、活动/基础能量、锻炼/站立分钟、距离、HRV、静息/平均/最高心率、血氧、呼吸频率、睡眠腕温、VO2max、爬楼、步行心率 |
| `sleep_sessions` | id | 睡眠起止、时区、质量分、清醒/核心/深睡/REM/未分类/在床秒数、效率、醒来次数 |
| `workouts` | id | 手表运动：类型、距离、心率、能量、时长、室内外 |
| `xunji_trainings` | id | 训记训练：日期、标题、肌群、动作/组数、容量 kg、时长、动作明细 JSON |
| `xunji_food_days` | date | 训记饮食日汇总：热量、蛋白、碳水、脂肪、餐食明细 JSON |
| `xunji_body_days` | date | 训记身体：体重、体脂、肌肉量、围度等明细 JSON |
| `xunji_templates` | id | 训记训练模板 |
| `body_logs` | id 自增 | 空间内手动录入的体重/体脂 |
| `sync_state` | key | apple / xunji 同步状态与提示 |
| `preferences` | key | 睡眠目标等偏好 |

缺失值一律 `null`，不按零计算；coverage 不完整时界面如实提示同步缺口。

## 训记接口（只读）

四个接口均为 POST + gzip + Bearer 鉴权（经安全连接代理注入）：

- 训练 `https://trains.xunjiapp.cn/api_trains_for_llm_v2`，payload `{"datestr":"YYYY-MM-DD"}`，逐日读
- 饮食 `https://eatings.xunjiapp.cn/open/food/query_gzip`，payload `{"start_date":…,"end_date":…}`（近 90 天）
- 身体 `https://api.xunjiapp.cn/open/body/query_gzip`，payload 同上（近 365 天）
- 模板 `https://trains.xunjiapp.cn/api_agent_templates_sync_for_llm_v2`，payload `{}`

归一化规则（容量计算、lbs→kg、餐食营养换算等）写在
`server/src/actions.ts` 的 `XUNJI_TASK` 刷新任务文本里，照抄即可。
写回训记本期不做，只读。

## 准备指数算法（透明、非医疗诊断）

以最近一次完整睡眠的起床日为锚点，与此前 30 天个人基线比（不跟别人比）：
HRV（ln 变换 z-score）35%、静息心率反向 20%、睡眠时长对目标 20% +
规律 5%、腕温偏离 10%、呼吸+血氧 5%、昨日训练负荷 10%。
正对基线约 68 分，绿 ≥70 / 黄 40–69 / 红 <40；缺失项剔除并按剩余权重归一，
逐项贡献在界面可展开。身体电能 = 起床准备度减当日活动消耗；
压力为 HRV/静息心率/呼吸偏移估算；训练疲劳度用 ATL/CTL 指数加权。
实现见 `client/src/lib/model.ts`。注：Apple HRV 为 SDNN 口径。

## 导出清理记录

- 未包含：数据库与缓存、构建产物、图标、审计文件、原始 DATA-PLAN
  （含个人数据核查记录，已改写为通用版）。
- `client/src/pages/Log.tsx` 两个输入框占位数字原为导出者本人的
  体重/体脂，已换成通用示例 `70.0` / `20.0`，这是与原空间唯一的
  代码差异。
- 源码中无种子/演示数据、无硬编码个人数值；训记 Key 从未进入代码，
  只存在于安全连接代理。
- 界面为深色卡片风格的原创实现（借鉴同类健康 App 的布局思路），
  未复制任何第三方代码、图标、文案或素材。

## 重建后验收清单

- [ ] 五栏（今日/健康/日志/运动/趋势）均可打开，手机宽度无横向滚动
- [ ] 点刷新后手表数据进来：今日页准备度出分，逐项贡献可展开
- [ ] 健康页睡眠/HRV/静息心率有数；缺失日期显示缺口提示而非零
- [ ] 训记接入后运动页出现训练记录，日志页出现饮食/体重；未接入时显示待接入
- [ ] 手动加一条体重记录能保存、能删除；睡眠目标可调并生效
- [ ] 每日定时刷新任务已建（约 09:45 调用 `refreshAll`）
