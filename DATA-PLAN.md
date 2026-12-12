# 健康空间数据计划（通用版）

## 设计意图
深色卡片五栏布局（今日/健康/日志/运动/趋势），原创实现。
Apple Watch / Apple Health 提供睡眠与生理指标，训记提供力量训练、
饮食与身体指标；苹果不提供准备指数，本空间用使用者自己的真实数据
自算并公开算法。

## 数据源
1. Apple Health（iPhone 同步）：`/opt/hatch/bin/health-cli --provider healthkit`
   - 字段：步数、活动/基础能量、锻炼/站立分钟、步行跑步距离、HRV、
     静息心率、平均/最高心率、血氧、呼吸频率、睡眠腕温、VO2max、
     爬楼层数、步行心率；睡眠会话与运动会话。
   - 刷新：`refreshAll` 先走 privileged handler 直连 health-cli 拉近
     120 天；失败则 spawnTask 让使用者自己的 agent 跑同一命令并回写
     `saveAppleSnapshot`。
   - 每日定时刷新（cron space_action，约 09:45 Asia/Shanghai，
     调用 `refreshAll {"includeXunji": true}`）。
   - coverage 不完整时如实显示同步缺口提示，缺失不读作零。
2. 训记官方 Agent API（使用者经安全录入提供 4 个 Key，注册为 custom connector）：
   - custom.xunji-train → trains.xunjiapp.cn/api_trains_for_llm_v2（训练读取）
   - custom.xunji-food → eatings.xunjiapp.cn/open/food/query_gzip（饮食查询）
   - custom.xunji-body → api.xunjiapp.cn/open/body/query_gzip（身体指标）
   - custom.xunji-template → trains.xunjiapp.cn/api_agent_templates_sync_for_llm_v2（模板同步）
   - 均为 POST gzip、Bearer 鉴权。凭据只经安全连接代理使用，
     绝不写入空间代码或数据库。只读助手见 `extras/xunji-helper/xunji.py`，
     部署到 `~/workspace/custom-connectors/custom.xunji-train/bin/xunji.py`。
   - 限频约 15 秒/次调用，刷新任务间隔 16 秒逐日补训练
     （只补未缓存日期 + 最近 3 天，分批回写），饮食按 90 天范围、
     身体按 365 天范围读。未接入时回写 pending，界面显示「待接入训记」。
   - 写回训记不做，只读。

## 准备指数算法（透明、非医疗诊断）
个人基线 z-score 法：以最近一次完整睡眠的起床日为锚点，基线为此前
30 天个人中位数。HRV ln 变换对基线 35%、静息心率反向 20%、
睡眠时长对目标 20% + 规律 5%、腕温偏离 10%、呼吸血氧 5%、
昨日训练负荷 10%；正对基线约 68 分，绿 ≥70 / 黄 40–69 / 红 <40。
缺失项剔除并按剩余权重归一，逐项贡献可展开查看。
身体电能 = 起床准备指数减当日活动消耗；压力为 HRV/静息心率/呼吸
偏移的估算；体能输出 = 当日活动能量对近 30 天中位日的比例；
训练疲劳度用 ATL/CTL 指数加权。实现：`client/src/lib/model.ts`。
注：Apple HRV 为 SDNN 口径。

## 代码结构
`client/src/lib/model.ts` 算法层（纯函数）、`components/` 界面组件与
图表、`pages/` 五页、`App.tsx` 外壳；server 侧 schema/actions/
privileged 分离。无种子数据，全部表从空开始。
