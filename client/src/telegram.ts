interface TgWebApp {
  initData?: string;
  ready: () => void;
  expand: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  openTelegramLink?: (url: string) => void;
  HapticFeedback?: {
    impactOccurred: (style: 'light' | 'medium' | 'heavy') => void;
    notificationOccurred: (type: 'error' | 'success' | 'warning') => void;
  };
}

function getWebApp(): TgWebApp | null {
  const w = window as unknown as { Telegram?: { WebApp?: TgWebApp } };
  return w.Telegram?.WebApp ?? null;
}

export function initTelegramApp(): void {
  const tg = getWebApp();
  if (!tg) return;
  tg.ready();
  tg.expand();
  tg.setHeaderColor?.('#2B243A');
  tg.setBackgroundColor?.('#FBF7F2');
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

export function shareAppInvite(): boolean {
  const inviteText = "Приєднуйся до MOKI - Малюй. Об'єднуйся. Колаборуй. Імпровізуй! Твоя творча спільнота.";
  const appLink = window.location.origin;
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
