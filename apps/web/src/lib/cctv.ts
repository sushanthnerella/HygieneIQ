/** Turns "which recorder, which address, which camera" into the stream link, so nobody has to know what RTSP is. Always the small stream, never the HD one. */
export interface Brand { key: string; label: string; where: string; needsChannel: boolean; path(channel: number): string }
export const BRANDS: Brand[] = [
  { key: 'cpplus', label: 'CP Plus', where: 'The same user name and password you use on the recorder or in the gCMOB / ezyKam app.', needsChannel: true, path: (n) => `/cam/realmonitor?channel=${n}&subtype=1` },
  { key: 'dahua', label: 'Dahua or Imou', where: 'The recorder’s user name and password. For Imou, the password is the safety code on the camera’s sticker.', needsChannel: true, path: (n) => `/cam/realmonitor?channel=${n}&subtype=1` },
  { key: 'hikvision', label: 'Hikvision or Prama', where: 'The same user name and password you use on the recorder.', needsChannel: true, path: (n) => `/Streaming/Channels/${n}02` },
  { key: 'uniview', label: 'Uniview (UNV)', where: 'The same user name and password you use on the recorder.', needsChannel: true, path: (n) => `/unicast/c${n}/s1/live` },
  { key: 'tapo', label: 'TP-Link Tapo', where: 'In the Tapo app: camera, Settings, Advanced settings, Camera account. Make a user name and password there.', needsChannel: false, path: () => '/stream2' },
  { key: 'ezviz', label: 'EZVIZ', where: 'User name admin. The password is the 6-letter verification code on the camera’s sticker.', needsChannel: true, path: (n) => `/H264/ch${n}/sub/av_stream` },
];
export function streamLink(o: { brand: string; host: string; user: string; password: string; channel?: number; port?: number }): string {
  const b = BRANDS.find((x) => x.key === o.brand);
  if (!b) throw new Error('Choose a brand from the list');
  // Passwords often contain @, : or #, which would break the link.
  const e = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `rtsp://${e(o.user.trim())}:${e(o.password)}@${o.host.trim()}:${o.port ?? 554}${b.path(Math.max(1, Math.floor(o.channel ?? 1)))}`;
}
