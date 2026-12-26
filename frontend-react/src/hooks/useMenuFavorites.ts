import { useMutation, useMutationState, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { toastError } from '../components/ui/toast';
import type { Me } from '../types/auth';
import { useMe } from './useSession';

type FavoriteChange = { key: string; selected: boolean };

export function useMenuFavorites() {
  const me = useMe(), client = useQueryClient();
  const mutationKey = ['menu-favorites', me.accountId];
  // 연속으로 누른 별은 즉시 표시하고, 같은 계정의 변경만 순서대로 전송한다.
  const change = useMutation({
    mutationKey, scope: { id: 'menu-favorites:' + me.accountId },
    mutationFn: ({ key, selected }: FavoriteChange) => api.setMenuFavorite(key, selected),
    onSuccess: menuFavorites => {
      client.setQueryData<Me>(['me'], current => current?.accountId === me.accountId ? { ...current, menuFavorites } : current);
    },
    onError: toastError,
  });
  const pending = useMutationState({
    filters: { mutationKey, status: 'pending' },
    select: mutation => mutation.state.variables as FavoriteChange,
  });
  const keys = new Set(me.menuFavorites);
  for (const { key, selected } of pending) {
    if (selected) keys.add(key); else keys.delete(key);
  }
  return { keys, toggle: (key: string) => change.mutate({ key, selected: !keys.has(key) }) };
}
