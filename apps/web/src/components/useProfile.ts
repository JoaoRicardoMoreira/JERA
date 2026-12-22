'use client';

import { useQuery } from '@tanstack/react-query';
import { api, session } from '@/lib/api';
import type { UserProfile } from '@/lib/types';

const PROFILE_STALE_TIME = 5 * 60_000;

export const profileKey = ['profile'] as const;

export function rememberProfile(profile: UserProfile) {
  const current = session.get();
  if (!current) return;
  session.set({
    ...current,
    user: { name: profile.name, email: profile.email, gender: profile.gender },
  });
}

export function useProfile() {
  return useQuery({
    queryKey: profileKey,
    staleTime: PROFILE_STALE_TIME,
    queryFn: async ({ signal }) => {
      const profile = await api<UserProfile>('/users/me', { signal });
      rememberProfile(profile);
      return profile;
    },
  });
}
