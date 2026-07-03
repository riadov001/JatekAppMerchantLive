import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useRef } from "react";
import EventSource from "react-native-sse";

const TOKEN_KEY = "jatek_token";

function buildSSEUrl(channels: string[]): string | null {
  if (channels.length === 0) return null;
  const domain = process.env.EXPO_PUBLIC_DOMAIN;
  const base = domain
    ? domain.startsWith("http")
      ? domain.replace(/\/+$/, "")
      : `https://${domain}`
    : "";
  return `${base}/api/events?channels=${channels.join(",")}`;
}

type SSEOptions = {
  /** SSE channels to subscribe to, e.g. ["restaurant:42"] */
  channels: string[];
  /** Called whenever an SSE event arrives on any subscribed channel. */
  onEvent: (eventType: string, data: unknown) => void;
  /** Whether to open the connection at all. Defaults to true. */
  enabled?: boolean;
};

/**
 * Cross-platform SSE hook (web + Expo Go native).
 *
 * Connects to GET /api/events?channels=...&token=... and calls onEvent
 * whenever a named event arrives. Automatically reconnects on error.
 */
export function useSSE({ channels, onEvent, enabled = true }: SSEOptions) {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  const channelsKey = channels.join(",");

  useEffect(() => {
    if (!enabled || channels.length === 0) return;

    let es: EventSource | null = null;
    let destroyed = false;
    let retryTimeout: ReturnType<typeof setTimeout> | null = null;

    async function connect() {
      if (destroyed) return;

      const baseUrl = buildSSEUrl(channels);
      if (!baseUrl) return;

      const token = await AsyncStorage.getItem(TOKEN_KEY);
      const url = token ? `${baseUrl}&token=${encodeURIComponent(token)}` : baseUrl;

      es = new EventSource(url);

      // react-native-sse dispatches custom event names as MessageEvent
      const knownEvents = [
        "connected",
        "new_order",
        "order_updated",
        "order_accepted",
        "driver_assigned",
      ];

      for (const evt of knownEvents) {
        es.addEventListener(evt, (e: any) => {
          try {
            const data = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
            onEventRef.current(evt, data);
          } catch {
            onEventRef.current(evt, e.data);
          }
        });
      }

      es.addEventListener("error", () => {
        es?.close();
        es = null;
        if (!destroyed) {
          retryTimeout = setTimeout(connect, 5_000);
        }
      });
    }

    connect();

    return () => {
      destroyed = true;
      if (retryTimeout) clearTimeout(retryTimeout);
      es?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, channelsKey]);
}
