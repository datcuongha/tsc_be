-- Chuyển bảng dinhMucChiPhi đã có sang định mức theo TỪNG BỘ PHẬN.
-- Chạy MỘT LẦN, trước khi chạy BE bản mới. Báo "Duplicate column name 'boPhanId'" nghĩa là đã chạy rồi.
ALTER TABLE dinhMucChiPhi
  ADD COLUMN boPhanId INT NOT NULL DEFAULT 0 AFTER id,
  DROP INDEX uq_dmcp_maPhi_nam,
  ADD UNIQUE KEY uq_dmcp_boPhan_maPhi_nam (boPhanId, maPhi, nam);

-- Định mức nhập trước đây chưa biết của bộ phận nào nên có boPhanId = 0: vẫn còn trong bảng nhưng web KHÔNG tính.
-- Xem lại để nhập lại theo bộ phận:
SELECT nam, maPhi, soTien FROM dinhMucChiPhi WHERE boPhanId = 0 ORDER BY nam, maPhi;
