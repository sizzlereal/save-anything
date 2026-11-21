const api = typeof browser !== 'undefined' ? browser : chrome;

const ITEMS = [
  ['best', 'Download Video'],
  ['as',   'Download Video As…'],
  ['q1080', 'Download 1080p'],
  ['q720',  'Download 720p'],
  ['q480',  'Download 480p'],
  ['tab',  'Open Video in New Tab'],
  ['copy', 'Copy Video Address']
];

function buildMenus() {
  try {
    api.contextMenus.removeAll(() => {
      for (const [id, title] of ITEMS) api.contextMenus.create({ id: 'sa-' + id, title, contexts: ['all'] });
    });
  } catch (e) { console.warn('menus', e); }
}
api.runtime.onInstalled.addListener(buildMenus);
buildMenus();

api.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab || !String(info.menuItemId).startsWith('sa-')) return;
  api.tabs.sendMessage(tab.id, { __saAction: String(info.menuItemId).slice(3) });
});

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;
  if (msg.__saOpen) { api.tabs.create({ url: msg.__saOpen }); return; }
  if (!msg.__sa) return;
  api.runtime.sendNativeMessage('com.sean.saveanything', msg.payload)
    .then(r => sendResponse(r || {}))
    .catch(e => sendResponse({ error: String(e) }));
  return true;
});

// Toolbar button (the only way in on iPhone/iPad): ask the page to show the download menu.
const action = api.action || api.browserAction;
if (action && action.onClicked) action.onClicked.addListener(tab => {
  if (tab) api.tabs.sendMessage(tab.id, { __saMenu: true }, { frameId: 0 });
});
