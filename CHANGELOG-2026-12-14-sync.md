# 健康空间同步（2026-12-14，脱敏）

- 曲线口径对齐 EnergyOS：原始日值不平滑、休息日=0、没数据断点；趋势页新增训练负荷曲线；图表右边距收紧。
- 五页每卡标数据日期/拉取时间，旧数据标「已旧」。
- 日志/运动长列表默认只显汇总，每次展开 10 条新到旧。
- 代码拆分：client model 拆 base/sleep/load/nutrition/readiness（公式不变）+ model.test.ts 9 例单测；server actions 拆 refresh/query/ai。
- dashboard 瘦身：明细展开时按条拉；存量 JSON schema 校验；拉取失败人话报错保留旧数据；首屏骨架。
- 不含个人数据、Key、app.db。
