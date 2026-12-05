import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";
import { classifyClipboardText, isImageWithinLimit, pruneClipboardHistory } from "../src/shared/clipboard-filter";
import { buildScreenTimeSummary, localDateKey } from "../src/shared/screentime";
import { convertUnitValue } from "../src/shared/units";
import { TimersStore } from "../src/main/modules/timers-store";

describe("units converter", () => {
  it("converts temperatures and metric/imperial units accurately", () => {
    expect(convertUnitValue("temperature", 100, "c", "f")).toBeCloseTo(212, 3);
    expect(convertUnitValue("temperature", 32, "f", "c")).toBeCloseTo(0, 3);
    expect(convertUnitValue("length", 1, "km", "m")).toBe(1000);
    expect(convertUnitValue("data", 2, "gb", "mb")).toBe(2048);
    expect(convertUnitValue("currency", 10, "USD", "INR", { USD: 1, INR: 85 })).toBe(850);
  });
});

describe("clipboard helpers", () => {
  it("classifies URLs vs text and enforces 5 MB image cap and pinning", () => {
    expect(classifyClipboardText("https://github.com/sayandeep0212/Media-Island")).toBe("link");
    expect(classifyClipboardText("hello world")).toBe("text");
    expect(isImageWithinLimit("AAAA")).toBe(true);
    expect(isImageWithinLimit("A".repeat(7_500_000))).toBe(false);

    const items = [
      { id: "1", kind: "text" as const, preview: "old", pinned: true, createdAt: 10, byteSize: 3 },
      { id: "2", kind: "text" as const, preview: "expired", pinned: false, createdAt: 10, byteSize: 7 },
    ];
    const kept = pruneClipboardHistory(items, 50, 7, 10 + 15 * 86_400_000);
    expect(kept.map((i) => i.id)).toEqual(["1"]);
  });
});

describe("screentime summary & timers store", () => {
  it("computes 7-day rollups and limit alerts", () => {
    const now = Date.now();
    const today = localDateKey(now);
    const sum = buildScreenTimeSummary(
      {
        [today]: {
          dateKey: today,
          totalSec: 3600,
          apps: { Code: 2400, Chrome: 1200 },
        },
      },
      30,
      now
    );
    expect(sum.overLimit).toBe(true);
    expect(sum.sevenDaySeries.length).toBe(7);
    expect(sum.topApps[0].app).toBe("Code");
  });

  it("advances pomodoro phases and water counter cleanly", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mi-timer-"));
    const store = new TimersStore(dir);
    let snap = store.performAction({ kind: "pomodoro", action: "skip" });
    expect(snap.pomodoro.phase).toBe("break");
    expect(snap.pomodoro.completedToday).toBe(1);

    snap = store.performAction({ kind: "water", action: "addGlass" });
    snap = store.performAction({ kind: "water", action: "addGlass" });
    expect(snap.water.glasses).toBe(2);
    store.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
