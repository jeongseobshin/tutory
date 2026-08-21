import { publicConfig } from "@/lib/supabase/env";

const DEFAULT_STUN = "stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302";

/**
 * ICE configuration, read from the runtime config so a TURN relay can be added
 * to a running deployment without rebuilding the image.
 *
 * STUN alone is enough for most home networks. Symmetric NATs and strict
 * corporate firewalls need a TURN relay; without one, roughly 10-15% of calls
 * fail to connect, and `connectionState` surfaces that rather than hanging.
 */
export function iceServers(): RTCIceServer[] {
  const config = publicConfig();

  const stun = (config.stunUrls || DEFAULT_STUN)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const servers: RTCIceServer[] = [{ urls: stun }];

  if (config.turnUrl) {
    servers.push({
      urls: config.turnUrl.split(",").map((s) => s.trim()).filter(Boolean),
      username: config.turnUsername || undefined,
      credential: config.turnCredential || undefined,
    });
  }
  return servers;
}

export function hasTurn(): boolean {
  return Boolean(publicConfig().turnUrl);
}
