
BEGIN;

-- Yalnızca lokal test veritabanında çalışsın.
DO $$
BEGIN
  IF current_database() <> 'akkas_kokpit_test_restore' THEN
    RAISE EXCEPTION 'Yanlış veritabanı! İşlem durduruldu.';
  END IF;
END $$;

CREATE TEMP TABLE vehicle_location_seed (
  plate TEXT PRIMARY KEY,
  location "VehicleLocation" NOT NULL,
  city TEXT
) ON COMMIT DROP;

INSERT INTO vehicle_location_seed (plate, location, city)
VALUES
-- AVRUPA YAKASI (8)
('34 RM 3012', 'EUROPE', NULL),
('34 RM 3014', 'EUROPE', NULL),
('34 PL 6791', 'EUROPE', NULL),
('34 BCR 349', 'EUROPE', NULL),
('34 CMD 295', 'EUROPE', NULL),
('34 HD 6390', 'EUROPE', NULL),
('34 EKE 552', 'EUROPE', NULL),
('34 RM 0189', 'EUROPE', NULL),

-- ANADOLU YAKASI (17)
('34 RM 3011', 'ANATOLIA', NULL),
('34 PL 6792', 'ANATOLIA', NULL),
('34 VU 0019', 'ANATOLIA', NULL),
('34 CMH 569', 'ANATOLIA', NULL),
('34 CMH 578', 'ANATOLIA', NULL),
('34 BCR 339', 'ANATOLIA', NULL),
('34 CMR 756', 'ANATOLIA', NULL),
('34 CMR 773', 'ANATOLIA', NULL),
('34 CMD 280', 'ANATOLIA', NULL),
('34 EVD 851', 'ANATOLIA', NULL),
('34 FR 0794', 'ANATOLIA', NULL),
('34 EKE 455', 'ANATOLIA', NULL),
('34 EKE 519', 'ANATOLIA', NULL),
('34 FR 9026', 'ANATOLIA', NULL),
('34 HT 7794', 'ANATOLIA', NULL),
('34 GCV 210', 'ANATOLIA', NULL),
('34 PL 6906', 'ANATOLIA', NULL),

-- ŞEHİR DIŞI (2)
('34 CMT 772', 'OTHER', 'Antalya'),
('34 CMT 776', 'OTHER', 'Denizli');

-- Kayıt sayısı, eşleşme ve çakışma kontrolü
DO $$
BEGIN
  IF (SELECT COUNT(*) FROM vehicle_location_seed) <> 27 THEN
    RAISE EXCEPTION '27 araç bekleniyor. İşlem durduruldu.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM vehicle_location_seed s
    LEFT JOIN "Vehicle" v ON v.plate = s.plate
    WHERE v.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Eşleşmeyen plaka bulundu. İşlem durduruldu.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM vehicle_location_seed s
    JOIN "Vehicle" v ON v.plate = s.plate
    WHERE v.location IS NOT NULL
      AND (
        v.location IS DISTINCT FROM s.location
        OR v.city IS DISTINCT FROM s.city
      )
  ) THEN
    RAISE EXCEPTION 'Mevcut konumla çakışma var. İşlem durduruldu.';
  END IF;
END $$;

-- Yalnızca konumu boş olan eşleşmiş araçları güncelle.
UPDATE "Vehicle" v
SET location = s.location,
    city = s.city
FROM vehicle_location_seed s
WHERE v.plate = s.plate
  AND v.location IS NULL;

-- Sonuç
SELECT location, city, COUNT(*) AS vehicle_count
FROM "Vehicle"
GROUP BY location, city
ORDER BY location, city;

COMMIT;
