const DEFAULT_SM_SITES = [
  'facebook.com', 'instagram.com', 'twitter.com', 'x.com',
  'tiktok.com', 'reddit.com', 'youtube.com', 'snapchat.com',
  'linkedin.com', 'pinterest.com',
];

async function getConfig() {
  return chrome.storage.local.get({
    smSites: DEFAULT_SM_SITES,
    buddyUsername: '',
    backendUrl: 'http://localhost:8080',
    timerMinutes: 5,
    maxSessionsPerDay: 0,
    maxDailyMinutes: 0,
  });
}

async function getDailyStats() {
  const today = new Date().toISOString().slice(0, 10);
  const { dailyStats } = await chrome.storage.local.get({ dailyStats: null });
  if (!dailyStats || dailyStats.date !== today) {
    return { date: today, sessionCount: 0, totalMinutes: 0 };
  }
  return dailyStats;
}

async function recordSession(timerMinutes) {
  const stats = await getDailyStats();
  await chrome.storage.local.set({
    dailyStats: {
      date: stats.date,
      sessionCount: stats.sessionCount + 1,
      totalMinutes: stats.totalMinutes + timerMinutes,
    },
  });
}

function limitReached(config, stats) {
  if (config.maxSessionsPerDay > 0 && stats.sessionCount >= config.maxSessionsPerDay) {
    return { reason: 'sessions', limit: config.maxSessionsPerDay };
  }
  if (config.maxDailyMinutes > 0 && stats.totalMinutes >= config.maxDailyMinutes) {
    return { reason: 'minutes', limit: config.maxDailyMinutes };
  }
  return null;
}

function matchesSMSite(url, smSites) {
  try {
    const hostname = new URL(url).hostname.replace(/^www\./, '');
    return smSites.some(site => hostname === site || hostname.endsWith('.' + site));
  } catch {
    return false;
  }
}

async function getSessionState() {
  const result = await chrome.storage.session.get({ activeSession: null, blockedTabs: [] });
  return {
    activeSession: result.activeSession,
    blockedTabs: new Set(result.blockedTabs),
  };
}

async function setSessionState(patch) {
  const current = await chrome.storage.session.get({ activeSession: null, blockedTabs: [] });
  const next = { ...current, ...patch };
  if (next.blockedTabs instanceof Set) next.blockedTabs = [...next.blockedTabs];
  await chrome.storage.session.set(next);
}

// Safely send a message to a tab's content script
async function sendToTab(tabId, message) {
  try {
    await chrome.tabs.sendMessage(tabId, message);
  } catch (e) {
    // Content script not ready or tab closed — ignore
  }
}

chrome.webNavigation.onCompleted.addListener(async (details) => {
  if (details.frameId !== 0) return;

  const config = await getConfig();
  if (!matchesSMSite(details.url, config.smSites)) return;

  const { activeSession, blockedTabs } = await getSessionState();
  const hostname = new URL(details.url).hostname.replace(/^www\./, '');

  if (blockedTabs.has(details.tabId)) {
    await sendToTab(details.tabId, { type: 'SHOW_BLOCKED' });
    return;
  }

  if (activeSession) {
    if (activeSession.tabId === details.tabId) {
      return;
    }
    await sendToTab(details.tabId, { type: 'SHOW_SESSION_ACTIVE', domain: activeSession.domain });
    return;
  }

  const stats = await getDailyStats();
  const hit = limitReached(config, stats);
  if (hit) {
    await sendToTab(details.tabId, { type: 'SHOW_LIMIT_REACHED', ...hit });
    return;
  }

  await sendToTab(details.tabId, { type: 'SHOW_WARNING', domain: hostname, timerMinutes: config.timerMinutes });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender).then(sendResponse).catch(console.error);
  return true; // keep channel open for async response
});

