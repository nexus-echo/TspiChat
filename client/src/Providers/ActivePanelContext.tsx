import { createContext, useCallback, useContext, useMemo, useState, ReactNode } from 'react';
import type { NavLink } from '~/common';

const STORAGE_KEY = 'side:active-panel';
export const DEFAULT_PANEL = 'conversations';

function getInitialActivePanel(): string {
  const saved = localStorage.getItem(STORAGE_KEY);
  return saved ? saved : DEFAULT_PANEL;
}

interface ActivePanelContextType {
  active: string;
  setActive: (id: string) => void;
}

const ActivePanelContext = createContext<ActivePanelContextType | undefined>(undefined);

export function ActivePanelProvider({ children }: { children: ReactNode }) {
  const [active, _setActive] = useState<string>(getInitialActivePanel);

  const setActive = useCallback((id: string) => {
    localStorage.setItem(STORAGE_KEY, id);
    _setActive(id);
  }, []);

  const value = useMemo(() => ({ active, setActive }), [active, setActive]);

  return <ActivePanelContext.Provider value={value}>{children}</ActivePanelContext.Provider>;
}

export function useActivePanel() {
  const context = useContext(ActivePanelContext);
  if (context === undefined) {
    throw new Error('useActivePanel must be used within an ActivePanelProvider');
  }
  return context;
}

/** Returns `active` when it matches a link that has a panel, otherwise the first link's id. A link
 * with `onClick` opens a page, so a stored id for one (it may once have been a panel) is ignored. */
export function resolveActivePanel(
  active: string,
  links: Pick<NavLink, 'id' | 'onClick'>[],
): string {
  if (links.some((l) => l.id === active && l.onClick == null)) {
    return active;
  }
  return links[0]?.id ?? active;
}
