import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../../api/client';
import { toast } from '../../../components/ui/toast';

interface SavedOrder { revision: string; keys: string[] }
const empty: string[] = [];

export function useViewOrder(base: string) {
  const client = useQueryClient(), queryKey = ['calling-view-order', base], url = base + '/notion/view-order';
  // 각 업무 탭의 캐시는 별개다. 다시 열 때 해당 메뉴의 구역 권한으로 순서를 갱신한다.
  const order = useQuery({ queryKey, queryFn: () => api.get<SavedOrder>(url), staleTime: 0,
    refetchOnMount: true, refetchOnWindowFocus: true, retry: false });
  const update = useMutation({
    mutationKey: queryKey,
    mutationFn: async (keys: string[]) => {
      if (!order.data) {
        await order.refetch({ throwOnError: true });
        throw new Error('보기 순서를 다시 조회했습니다. 순서를 확인하고 다시 이동해 주세요.');
      }
      return api.write<SavedOrder>('PUT', url, {revision: order.data.revision, keys});
    },
    onSuccess: saved => {
      client.setQueryData(queryKey, saved);
      toast(saved.keys.length ? '공용 보기 순서를 저장했습니다.' : '공용 보기를 기본 순서로 되돌렸습니다.', 'success');
    },
    onError: async error => { if (error instanceof ApiError && error.status === 409) await order.refetch(); },
  });
  return { keys: order.data?.keys ?? empty, busy: update.isPending || order.isFetching, save: update.mutateAsync,
    refresh: () => order.refetch({ throwOnError: true }) };
}

export type ViewOrder = ReturnType<typeof useViewOrder>;
