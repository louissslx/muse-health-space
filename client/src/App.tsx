import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { api } from "./api";
import { Icon } from "./components/ui";
import { derive, fmtDateFull, pulledStamp, todayLocal } from "./lib/model";
import { TodayPage } from "./pages/Today";
import { HealthPage } from "./pages/Health";
import { LogPage } from "./pages/Log";
import { SportPage } from "./pages/Sport";
import { TrendsPage } from "./pages/Trends";

type Tab = "today" | "health" | "log" | "sport" | "trends";
const TABS: { key: Tab; label: string; icon: "today" | "heart" | "log" | "sport" | "trend" }[] = [
  { key: "today", label: "今日", icon: "today" },
  { key: "health", label: "健康", icon: "heart" },
  { key: "log", label: "日志", icon: "log" },
  { key: "sport", label: "运动", icon: "sport" },
  { key: "trends", label: "趋势", icon: "trend" },
];

const TAB_KEY = "jian-kang-tab";
const SCROLL_KEY = "jian-kang-scroll";

function storedTab(): Tab {
  try {
    const v = sessionStorage.getItem(TAB_KEY);
    return TABS.some((t) => t.key === v) ? (v as Tab) : "today";
  } catch {
    return "today";
  }
}

export function App() {
  const queryClient = useQueryClient();
  // 下拉刷新会重载页面：记住当前页签与滚动位置，刷新后回到原处，不跳今日页。
  const [tab, setTabState] = useState<Tab>(storedTab);
  const setTab = (t: Tab) => {
    setTabState(t);
    try {
      sessionStorage.setItem(TAB_KEY, t);
      sessionStorage.removeItem(SCROLL_KEY);
    } catch {
      /* 存储不可用时只切页签 */
    }
    window.scrollTo({ top: 0 });
  };
  const [notice, setNotice] = useState("");
  const [bodyError, setBodyError] = useState("");
  const autoRefreshed = useRef(false);

  const dashboard = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => api.getDashboard({}),
    refetchInterval: (query) => {
      const d = query.state.data;
      if (!d) return false;
      return d.xunji.status === "refreshing" || d.appleSync.status === "refreshing"
        ? 15000
        : false;
    },
  });
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["dashboard"] });

  const refresh = useMutation({
    mutationFn: () => api.refreshAll({ includeXunji: true }),
    onSuccess: (res) => {
      setNotice(
        res.xunjiStatus === "refreshing"
          ? `${res.message}，训记同步中，稍等自动更新`
          : res.message,
      );
    },
    onError: (e) =>
      setNotice(
        `刷新没成：${e instanceof Error && e.message ? e.message : "网络或服务暂时不可用"}。页面显示的还是上次同步的数据，过会儿再点一次。`,
      ),
    onSettled: invalidate,
  });

  const setGoal = useMutation({
    mutationFn: (hours: number) => api.setSleepGoal({ hours }),
    onError: (e) => setNotice(`睡眠目标没保存：${e instanceof Error ? e.message : "请重试"}`),
    onSettled: invalidate,
  });
  const addBody = useMutation({
    mutationFn: (v: { date: string; weightKg: number | null; bodyFatPct: number | null }) =>
      api.addBodyLog({ ...v, note: null }),
    onSuccess: () => {
      setBodyError("");
      setNotice("体重记录已保存");
    },
    onError: (e) => setBodyError(e instanceof Error ? e.message : "保存失败，请重试"),
    onSettled: invalidate,
  });
  const deleteBody = useMutation({
    mutationFn: (id: number) => api.deleteBodyLog({ id }),
    onError: (e) => setNotice(`删除失败：${e instanceof Error ? e.message : "请重试"}`),
    onSettled: invalidate,
  });
  const [dedupeError, setDedupeError] = useState("");
  const dedupeDecision = useMutation({
    mutationFn: (v: { pairKey: string; decision: "merged" | "kept" | "clear" }) =>
      api.setDedupeDecision(v),
    onSuccess: () => setDedupeError(""),
    onError: (e) =>
      setDedupeError(e instanceof Error ? e.message : "去重决定没保存，请重试"),
    onSettled: invalidate,
  });
  const [dedupeSuggestions, setDedupeSuggestions] = useState<
    { key: string; verdict: "same" | "different" | "unsure"; reason: string }[]
  >([]);
  const [judgeError, setJudgeError] = useState("");
  const judgeDuplicates = useMutation({
    mutationFn: (
      groups: { key: string; xunjiText: string; watchText: string; reason: string }[],
    ) => api.judgeDuplicates({ groups }),
    onSuccess: (res) => {
      setJudgeError("");
      setDedupeSuggestions(res.suggestions);
    },
    onError: (e) =>
      setJudgeError(e instanceof Error ? e.message : "AI 判断失败，请重试"),
  });
  const [analyzeError, setAnalyzeError] = useState("");
  const analyze = useMutation({
    mutationFn: (v: { question: string; contextText: string }) =>
      api.analyzeHealth(v),
    onSuccess: () => setAnalyzeError(""),
    onError: (e) =>
      setAnalyzeError(e instanceof Error ? e.message : "分析失败，请重试"),
    onSettled: invalidate,
  });

  const data = dashboard.data;
  const derived = useMemo(() => (data ? derive(data) : null), [data]);

  // 记录滚动位置；重载（下拉刷新）后数据回来时恢复一次。
  const scrollRestored = useRef(false);
  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        try {
          sessionStorage.setItem(SCROLL_KEY, String(window.scrollY));
        } catch {
          /* 忽略 */
        }
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    if (!data || scrollRestored.current) return;
    scrollRestored.current = true;
    try {
      const y = Number(sessionStorage.getItem(SCROLL_KEY));
      if (Number.isFinite(y) && y > 0) window.scrollTo({ top: y });
    } catch {
      /* 忽略 */
    }
  }, [data]);

  // 首次打开还没有数据时自动拉一次
  useEffect(() => {
    if (
      data &&
      !autoRefreshed.current &&
      data.daily.length === 0 &&
      data.sleep.length === 0 &&
      !refresh.isPending
    ) {
      autoRefreshed.current = true;
      refresh.mutate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const syncLine = useMemo(() => {
    if (!data) return "";
    const parts: string[] = [
      pulledStamp(data.appleSync.updatedAt, "手表拉取"),
      pulledStamp(data.xunji.updatedAt, "训记拉取"),
    ];
    if (data.xunji.status === "refreshing") parts.push("训记同步中…");
    else if (data.xunji.status === "partial") parts.push("训记部分同步");
    else if (data.xunji.status === "pending") parts.push("训记待接入");
    else if (data.xunji.status === "error") parts.push("训记上次没拉成");
    if (data.appleSync.status === "error") parts.push("手表上次没拉成");
    return parts.join(" · ");
  }, [data]);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      {/* 底部留白要盖过空间页签栏 + Muse 底栏两层，末尾文字才不被遮挡 */}
      <main className="mx-auto w-full max-w-2xl px-4 pb-56">
        <header className="flex items-end justify-between gap-3 pb-4 pt-5">
          <div>
            <p className="text-sm text-[var(--dim)]">{fmtDateFull(todayLocal())}</p>
            <h1 className="mt-0.5 text-3xl font-bold">
              {TABS.find((t) => t.key === tab)?.label}
            </h1>
            {syncLine ? <p className="mt-1 text-xs text-[var(--faint)]">{syncLine}</p> : null}
          </div>
          <button
            type="button"
            onClick={() => refresh.mutate()}
            disabled={refresh.isPending}
            aria-label="刷新健康数据"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--text)] disabled:opacity-50"
          >
            <span className={refresh.isPending ? "animate-spin" : undefined}>
              <Icon name="refresh" size={20} />
            </span>
          </button>
        </header>

        {notice ? (
          <p
            role="status"
            className="mb-3 rounded-2xl bg-[var(--surface-2)] px-4 py-2.5 text-sm text-[var(--text)]"
          >
            {notice}
          </p>
        ) : null}

        {dashboard.isPending ? (
          <div className="space-y-3" aria-label="健康数据加载中" aria-busy="true" role="status">
            <p className="text-sm text-[var(--dim)]">正在加载健康数据…</p>
            <div className="h-36 animate-pulse rounded-[var(--radius)] bg-[var(--surface)]" />
            <div className="h-64 animate-pulse rounded-[var(--radius)] bg-[var(--surface)]" />
            <div className="grid grid-cols-2 gap-3">
              <div className="h-36 animate-pulse rounded-[var(--radius)] bg-[var(--surface)]" />
              <div className="h-36 animate-pulse rounded-[var(--radius)] bg-[var(--surface)]" />
            </div>
          </div>
        ) : dashboard.isError || !data || !derived ? (
          <section className="rounded-[var(--radius)] bg-[var(--surface)] p-5 text-center">
            <p className="text-base font-medium">数据没加载出来</p>
            <p className="mt-1 text-sm text-[var(--dim)]">
              {dashboard.error instanceof Error
                ? dashboard.error.message
                : "网络或服务暂时不可用"}
            </p>
            <button
              type="button"
              onClick={() => dashboard.refetch()}
              className="mt-4 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--on-accent)]"
            >
              重新加载
            </button>
          </section>
        ) : (
          <>
            {data.daily.length === 0 && data.sleep.length === 0 ? (
              <section className="mb-3 rounded-[var(--radius)] bg-[var(--surface)] p-5 text-center">
                <p className="text-base font-medium">
                  {refresh.isPending ? "正在拉取手表和训记数据…" : "还没有健康数据"}
                </p>
                <p className="mt-1 text-sm leading-6 text-[var(--dim)]">
                  Apple Watch 数据经 iPhone 同步，训记经安全连接拉取。第一次同步可能要等一会儿。
                </p>
                <button
                  type="button"
                  onClick={() => refresh.mutate()}
                  disabled={refresh.isPending}
                  className="mt-4 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-50"
                >
                  {refresh.isPending ? "同步中…" : "立即同步"}
                </button>
              </section>
            ) : null}

            {data.appleSync.message ? (
              <p className="mb-3 rounded-2xl border border-[#3d3423] bg-[#211c11] px-4 py-2.5 text-xs leading-5 text-[#e8c87a]">
                部分日期的手表数据还没从 iPhone 同步过来，缺失处不按零计算。打开 Muse 让手机同步一次即可补齐。
              </p>
            ) : null}

            {tab === "today" ? (
              <TodayPage
                data={data}
                derived={derived}
                onAnalyze={(v) => analyze.mutate(v)}
                analyzing={analyze.isPending}
                analyzeError={analyzeError}
                onGoSport={() => setTab("sport")}
                onGoLog={() => setTab("log")}
              />
            ) : null}
            {tab === "health" ? (
              <HealthPage
                data={data}
                derived={derived}
                onSetGoal={(h) => setGoal.mutate(h)}
                goalPending={setGoal.isPending}
              />
            ) : null}
            {tab === "log" ? (
              <LogPage
                data={data}
                derived={derived}
                onAddBodyLog={(v) => addBody.mutate(v)}
                onDeleteBodyLog={(id) => deleteBody.mutate(id)}
                bodyPending={addBody.isPending}
                bodyError={bodyError}
              />
            ) : null}
            {tab === "sport" ? (
              <SportPage
                data={data}
                derived={derived}
                onDedupeDecision={(v) => dedupeDecision.mutate(v)}
                dedupePending={dedupeDecision.isPending}
                dedupeError={dedupeError}
                onJudgeDuplicates={(groups) => judgeDuplicates.mutate(groups)}
                judging={judgeDuplicates.isPending}
                judgeError={judgeError}
                suggestions={dedupeSuggestions}
              />
            ) : null}
            {tab === "trends" ? <TrendsPage data={data} derived={derived} /> : null}
          </>
        )}
      </main>

      <nav
        aria-label="健康空间导航"
        className="pb-safe fixed inset-x-0 bottom-0 z-10"
      >
        <div className="mx-auto max-w-2xl px-4 pb-3">
          <div className="flex rounded-full border border-[var(--border)] bg-[#1b1c1f]/95 p-1.5 shadow-2xl backdrop-blur">
            {TABS.map((t) => {
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  aria-pressed={active}
                  aria-label={t.label}
                  className={`flex flex-1 flex-col items-center gap-0.5 rounded-full py-2 text-xs ${
                    active
                      ? "bg-[#2c2d31] font-semibold text-[var(--accent)]"
                      : "text-[var(--dim)]"
                  }`}
                >
                  <Icon name={t.icon} size={22} color={active ? "#f5a623" : "#9b9ea6"} />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>
      </nav>
    </div>
  );
}
