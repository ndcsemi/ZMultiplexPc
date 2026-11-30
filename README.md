# ZMultiplex PC – by nDcSemi

Dùng nhiều tài khoản **Zalo PC** (ứng dụng Zalo cài trên máy, đầy đủ tính năng) trên một máy tính.
Mỗi tài khoản phụ chạy trong một user Windows ẩn riêng (zalo2, zalo3...), nên không bị đăng xuất lẫn nhau.

## Yêu cầu
- Windows 10/11, tài khoản Windows có quyền Admin (để tạo user ẩn)
- Đã cài Zalo PC và đăng nhập tài khoản chính

## Chạy thử
```
npm install
npm start
```

## Build file cài đặt
```
npm run build
```
→ `dist\ZMultiplex-PC-Setup.exe`
(Lần build đầu cần bật Developer Mode hoặc chạy cmd bằng quyền Admin.)

## Dữ liệu
- Danh sách tài khoản + mật khẩu user ẩn (mã hoá theo tài khoản Windows): `%APPDATA%\ZMultiplex PC\accounts.json`
- Bản Zalo dùng chung cho các tài khoản phụ: `C:\ZMultiplexPC\Zalo`
- Đăng nhập Zalo của từng tài khoản phụ: `C:\Users\zaloN`
