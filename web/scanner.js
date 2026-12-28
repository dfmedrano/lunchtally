// Finds QR codes with the camera. Uses the phone's own reader when the browser offers one, and
// jsQR everywhere else (iPhones, for example).

const PAUSE = 120;
const MAX_SIDE = 800;

/** Starts the camera in `video` and calls `onCode` with each code. Returns a stop function. */
export async function startScanner(video, onCode) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'environment' },
    audio: false,
  });
  let running = true;
  const stop = () => {
    running = false;
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  };

  try {
    video.srcObject = stream;
    await video.play();
    const read = await createReader();
    (async () => {
      while (running) {
        const code = await read(video).catch(() => null);
        if (running && code) onCode(code);
        await new Promise((resolve) => setTimeout(resolve, PAUSE));
      }
    })();
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}

async function createReader() {
  if ('BarcodeDetector' in window) {
    const formats = await window.BarcodeDetector.getSupportedFormats().catch(() => []);
    if (formats.includes('qr_code')) {
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      return async (video) => (await detector.detect(video))[0]?.rawValue;
    }
  }

  await loadJsQR();
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    if (!video.videoWidth) return null;
    const scale = Math.min(1, MAX_SIDE / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    return window.jsQR(image.data, image.width, image.height)?.data;
  };
}

function loadJsQR() {
  if (window.jsQR) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'vendor/jsQR.js';
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
}
