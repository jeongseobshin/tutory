/**
 * ICE configuration.
 *
 * STUN alone is enough for most home networks. Symmetric NATs and strict
 * corporate firewalls need a TURN relay — set NEXT_PUBLIC_TURN_URL and its
 * credentials to add one. Without TURN, roughly 10-15% of calls fail to
 * connect; `connectionState` surfaces that to the user rather than hanging.
 */
export function iceServers(): RTCIceServer[] {
  const stun = (process.env.NEXT_PUBLIC_STUN_URLS ?? "stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const servers: RTCIceServer[] = [{ urls: stun }];

  const turnUrl = process.env.NEXT_PUBLIC_TURN_URL;
  if (turnUrl) {
    servers.push({
      urls: turnUrl.split(",").map((s) => s.trim()),
      username: process.env.NEXT_PUBLIC_TURN_USERNAME,
      credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL,
    });
  }
  return servers;
}

export function hasTurn(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_TURN_URL);
}
