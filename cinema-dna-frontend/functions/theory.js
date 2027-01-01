// Cloudflare Pages Function: GET /theory
// "מאחורי הסינון" כעמוד אמיתי: HTML עם כותרת ותיאור משלו, canonical,
// וקישורים אמיתיים חזרה לקטלוג. האפליקציה עצמה ממשיכה לרנדר את העמוד.

import { edgeCache, readEdge, storeEdge } from "../lib/edge-cache.js";

const SITE = "https://cinema-dna.pages.dev";
const TYPE = { "Content-Type": "text/html; charset=utf-8" };

const TITLE = "מאחורי הסינון — איך Cinema DNA ממפה סרטים";
const DESC =
  "איך עובד המיפוי של Cinema DNA: ארבעה עשר צירים קולנועיים, ניקוד z, ומנוע שמשווה סרטים לפי DNA ולא לפי ז'אנר. המתודולוגיה מאחורי הקטלוג.";

function html() {
  return `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${TITLE}</title>
<meta name="description" content="${DESC}">
<link rel="canonical" href="${SITE}/theory">
<meta name="robots" content="index, follow">
<meta property="og:type" content="article">
<meta property="og:title" content="${TITLE}">
<meta property="og:description" content="${DESC}">
<meta property="og:url" content="${SITE}/theory">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<style>
:root{--ink:#141614;--dim:#52574F;--paper:#F4F1EA;--line:#DCD7CE}
body{margin:0;background:var(--paper);color:var(--ink);font-family:"Heebo","Segoe UI",system-ui,sans-serif;line-height:1.7}
header{border-bottom:1px solid var(--line);padding:18px 24px;display:flex;gap:24px;align-items:baseline}
header .brand{font-weight:700;letter-spacing:.06em;text-decoration:none}
header a{text-decoration:none;font-size:14px;color:var(--dim)}
main{max-width:760px;margin:0 auto;padding:48px 24px 80px}
h1{font-size:30px;line-height:1.3;margin:0 0 18px}
h2{font-size:16px;margin:34px 0 10px}
p{font-size:16px;margin:0 0 16px}
a{color:var(--ink)}
.cta{display:inline-block;margin-top:32px;border:1px solid var(--ink);padding:10px 20px;text-decoration:none;font-size:14px;letter-spacing:.06em}
</style>
</head>
<body>
<header>
  <a class="brand" href="/">CINEMA DNA</a>
  <a href="/">הקטלוג</a>
  <a href="/theory">מאחורי הסינון</a>
</header>
<main>
  <h1>${TITLE}</h1>
  <p>Cinema DNA לא ממיין סרטים לפי ז'אנר בלבד. כל סרט במאגר ממופה לפי ארבעה עשר צירים קולנועיים — אווירה, טון, עוצמה, תוכן ויחס לקהל — והסינון עובד על המיפוי הזה.</p>
  <h2>מה נמדד</h2>
  <p>כל ציר מקבל ערך מספרי לכל סרט, מנורמל לסקאלת z על פני המאגר. הצירים מכסים בין השאר אימה פסיכולוגית, אלימות שיא, מתח מיני, הומור, קור רוח רגשי, סגנון חזותי ומורכבות קוגניטיבית.</p>
  <h2>איך נבחרת ההמלצה</h2>
  <p>המנוע משווה את וקטור הצירים של הסרט הנבחר מול כל המאגר ומדרג לפי מרחק. שורות מצב הרוח בעמוד הבית הן אוספים שנבנו מהצירים האלה, ולא מרשימות ז'אנר.</p>
  <h2>המאגר</h2>
  <p>המאגר כולל 2,770 סרטים, כל אחד עם עמוד משלו. אפשר להתחיל מהקטלוג ולסנן לפי הטעם שלך.</p>
  <a class="cta" href="/">לקטלוג המלא</a>
</main>
</body>
</html>`;
}

export async function onRequestGet(context) {
  const { request } = context;
  const cache = edgeCache();
  const hit = await readEdge(cache, request);
  if (hit) return hit.res;
  const body = html();
  storeEdge(cache, request, body, TYPE, context.waitUntil);
  return new Response(body, {
    headers: { ...TYPE, "Cache-Control": "public, max-age=300, s-maxage=3600" },
  });
}
