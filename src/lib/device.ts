import { useEffect, useState } from 'react';

export function checkIsDesktopDevice(): boolean {
  if (typeof window === 'undefined') return true;
  const ua = window.navigator.userAgent.toLowerCase();
  const isMobileOrTabletUa =
    /android|iphone|ipad|ipod|mobile|tablet|blackberry|opera mini|iemobile|kindle|silk|playbook/.test(
      ua
    );
  const isIpadDesktopMode =
    window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1;
  const hasFinePointer =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: fine)').matches
      : true;
  const isWideViewport = window.innerWidth >= 1024;

  return !isMobileOrTabletUa && !isIpadDesktopMode && hasFinePointer && isWideViewport;
}

export function useIsDesktopDevice(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() => checkIsDesktopDevice());

  useEffect(() => {
    const update = () => setIsDesktop(checkIsDesktopDevice());
    update();
    window.addEventListener('resize', update);
    const mq =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(pointer: fine)')
        : null;
    mq?.addEventListener?.('change', update);
    return () => {
      window.removeEventListener('resize', update);
      mq?.removeEventListener?.('change', update);
    };
  }, []);

  return isDesktop;
}
