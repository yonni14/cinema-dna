import { useEffect, useRef } from 'react';

/**
 * היסטוריית תצוגה לאפליקציית עמוד-יחיד.
 *
 * כל מעבר "פנימי" (בחירת סרט, מעבר לבמאי, מעבר לעמוד, פתיחת חלון) נדחף ל-history
 * של הדפדפן עם צילום מצב (snapshot). לחיצה על "אחורה" מחזירה את המצב הקודם —
 * הסרט הקודם, הרשימה, הפילטרים והגלילה — במקום להוציא את המשתמש מהאתר.
 *
 * viewKey  – מחרוזת שמייצגת את המצב (בלי גלילה); שינוי שלה = מעבר תצוגה.
 * depth    – עומק התצוגה. עלייה = דחיפת רשומה חדשה, ירידה = חזרה בהיסטוריה.
 * buildSnapshot – מחזיר אובייקט ניתן-לשמירה (כולל path ו-key) עבור הרשומה הנוכחית.
 * apply    – משחזר מצב מהצילום (נקרא ב-popstate).
 */
export function useViewHistory({ viewKey, depth, buildSnapshot, apply }) {
  const buildRef = useRef(buildSnapshot);
  buildRef.current = buildSnapshot;
  const applyRef = useRef(apply);
  applyRef.current = apply;

  const readyRef = useRef(false);
  const depthRef = useRef(null);
  const stackRef = useRef([]); // העומקים של הרשומות שדחפנו מעל רשומת הבסיס
  const lastSnapRef = useRef(null);
  const suppressKeyRef = useRef(null);
  const scrollRef = useRef(0);

  // מעקב אחרי הגלילה הנוכחית, כדי לשמור אותה ברשומה שאנחנו עוזבים
  useEffect(() => {
    const onScroll = () => {
      scrollRef.current = window.scrollY || 0;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // אתחול: רשומת הבסיס היא התצוגה שאיתה נטענה האפליקציה
  useEffect(() => {
    if (readyRef.current) return;
    readyRef.current = true;
    try {
      if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
    } catch (e) {
      /* ignore */
    }
    const st = window.history.state;
    if (st && typeof st.__cdvDepth === 'number') {
      depthRef.current = st.__cdvDepth;
      stackRef.current = [];
      lastSnapRef.current = st.__cdv || null;
    } else {
      const snap = buildRef.current();
      depthRef.current = depth;
      lastSnapRef.current = snap;
      window.history.replaceState({ __cdv: snap, __cdvDepth: depth }, '', window.location.href);
    }
  }, [depth]);

  // מעבר תצוגה
  useEffect(() => {
    if (!readyRef.current) return;
    if (depthRef.current === null) {
      depthRef.current = depth;
      return;
    }
    if (suppressKeyRef.current !== null) {
      if (suppressKeyRef.current === viewKey) {
        suppressKeyRef.current = null;
        depthRef.current = depth;
        return;
      }
      suppressKeyRef.current = null;
    }

    const prevDepth = depthRef.current;
    const snap = buildRef.current();

    if (depth === prevDepth) {
      // שינוי בתוך אותה תצוגה (למשל שינוי משקלים) — מעדכנים את הרשומה הנוכחית
      window.history.replaceState({ __cdv: snap, __cdvDepth: depth }, '', window.location.href);
      lastSnapRef.current = snap;
      return;
    }

    if (depth > prevDepth) {
      // שומרים את המצב והגלילה של הרשומה שאנחנו עוזבים, ואז דוחפים רשומה חדשה
      const leaving = { ...(lastSnapRef.current || {}), scrollY: scrollRef.current };
      window.history.replaceState({ __cdv: leaving, __cdvDepth: prevDepth }, '', window.location.href);
      window.history.pushState({ __cdv: { ...snap, scrollY: 0 }, __cdvDepth: depth }, '', snap.path || window.location.href);
      stackRef.current.push(depth);
      depthRef.current = depth;
      lastSnapRef.current = { ...snap, scrollY: 0 };
      return;
    }

    // ירידת עומק מתוך האפליקציה (חזרה פנימית / סגירת חלון): מיישרים את היסטוריית הדפדפן
    const above = stackRef.current.filter((d) => d > depth).length;
    window.history.replaceState({ __cdv: snap, __cdvDepth: depth }, '', snap.path || window.location.href);
    depthRef.current = depth;
    lastSnapRef.current = snap;
    if (above > 0) {
      stackRef.current = stackRef.current.filter((d) => d <= depth);
      window.history.go(-above);
    }
  }, [viewKey, depth]);

  // כפתור "אחורה" של הדפדפן
  useEffect(() => {
    const onPop = (e) => {
      const st = e.state;
      if (!st || !st.__cdv) return;
      const snap = st.__cdv;
      const d = typeof st.__cdvDepth === 'number' ? st.__cdvDepth : 0;
      suppressKeyRef.current = snap.key ?? null;
      depthRef.current = d;
      stackRef.current = stackRef.current.filter((x) => x <= d);
      lastSnapRef.current = snap;
      applyRef.current(snap);
      const y = snap.scrollY || 0;
      requestAnimationFrame(() => {
        window.scrollTo({ top: y, behavior: 'auto' });
      });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
}
