(function (global) {
  'use strict';

  /**
   * ตั้งค่า Google OAuth 2.0 Web Client ID (ใส่ครั้งเดียวแล้ว push ขึ้น GitHub
   * เพื่อนทุกคนที่เปิดเว็บจะกด "เข้าสู่ระบบด้วย Google" เชื่อม Classroom ได้ทันที)
   *
   * วิธีสร้าง Client ID ฟรี (ใช้เวลา ~3 นาที): ดูได้ในไฟล์ README.md หรือในหน้าต่างเชื่อม Google Classroom ของเว็บ
   * ตัวอย่างรูปแบบ: '123456789012-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx.apps.googleusercontent.com'
   */
  global.HW_PLANNER_CONFIG = {
    GOOGLE_CLIENT_ID: '742924994621-qipv4ah917nvhq1guj0ba777lfiudpg0.apps.googleusercontent.com',
  };
})(typeof window !== 'undefined' ? window : globalThis);
