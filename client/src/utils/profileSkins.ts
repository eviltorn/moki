export interface ProfileSkin {
  badgeId: string;
  avatarFrame?: string;
  avatarLayer?: 'under' | 'over';
  coverLeft?: string;
  coverRight?: string;
  coverLeftClass?: string;
  coverRightClass?: string;
  myCoverLeftClass?: string;
  myCoverRightClass?: string;
  coverClassName?: string;
  shadow?: string;
}

export const PROFILE_SKINS: Record<string, ProfileSkin> = {
  virus: {
    badgeId: 'virus',
    avatarFrame: '/skins/avatar_virus.svg?v=2',
    avatarLayer: 'under',
    coverLeft: '/skins/cover_left_virus.svg?v=2',
    coverRight: '/skins/cover_right_virus.svg?v=2',
    shadow: 'drop-shadow(0 4px 8px rgba(0, 0, 0, 0.36))',
  },
  super_match: {
    badgeId: 'super_match',
    avatarFrame: '/skins/avatar_super_match.svg?v=1',
    avatarLayer: 'under',
    coverLeft: '/skins/cover_left_super_match.svg?v=1',
    coverRight: '/skins/cover_right_super_match.svg?v=1',
    coverLeftClass: '-left-[15px] top-[0px] h-[136px] w-[136px]',
    coverRightClass: '-right-[22px] -top-[9px] h-[136px] w-[136px]',
    myCoverLeftClass: '-left-[17px] top-[0px] h-[136px] w-[136px]',
    myCoverRightClass: '-right-[23px] -top-[9px] h-[136px] w-[136px]',
    shadow: 'drop-shadow(0 4px 8px rgba(0, 0, 0, 0.36))',
  },
  matrix: {
    badgeId: 'matrix',
    coverClassName: 'matrix-cover-glitch',
  },
  astroart: {
    badgeId: 'astroart',
    avatarFrame: '/skins/avatar_astroart.svg?v=1',
    avatarLayer: 'under',
    coverLeft: '/skins/cover_left_astroart.svg?v=1',
    coverRight: '/skins/cover_right_astroart.svg?v=1',
    shadow: 'drop-shadow(0 4px 10px rgba(0, 0, 0, 0.42))',
  },
};

export function getActiveProfileSkin(badges?: { id: string }[] | string[], astroartTier = 3): ProfileSkin | null {
  if (!badges || badges.length === 0) return null;
  // Pick the last pinned badge that has a matching profile skin (each skin badge replaces any previous one)
  for (let i = badges.length - 1; i >= 0; i -= 1) {
    const item = badges[i];
    const id = typeof item === 'string' ? item : item.id;
    if (id === 'astroart' && astroartTier < 3) continue;
    if (PROFILE_SKINS[id]) {
      return PROFILE_SKINS[id];
    }
  }
  return null;
}

const preloadedImages: HTMLImageElement[] = [];

export function preloadProfileSkins(): void {
  if (preloadedImages.length > 0 || typeof window === 'undefined') return;
  for (const skin of Object.values(PROFILE_SKINS)) {
    for (const url of [skin.avatarFrame, skin.coverLeft, skin.coverRight]) {
      if (!url) continue;
      const img = new Image();
      img.decoding = 'sync';
      img.src = url;
      preloadedImages.push(img);
    }
  }
}
