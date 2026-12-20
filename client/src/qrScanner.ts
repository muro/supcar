import jsQR from 'jsqr';

export function isCameraQrScanSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

// Decode locally so offline pairing works on browsers without BarcodeDetector.
export class QrCameraScanner {
  private stream?: MediaStream;
  private timer?: ReturnType<typeof setTimeout>;
  private video?: HTMLVideoElement;
  private generation = 0;

  async start(
    video: HTMLVideoElement,
    onResult: (value: string) => void,
    onError: (msg: string) => void
  ): Promise<void> {
    this.stop();
    const current = this.generation;
    if (!isCameraQrScanSupported()) {
      onError('Use the phone camera for a join link, or paste a shared invite.');
      return;
    }
    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Camera preview unavailable');
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      if (current !== this.generation) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      this.video = video;
      this.stream = stream;
      video.srcObject = stream;
      await video.play();

      const scan = () => {
        if (current !== this.generation) return;
        const { videoWidth: width, videoHeight: height } = video;
        if (video.readyState >= 2 && width && height) {
          const scale = Math.min(1, 960 / Math.max(width, height));
          const w = Math.round(width * scale), h = Math.round(height * scale);
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
          }
          ctx.drawImage(video, 0, 0, w, h);
          const value = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' })?.data;
          if (value) {
            this.stop();
            onResult(value);
            return;
          }
        }
        this.timer = setTimeout(scan, 130);
      };
      scan();
    } catch {
      if (current !== this.generation) return;
      this.stop();
      onError('Camera unavailable. Allow camera access or paste the shared invite or reply.');
    }
  }

  stop(): void {
    this.generation++;
    clearTimeout(this.timer);
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = undefined;
    if (this.video) this.video.srcObject = null;
    this.video = undefined;
  }
}
