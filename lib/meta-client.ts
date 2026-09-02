"use client";

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
  }
}

export function trackMetaEvent(eventName: string, parameters: Record<string, unknown> = {}, eventId?: string) {
  if (typeof window === "undefined" || typeof window.fbq !== "function") return;
  if (eventName === "SelectPlan") {
    if (eventId) window.fbq("trackCustom", eventName, parameters, { eventID: eventId });
    else window.fbq("trackCustom", eventName, parameters);
    return;
  }
  if (eventId) window.fbq("track", eventName, parameters, { eventID: eventId });
  else window.fbq("track", eventName, parameters);
}
