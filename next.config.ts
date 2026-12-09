import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // אין ignoreBuildErrors: שגיאת טיפוסים מפילה את הבנייה (ARCHITECTURE סעיף 3).
  experimental: {
    serverActions: {
      // ברירת המחדל של Next היא 1MB לפעולת שרת. קובץ שיקים, כרטסת ספק או דוח מלאי
      // מגיעים לכמה מגה: הגבול לקובץ הוא 4MB (MAX_UPLOAD_BYTES ב-src/lib/upload.ts),
      // וקובץ עברי בקידוד ישן מוכפל כשהוא נשלח כטקסט. נשאר מתחת ל-10MB שה-proxy מעביר.
      bodySizeLimit: "8mb",
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      // קישור ההזמנה או האיפוס מהאימייל: הכתובת נושאת אסימון חד-פעמי. היא לא נשלחת
      // הלאה כ-Referer בכלל, גם לא בתוך האתר, והתגובה לא נשמרת בשום מטמון.
      // הרשומה הזאת באה אחרי הכללית, ולכן היא שקובעת לנתיב הזה.
      {
        source: "/auth/confirm",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
    ];
  },
};

export default nextConfig;
