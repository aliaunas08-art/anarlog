import { beforeEach, expect, test, vi } from "vitest";

// The shipped build has VITE_CLOUD_SYNC unset ("off"): signing in must not
// start the cloud sync engine, which talked to upstream's hosted service.
vi.mock("~/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/env")>();
  return { env: { ...actual.env, VITE_CLOUD_SYNC: "off" } };
});

const fetchSpy = vi.fn();

beforeEach(() => {
  fetchSpy.mockReset();
  vi.stubGlobal("fetch", fetchSpy);
});

test("with sync off, sign-in suspends sync and makes no network call", async () => {
  const { handleCloudsyncAuthChange, refreshCloudsyncForSession } =
    await import("./cloudsync");
  const session = {
    access_token: "a.b.c",
    refresh_token: "r",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: {
      id: "u1",
      app_metadata: {},
      user_metadata: {},
      aud: "authenticated",
      created_at: "",
    },
  };
  expect(await handleCloudsyncAuthChange("SIGNED_IN", session as never)).toBe(
    "ok",
  );
  expect(await refreshCloudsyncForSession(session as never)).toBe("ok");
  expect(fetchSpy).not.toHaveBeenCalled();
});
