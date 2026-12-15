interface TabSize {
  id: string;
  title: number;
  chrome: number;
}

// With the sidebar open, the first tab must stay aligned with the editor.
// Only a collapsed sidebar allows search to use the space left by the tabs.
export function shouldCompactSearch(fullWidth: number, besideTabs: number, aboveSidebar: number | null) {
  return fullWidth > (aboveSidebar ?? besideTabs);
}

// Budget the icon, dirty marker and close button separately from the text.
// Reading the current title width alone would make compression irreversible.
export function fitTabs(
  sizes: TabSize[],
  recent: readonly string[],
  available: number,
  gap: number,
  buttonSlot: number,
  minTitle: number,
) {
  const byId = new Map(sizes.map(size => [size.id, size]));
  const hidden = new Set<string>();
  let budget = available - buttonSlot + gap;
  const cost = (tab: TabSize) => tab.chrome + gap + Math.min(minTitle, tab.title);
  let required = sizes.reduce((sum, tab) => sum + cost(tab), 0);
  if (required > budget) {
    budget -= buttonSlot;
    // The active tab is the first entry and can never be evicted.
    for (let i = recent.length - 1; i > 0 && required > budget; i--) {
      const tab = byId.get(recent[i]);
      if (!tab) continue;
      hidden.add(tab.id);
      required -= cost(tab);
    }
  }

  // Short names keep their natural width. Divide the rest among longer ones.
  const visible = sizes.filter(tab => !hidden.has(tab.id));
  let room = budget - visible.reduce((sum, tab) => sum + tab.chrome + gap, 0);
  const titles = visible.map(tab => tab.title).sort((a, b) => a - b);
  for (let i = 0; i < titles.length; i++) {
    const share = room / (titles.length - i);
    if (titles[i] > share) return { hidden, titleLimit: Math.max(0, Math.floor(share)) };
    room -= titles[i];
  }
  return { hidden, titleLimit: null };
}
