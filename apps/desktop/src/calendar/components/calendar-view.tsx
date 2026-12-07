import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addDays,
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  startOfMonth,
  startOfDay,
  startOfWeek,
  subMonths,
} from "date-fns";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useHotkeys } from "react-hotkeys-hook";

import {
  ArrowsClockwise,
  CaretLeft,
  CaretRight,
} from "@anlg/ui/components/icons";
import { Button } from "@anlg/ui/components/ui/button";
import {
  ButtonGroup,
  ButtonGroupSeparator,
} from "@anlg/ui/components/ui/button-group";
import { Spinner } from "@anlg/ui/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@anlg/ui/components/ui/tooltip";
import { useMountEffect } from "@anlg/ui/hooks/use-mount-effect";
import { useSquircleRef } from "@anlg/ui/hooks/use-squircle";
import { cn } from "@anlg/utils";

import { useSync } from "./context";
import { DayCell } from "./day-cell";
import { getCalendarConnectionKey } from "./shared";
import { TimeGridView } from "./time-grid-view";

import { useBillingAccess } from "~/auth/billing-context";
import { useConnections } from "~/auth/useConnections";
import {
  useCalendarData,
  useEnabledCalendars,
  useNow,
  useSyncWhenCalendarConnectionsChange,
  useWeekStartsOn,
} from "~/calendar/hooks";
import { useCalendarNavigation } from "~/calendar/navigation";
import type { CalendarSyncRange } from "~/services/calendar";
import { useTabs } from "~/store/zustand/tabs";

const WEEKDAY_HEADERS_SUN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAY_HEADERS_MON = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const VIEW_BREAKPOINTS = [
  { minWidth: 700, cols: 7 },
  { minWidth: 400, cols: 4 },
  { minWidth: 200, cols: 2 },
  { minWidth: 0, cols: 1 },
] as const;

const COMPACT_SCROLL_PAST_DAYS = 42;
const COMPACT_SCROLL_FUTURE_DAYS = 42;
const VISIBLE_RANGE_SYNC_QUERY_KEY = "calendar-visible-range-sync";
const VISIBLE_RANGE_SYNC_STALE_MS = 60 * 1000;

function useVisibleCols(ref: React.RefObject<HTMLDivElement | null>) {
  const [cols, setCols] = useState(7);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const observer = new ResizeObserver((entries) => {
      const { width } = entries[0].contentRect;
      const match = VIEW_BREAKPOINTS.find((bp) => width >= bp.minWidth);
      const next = match?.cols ?? 1;
      setCols((prev) => (prev === next ? prev : next));
    });

    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);

  return cols;
}

export type CalendarViewMode = "month" | "days";
type CalendarViewPrefs = { mode: CalendarViewMode; dayCount: number };

const VIEW_PREFS_KEY = "timbre.calendar.view";
const DEFAULT_VIEW_PREFS: CalendarViewPrefs = { mode: "month", dayCount: 7 };

// Remembered per device so the calendar reopens in the last view.
function readViewPrefs(): CalendarViewPrefs {
  try {
    const raw = localStorage.getItem(VIEW_PREFS_KEY);
    if (!raw) return DEFAULT_VIEW_PREFS;
    const parsed = JSON.parse(raw) as Partial<CalendarViewPrefs>;
    const mode = parsed.mode === "days" ? "days" : "month";
    const dayCount = Math.min(9, Math.max(1, Number(parsed.dayCount) || 7));
    return { mode, dayCount };
  } catch {
    return DEFAULT_VIEW_PREFS;
  }
}

