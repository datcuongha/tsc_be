-- CHỈ ĐỌC, không thay đổi dữ liệu.
-- Chạy trước khi bật chặn quyền ở BE để biết ai đang có / thiếu mã.

-- 1. Các mã quản trị hiện có trong hệ thống (thiếu mã nào thì phải tạo thêm)
SELECT id, code, name, module, status
FROM phanQuyen
WHERE code REGEXP '^(ROLE|USER|PHAN_QUYEN|SO_HOA)_'
ORDER BY module, code;

-- 2. Từng người đang thực sự có mã nào (quyền vai trò + thêm riêng - đã bỏ)
SELECT
  u.userId,
  u.userName,
  u.fullName,
  v.name AS vaiTro,
  GROUP_CONCAT(p.code ORDER BY p.code SEPARATOR ', ') AS cacMa
FROM users u
JOIN phanQuyen p
  ON p.status = 1
 AND p.code REGEXP '^(ROLE|USER|PHAN_QUYEN|SO_HOA)_'
LEFT JOIN vaiTro v ON v.id = u.vaiTroId
LEFT JOIN vaiTro_phanQuyen vp ON vp.vaiTroId = u.vaiTroId AND vp.phanQuyenId = p.id
LEFT JOIN usersPhanQuyen up ON up.userId = u.userId AND up.phanQuyenId = p.id
WHERE (u.status IS NULL OR u.status = 1)
  AND (up.loai IS NULL OR up.loai <> 'DENY')
  AND (vp.phanQuyenId IS NOT NULL OR up.id IS NOT NULL)
GROUP BY u.userId, u.userName, u.fullName, v.name
ORDER BY v.name, u.userName;
