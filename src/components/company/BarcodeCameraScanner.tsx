import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { AlertCircle, Camera, Loader2, X } from 'lucide-react';
import React, { useEffect, useId, useRef, useState } from 'react';

interface BarcodeCameraScannerProps {
  onDetected: (code: string) => void;
  onClose: () => void;
}

const RETAIL_BARCODE_FORMATS: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.CODABAR,
  Html5QrcodeSupportedFormats.QR_CODE,
];

function formatCameraError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err || '');
  if (/notallowed|permission|denied/i.test(msg)) {
    return 'Permissão de câmera negada. Libere o acesso à câmera nas configurações do navegador ou utilize o leitor USB/Bluetooth.';
  }
  if (/notfound|requested device not found|no cameras/i.test(msg)) {
    return 'Nenhuma câmera disponível neste dispositivo. Utilize o leitor USB/Bluetooth ou digite o código manualmente.';
  }
  if (/notreadable|trackstart|in use/i.test(msg)) {
    return 'A câmera está em uso por outro aplicativo. Feche-o e tente novamente.';
  }
  if (/secure|https/i.test(msg)) {
    return 'O acesso à câmera exige conexão HTTPS segura.';
  }
  return 'Não foi possível iniciar a câmera. Verifique as permissões ou use o leitor físico.';
}

export const BarcodeCameraScanner: React.FC<BarcodeCameraScannerProps> = ({ onDetected, onClose }) => {
  const rawId = useId();
  const regionId = `qr-reader-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [starting, setStarting] = useState(true);
  const [camError, setCamError] = useState('');

  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const hasDecodedRef = useRef(false);

  useEffect(() => {
    let mounted = true;
    const scanner = new Html5Qrcode(regionId, {
      formatsToSupport: RETAIL_BARCODE_FORMATS,
      useBarCodeDetectorIfSupported: true,
      verbose: false,
    });

    const scanConfig = {
      fps: 12,
      qrbox: (viewfinderWidth: number, viewfinderHeight: number) => ({
        width: Math.max(180, Math.min(320, Math.floor(viewfinderWidth * 0.85))),
        height: Math.max(100, Math.min(160, Math.floor(viewfinderHeight * 0.55))),
      }),
      aspectRatio: 1.777778,
      disableFlip: false,
    };

    const handleSuccess = (decodedText: string) => {
      if (!mounted || hasDecodedRef.current) return;
      const cleaned = decodedText.trim();
      if (!cleaned) return;
      hasDecodedRef.current = true;
      onDetectedRef.current(cleaned);
    };

    async function startScanner() {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (mounted) {
          setCamError('Este navegador ou ambiente de visualização não suporta acesso à câmera.');
          setStarting(false);
        }
        return;
      }

      try {
        await scanner.start({ facingMode: 'environment' }, scanConfig, handleSuccess, () => {});
        if (mounted) setStarting(false);
      } catch (envErr) {
        // Fallback to first enumerated camera (e.g. desktop webcam without environment facingMode)
        try {
          const devices = await Html5Qrcode.getCameras();
          if (!devices || devices.length === 0) {
            throw envErr;
          }
          const rear =
            devices.find((d) => /back|rear|traseira|environment/i.test(d.label)) || devices[devices.length - 1];
          await scanner.start(rear.id, scanConfig, handleSuccess, () => {});
          if (mounted) setStarting(false);
        } catch (fallbackErr) {
          if (mounted) {
            setCamError(formatCameraError(fallbackErr || envErr));
            setStarting(false);
          }
        }
      }
    }

    void startScanner();

    return () => {
      mounted = false;
      const stopAndClear = async () => {
        try {
          if (scanner.isScanning) {
            await scanner.stop();
          }
        } catch {
          // Ignore stop race if stream never finished initializing
        }
        try {
          scanner.clear();
        } catch {
          // Ignore DOM cleanup errors on unmount
        }
      };
      void stopAndClear();
    };
  }, [regionId]);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-950 text-white overflow-hidden">
      <div className="px-3.5 py-2.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold">
          <Camera className="w-4 h-4 text-emerald-400" />
          <span>Aponte a câmera traseira para o código de barras</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
          <span>Fechar câmera</span>
        </button>
      </div>

      <div className="relative min-h-[200px] flex items-center justify-center bg-black">
        <div id={regionId} className="w-full" />

        {starting && !camError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/90 text-xs font-medium text-slate-200">
            <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
            <span>Iniciando câmera traseira...</span>
          </div>
        )}

        {camError && (
          <div className="p-4 text-xs text-amber-300 flex items-start gap-2 max-w-md">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{camError}</span>
          </div>
        )}
      </div>
    </div>
  );
};
