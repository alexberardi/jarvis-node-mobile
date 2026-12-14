import { useCallback, useEffect, useRef, useState } from 'react';

import { getThread, onThreadCleared, ThreadMessage } from '../api/threadApi';

const PAGE = 50;

export interface ThreadHistory {
  /** Oldest first. */
  messages: ThreadMessage[];
  hasOlder: boolean;
  loadingOlder: boolean;
  loadOlder: () => void;
  /** Fetch the newest page again (after a conversation ends, it is part of the thread). */
  reload: () => void;
}

/**
 * The member's stored thread: a snapshot of the newest page, older pages on demand. The open
 * conversation's own turns are shown live by the chat, not refetched; a server without the
 * thread (404) or any error just shows no history.
 */
export function useThread(householdId: string | null | undefined): ThreadHistory {
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  // Drops a reply that lands after the household changed or a newer reload started.
  const gen = useRef(0);

  const reload = useCallback(() => {
    const g = ++gen.current;
    if (!householdId) {
      setMessages([]);
      setHasOlder(false);
      return;
    }
    getThread(householdId, undefined, PAGE)
      .then((p) => {
        if (g !== gen.current) return;
        setMessages(p.messages);
        setHasOlder(p.messages.length === PAGE);
      })
      .catch(() => {
        if (g !== gen.current) return;
        setMessages([]);
        setHasOlder(false);
      });
  }, [householdId]);

  useEffect(reload, [reload]);
  useEffect(() => onThreadCleared(reload), [reload]);

  const loadOlder = useCallback(() => {
    if (!householdId || loadingOlder || messages.length === 0) return;
    const g = gen.current;
    setLoadingOlder(true);
    getThread(householdId, messages[0].id, PAGE)
      .then((p) => {
        if (g !== gen.current) return;
        setMessages((cur) => [...p.messages, ...cur]);
        setHasOlder(p.messages.length === PAGE);
      })
      .catch(() => {})
      .finally(() => setLoadingOlder(false));
  }, [householdId, loadingOlder, messages]);

  return { messages, hasOlder, loadingOlder, loadOlder, reload };
}
