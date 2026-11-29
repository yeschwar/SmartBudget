# SmartBudget – מערכת חכמה לניהול תקציב ביתי ועסקי

מערכת ווב רספונסיבית לניהול פיננסי עבור משקי בית ועסקים קטנים. המערכת מאפשרת מעקב אחר הכנסות והוצאות, הגדרת תקרות תקציב ויעדי חיסכון, הפרדת מע"מ והפקת דוחות לרואה חשבון, ניהול חשבוניות ודיווח שעות עובדים, וכן סריקת קבלות אוטומטית (OCR) וייעוץ פיננסי מבוסס בינה מלאכותית.

## ארכיטקטורה וטכנולוגיות

המערכת בנויה בארכיטקטורה רב-שכבתית ומופעלת באמצעות קונטיינרים:

* **Frontend:** ממשק ווב רספונסיבי בעברית (RTL).

* **Backend:** שרת REST API מבוסס **Node.js** ו-**Express**.

* **Database & Storage:** בסיס נתונים **PostgreSQL** מנוהל בענן על גבי **Supabase** (שכבה חינמית).

* **Containers:** הרצה מקצה לקצה באמצעות **Docker** ו-**Docker Compose**.


* **External Services:** מנוע AI (OCR / LLM) ושירות Email בשכבות חינמיות.

* **Project Management:** ניהול אג'ילי ב-**Azure DevOps** וניהול גרסאות ב-**GitHub**.

## מבנה הפרויקט

```
SmartBudget/
├── backend/                # שרת צד-שרת (Node.js + Express)
│   ├── Dockerfile
│   ├── package.json
│   └── server.js
├── frontend/               # צד-לקוח (ממשק משתמש)
│   ├── Dockerfile
│   └── index.html
├── docker-compose.yml      # הגדרת הקונטיינרים וחיבורם
├── .env.example            # תבנית למשתני סביבה (ללא סודות)
├── .gitignore              # החרגת קבצים רגישים ותלויות (כגון .env ו-node_modules)
└── README.md               # תיעוד והוראות הרצה

```

## דרישות קדם (Prerequisites)

לפני הרצת הפרויקט, יש לוודא שמותקנים במחשב:

1. [Docker Desktop](https://www.docker.com/products/docker-desktop/) (פועל ברקע עם סטטוס `Engine running`).

2. [Git](https://git-scm.com/) וסביבת פיתוח (כגון PyCharm או VS Code).

## הוראות התקנה והרצה

### 1. שכפול המאגר (Clone)

```
git clone <REPO_URL>
cd SmartBudget

```

*(יש להחליף את `<REPO_URL>` בכתובת המאגר ב-GitHub)*

### 2. הגדרת משתני סביבה (`.env`)

הפרויקט משתמש בקובץ `.env` מקומי לשמירת מפתחות API ופרטי חיבור לבסיס הנתונים. קובץ זה מוחרג ב-`.gitignore` ואינו עולה ל-Git.

1. צרו עותק של קובץ התבנית `.env.example` ושנו את שמו ל-`.env`:

   * **ב-Windows (CMD / PowerShell):**

     ```
     copy .env.example .env
     
     ```

   * **ב-Mac / Linux:**

     ```
     cp .env.example .env
     
     ```

2. פתחו את קובץ ה-`.env` שנוצר והזינו את פרטי החיבור האמיתיים של פרויקט ה-Supabase המשותף (כפי שהועברו בצוות):

   ```
   PORT=5000
   SUPABASE_URL=your_supabase_project_url
   SUPABASE_ANON_KEY=your_supabase_anon_key
   DATABASE_URL=your_supabase_postgres_uri
   
   ```

### 3. בנייה והרצה באמצעות Docker Compose

מהתיקייה הראשית של הפרויקט (היכן שנמצא הקובץ `docker-compose.yml`), הריצו:

```
docker compose up --build

```

לאחר שהבנייה תסתיים ויופיע חיווי שהשרת פעיל:

* **ממשק המשתמש (Frontend):** פתחו דפדפן בכתובת <http://localhost:3000>

* **שרת ה-API (Backend):** זמין בכתובת <http://localhost:5000> (בדיקת תקינות: `http://localhost:5000/api/health`)

לעצירת המערכת, לחצו `Ctrl + C` בטרמינל או הריצו:

```
docker compose down

```

## מדיניות עבודה ב-Git (Git Workflow)

* **אין לדחוף קוד ישירות לענף `main`.**

* עבור כל משימה או פיצ'ר יש לפתוח ענף עבודה נפרד מתוך `main` המעודכן (למשל: `feat/feature-name` או `fix/bug-name`).

* בסיום הפיתוח והבדיקות המקומיות, יש לפתוח **Pull Request (PR)** מול `main` ב-GitHub.

* מיזוג ל-`main` יתבצע רק לאחר **Code Review** ואישור של ראש הצוות.

## צוות הפרויקט

* **עוז דהרי** – ראש צוות ומנהל פרויקט

* **אהרון** – חבר צוות פיתוח

* **יהונתן שוורץ** – חבר צוות פיתוח

* **דרור פלאי** – חבר צוות פיתוח