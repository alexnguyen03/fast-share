import { t } from "./index";

/**
 * Translates technical Rust `HostError` strings into playful TossIt copy in the active locale.
 * Unknown errors pass through unchanged so unexpected diagnostics remain visible.
 */
export function localizeError(raw: string): string {
  const message = raw.trim();
  if (!message) {
    return t().tossFailed;
  }
  const lower = message.toLowerCase();

  if (lower.includes("image is too large") || lower.includes("text is too large")) {
    return t().errTooHeavy;
  }
  if (lower.includes("pairing was rejected")) {
    return t().rejected;
  }
  if (lower.includes("pairing expired")) {
    return t().timedOut;
  }
  if (lower.includes("connection timed out") || lower.includes("ap isolation")) {
    return t().errFirewall;
  }
  if (lower.includes("different networks")) {
    const match = message.match(/this device ([^\s]+) vs other ([^\s]+)/i);
    if (match) {
      return t().errDifferentSubnet(match[1], match[2]);
    }
    return t().pairFailed;
  }
  if (lower.includes("could not reach a") && lower.includes("server")) {
    return t().offline;
  }
  if (lower.includes("not connected to the relay")) {
    return t().errRelayOffline;
  }
  if (lower.includes("too many pending requests")) {
    return t().errBusy;
  }
  if (
    lower.includes("computer did not receive") ||
    lower.includes("secure channel failed") ||
    lower.includes("connection reset") ||
    lower.includes("broken pipe")
  ) {
    return t().errConnectionLost;
  }

  return message;
}
