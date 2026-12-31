/**
 * טרנסטיל בלתי-נראה: טוען את הסקריפט של Cloudflare פעם אחת ומפיק טוקן
 * בלי שהמשתמש יראה דבר. הטוקן נשלח ל-/api/session, שממנו מקבלים סשן.
 *
 * אם הסקריפט לא נטען (חסימת רשת/חוסם פרטיות) מחזירים מחרוזת ריקה; השרת
 * מסרב ואז אין ציונים — לכן יש כאן שלושה ניסיונות עם השהיה לפני שמוותרים.
 */

export const TURNSTILE_SITE_KEY = '0x4AAAAAAHLXXVk44y6atIV5';

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

let scriptPromise = null;
let widgetId = null;
let container = null;
let pending = null;

function loadScript() {
  if (typeof window === 'undefined') return Promise.reject(new Error('no window'));
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.turnstile) resolve(window.turnstile);
      else reject(new Error('turnstile missing'));
    };
    script.onerror = () => reject(new Error('turnstile script failed'));
    document.head.appendChild(script);
  });
  return scriptPromise;
}

function settle(token) {
  if (!pending) return;
  const { resolve } = pending;
  pending = null;
  resolve(token || '');
}

async function ensureWidget(turnstile) {
  if (widgetId !== null) return widgetId;
  if (!container) {
    container = document.createElement('div');
    container.style.display = 'none';
    container.setAttribute('aria-hidden', 'true');
    document.body.appendChild(container);
  }
  widgetId = turnstile.render(container, {
    sitekey: TURNSTILE_SITE_KEY,
    size: 'invisible',
    retry: 'never',
    callback: (token) => settle(token),
    'error-callback': () => settle(''),
    'timeout-callback': () => settle(''),
  });
  return widgetId;
}

/** מחזיר טוקן טרנסטיל, או מחרוזת ריקה אם לא הצליח תוך פרק הזמן. */
export async function getTurnstileToken(timeoutMs = 8000) {
  if (!TURNSTILE_SITE_KEY) return '';
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const turnstile = await loadScript();
      const id = await ensureWidget(turnstile);
      const token = await new Promise((resolve) => {
        pending = { resolve };
        const timer = setTimeout(() => settle(''), timeoutMs);
        try {
          turnstile.execute(id, { action: 'session' });
        } catch {
          settle('');
        }
        const done = (value) => {
          clearTimeout(timer);
          resolve(value);
        };
        pending = { resolve: done };
      });
      if (token) return token;
    } catch {
      /* ניסיון נוסף */
    }
    await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
  }
  return '';
}