async function handleMessage(message, sender) {
  const config = await getConfig();
  const tabId = sender.tab?.id;

  if (message.type === 'PROCEED') {
    const { timerMinutes, sessionId, domain } = message;

    // Double-check limits in case two tabs raced past the navigation check
    const stats = await getDailyStats();
    const hit = limitReached(config, stats);
    if (hit) {
      await sendToTab(tabId, { type: 'SHOW_LIMIT_REACHED', ...hit });
      return { ok: false };
    }

    await recordSession(timerMinutes);
    const activeSession = { tabId, domain, sessionId, timerMinutes };
    await setSessionState({ activeSession });

    try {
      await fetch(`${config.backendUrl}/session/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          domain,
          buddyUsername: config.buddyUsername,
          timerMinutes,
        }),
      });
    } catch (e) {
      console.error('Failed to notify backend:', e);
    }

    chrome.alarms.create(`timer-${sessionId}`, { delayInMinutes: timerMinutes });
    return { ok: true };
  }

  if (message.type === 'GO_BACK') {
    chrome.tabs.goBack(tabId).catch(() => {
      chrome.tabs.update(tabId, { url: 'chrome://newtab/' });
    });
    return { ok: true };
  }

  if (message.type === 'END_SESSION') {
    const { activeSession } = await getSessionState();
    if (activeSession) {
      chrome.alarms.clear(`timer-${activeSession.sessionId}`);
      chrome.alarms.clear(`poll-${activeSession.sessionId}`);
    }
    await setSessionState({ activeSession: null });
    return { ok: true };
  }

  if (message.type === 'STOP_SESSION') {
    const { activeSession } = await getSessionState();
    if (activeSession) {
      chrome.alarms.clear(`timer-${activeSession.sessionId}`);
      chrome.alarms.clear(`poll-${activeSession.sessionId}`);
      chrome.tabs.remove(activeSession.tabId).catch(() => {});
    }
    await setSessionState({ activeSession: null });
    return { ok: true };
  }

  if (message.type === 'CONFIRM_CONTINUE') {
    const { activeSession } = await getSessionState();
    if (!activeSession) return { ok: false };

    try {
      await fetch(`${config.backendUrl}/session/request-approval`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: activeSession.sessionId,
          domain: activeSession.domain,
          buddyUsername: config.buddyUsername,
        }),
      });
    } catch (e) {
      console.error('Failed to request approval:', e);
    }

    chrome.alarms.create(`poll-${activeSession.sessionId}`, { periodInMinutes: 10 / 60 });
    return { ok: true };
  }
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  const config = await getConfig();
  const { activeSession, blockedTabs } = await getSessionState();

  if (alarm.name.startsWith('timer-')) {
    const sessionId = alarm.name.slice('timer-'.length);
    if (!activeSession || activeSession.sessionId !== sessionId) return;

    // Show the "do you want to continue?" screen — user decides what happens next
    await sendToTab(activeSession.tabId, { type: 'TIMER_EXPIRED' });
  }

  if (alarm.name.startsWith('poll-')) {
    const sessionId = alarm.name.slice('poll-'.length);
    if (!activeSession || activeSession.sessionId !== sessionId) {
      chrome.alarms.clear(alarm.name);
      return;
    }

    try {
      const res = await fetch(
        `${config.backendUrl}/session/approval-status?sessionId=${sessionId}`
      );
      const data = await res.json();

      if (data.approved) {
        chrome.alarms.clear(alarm.name);
        await setSessionState({ activeSession: null });
        await sendToTab(activeSession.tabId, { type: 'APPROVED' });
      } else if (data.denied) {
        chrome.alarms.clear(alarm.name);
        blockedTabs.add(activeSession.tabId);
        await setSessionState({ activeSession: null, blockedTabs });
        await sendToTab(activeSession.tabId, { type: 'SHOW_BLOCKED' });
      }
    } catch (e) {
      console.error('Failed to poll approval status:', e);
    }
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { activeSession } = await getSessionState();
  if (activeSession && activeSession.tabId === tabId) {
    chrome.alarms.clear(`timer-${activeSession.sessionId}`);
    chrome.alarms.clear(`poll-${activeSession.sessionId}`);
    await setSessionState({ activeSession: null });
  }
});
