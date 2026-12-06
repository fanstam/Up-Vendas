import { useCallback, useEffect, useRef, useState } from 'react';

interface VendorDocument extends Document {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface VendorElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

function getFullscreenElement(): Element | null {
  if (typeof document === 'undefined') return null;
  const doc = document as VendorDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

function isFullscreenApiSupported(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as VendorDocument;
  const root = document.documentElement as VendorElement | null;
  const enabledFlag = doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled;
  const hasMethod = Boolean(root?.requestFullscreen || root?.webkitRequestFullscreen);
  return Boolean(enabledFlag && hasMethod);
}

export function useFullscreen() {
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => Boolean(getFullscreenElement()));
  const [isSupported, setIsSupported] = useState<boolean>(() => isFullscreenApiSupported());
  const [warning, setWarning] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const showWarning = useCallback((message: string) => {
    setWarning(message);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setWarning(null);
      timerRef.current = null;
    }, 6000);
  }, []);

  const clearWarning = useCallback(() => {
    setWarning(null);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    setIsSupported(isFullscreenApiSupported());
    setIsFullscreen(Boolean(getFullscreenElement()));

    const handleChange = () => {
      setIsFullscreen(Boolean(getFullscreenElement()));
    };

    const handleError = () => {
      setIsFullscreen(Boolean(getFullscreenElement()));
      showWarning(
        'Não foi possível ativar a tela cheia neste ambiente (permissão bloqueada pelo navegador ou iframe). Abra em uma nova aba para expandir.'
      );
    };

    document.addEventListener('fullscreenchange', handleChange);
    document.addEventListener('webkitfullscreenchange', handleChange);
    document.addEventListener('fullscreenerror', handleError);
    document.addEventListener('webkitfullscreenerror', handleError);

    return () => {
      document.removeEventListener('fullscreenchange', handleChange);
      document.removeEventListener('webkitfullscreenchange', handleChange);
      document.removeEventListener('fullscreenerror', handleError);
      document.removeEventListener('webkitfullscreenerror', handleError);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, [showWarning]);

  const toggleFullscreen = useCallback(async () => {
    clearWarning();
    const doc = document as VendorDocument;
    const root = document.documentElement as VendorElement;

    if (getFullscreenElement()) {
      try {
        if (typeof doc.exitFullscreen === 'function') {
          await doc.exitFullscreen();
        } else if (typeof doc.webkitExitFullscreen === 'function') {
          await doc.webkitExitFullscreen();
        }
      } catch {
        showWarning('Não foi possível sair da tela cheia automaticamente. Pressione ESC para retornar.');
      }
      return;
    }

    if (!isFullscreenApiSupported()) {
      showWarning(
        'Modo tela cheia bloqueado neste ambiente (navegador ou iframe sem permissão allowfullscreen). Abra o sistema em uma nova aba.'
      );
      return;
    }

    try {
      if (typeof root.requestFullscreen === 'function') {
        await root.requestFullscreen();
      } else if (typeof root.webkitRequestFullscreen === 'function') {
        await root.webkitRequestFullscreen();
      } else {
        showWarning('Seu navegador não suporta a API nativa de tela cheia.');
      }
    } catch {
      showWarning(
        'A tela cheia foi bloqueada pelas políticas deste navegador ou iframe. Abra em uma nova guia para usar a tela cheia.'
      );
    }
  }, [clearWarning, showWarning]);

  return {
    isFullscreen,
    isSupported,
    warning,
    clearWarning,
    toggleFullscreen,
  };
}
