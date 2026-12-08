import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("~/env", () => ({ env: { VITE_TEMPLATES_API_URL: undefined } }));

import { useWebResources } from "./hooks";

describe("useWebResources", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("makes no network request when no templates source is configured", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useWebResources("templates"), {
      wrapper,
    });
    expect(result.current.data).toEqual([]);
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
