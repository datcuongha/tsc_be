-- CHẠY TRƯỚC KHI DEPLOY BE/FE bản chặn nút Thêm/Sửa/Xoá.
-- Chạy CẢ FILE một lần, trong cùng một cửa sổ (có dùng biến @truoc). Chạy lại lần nữa cũng không bị trùng.

SET @truoc := (SELECT COALESCE(MAX(id), 0) FROM phanQuyen);

-- 1. Thêm các mã còn thiếu (mã đã có thì bỏ qua), xếp cùng module với mã _VIEW
INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'USER_CREATE', 'Thêm người dùng', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'USER_VIEW'), 'USER'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'USER_CREATE');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'USER_EDIT', 'Sửa người dùng', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'USER_VIEW'), 'USER'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'USER_EDIT');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'USER_DELETE', 'Xoá người dùng', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'USER_VIEW'), 'USER'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'USER_DELETE');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'USER_IMPORT', 'Import người dùng', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'USER_VIEW'), 'USER'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'USER_IMPORT');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'USER_API', 'Đồng bộ người dùng domain', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'USER_VIEW'), 'USER'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'USER_API');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'ROLE_CREATE', 'Thêm vai trò', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'ROLE_VIEW'), 'ROLE'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'ROLE_CREATE');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'ROLE_EDIT', 'Sửa vai trò', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'ROLE_VIEW'), 'ROLE'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'ROLE_EDIT');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'BO_PHAN_CREATE', 'Thêm bộ phận', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'BO_PHAN_VIEW'), 'BO_PHAN'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'BO_PHAN_CREATE');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'BO_PHAN_EDIT', 'Sửa bộ phận', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'BO_PHAN_VIEW'), 'BO_PHAN'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'BO_PHAN_EDIT');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'BO_PHAN_DELETE', 'Xoá bộ phận', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'BO_PHAN_VIEW'), 'BO_PHAN'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'BO_PHAN_DELETE');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'BO_PHAN_IMPORT', 'Import bộ phận', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'BO_PHAN_VIEW'), 'BO_PHAN'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'BO_PHAN_IMPORT');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'REPORT_CREATE', 'Thêm báo cáo', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'REPORT_VIEW'), 'REPORT'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'REPORT_CREATE');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'REPORT_EDIT', 'Sửa báo cáo', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'REPORT_VIEW'), 'REPORT'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'REPORT_EDIT');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'REPORT_DELETE', 'Xoá báo cáo', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'REPORT_VIEW'), 'REPORT'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'REPORT_DELETE');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'PHAN_QUYEN_CREATE', 'Thêm mã phân quyền', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'PHAN_QUYEN_VIEW'), 'PHAN_QUYEN'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'PHAN_QUYEN_CREATE');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'PHAN_QUYEN_EDIT', 'Phân quyền người dùng', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'PHAN_QUYEN_VIEW'), 'PHAN_QUYEN'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'PHAN_QUYEN_EDIT');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'SO_HOA_CREATE', 'Thêm văn bản số hoá', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'SO_HOA_VIEW'), 'SO_HOA'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'SO_HOA_CREATE');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'SO_HOA_EDIT', 'Sửa văn bản số hoá', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'SO_HOA_VIEW'), 'SO_HOA'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'SO_HOA_EDIT');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'SO_HOA_DELETE', 'Xoá văn bản số hoá', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'SO_HOA_VIEW'), 'SO_HOA'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'SO_HOA_DELETE');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'INVOICE_CREATE', 'Thêm hoá đơn', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'INVOICE_VIEW'), 'INVOICE'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'INVOICE_CREATE');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'INVOICE_IMPORT', 'Import hoá đơn', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'INVOICE_VIEW'), 'INVOICE'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'INVOICE_IMPORT');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'INVOICE_EDIT', 'Sửa hoá đơn', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'INVOICE_VIEW'), 'INVOICE'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'INVOICE_EDIT');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'INVOICE_DELETE', 'Xoá hoá đơn', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'INVOICE_VIEW'), 'INVOICE'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'INVOICE_DELETE');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'DMHH_IMPORT', 'Import danh mục hàng hoá', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'DMHH_VIEW'), 'DMHH'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'DMHH_IMPORT');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'DMHH_API', 'Lấy API hàng hoá', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'DMHH_VIEW'), 'DMHH'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'DMHH_API');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'DMNCC_IMPORT', 'Import danh mục NCC', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'DMNCC_VIEW'), 'DMNCC'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'DMNCC_IMPORT');

INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'DMMP_IMPORT', 'Import danh mục mã phí', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'DMMP_VIEW'), 'DMMP'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'DMMP_IMPORT');

-- 2. Mã VỪA THÊM: cấp cho vai trò nào đang có mã _VIEW cùng module,
--    vì trước giờ họ vẫn bấm được. Ai không nên có thì vào Quản lý vai trò bỏ tick.
INSERT IGNORE INTO vaiTro_phanQuyen (vaiTroId, phanQuyenId)
SELECT vp.vaiTroId, moi.id
FROM phanQuyen moi
JOIN phanQuyen xem
  ON xem.code = CONCAT(LEFT(moi.code, CHAR_LENGTH(moi.code) - CHAR_LENGTH(SUBSTRING_INDEX(moi.code, '_', -1))), 'VIEW')
JOIN vaiTro_phanQuyen vp ON vp.phanQuyenId = xem.id
WHERE moi.id > @truoc;

-- 3. Super Admin có đủ tất cả các mã này
INSERT IGNORE INTO vaiTro_phanQuyen (vaiTroId, phanQuyenId)
SELECT v.id, p.id
FROM vaiTro v
JOIN phanQuyen p ON p.code IN (
  'USER_CREATE',
  'USER_EDIT',
  'USER_DELETE',
  'USER_IMPORT',
  'USER_API',
  'ROLE_CREATE',
  'ROLE_EDIT',
  'BO_PHAN_CREATE',
  'BO_PHAN_EDIT',
  'BO_PHAN_DELETE',
  'BO_PHAN_IMPORT',
  'REPORT_CREATE',
  'REPORT_EDIT',
  'REPORT_DELETE',
  'PHAN_QUYEN_CREATE',
  'PHAN_QUYEN_EDIT',
  'SO_HOA_CREATE',
  'SO_HOA_EDIT',
  'SO_HOA_DELETE',
  'INVOICE_CREATE',
  'INVOICE_IMPORT',
  'INVOICE_EDIT',
  'INVOICE_DELETE',
  'DMHH_IMPORT',
  'DMHH_API',
  'DMNCC_IMPORT',
  'DMMP_IMPORT'
)
WHERE v.name = 'Super Admin';

-- 4. Kiểm tra: mỗi mã đang có ở những vai trò nào (status phải là 1)
SELECT p.code, p.status, GROUP_CONCAT(v.name ORDER BY v.id SEPARATOR ', ') AS vaiTro
FROM phanQuyen p
LEFT JOIN vaiTro_phanQuyen vp ON vp.phanQuyenId = p.id
LEFT JOIN vaiTro v ON v.id = vp.vaiTroId
WHERE p.code IN (
  'USER_CREATE',
  'USER_EDIT',
  'USER_DELETE',
  'USER_IMPORT',
  'USER_API',
  'ROLE_CREATE',
  'ROLE_EDIT',
  'BO_PHAN_CREATE',
  'BO_PHAN_EDIT',
  'BO_PHAN_DELETE',
  'BO_PHAN_IMPORT',
  'REPORT_CREATE',
  'REPORT_EDIT',
  'REPORT_DELETE',
  'PHAN_QUYEN_CREATE',
  'PHAN_QUYEN_EDIT',
  'SO_HOA_CREATE',
  'SO_HOA_EDIT',
  'SO_HOA_DELETE',
  'INVOICE_CREATE',
  'INVOICE_IMPORT',
  'INVOICE_EDIT',
  'INVOICE_DELETE',
  'DMHH_IMPORT',
  'DMHH_API',
  'DMNCC_IMPORT',
  'DMMP_IMPORT'
)
GROUP BY p.id, p.code, p.status
ORDER BY p.code;
