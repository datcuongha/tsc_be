-- Định mức chi phí theo năm của từng mã phí, RIÊNG TỪNG BỘ PHẬN (trang Báo cáo chi phí)
-- Dùng cho nơi CHƯA có bảng này. Nơi đã có bảng (bản không có cột boPhanId) thì chạy dinhMucTheoBoPhan.sql
CREATE TABLE IF NOT EXISTS dinhMucChiPhi (
  id INT NOT NULL AUTO_INCREMENT,
  boPhanId INT NOT NULL DEFAULT 0,
  maPhi INT NOT NULL,
  nam INT NOT NULL,
  soTien DECIMAL(20, 2) NOT NULL,
  modifiedDate TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_dmcp_boPhan_maPhi_nam (boPhanId, maPhi, nam)
);
