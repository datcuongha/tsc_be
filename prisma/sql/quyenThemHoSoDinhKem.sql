-- Quyền thêm TÊN hồ sơ đính kèm mới vào danh mục (ô "Hồ sơ đính kèm" trong form Số hoá).
-- Chạy lại lần nữa cũng không bị trùng. Vai trò khác cần quyền này thì tick trong Quản lý vai trò.
INSERT INTO phanQuyen (code, name, module, status, createDate)
SELECT 'SO_HOA_HO_SO_CREATE', 'Thêm hồ sơ đính kèm mới', COALESCE((SELECT MAX(p.module) FROM phanQuyen p WHERE p.code = 'SO_HOA_VIEW'), 'SO_HOA'), 1, NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM phanQuyen p WHERE p.code = 'SO_HOA_HO_SO_CREATE');

INSERT IGNORE INTO vaiTro_phanQuyen (vaiTroId, phanQuyenId)
SELECT v.id, p.id
FROM vaiTro v
JOIN phanQuyen p ON p.code = 'SO_HOA_HO_SO_CREATE'
WHERE v.name = 'Super Admin';

-- Kiểm tra: những vai trò đang có quyền
SELECT p.code, p.status, GROUP_CONCAT(v.name SEPARATOR ', ') AS vaiTro
FROM phanQuyen p
LEFT JOIN vaiTro_phanQuyen vp ON vp.phanQuyenId = p.id
LEFT JOIN vaiTro v ON v.id = vp.vaiTroId
WHERE p.code = 'SO_HOA_HO_SO_CREATE'
GROUP BY p.id, p.code, p.status;
