(() => {
  let overlayEl = null;

  function removeOverlay() {
    if (overlayEl) {
      overlayEl.remove();
      overlayEl = null;
    }
  }

  function createOverlay(html) {
    removeOverlay();
    overlayEl = document.createElement('div');
    overlayEl.id = 'sma-bot-overlay';
    overlayEl.style.cssText = `
      position: fixed; inset: 0; z-index: 2147483647;
      background: rgba(0,0,0,0.85); display: flex;
      align-items: center; justify-content: center;
      font-family: system-ui, sans-serif; color: #fff;
    `;
    overlayEl.innerHTML = `
      <div style="
        background: #1a1a2e; border-radius: 16px; padding: 40px 48px;
        max-width: 420px; width: 90%; text-align: center; box-shadow: 0 8px 32px rgba(0,0,0,0.5);
      ">${html}</div>
    `;
    document.documentElement.appendChild(overlayEl);
    return overlayEl;
  }

  function btn(label, style = '') {
    return `<button style="
      padding: 10px 24px; border: none; border-radius: 8px; cursor: pointer;
      font-size: 15px; font-weight: 600; margin: 6px; ${style}
    ">${label}</button>`;
  }

  function injectStyles() {
    if (document.getElementById('sma-bot-styles')) return;
    const style = document.createElement('style');
    style.id = 'sma-bot-styles';
    style.textContent = `
      @keyframes sma-breath-in  { from { opacity: 0; } to { opacity: 1; } }
      @keyframes sma-breath-out { from { opacity: 1; } to { opacity: 0; } }
      @keyframes sma-text-in    { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
      @keyframes sma-text-out   { from { opacity: 1; transform: translateY(0); } to { opacity: 0; transform: translateY(-6px); } }
    `;
    document.head.appendChild(style);
  }

  function showBreathing(onComplete) {
    injectStyles();
    removeOverlay();

    overlayEl = document.createElement('div');
    overlayEl.id = 'sma-bot-overlay';
    overlayEl.style.cssText = `
      position: fixed; inset: 0; z-index: 2147483647;
      display: flex; align-items: center; justify-content: center;
      font-family: system-ui, sans-serif; color: #fff; overflow: hidden;
    `;

    const base = document.createElement('div');
    base.style.cssText = `
      position: absolute; inset: 0;
      background: linear-gradient(180deg, #0f1923 0%, #1a1a2e 100%);
    `;

    const tealLayer = document.createElement('div');
    tealLayer.style.cssText = `
      position: absolute; inset: 0;
      background: linear-gradient(180deg, #0d9488 0%, #4f46e5 100%);
      opacity: 0;
      animation: sma-breath-in 3.5s ease-in-out forwards;
    `;

    const textEl = document.createElement('div');
    textEl.style.cssText = `
      position: relative; z-index: 1; text-align: center;
      font-size: 26px; font-weight: 300; letter-spacing: 0.08em;
      animation: sma-text-in 0.8s ease forwards;
    `;
    textEl.textContent = 'Breathe in\u2026';

    overlayEl.appendChild(base);
    overlayEl.appendChild(tealLayer);
    overlayEl.appendChild(textEl);
    document.documentElement.appendChild(overlayEl);

    setTimeout(() => {
      if (!overlayEl) return;
      tealLayer.style.animation = 'sma-breath-out 3.5s ease-in-out forwards';
      textEl.style.animation = 'sma-text-out 0.4s ease forwards';
      setTimeout(() => {
        if (!overlayEl) return;
        textEl.textContent = 'Breathe out\u2026';
        textEl.style.animation = 'sma-text-in 0.8s ease forwards';
      }, 400);
    }, 4000);

    setTimeout(() => {
      if (!overlayEl) return;
      overlayEl.style.transition = 'opacity 0.6s ease';
      overlayEl.style.opacity = '0';
      setTimeout(() => {
        removeOverlay();
        onComplete();
      }, 600);
    }, 8000);
  }

  function showWarning(domain, timerMinutes) {
    showBreathing(() => showWarningContent(domain, timerMinutes));
  }

  function showWarningContent(domain, timerMinutes) {
    const overlay = createOverlay(`
      <div style="font-size: 28px; margin-bottom: 12px;">⚠️</div>
      <h2 style="margin: 0 0 8px; font-size: 20px;">Hold on.</h2>
      <p style="color: #aaa; margin: 0 0 24px;">
        You're about to open <strong style="color:#fff">${domain}</strong>.
        If you proceed, your accountability buddy will be notified.
      </p>
      <div style="margin-bottom: 16px;">
        <label style="font-size: 13px; color: #aaa; display:block; margin-bottom:6px;">
          Set a timer (minutes)
        </label>
        <input id="sma-timer" type="number" min="1" max="180" step="1" value="${timerMinutes}" style="
          width: 80px; padding: 8px; border-radius: 6px; border: 1px solid #444;
          background: #111; color: #fff; font-size: 16px; text-align: center;
        ">
        <div id="sma-timer-error" style="color:#e63946; font-size:12px; margin-top:6px; min-height:14px;"></div>
      </div>
      <div>
        ${btn('Go Back', 'background:#27ae60; color:#fff;')}
        ${btn('Proceed', 'background:#7b1e2a; color:#fff;')}
      </div>
    `);

    overlay.querySelector('[style*="background:#27ae60"]').addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'GO_BACK' });
      removeOverlay();
    });

    overlay.querySelector('[style*="background:#7b1e2a"]').addEventListener('click', () => {
      const raw = overlay.querySelector('#sma-timer').value;
      const errorEl = overlay.querySelector('#sma-timer-error');
      const parsed = Number(raw);

      if (!raw || !Number.isInteger(parsed) || parsed < 1 || parsed > 180) {
        errorEl.textContent = 'Please enter a whole number between 1 and 180.';
        overlay.querySelector('#sma-timer').focus();
        return;
      }

      errorEl.textContent = '';
      const sessionId = crypto.randomUUID();
      chrome.runtime.sendMessage({ type: 'PROCEED', timerMinutes: parsed, sessionId, domain });
      removeOverlay();
    });
  }

  function showTimerExpired() {
    const overlay = createOverlay(`
      <div style="font-size: 36px; margin-bottom: 12px;">🌿</div>
      <h2 style="margin: 0 0 10px; font-size: 22px;">Your time is up.</h2>
      <p style="color: #aaa; margin: 0 0 6px;">
        You've used your allotted time. This is a great moment to step away and do something that truly matters to you.
      </p>
      <p style="color: #777; margin: 0 0 28px; font-size: 14px;">
        Are you sure you want to keep going?
      </p>
      <div style="display: flex; flex-direction: column; gap: 10px; align-items: center;">
        <button id="sma-stop" style="
          padding: 14px 36px; border: none; border-radius: 12px; cursor: pointer;
          font-size: 17px; font-weight: 700;
          background: linear-gradient(135deg, #2ecc71, #27ae60);
          color: #fff; box-shadow: 0 4px 18px rgba(46,204,113,0.45);
          width: 100%;
        ">I'm done — close this tab</button>
        <button id="sma-continue" style="
          padding: 8px 16px; border: 1px solid #333; border-radius: 8px; cursor: pointer;
          font-size: 13px; font-weight: 400; background: transparent; color: #555;
        ">Continue anyway</button>
      </div>
    `);

    overlay.querySelector('#sma-stop').addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'STOP_SESSION' });
      removeOverlay();
    });

    overlay.querySelector('#sma-continue').addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'CONFIRM_CONTINUE' });
      showWaitingForBuddy();
    });
  }

  function showWaitingForBuddy() {
    createOverlay(`
      <div style="font-size: 28px; margin-bottom: 12px;">⏰</div>
      <h2 style="margin: 0 0 8px; font-size: 20px;">Time's up.</h2>
      <p style="color: #aaa; margin: 0 0 24px;">
        Your session timer has expired. An approval request has been sent to your accountability buddy.
        Waiting for their response…
      </p>
      <div style="color: #666; font-size: 13px;">This page will unlock if they approve.</div>
    `);
  }

  function showLimitReached(reason, limit) {
    const msg = reason === 'sessions'
      ? `You've reached your daily limit of <strong style="color:#fff">${limit} session${limit === 1 ? '' : 's'}</strong>.`
      : `You've used your daily limit of <strong style="color:#fff">${limit} minutes</strong> of social media.`;
    const overlay = createOverlay(`
      <div style="font-size: 36px; margin-bottom: 12px;">🏁</div>
      <h2 style="margin: 0 0 10px; font-size: 22px;">Daily limit reached.</h2>
      <p style="color: #aaa; margin: 0 0 24px;">${msg}</p>
      <button id="sma-close-tab" style="
        padding: 14px 36px; border: none; border-radius: 12px; cursor: pointer;
        font-size: 17px; font-weight: 700; width: 100%;
        background: linear-gradient(135deg, #2ecc71, #27ae60);
        color: #fff; box-shadow: 0 4px 18px rgba(46,204,113,0.45);
      ">Great job — close this tab 🌿</button>
    `);

    overlay.querySelector('#sma-close-tab').addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'GO_BACK' });
      removeOverlay();
    });
  }

  function showBlocked() {
    createOverlay(`
      <div style="font-size: 28px; margin-bottom: 12px;">🚫</div>
      <h2 style="margin: 0 0 8px; font-size: 20px;">Access Blocked</h2>
      <p style="color: #aaa; margin: 0;">
        Your accountability buddy has not approved further use of this site.
      </p>
    `);
  }

  function showSessionActive(domain) {
    createOverlay(`
      <div style="font-size: 28px; margin-bottom: 12px;">🔒</div>
      <h2 style="margin: 0 0 8px; font-size: 20px;">Session Already Active</h2>
      <p style="color: #aaa; margin: 0 0 24px;">
        You already have an active session on <strong style="color:#fff">${domain}</strong>.
        You cannot start a new session while one is in progress.
      </p>
      <div>
        ${btn('Go Back', 'background:#27ae60; color:#fff;')}
      </div>
    `);

    overlayEl.querySelector('[style*="background:#27ae60"]').addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'GO_BACK' });
      removeOverlay();
    });
  }

  chrome.runtime.onMessage.addListener((message) => {
    switch (message.type) {
      case 'SHOW_WARNING':
        showWarning(message.domain, message.timerMinutes);
        break;
      case 'TIMER_EXPIRED':
        showTimerExpired();
        break;
      case 'SHOW_BLOCKED':
        showBlocked();
        break;
      case 'SHOW_SESSION_ACTIVE':
        showSessionActive(message.domain);
        break;
      case 'SHOW_LIMIT_REACHED':
        showLimitReached(message.reason, message.limit);
        break;
      case 'APPROVED':
        removeOverlay();
        break;
    }
  });
})();
