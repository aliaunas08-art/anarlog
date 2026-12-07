import { describe, expect, it } from "vitest";

import {
  getBrowserMeetingPlatform,
  getMeetingPlatformNameForMicApp,
  getNotificationIconForDetectedApps,
} from "./meeting-apps";

describe("meeting app platform names", () => {
  it("only promotes explicitly classified meeting apps", () => {
    expect(getMeetingPlatformNameForMicApp({ id: "zoom", name: "Zoom" })).toBe(
      "Zoom",
    );
    expect(
      getMeetingPlatformNameForMicApp({
        id: "com.apple.FaceTime",
        name: "FaceTime",
      }),
    ).toBeNull();
  });

  it("detects X Calls for a browser mic app with an X call link", () => {
    const chrome = { id: "com.google.Chrome", name: "Google Chrome" };

    expect(
      getBrowserMeetingPlatform([chrome], {
        id: "event-1",
        title: "Call",
        meetingLink: "https://call.x.com/1A2b3C4d5E",
        participantNames: [],
      })?.displayName,
    ).toBe("X Calls");

    expect(
      getBrowserMeetingPlatform([chrome], {
        id: "event-2",
        title: "Call",
        location: "https://x.com/anarlog",
        participantNames: [],
      }),
    ).toBeNull();
  });
});

describe("meeting banner icon", () => {
  it("leads with the Timbre icon and badges the meeting app", async () => {
    const icon = await getNotificationIconForDetectedApps(
      [{ id: "com.example.callapp", name: "Call App" }],
      null,
    );
    expect(icon).toEqual({
      type: "overlay",
      base: { type: "app_icon" },
      badge: { type: "bundle_id", bundle_id: "com.example.callapp" },
    });
  });

  it("shows only the Timbre icon for helper binaries like corespeechd", async () => {
    const icon = await getNotificationIconForDetectedApps(
      [
        {
          id: "/System/Library/PrivateFrameworks/CoreSpeech.framework/corespeechd",
          name: "corespeechd",
        },
      ],
      null,
    );
    expect(icon).toBeNull();
  });

  it("badges app bundles given by path", async () => {
    const icon = await getNotificationIconForDetectedApps(
      [{ id: "/Applications/Example.app", name: "Example" }],
      null,
    );
    expect(icon).toEqual({
      type: "overlay",
      base: { type: "app_icon" },
      badge: { type: "path", path: "/Applications/Example.app" },
    });
  });
});