function writeViewPrefs(prefs: CalendarViewPrefs) {
  try {
    localStorage.setItem(VIEW_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Storage can be unavailable; the view still works for this session.
  }
}

/** The first day shown in an N-day view anchored on `anchor`. */
export function daysViewStart(
  anchor: Date,
  dayCount: number,
  weekStartsOn: 0 | 1 | 2 | 3 | 4 | 5 | 6,
) {
  return dayCount === 7
    ? startOfWeek(anchor, { weekStartsOn })
    : startOfDay(anchor);
}

export function CalendarView() {
  const { scheduleSync } = useSync();
  const { isPaid } = useBillingAccess();
  const { data: connections } = useConnections(isPaid);
  const connectionKey = useMemo(
    () => getCalendarConnectionKey(connections),
    [connections],
  );
  useSyncWhenCalendarConnectionsChange(connectionKey, scheduleSync);
  const now = useNow();
  const weekStartsOn = useWeekStartsOn();
  const weekOpts = useMemo(() => ({ weekStartsOn }), [weekStartsOn]);
  const [currentMonth, setCurrentMonth] = useState(now);
  const [visibleStart, setVisibleStart] = useState(() => startOfDay(now));
  const [compactVisibleStart, setCompactVisibleStart] = useState(() =>
    startOfDay(now),
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const navGroupRef = useSquircleRef<HTMLDivElement>();
  const compactScrollRef = useRef<HTMLDivElement>(null);
  const compactBaseRef = useRef(startOfDay(now));
  const cols = useVisibleCols(containerRef);
  const calendarData = useCalendarData();
  const enabledCalendars = useEnabledCalendars();

  useMountEffect(() => {
    scheduleSync();
  });

  const [viewPrefs, setViewPrefsState] = useState(readViewPrefs);
  const setViewPrefs = useCallback((next: CalendarViewPrefs) => {
    setViewPrefsState(next);
    writeViewPrefs(next);
  }, []);
  const [daysAnchor, setDaysAnchor] = useState(() => startOfDay(now));
  const isDaysView = viewPrefs.mode === "days";
  const dayCount = viewPrefs.dayCount;
  // Narrow windows can't fit a month grid; they fall back to the day strip.
  const isMonthView = !isDaysView && cols === 7;
  const isCompactView = !isDaysView && !isMonthView;

  const advanceCompact = useCallback(
    (direction: -1 | 1) => {
      const next = addDays(compactBaseRef.current, direction * cols);
      compactBaseRef.current = next;
      setVisibleStart(next);
    },
    [cols],
  );

  const goToPrev = useCallback(() => {
    if (isDaysView) {
      setDaysAnchor((d) => addDays(d, -dayCount));
    } else if (isMonthView) {
      setCurrentMonth((m) => subMonths(m, 1));
    } else {
      advanceCompact(-1);
    }
  }, [isDaysView, dayCount, isMonthView, advanceCompact]);

  const goToNext = useCallback(() => {
    if (isDaysView) {
      setDaysAnchor((d) => addDays(d, dayCount));
    } else if (isMonthView) {
      setCurrentMonth((m) => addMonths(m, 1));
    } else {
      advanceCompact(1);
    }
  }, [isDaysView, dayCount, isMonthView, advanceCompact]);

  const goToToday = useCallback(() => {
    const todayStart = startOfDay(now);
    compactBaseRef.current = todayStart;
    setCurrentMonth(now);
    setDaysAnchor(todayStart);
    setVisibleStart(todayStart);
    setCompactVisibleStart(todayStart);
  }, [now]);

  // Switching views keeps the date you were looking at: the month you were
  // in opens on today if it's this month, otherwise on its first day.
  const showDays = useCallback(
    (count: number) => {
      if (!isDaysView) {
        setDaysAnchor(
          isSameMonth(currentMonth, now)
            ? startOfDay(now)
            : startOfMonth(currentMonth),
        );
      }
      setViewPrefs({ mode: "days", dayCount: count });
    },
    [isDaysView, currentMonth, now, setViewPrefs],
  );

  const showMonth = useCallback(() => {
    if (isDaysView) setCurrentMonth(daysAnchor);
    setViewPrefs({ mode: "month", dayCount });
  }, [isDaysView, daysAnchor, dayCount, setViewPrefs]);

  useCalendarShortcuts({
    onDay: () => showDays(1),
    onWeek: () => showDays(7),
    onMonth: showMonth,
    onDayCount: showDays,
    onToday: goToToday,
    onPrev: goToPrev,
    onNext: goToNext,
  });

  const days = useMemo(() => {
    if (isDaysView) {
      const start = daysViewStart(daysAnchor, dayCount, weekStartsOn);
      return eachDayOfInterval({
        start,
        end: addDays(start, dayCount - 1),
      });
    }

    if (isMonthView) {
      const monthStart = startOfMonth(currentMonth);
      const monthEnd = endOfMonth(currentMonth);
      const calStart = startOfWeek(monthStart, weekOpts);
      const calEnd = endOfWeek(monthEnd, weekOpts);
      return eachDayOfInterval({ start: calStart, end: calEnd });
    }

    return eachDayOfInterval({
      start: addDays(visibleStart, -COMPACT_SCROLL_PAST_DAYS),
      end: addDays(visibleStart, COMPACT_SCROLL_FUTURE_DAYS - 1),
    });
  }, [
    currentMonth,
    daysAnchor,
    dayCount,
    isDaysView,
    isMonthView,
    visibleStart,
    weekOpts,
    weekStartsOn,
  ]);

  const visibleRange = useMemo<CalendarSyncRange | null>(() => {
    const firstDay = days[0];
    const lastDay = days[days.length - 1];
    if (!firstDay || !lastDay) return null;

    return {
      from: startOfDay(firstDay),
      to: startOfDay(addDays(lastDay, 1)),
    };
  }, [days]);

  const enabledCalendarKey = useMemo(
    () =>
      enabledCalendars
        .map((calendar) => calendar.id)
        .sort()
        .join(","),
    [enabledCalendars],
  );

  useVisibleRangeSync(visibleRange, enabledCalendarKey);

  // Tell the sidebar mini month what's on screen (the month itself, not the
  // spill-over days, in month view).
  const setNavVisibleRange = useCalendarNavigation((s) => s.setVisibleRange);
  useEffect(() => {
    if (isMonthView) {
      setNavVisibleRange(
        startOfMonth(currentMonth),
        addDays(endOfMonth(currentMonth), 1),
      );
    } else if (isDaysView && visibleRange) {
      setNavVisibleRange(visibleRange.from, visibleRange.to);
    } else if (isCompactView) {
      setNavVisibleRange(
        compactVisibleStart,
        addDays(compactVisibleStart, cols),
      );
    }
  }, [
    cols,
    compactVisibleStart,
    currentMonth,
    isCompactView,
    isDaysView,
    isMonthView,
    setNavVisibleRange,
    visibleRange,
  ]);

  // The mini month asks to jump to a day.
  const focusRequest = useCalendarNavigation((s) => s.focusRequest);
  const [handledFocusSeq, setHandledFocusSeq] = useState(
    () => focusRequest?.seq ?? 0,
  );
  if (focusRequest && focusRequest.seq !== handledFocusSeq) {
    setHandledFocusSeq(focusRequest.seq);
    const target = startOfDay(focusRequest.date);
    setCurrentMonth(target);
    setDaysAnchor(target);
    // The compact strip's effect moves its base to this start.
    setVisibleStart(target);
  }

  const visibleHeaders =
    weekStartsOn === 1 ? WEEKDAY_HEADERS_MON : WEEKDAY_HEADERS_SUN;

  useEffect(() => {
    if (!isCompactView) {
      return;
    }

    const el = compactScrollRef.current;
    if (el) {
      const dayWidth = el.clientWidth / cols;
      el.scrollTo({ left: COMPACT_SCROLL_PAST_DAYS * dayWidth });
    }
    compactBaseRef.current = visibleStart;
    setCompactVisibleStart(visibleStart);
  }, [isCompactView, visibleStart, cols]);

  const handleCompactScroll = useCallback(() => {
    const el = compactScrollRef.current;
    if (!el || cols <= 0) {
      return;
    }

    const dayWidth = el.clientWidth / cols;
    if (dayWidth <= 0) {
      return;
    }

    const maxStartIndex = Math.max(0, days.length - cols);
    const startIndex = Math.min(
      maxStartIndex,
      Math.max(0, Math.round(el.scrollLeft / dayWidth)),
    );
    const nextStart = startOfDay(addDays(days[0], startIndex));

    setCompactVisibleStart((prev) => {
      if (prev.getTime() === nextStart.getTime()) {
        return prev;
      }
      compactBaseRef.current = nextStart;
      return nextStart;
    });
  }, [cols, days]);

  const compactContentWidth = `${(days.length / cols) * 100}%`;

  return (
    <div ref={containerRef} className="flex h-full flex-col overflow-hidden">
      <div
        data-tauri-drag-region
        className={cn([
          "flex items-center justify-between",
          "border-border h-12 border-b py-2 pr-3 pl-3 select-none",
        ])}
      >
        <div className="flex items-center gap-2">
          <h2 className="text-foreground text-sm font-semibold">
            {isDaysView
              ? formatRangeTitle(days)
              : isMonthView
                ? format(currentMonth, "MMMM yyyy")
                : format(compactVisibleStart, "MMMM yyyy")}
          </h2>
          <CalendarSyncHeaderControls />
        </div>
        <div className="flex items-center gap-2">
          <ViewSwitcher
            mode={viewPrefs.mode}
            dayCount={dayCount}
            onDay={() => showDays(1)}
            onWeek={() => showDays(7)}
            onMonth={showMonth}
          />
          <ButtonGroup
            ref={navGroupRef}
            data-tauri-drag-region="false"
            className={cn([
              "border-border h-7 overflow-hidden rounded-full border",
              "bg-card",
            ])}
          >
            {/* The group carries the squircle; segments must not clip themselves. */}
            <Button
              variant="ghost"
              size="icon"
              smoothCorners={false}
              className="hover:bg-accent h-full w-7 rounded-none border-0 bg-transparent shadow-none"
              onClick={goToPrev}
            >
              <CaretLeft className="size-3.5" />
            </Button>
            <ButtonGroupSeparator className="bg-accent" />
            <Button
              variant="ghost"
              size="sm"
              smoothCorners={false}
              className={cn([
                "h-full rounded-none border-0",
                "hover:bg-accent bg-transparent px-2 text-xs shadow-none",
              ])}
              onClick={goToToday}
            >
              Today
            </Button>
            <ButtonGroupSeparator className="bg-accent" />
            <Button
              variant="ghost"
              size="icon"
              smoothCorners={false}
              className="hover:bg-accent h-full w-7 rounded-none border-0 bg-transparent shadow-none"
              onClick={goToNext}
            >
              <CaretRight className="size-3.5" />
            </Button>
          </ButtonGroup>
        </div>
      </div>

      {isDaysView ? (
        <TimeGridView days={days} calendarData={calendarData} />
      ) : isMonthView ? (
        <>
          <div
            className="border-border grid border-b"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {visibleHeaders.map((day, i) => (
              <div
                key={`${day}-${i}`}
                className={cn([
                  "text-center text-xs font-medium",
                  "py-2",
                  i < visibleHeaders.length - 1 && "border-r-border border-r",
                  day === "Sat" || day === "Sun"
                    ? "text-muted-foreground"
                    : "text-foreground",
                ])}
              >
                {day}
              </div>
            ))}
          </div>

          <div
            className="grid min-h-0 flex-1 auto-rows-[minmax(7.5rem,1fr)] overflow-y-auto"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {days.map((day) => (
              <DayCell
                key={day.toISOString()}
                day={day}
                isCurrentMonth={isSameMonth(day, currentMonth)}
                calendarData={calendarData}
              />
            ))}
          </div>
        </>
      ) : (
        <div
          ref={compactScrollRef}
          className={cn([
            "scrollbar-hide min-h-0 flex-1 overflow-x-auto overflow-y-hidden",
            "snap-x snap-mandatory overscroll-x-contain",
          ])}
          onScroll={handleCompactScroll}
        >
          <div
            className="grid h-full min-w-full grid-rows-[auto_minmax(0,1fr)]"
            style={{
              width: compactContentWidth,
              gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
            }}
          >
            {days.map((day) => {
              const label = format(day, "EEE");
              return (
                <div
                  key={`header-${day.toISOString()}`}
                  className={cn([
                    "border-r-border border-b-border snap-start border-r border-b",
                    "py-2 text-center text-xs font-medium",
                    label === "Sat" || label === "Sun"
                      ? "text-muted-foreground"
                      : "text-foreground",
                  ])}
                >
                  {label}
                </div>
              );
            })}
            {days.map((day) => (
              <DayCell
                key={day.toISOString()}
                day={day}
                isCurrentMonth={true}
                calendarData={calendarData}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function useVisibleRangeSync(
  range: CalendarSyncRange | null,
  enabledCalendarKey: string,
) {
  const { canSync, syncRange } = useSync();
  const from = range?.from.toISOString();
  const to = range?.to.toISOString();

  // eslint-disable-next-line @tanstack/query/exhaustive-deps -- ISO bounds and the enabled-calendar key fully identify the range; syncRange only executes it.
  useQuery({
    queryKey: [VISIBLE_RANGE_SYNC_QUERY_KEY, from, to, enabledCalendarKey],
    queryFn: async ({ signal }) => {
      if (!range) return null;
      await syncRange(range, signal);
      return null;
    },
    enabled: Boolean(range && canSync),
    staleTime: VISIBLE_RANGE_SYNC_STALE_MS,
    gcTime: 10 * VISIBLE_RANGE_SYNC_STALE_MS,
    retry: false,
  });
}

function CalendarSyncHeaderControls() {
  const queryClient = useQueryClient();
  const { status, cancelDebouncedSync, scheduleSync } = useSync();
  const refreshFeedbackTimeoutRef = useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  const [showManualRefreshFeedback, setShowManualRefreshFeedback] =
    useState(false);

  useMountEffect(() => {
    return () => {
      if (refreshFeedbackTimeoutRef.current) {
        clearTimeout(refreshFeedbackTimeoutRef.current);
      }
    };
  });

  const handleRefresh = useCallback(() => {
    if (refreshFeedbackTimeoutRef.current) {
      clearTimeout(refreshFeedbackTimeoutRef.current);
    }
    setShowManualRefreshFeedback(true);
    refreshFeedbackTimeoutRef.current = setTimeout(() => {
      refreshFeedbackTimeoutRef.current = null;
      setShowManualRefreshFeedback(false);
    }, 1500);
    void queryClient.invalidateQueries({
      queryKey: [VISIBLE_RANGE_SYNC_QUERY_KEY],
    });
    cancelDebouncedSync();
    scheduleSync();
  }, [cancelDebouncedSync, queryClient, scheduleSync]);

  const showSyncIndicator = showManualRefreshFeedback || status !== "idle";
  const statusText =
    status === "scheduled"
      ? "Sync scheduled"
      : showSyncIndicator
        ? "Syncing"
        : null;

  return (
    <div className="flex items-center">
      {showSyncIndicator ? (
        <Tooltip delayDuration={0}>
          <TooltipTrigger asChild>
            <span className="text-muted-foreground flex size-6 items-center justify-center">
              <Spinner size={12} />
            </span>
          </TooltipTrigger>
          <TooltipContent side="bottom">{statusText}</TooltipContent>
        </Tooltip>
      ) : (
        <Button
          variant="ghost"
          size="icon"
          className="size-6"
          data-tauri-drag-region="false"
          onClick={handleRefresh}
        >
          <ArrowsClockwise className="size-3.5" />
        </Button>
      )}
    </div>
  );
}

function formatRangeTitle(days: Date[]) {
  const first = days[0];
  const last = days[days.length - 1];
  if (!first || !last) return "";
  if (isSameMonth(first, last)) return format(first, "MMMM yyyy");
  if (first.getFullYear() === last.getFullYear()) {
    return `${format(first, "MMM")} – ${format(last, "MMM yyyy")}`;
  }
  return `${format(first, "MMM yyyy")} – ${format(last, "MMM yyyy")}`;
}

/**
 * Single-key navigation, as in Notion Calendar: D day, W week, M month,
 * 1-9 days shown, T today, J/K or arrows for next/previous. Only active while
 * the calendar tab is in front, and never while typing.
 */
function useCalendarShortcuts(handlers: {
  onDay: () => void;
  onWeek: () => void;
  onMonth: () => void;
  onDayCount: (count: number) => void;
  onToday: () => void;
  onPrev: () => void;
  onNext: () => void;
}) {
  const isActive = useTabs((state) => state.currentTab?.type === "calendar");
  const options = { enabled: isActive, preventDefault: true };

  useHotkeys("d", handlers.onDay, options, [handlers.onDay]);
  useHotkeys("w", handlers.onWeek, options, [handlers.onWeek]);
  useHotkeys("m", handlers.onMonth, options, [handlers.onMonth]);
  useHotkeys("t", handlers.onToday, options, [handlers.onToday]);
  useHotkeys(["j", "right"], handlers.onNext, options, [handlers.onNext]);
  useHotkeys(["k", "left"], handlers.onPrev, options, [handlers.onPrev]);
  useHotkeys(
    "1,2,3,4,5,6,7,8,9",
    (event) => {
      const count = Number(event.key);
      if (count >= 1 && count <= 9) handlers.onDayCount(count);
    },
    options,
    [handlers.onDayCount],
  );
}

function ViewSwitcher({
  mode,
  dayCount,
  onDay,
  onWeek,
  onMonth,
}: {
  mode: CalendarViewMode;
  dayCount: number;
  onDay: () => void;
  onWeek: () => void;
  onMonth: () => void;
}) {
  const options = [
    {
      key: "day",
      label: "Day",
      hint: "D",
      active: mode === "days" && dayCount === 1,
      onClick: onDay,
    },
    {
      key: "week",
      label:
        mode === "days" && dayCount !== 1 && dayCount !== 7
          ? `${dayCount} days`
          : "Week",
      hint: "W",
      active: mode === "days" && dayCount !== 1,
      onClick: onWeek,
    },
    {
      key: "month",
      label: "Month",
      hint: "M",
      active: mode === "month",
      onClick: onMonth,
    },
  ];

  return (
    <div
      data-tauri-drag-region="false"
      className="bg-muted flex h-7 items-center rounded-full p-0.5"
      role="tablist"
      aria-label="Calendar view"
    >
      {options.map((option) => (
        <Tooltip key={option.key} delayDuration={400}>
          <TooltipTrigger asChild>
            <button
              type="button"
              role="tab"
              aria-selected={option.active}
              onClick={option.onClick}
              className={cn([
                "h-6 rounded-full px-2.5 text-xs transition-colors",
                option.active
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              ])}
            >
              {option.label}
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {option.label}{" "}
            <span className="text-muted-foreground ml-1">{option.hint}</span>
          </TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}
