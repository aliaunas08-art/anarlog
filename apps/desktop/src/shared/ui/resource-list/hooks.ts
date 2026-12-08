import { useQuery } from "@tanstack/react-query";

import { env } from "~/env";

/**
 * Suggested resources (e.g. templates) from an optional web source. With no
 * VITE_TEMPLATES_API_URL configured, nothing is fetched and the list is empty:
 * this build never calls Anarlog's servers.
 */
export function useWebResources<T>(endpoint: string) {
  const base = env.VITE_TEMPLATES_API_URL;
  return useQuery({
    queryKey: ["settings", endpoint, "suggestions", base ?? null],
    enabled: !!base,
    initialData: base ? undefined : ([] as T[]),
    queryFn: async () => {
      const response = await fetch(`${base!.replace(/\/$/, "")}/${endpoint}`, {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        return [];
      }
      return response.json() as Promise<T[]>;
    },
  });
}
