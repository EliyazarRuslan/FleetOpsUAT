/** True when the browser can run the in-app camera (secure context + MediaDevices). */
export function canUseInAppCamera(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof HTMLCanvasElement !== 'undefined';
}
