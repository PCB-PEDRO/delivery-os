import { describe, expect, it } from "vitest";
import { isStoreCurrentlyOpen } from "@/lib/domain/store-hours";
import { mockStoreSettings } from "@/lib/mock-data";

describe("isStoreCurrentlyOpen (America/Maceio)", () => {
  it("blocks orders when store_settings.is_open is false even inside schedule", () => {
    // Wednesday 20:00 in Maceio (UTC-3 => 23:00 UTC)
    const wednesdayNight = new Date("2026-11-25T23:00:00.000Z");

    const status = isStoreCurrentlyOpen(
      {
        ...mockStoreSettings,
        is_open: false,
        manual_override: "FORCE_OPEN",
      },
      wednesdayNight
    );

    expect(status.isOpen).toBe(false);
    expect(status.reason).toBe("MANUAL_CLOSED");
  });

  it("opens regardless of schedule when is_open=true and manual_override=FORCE_OPEN", () => {
    const mondayMorning = new Date("2026-11-23T12:00:00.000Z"); // Monday 09:00 Maceio
    const status = isStoreCurrentlyOpen(
      {
        ...mockStoreSettings,
        is_open: true,
        manual_override: "FORCE_OPEN",
      },
      mondayMorning
    );

    expect(status.isOpen).toBe(true);
    expect(status.reason).toBe("OPEN");
  });

  it("evaluates AUTO opening_hours_json in America/Maceio timezone", () => {
    const autoSettings = {
      ...mockStoreSettings,
      is_open: true,
      manual_override: "AUTO" as const,
    };

    // Wednesday 20:00 Maceio (23:00 UTC) -> Open (18:00 - 23:30)
    const wednesdayOpen = new Date("2026-11-25T23:00:00.000Z");
    expect(isStoreCurrentlyOpen(autoSettings, wednesdayOpen)).toEqual({
      isOpen: true,
      reason: "OPEN",
    });

    // Wednesday 15:00 Maceio (18:00 UTC) -> Closed (before 18:00)
    const wednesdayBeforeOpen = new Date("2026-11-25T18:00:00.000Z");
    expect(isStoreCurrentlyOpen(autoSettings, wednesdayBeforeOpen)).toEqual({
      isOpen: false,
      reason: "OUTSIDE_HOURS",
    });

    // Monday 20:00 Maceio (23:00 UTC) -> Closed (day 1 disabled)
    const mondayNight = new Date("2026-11-23T23:00:00.000Z");
    expect(isStoreCurrentlyOpen(autoSettings, mondayNight)).toEqual({
      isOpen: false,
      reason: "OUTSIDE_HOURS",
    });
  });

  it("handles overnight shift crossing midnight in AUTO mode", () => {
    const overnightSettings = {
      is_open: true,
      manual_override: "AUTO" as const,
      opening_hours_json: [
        { day: 5 as const, enabled: true, open: "18:00", close: "02:00" }, // Friday -> Saturday 02:00
        { day: 6 as const, enabled: false, open: "18:00", close: "23:30" },
      ],
    };

    // Saturday 01:00 Maceio = 04:00 UTC
    const saturday1amMaceio = new Date("2026-11-28T04:00:00.000Z");
    expect(isStoreCurrentlyOpen(overnightSettings, saturday1amMaceio)).toEqual({
      isOpen: true,
      reason: "OPEN",
    });

    // Saturday 02:30 Maceio = 05:30 UTC (after close)
    const saturday230amMaceio = new Date("2026-11-28T05:30:00.000Z");
    expect(
      isStoreCurrentlyOpen(overnightSettings, saturday230amMaceio)
    ).toEqual({
      isOpen: false,
      reason: "OUTSIDE_HOURS",
    });
  });
});
