import { describe, expect, it } from "vitest";
import {
  cleanGenericSession,
  detectAdSession,
  interpolatePlaybackPosition,
  rankMediaSessions,
} from "../src/shared/media-ranking";
import type { MediaSession } from "../src/shared/protocol";

function makeSession(overrides: Partial<MediaSession>): MediaSession {
  return {
    sessionId: "chrome.exe",
    appId: "chrome.exe",
    appName: "chrome",
    title: "Song A",
    artist: "Artist A",
    album: "",
    status: "paused",
    playing: false,
    playbackType: "music",
    positionSec: 10,
    durationSec: 200,
    startSec: 0,
    endSec: 200,
    isLive: false,
    lastUpdatedMs: 1000,
    artHash: "",
    artDataUrl: "",
    sourceIcon: "",
    isAd: false,
    viaExtension: false,
    shuffleActive: null,
    repeatMode: "none",
    controls: {
      play: true,
      pause: true,
      next: true,
      prev: true,
      seek: true,
      shuffle: false,
      repeat: false,
    },
    ...overrides,
  };
}

describe("media-ranking", () => {
  it("ranks playing sessions ahead of paused, then priority, then recency", () => {
    const s1 = makeSession({ sessionId: "vlc.exe", appId: "vlc.exe", appName: "vlc.exe", playing: false, lastUpdatedMs: 9000 });
    const s2 = makeSession({ sessionId: "spotify.exe", appId: "Spotify.exe", appName: "Spotify.exe", playing: true, lastUpdatedMs: 2000 });
    const s3 = makeSession({ sessionId: "chrome.exe", appId: "chrome.exe", appName: "chrome.exe", playing: true, lastUpdatedMs: 5000 });

    const { active, ordered } = rankMediaSessions([s1, s2, s3], {
      priorityApps: ["spotify", "chrome", "vlc"],
    });
    expect(active?.sessionId).toBe("spotify.exe");
    expect(ordered.map((x) => x.sessionId)).toEqual(["spotify.exe", "chrome.exe", "vlc.exe"]);
  });

  it("filters ignored apps and honors pinned source chip", () => {
    const s1 = makeSession({ sessionId: "spotify.exe", appId: "Spotify.exe", playing: true });
    const s2 = makeSession({ sessionId: "msedge.exe", appId: "msedge.exe", playing: false });

    const pinnedRes = rankMediaSessions([s1, s2], { pinnedSessionId: "msedge.exe" });
    expect(pinnedRes.active?.sessionId).toBe("msedge.exe");

    const ignoredRes = rankMediaSessions([s1, s2], { ignoredApps: ["msedge"] });
    expect(ignoredRes.ordered.length).toBe(1);
    expect(ignoredRes.active?.sessionId).toBe("spotify.exe");
  });

  it("detects ads and normalizes generic browser titles", () => {
    expect(detectAdSession({ title: "Advertisement", artist: "", durationSec: 15, isAd: false })).toBe(true);
    const cleaned = cleanGenericSession(
      makeSession({ appId: "chrome.exe", appName: "chrome.exe", title: "YouTube", artist: "", playing: true })
    );
    expect(cleaned.appName).toBe("Google Chrome");
    expect(cleaned.title).toBe("Google Chrome (Playing)");
    expect(cleaned.artist).toBe("Google Chrome");
  });

  it("interpolates playback position when playing and clamps to duration", () => {
    const pos = interpolatePlaybackPosition(
      { positionSec: 195, durationSec: 200, playing: true, isLive: false, lastUpdatedMs: 10_000 },
      18_000
    );
    expect(pos).toBe(200);

    const livePos = interpolatePlaybackPosition(
      { positionSec: 50, durationSec: 0, playing: true, isLive: true, lastUpdatedMs: 10_000 },
      25_000
    );
    expect(livePos).toBe(50);
  });
});
