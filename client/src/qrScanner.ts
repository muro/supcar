interface BarcodeResult {
  rawValue?: string;
}

interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<BarcodeResult[]>;
}

interface BarcodeDetectorCtor {
  new (opts?: { formats?: string[] }): BarcodeDetectorLike;
}

export function isCameraQrScanSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector === 'function'
  );
}

export class QrCameraScanner {
  private stream: MediaStream | null = null;
  private rafId = 0;
  private running = false;

  async start(
    video: HTMLVideoElement,
    onResult: (value: string) => void,
    onError: (msg: string) => void
  ): Promise<void> {
    this.stop(video);
    const Ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
    if (!Ctor || !navigator.mediaDevices?.getUserMedia) {
      onError('In-browser QR camera scanning is unavailable here. Use Share or Paste Code below.');
      return;
    }

    try {
      const detector = new Ctor({ formats: ['qr_code'] });
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      video.srcObject = this.stream;
      await video.play();
      this.running = true;

      const scanFrame = async () => {
        if (!this.running) return;
        try {
          if (video.readyState >= 2) {
            const hits = await detector.detect(video);
            const raw = hits.find((h) => h.rawValue)?.rawValue;
            if (raw) {
              this.stop(video);
              onResult(raw);
              return;
            }
          }
        } catch {
          // keep scanning
        }
        if (this.running) {
          this.rafId = requestAnimationFrame(() => void scanFrame());
        }
      };

      this.rafId = requestAnimationFrame(() => void scanFrame());
    } catch {
      this.stop(video);
      onError('Camera access was blocked. Use Copy / Share / Paste Code instead.');
    }
  }

  stop(video?: HTMLVideoElement): void {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    if (video) {
      video.srcObject = null;
    }
  }
}
