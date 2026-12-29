-- Định mức chi phí theo năm của từng mã phí (trang Báo cáo chi phí)
CREATE TABLE IF NOT EXISTS dinhMucChiPhi (
  id INT NOT NULL AUTO_INCREMENT,
  maPhi INT NOT NULL,
  nam INT NOT NULL,
  soTien DECIMAL(20, 2) NOT NULL,
  modifiedDate TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_dmcp_maPhi_nam (maPhi, nam)
);
