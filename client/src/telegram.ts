interface SafeAreaInset {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

interface TgWebApp {
  initData?: string;
  platform?: string;
  ready: () => void;
  expand: () => void;
  requestFullscreen?: () => void;
  disableVerticalSwipes?: () => void;
  safeAreaInset?: SafeAreaInset;
  contentSafeAreaInset?: SafeAreaInset;
  onEvent?: (event: string, cb: () => void) => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  openTelegramLink?: (url: string) => void;
  openLink?: (url: string) => void;
  HapticFeedback?: {
    impactOccurred: (style: 'light' | 'medium' | 'heavy') => void;
    notificationOccurred: (type: 'error' | 'success' | 'warning') => void;
  };
}

function getWebApp(): TgWebApp | null {
  const w = window as unknown as { Telegram?: { WebApp?: TgWebApp } };
  return w.Telegram?.WebApp ?? null;
}

function applySafeAreas(tg: TgWebApp): void {
  const safeTop = tg.safeAreaInset?.top ?? 0;
  const contentTop = tg.contentSafeAreaInset?.top ?? 0;
  const safeBottom = tg.safeAreaInset?.bottom ?? 0;
  const totalTop = safeTop + contentTop;

  const root = document.documentElement;
  root.style.setProperty('--app-safe-top', `${totalTop}px`);
  root.style.setProperty('--app-safe-bottom', `${safeBottom}px`);
}

export function initTelegramApp(): void {
  const tg = getWebApp();
  if (!tg) return;
  tg.ready();
  tg.expand();
  tg.disableVerticalSwipes?.();

  // Request fullscreen on mobile Telegram clients (Bot API 8.0+)
  const isMobile = tg.platform === 'android' || tg.platform === 'ios';
  if (isMobile && tg.requestFullscreen) {
    try {
      tg.requestFullscreen();
    } catch {
      // Ignore if client doesn't support fullscreen
    }
  }

  tg.setHeaderColor?.('#2B243A');
  tg.setBackgroundColor?.('#1F1A2B');

  applySafeAreas(tg);
  tg.onEvent?.('safeAreaChanged', () => applySafeAreas(tg));
  tg.onEvent?.('contentSafeAreaChanged', () => applySafeAreas(tg));
  tg.onEvent?.('fullscreenChanged', () => applySafeAreas(tg));
}

export function getTelegramInitData(): string {
  return getWebApp()?.initData ?? '';
}

export function haptic(style: 'light' | 'medium' | 'heavy' = 'light'): void {
  getWebApp()?.HapticFeedback?.impactOccurred(style);
}

export function hapticSuccess(): void {
  getWebApp()?.HapticFeedback?.notificationOccurred('success');
}

export function openTelegramChat(username: string): void {
  const clean = username.replace(/^@/, '').trim();
  if (!clean) return;
  const url = `https://t.me/${clean}`;
  const tg = getWebApp();
  if (tg?.openTelegramLink) {
    tg.openTelegramLink(url);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export function openExternalLink(url: string): void {
  const tg = getWebApp();
  if (tg?.openLink) {
    tg.openLink(url);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export function shareAppInvite(): boolean {
  const inviteText = "Приєднуйся до MOKI - Малюй. Об'єднуйся. Колаборуй. Імпровізуй! Твоя творча спільнота.";
  const appLink = 'https://t.me/mokiua_bot';
  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(appLink)}&text=${encodeURIComponent(inviteText)}`;
  const tg = getWebApp();
  if (tg?.openTelegramLink) {
    tg.openTelegramLink(shareUrl);
    return false;
  }
  if (navigator.clipboard) {
    navigator.clipboard.writeText(`${inviteText} ${appLink}`).catch(() => {});
    return true;
  }
  window.open(shareUrl, '_blank', 'noopener,noreferrer');
  return false;
}
