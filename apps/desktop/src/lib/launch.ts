// The built HTML can start fetching a first-use welcome document before
// the store loads. Older installations may lack the explicit launch flag.
export const STORAGE_LAUNCHED_KEY = 'mdkit.launched.v1';
export const STORAGE_SETTINGS_KEY = 'mdkit.settings.v1';
export const STORAGE_RECENT_KEY = 'mdkit.recent.v1';
export const STORAGE_WORKSPACE_KEY = 'mdkit.workspace.v1';
export const STORAGE_WORKSPACES_KEY = 'mdkit.workspaces.v1';

// Maximum time to coalesce the initial document and workspace renders.
export const STARTUP_RENDER_BUDGET_MS = 150;

export const launchKeys = [
  STORAGE_LAUNCHED_KEY, STORAGE_SETTINGS_KEY, STORAGE_RECENT_KEY,
  STORAGE_WORKSPACES_KEY, STORAGE_WORKSPACE_KEY,
];

export function firstLaunch() {
  try {
    return launchKeys.every(key => localStorage.getItem(key) === null);
  } catch {
    return false;
  }
}
