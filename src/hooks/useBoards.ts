import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  Board,
  BoardList,
  BoardWrite,
  FAVORITES_ID,
  isStarred,
  listBoards,
  saveBoard,
  StarType,
  withStar,
} from '../api/boardsApi';
import { useAuth } from '../auth/AuthContext';

export const boardsKey = (hh: string | null) => ['boards', hh] as const;

export const useBoards = () => {
  const { state } = useAuth();
  const hh = state.activeHouseholdId;
  return useQuery({
    queryKey: boardsKey(hh),
    queryFn: () => listBoards(hh as string),
    enabled: !!hh,
    staleTime: 30_000,
  });
};

/** Puts a saved (or created) board into the cached list, so every screen shows it at once. */
export const putBoardInCache = (list: BoardList | undefined, b: Board): BoardList | undefined => {
  if (!list) return list;
  const i = list.boards.findIndex((x) => x.id === b.id);
  return { ...list, boards: i < 0 ? [...list.boards, b] : list.boards.map((x, j) => (j === i ? b : x)) };
};

/** Saves a board and updates the cache with the server's answer. */
export const useSaveBoard = () => {
  const qc = useQueryClient();
  const { state } = useAuth();
  const hh = state.activeHouseholdId as string;
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: BoardWrite }) => saveBoard(hh, id, body),
    onSuccess: (b) => qc.setQueryData<BoardList>(boardsKey(hh), (old) => putBoardInCache(old, b)),
  });
};

/** The ★ on Devices and Routines: whether an item is in my Favorites, and a toggle. */
export const useStar = (type: StarType, ref: string) => {
  const { data } = useBoards();
  const save = useSaveBoard();
  const fav = data?.boards.find((b) => b.id === FAVORITES_ID);
  const starred = isStarred(fav, type, ref);
  const toggle = () =>
    save.mutateAsync({
      id: FAVORITES_ID,
      body: { name: 'Favorites', visibility: 'private', tiles: withStar(fav?.tiles ?? [], type, ref, !starred) },
    });
  return { starred, toggle, busy: save.isPending, ready: !!data };
};
