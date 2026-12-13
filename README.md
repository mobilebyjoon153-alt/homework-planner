# ตารางการบ้าน — Minimalist 7-Day Homework & Priority Planner + Google Classroom Sync

เว็บแอป UI มินิมอลสำหรับวางแผนและจัดลำดับการบ้านทุกวันทั้ง 7 วัน (จันทร์–อาทิตย์) พร้อมระบบล็อกอิน **Google** เพื่อเชื่อมกับ **Google Classroom** และดึงเฉพาะงานที่ยังไม่ได้ส่งของห้องเรียนและปีการศึกษาปัจจุบันอัตโนมัติ

**ใช้งานผ่านเว็บ (GitHub Pages):** https://mobilebyjoon153-alt.github.io/homework-planner/

---

## ฟีเจอร์หลัก

- **เชื่อมต่อ Google Classroom (รองรับทุกคนที่เปิดลิงก์):**
  - ล็อกอินด้วยบัญชี Google ของแต่ละคน (Client-side OAuth 2.0 ปลอดภัย ไม่ต้องมีเซิร์ฟเวอร์เก็บข้อมูล)
  - ระบุชั้นและห้องเรียน เช่น **ม.4 ห้อง 3 (`4/3`)** เพื่อจับคู่เฉพาะห้องเรียนของห้องนั้น (รองรับ `4/3`, `ม.4/3`, `M.4/3`, `๔/๓` และตัดห้องที่ใกล้เคียงอย่าง `4/30`, `4/13`, `3/3` ออกแม่นยำ)
  - กรองเฉพาะ **ปีการศึกษาปัจจุบัน** ที่คาบเกี่ยว 2 ปี ค.ศ. (เช่น ปีการศึกษา 2569 = `2026–2027`) และดึงเฉพาะ **งานที่ยังไม่ได้ส่ง** (`NEW`, `CREATED`, `RECLAIMED_BY_STUDENT`) โดยข้ามงานที่ส่งแล้ว (`TURNED_IN`, `RETURNED`)
  - ติ๊กเสร็จอัตโนมัติเมื่อซิงก์ใหม่หลังส่งงานใน Classroom แล้ว และมีลิงก์ `Classroom ↗` กดเปิดส่งงานได้ทันที
- **รายวิชาและหน่วยกิต:** เพิ่ม/แก้ไขหน่วยกิตแต่ละวิชา (0.5–12.0 นก.) และจำค่าหน่วยกิตของแต่ละห้อง Classroom ไว้สำหรับการซิงก์ครั้งถัดไป
- **จัดลำดับความสำคัญอัตโนมัติ (0–100 คะแนน):**
  1. เวลาส่งและระยะเวลาเผื่อ (50 คะแนน)
  2. หน่วยกิตของวิชา (24 คะแนน)
  3. ขนาดโปรเจกต์ เล็ก / กลาง / ใหญ่ (16 คะแนน)
  4. งานกลุ่ม / งานเดี่ยว (10 คะแนน)
- **ตารางลงมือทำครบทั้ง 7 วัน (จ.–อา.):** เกลี่ยภาระงานลงทุกวันโดยตั้งเป้าให้เสร็จอย่างช้าคืนก่อนวันส่ง พร้อมเรียงลำดับ `#1, #2, #3` ภายในแต่ละวัน

---

## วิธีตั้งค่า Google Login ครั้งเดียว (เพื่อให้ส่งลิงก์ให้เพื่อนทุกคนใช้ได้ทันที)

1. ไปที่ [Google Cloud Console](https://console.cloud.google.com/) แล้วสร้างโปรเจกต์ใหม่ (ฟรี)
2. ไปที่ **APIs & Services → Library** ค้นหาและกด Enable **`Google Classroom API`**
3. ไปที่ **APIs & Services → OAuth consent screen** (หรือ **Google Auth Platform → Audience / Branding**):
   - เลือก **External** แล้วกรอกชื่อแอปและอีเมลของคุณ
   - เพิ่ม Scopes (Read-only):
     - `https://www.googleapis.com/auth/classroom.courses.readonly`
     - `https://www.googleapis.com/auth/classroom.coursework.me.readonly`
     - `https://www.googleapis.com/auth/userinfo.profile`
     - `https://www.googleapis.com/auth/userinfo.email`
   - หากยังอยู่ในสถานะ Testing ให้เพิ่มอีเมลของคุณและเพื่อนใน **Test users** (หรือกด Publish App เมื่อพร้อมให้ทุกคนเข้าถึง)
4. ไปที่ **Clients / Credentials → Create OAuth client ID** เลือกชนิด **`Web application`**:
   - ในช่อง **Authorized JavaScript origins** เพิ่ม:
     - `https://mobilebyjoon153-alt.github.io`
5. นำ Client ID ที่ได้ (`xxxx.apps.googleusercontent.com`) ไปวางในไฟล์ `js/config.js` ตรง `GOOGLE_CLIENT_ID` แล้วอัปเดตขึ้น GitHub (หรือนำมาวางในหน้าต่าง **เชื่อม Classroom** บนเว็บแล้วกด **คัดลอกลิงก์แชร์ให้เพื่อน** ได้ทันที)

---

## รันทดสอบอัลกอริทึม

```bash
node tests/scheduler.test.js
node tests/classroom.test.js
```
