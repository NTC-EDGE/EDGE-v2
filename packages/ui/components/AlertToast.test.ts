import { describe, expect, it } from "bun:test";
import { GlobalToastEvent, subscribeToasts, toast } from "./toastBus";

describe("@edge/ui global toast bus", () => {
  it("emits success, error, warning, and info events to active subscribers", () => {
    const received: GlobalToastEvent[] = [];
    const unsubscribe = subscribeToasts((evt) => {
      received.push(evt);
    });

    try {
      toast.success("Statement of Account updated successfully.");
      toast.error("Failed to save SOA.");
      toast.warning("Review required.");
      toast.info("Refreshing SOA...");

      expect(received.length).toBe(4);
      expect(received[0]?.variant).toBe("success");
      expect(received[0]?.message).toBe("Statement of Account updated successfully.");
      expect(received[0]?.durationMs).toBe(4000);
      expect(received[1]?.variant).toBe("error");
      expect(received[1]?.durationMs).toBe(6000);
      expect(received[2]?.variant).toBe("warning");
      expect(received[3]?.variant).toBe("info");
    } finally {
      unsubscribe();
    }
  });

  it("ignores empty messages and stops delivering after unsubscribe", () => {
    const received: GlobalToastEvent[] = [];
    const unsubscribe = subscribeToasts((evt) => {
      received.push(evt);
    });

    toast.success("   ");
    expect(received.length).toBe(0);

    unsubscribe();
    toast.success("After unsubscribe");
    expect(received.length).toBe(0);
  });
});
