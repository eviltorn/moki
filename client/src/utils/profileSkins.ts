export interface ProfileSkin {
  badgeId: string;
  avatarFrame: string;
  avatarLayer: 'under' | 'over';
  coverLeft: string;
  coverRight: string;
  shadow: string;
}

export const PROFILE_SKINS: Record<string, ProfileSkin> = {
  virus: {
    badgeId: 'virus',
    avatarFrame: '/skins/avatar_virus.svg',
    avatarLayer: 'under',
    coverLeft: '/skins/cover_left_virus.svg',
    coverRight: '/skins/cover_right_virus.svg',
    shadow: 'drop-shadow(0 4px 8px rgba(0, 0, 0, 0.36))',
  },
};

export function getActiveProfileSkin(badges?: { id: string }[] | string[]): ProfileSkin | null {
  if (!badges || badges.length === 0) return null;
  // Pick the last pinned badge that has a matching profile skin
  for (let i = badges.length - 1; i >= 0; i -= 1) {
    const item = badges[i];
    const id = typeof item === 'string' ? item : item.id;
    if (PROFILE_SKINS[id]) {
      return PROFILE_SKINS[id];
    }
  }
  return null;
}
