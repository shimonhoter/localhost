# Kerem-nanny — PWA לרישום נוכחות והתחשבנות מול המטפלת

אפליקציית PWA (עברית, RTL, Mobile-First, Offline-First) ללא תלות בכלי build.

## קבצים
`index.html` · `styles.css` · `app.js` · `calc.js` (מנוע חישוב טהור) · `manifest.json` · `sw.js` · `firestore.rules` · `firebase.json` · `icons/`

## הרצה מיידית (מצב הדגמה מקומי)
כל עוד `firebaseConfig` ב-`app.js` ריק — הנתונים נשמרים ב-localStorage. מגישים את התיקייה בשרת סטטי:

    python3 -m http.server 8080   # ואז http://localhost:8080

(בהגדרות יש מתג "הדגמת תצוגת מטפלת" לבדיקת מצב קריאה בלבד.)

## חיבור ל-Firebase (Spark)
1. צרו פרויקט, הפעילו Authentication ← Google, וצרו Firestore.
2. הדביקו את `firebaseConfig` בראש `app.js`, ועדכנו `APP_CONFIG` (אימיילי הורים/מטפלת).
3. ב-`firestore.rules` עדכנו `bootstrapParents()` לאותם אימיילים (נחוץ רק עד שנוצר `config/settings`).
4. פריסה: `firebase deploy --only firestore:rules,hosting` מתוך התיקייה הזו.
5. בכניסה הראשונה של הורה נוצר אוטומטית `config/settings`; משם אפשר לערוך אימיילים בהגדרות.

## הערות על החישוב
- שעות נוספות = דקות מחוץ לחלון התקן, מסוכמות ליום; זמן חסד (הכל-או-כלום), ואז עיגול כלפי מעלה.
- מודל גלובלי: קיזוז חופשה ללא תשלום = שכר ÷ ימי עבודה בחודש × ימי החופשה.
- מודל יומי: ימים מזכים = נוכחות + חופשה בתשלום + חג (+ מחלה, לפי מתג בהגדרות).
