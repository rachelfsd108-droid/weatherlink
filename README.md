# ביתר WEATHER

אתר מזג האוויר של ביתר עילית: מדידות חיות מתחנת WeatherLink, תחזית החזאי, ארכיון, חדשות, תמונות ופורום.

## הפעלה במחשב

צריך Node.js בגרסה 22.13 ומעלה, וקובץ `.env` עם המפתחות של התחנה (ראו `.env.example`).

    node server.mjs

האתר: http://localhost:4310 | ניהול: http://localhost:4310/admin (במחשב הזה נכנסים בלי סיסמה)

## בדיקות

- `npm run check`: תחביר, סודות בקוד, קבצים חסרים, בדיקות הלוגיקה והפעלת האתר.
- `npm run check:browser`: פותח כל דף וכל מסך ניהול בדפדפן אמיתי, במחשב ובטלפון, עם תחנה מדומה. צריך Chrome במחשב. דף חדש ב-`public/` נבדק לבד.
- `npm run check:live`: קורא את האתר החי ובודק שהוא עונה ושהאזורים הסגורים סגורים.

איך שינוי מגיע לאתר: ענף חדש, בקשת מיזוג (pull request) ל-`main`, ושתי הבדיקות `check` ו-`browser` ירוקות. אחרי המיזוג Cloudflare מעלה את הגרסה, והבדיקה `live` בודקת את האתר החי. אם `live` נכשלה, ב-Cloudflare תחת Deployments אפשר לחזור לגרסה הקודמת.

## העלאה לאוויר (Cloudflare)

1. ב-Cloudflare: Workers & Pages, ואז Create, ואז Import a repository, ולבחור במאגר הזה. השם חייב להיות `weatherlink`. ב-Build command לכתוב `npm run check`, כדי שגרסה שנכשלה בבדיקה לא תעלה לאוויר.
2. אחרי ההעלאה הראשונה, ב-Settings, תחת Variables and Secrets, להוסיף כ-Secret:
   - `WEATHERLINK_API_KEY`
   - `WEATHERLINK_API_SECRET`
   - `ADMIN_PASSWORD`, סיסמת המנהל, 12 תווים לפחות
   - `WEATHERLINK_STATION_ID`, רק אם יש כמה תחנות בחשבון
   - לתזכורות בוואטסאפ (CallMeBot): `WHATSAPP_PHONE`, `WHATSAPP_APIKEY`
   - לתזכורות במייל (Resend): `RESEND_API_KEY`, `MANAGER_EMAIL`
3. המדידות מתחילות להיאסף בתוך חמש דקות.

מכאן והלאה כל שינוי במאגר עולה לאתר לבד.

## מבנה

- `public/`: הדפים, העיצוב והלוגו
- `core.mjs`: כל הלוגיקה, זהה במחשב ובענן
- `worker.mjs`: הפעלה ב-Cloudflare. `server.mjs`, `sqlite.mjs`: הפעלה במחשב
- `notify.mjs`: תזכורות לחזאי בוואטסאפ ובמייל
- `weatherlink.mjs`, `forecast.mjs`: חיבור לתחנה ולתחזית הממוחשבת

שם האתר מופיע ב-`public/base.js`, ב-`public/app.webmanifest` ובקובץ הזה.
