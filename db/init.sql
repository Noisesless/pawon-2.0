-- PAWON — MySQL/MariaDB init schema (selaras dengan src/db/schema.ts)
-- Jalankan: mysql -u root -p pawon < db/init.sql

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS vendors (
  id INT AUTO_INCREMENT PRIMARY KEY,
  legacy_id VARCHAR(64),
  name VARCHAR(191) NOT NULL,
  slug VARCHAR(191) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  pin VARCHAR(16),
  address VARCHAR(255),
  dusun VARCHAR(64),
  description TEXT,
  logo VARCHAR(255),
  business_type VARCHAR(16) NOT NULL DEFAULT 'product',
  is_open TINYINT(1) NOT NULL DEFAULT 1,
  closing_message VARCHAR(255),
  is_verified TINYINT(1) NOT NULL DEFAULT 0,
  latitude DECIMAL(10,6),
  longitude DECIMAL(10,6),
  rating_avg DECIMAL(3,2) NOT NULL DEFAULT 0,
  rating_count INT NOT NULL DEFAULT 0,
  created_at DATETIME,
  updated_at DATETIME,
  UNIQUE KEY vendors_slug_idx (slug),
  KEY vendors_legacy_idx (legacy_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS categories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  legacy_id VARCHAR(64),
  name VARCHAR(191) NOT NULL,
  slug VARCHAR(191) NOT NULL,
  description TEXT,
  target_type VARCHAR(16) NOT NULL DEFAULT 'product',
  image VARCHAR(255),
  UNIQUE KEY categories_slug_idx (slug),
  KEY categories_legacy_idx (legacy_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS products (
  id INT AUTO_INCREMENT PRIMARY KEY,
  legacy_id VARCHAR(64),
  name VARCHAR(191) NOT NULL,
  slug VARCHAR(191) NOT NULL,
  vendor_id INT NOT NULL,
  price DECIMAL(12,2) NOT NULL,
  image VARCHAR(255),
  description TEXT,
  stock INT NOT NULL DEFAULT 0,
  is_best_seller TINYINT(1) NOT NULL DEFAULT 0,
  is_promo TINYINT(1) NOT NULL DEFAULT 0,
  promo_discount INT,
  created_at DATETIME,
  updated_at DATETIME,
  UNIQUE KEY products_slug_idx (slug),
  KEY products_vendor_idx (vendor_id),
  KEY products_legacy_idx (legacy_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS product_categories (
  product_id INT NOT NULL,
  category_id INT NOT NULL,
  PRIMARY KEY (product_id, category_id),
  KEY pc_category_idx (category_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS services (
  id INT AUTO_INCREMENT PRIMARY KEY,
  legacy_id VARCHAR(64),
  name VARCHAR(191) NOT NULL,
  slug VARCHAR(191) NOT NULL,
  vendor_id INT NOT NULL,
  price DECIMAL(12,2) NOT NULL,
  price_type VARCHAR(16) NOT NULL DEFAULT 'starting_from',
  image VARCHAR(255),
  description TEXT,
  is_best_seller TINYINT(1) NOT NULL DEFAULT 0,
  is_promo TINYINT(1) NOT NULL DEFAULT 0,
  promo_discount INT,
  created_at DATETIME,
  updated_at DATETIME,
  UNIQUE KEY services_slug_idx (slug),
  KEY services_vendor_idx (vendor_id),
  KEY services_legacy_idx (legacy_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS service_categories (
  service_id INT NOT NULL,
  category_id INT NOT NULL,
  PRIMARY KEY (service_id, category_id),
  KEY sc_category_idx (category_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS couriers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  legacy_id VARCHAR(64),
  name VARCHAR(191) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  address VARCHAR(255),
  dusun VARCHAR(64),
  latitude DECIMAL(10,6),
  longitude DECIMAL(10,6),
  photo VARCHAR(255),
  vehicle_info VARCHAR(191),
  plate_number VARCHAR(32),
  pin VARCHAR(16),
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  status_message VARCHAR(255),
  status VARCHAR(16) NOT NULL DEFAULT 'active',
  last_assigned_at DATETIME,
  custom_float_cash DECIMAL(12,2),
  is_settlement_blocked TINYINT(1) NOT NULL DEFAULT 0,
  settlement_blocked_reason VARCHAR(255),
  last_settled_at DATETIME,
  rating_avg DECIMAL(3,2) NOT NULL DEFAULT 0,
  rating_count INT NOT NULL DEFAULT 0,
  created_at DATETIME,
  updated_at DATETIME,
  KEY couriers_legacy_idx (legacy_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS customers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  legacy_id VARCHAR(64),
  name VARCHAR(191) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  address TEXT,
  pin VARCHAR(16) NOT NULL DEFAULT '123456',
  is_verified TINYINT(1) NOT NULL DEFAULT 0,
  successful_orders INT NOT NULL DEFAULT 0,
  failed_orders INT NOT NULL DEFAULT 0,
  created_at DATETIME,
  updated_at DATETIME,
  KEY customers_legacy_idx (legacy_id),
  KEY customers_phone_idx (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  legacy_id VARCHAR(64),
  order_number VARCHAR(32) NOT NULL,
  customer_id INT,
  customer_name VARCHAR(191) NOT NULL,
  customer_phone VARCHAR(32) NOT NULL,
  delivery_address TEXT NOT NULL,
  order_category VARCHAR(16) NOT NULL DEFAULT 'product',
  service_id INT,
  service_date DATETIME,
  total_amount DECIMAL(12,2),
  shipping_fee DECIMAL(12,2),
  payment_method VARCHAR(16) NOT NULL DEFAULT 'cod',
  payment_status VARCHAR(16) NOT NULL DEFAULT 'unpaid',
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  courier_id INT,
  courier_notes TEXT,
  auto_resolution_reason VARCHAR(255),
  courier_offered_at DATETIME,
  rejected_courier_ids JSON,
  product_subtotal DECIMAL(12,2),
  courier_commission_amount DECIMAL(12,2),
  kalurahan_fee_amount DECIMAL(12,2),
  completed_at DATETIME,
  exceeded_float_cash TINYINT(1) NOT NULL DEFAULT 0,
  settlement_id VARCHAR(64),
  processing_at DATETIME,
  accepted_at DATETIME,
  delivering_at DATETIME,
  delivered_at DATETIME,
  estimated_prep_minutes INT,
  estimated_delivery_minutes INT,
  has_submitted_review TINYINT(1) NOT NULL DEFAULT 0,
  shipping_distance_km DECIMAL(8,3),
  is_distance_based_shipping TINYINT(1) NOT NULL DEFAULT 0,
  destination_lat DECIMAL(10,6),
  destination_lng DECIMAL(10,6),
  destination_dusun VARCHAR(64),
  cancellation_reason TEXT,
  courier_name_snapshot VARCHAR(191),
  service_name_snapshot VARCHAR(191),
  vendor_name_snapshot VARCHAR(191),
  refund_requested_at DATETIME,
  refunded_at DATETIME,
  refund_note TEXT,
  refund_amount DECIMAL(12,2),
  qris_claimed_at DATETIME NULL,
  qris_claim_count INT NOT NULL DEFAULT 0,
  qris_reminder_10_sent_at DATETIME NULL,
  created_at DATETIME,
  updated_at DATETIME,
  UNIQUE KEY orders_number_idx (order_number),
  KEY orders_customer_idx (customer_id),
  KEY orders_courier_idx (courier_id),
  KEY orders_status_idx (status),
  KEY orders_legacy_idx (legacy_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS order_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  product_id INT,
  quantity INT NOT NULL DEFAULT 1,
  price DECIMAL(12,2),
  seller_price DECIMAL(12,2),
  note VARCHAR(255),
  product_name_snapshot VARCHAR(191),
  vendor_name_snapshot VARCHAR(191),
  vendor_id INT,
  cancelled_at DATETIME,
  cancelled_by VARCHAR(32),
  cancel_reason VARCHAR(255),
  vendor_ready_at DATETIME,
  picked_up_at DATETIME,
  KEY order_items_order_idx (order_id),
  KEY order_items_product_idx (product_id),
  KEY order_items_vendor_idx (vendor_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS reviews (
  id INT AUTO_INCREMENT PRIMARY KEY,
  legacy_id VARCHAR(64),
  order_id INT,
  order_number VARCHAR(32) NOT NULL,
  target_type VARCHAR(16) NOT NULL,
  vendor_id INT,
  courier_id INT,
  reviewer_name VARCHAR(191) NOT NULL,
  reviewer_phone VARCHAR(32),
  rating INT NOT NULL,
  comment TEXT,
  created_at DATETIME,
  KEY reviews_order_idx (order_id),
  KEY reviews_vendor_idx (vendor_id),
  KEY reviews_courier_idx (courier_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS courier_settlements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  legacy_id VARCHAR(64),
  period_key VARCHAR(32) NOT NULL,
  courier_id INT,
  courier_name VARCHAR(191),
  courier_phone VARCHAR(32),
  cutoff_at DATETIME,
  due_at DATETIME,
  opening_float_cash DECIMAL(12,2),
  order_count INT NOT NULL DEFAULT 0,
  order_numbers JSON,
  cod_order_total DECIMAL(12,2),
  qris_order_total DECIMAL(12,2),
  seller_cash_paid DECIMAL(12,2),
  courier_commission_total DECIMAL(12,2),
  kalurahan_fee_total DECIMAL(12,2),
  ending_cash_in_hand DECIMAL(12,2),
  kurir_out_of_pocket DECIMAL(12,2),
  net_continue_next_day DECIMAL(12,2),
  net_full_close DECIMAL(12,2),
  settlement_mode VARCHAR(16),
  status VARCHAR(24) NOT NULL DEFAULT 'waiting_settlement',
  warning24_sent_at DATETIME,
  blocked48_sent_at DATETIME,
  settled_at DATETIME,
  settled_amount DECIMAL(12,2),
  notes VARCHAR(255),
  created_at DATETIME,
  KEY settlements_period_idx (period_key),
  KEY settlements_courier_idx (courier_id),
  UNIQUE KEY uq_settlements_legacy_id (legacy_id),
  UNIQUE KEY uq_settlements_courier_period (courier_id, period_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS banners (
  id INT AUTO_INCREMENT PRIMARY KEY,
  legacy_id VARCHAR(64),
  title VARCHAR(191) NOT NULL,
  image_desktop VARCHAR(255),
  image_mobile VARCHAR(255),
  link VARCHAR(255),
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME,
  KEY banners_legacy_idx (legacy_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS articles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  legacy_id VARCHAR(64),
  title VARCHAR(191) NOT NULL,
  slug VARCHAR(191) NOT NULL,
  published_at DATETIME,
  category VARCHAR(32) NOT NULL,
  image VARCHAR(255),
  excerpt TEXT,
  content JSON,
  created_at DATETIME,
  updated_at DATETIME,
  UNIQUE KEY articles_slug_idx (slug),
  KEY articles_legacy_idx (legacy_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS incubator_services (
  id INT AUTO_INCREMENT PRIMARY KEY,
  legacy_id VARCHAR(64),
  title VARCHAR(191) NOT NULL,
  slug VARCHAR(191) NOT NULL,
  description TEXT,
  icon_name VARCHAR(64),
  sort_order INT NOT NULL DEFAULT 0,
  UNIQUE KEY incubator_services_slug_idx (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS incubator_settings (
  id INT PRIMARY KEY,
  hero_image VARCHAR(255),
  hero_title VARCHAR(191)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS app_settings (
  id INT PRIMARY KEY,
  admin_phone VARCHAR(32),
  admin_phone_2 VARCHAR(32),
  admin_pin VARCHAR(16),
  site_name VARCHAR(191),
  default_shipping_fee DECIMAL(12,2) DEFAULT 6000,
  courier_commission_amount DECIMAL(12,2) DEFAULT 4000,
  kalurahan_fee_amount DECIMAL(12,2) DEFAULT 2000,
  kalurahan_item_fee DECIMAL(12,2) DEFAULT 0,
  default_courier_float_cash DECIMAL(12,2) DEFAULT 100000,
  daily_settlement_cutoff_hour INT DEFAULT 16,
  max_settlement_delay_hours INT DEFAULT 48,
  finance_ledger_started_at DATETIME,
  is_maintenance TINYINT(1) NOT NULL DEFAULT 0,
  is_operating_hours_enabled TINYINT(1) NOT NULL DEFAULT 0,
  operating_open_hour INT DEFAULT 7,
  operating_close_hour INT DEFAULT 16,
  operating_closed_message VARCHAR(255),
  is_distance_shipping_enabled TINYINT(1) NOT NULL DEFAULT 0,
  shipping_base_km DECIMAL(6,2) DEFAULT 1.5,
  shipping_extra_fee_per_km DECIMAL(12,2) DEFAULT 1500,
  shipping_max_fee DECIMAL(12,2) DEFAULT 20000,
  shipping_road_factor DECIMAL(4,2) DEFAULT 1.30,
  is_sop_auto_enabled TINYINT(1) NOT NULL DEFAULT 1,
  is_admin_wa_log_enabled TINYINT(1) NOT NULL DEFAULT 0,
  sop_pending_cancel_hours INT DEFAULT 24,
  sop_stuck_warning_hours INT DEFAULT 4,
  sop_delivered_complete_hours INT DEFAULT 2,
  sop_processing_cancel_hours INT DEFAULT 48,
  sop_courier_timeout_minutes INT DEFAULT 5,
  sop_qris_timeout_minutes INT DEFAULT 20,
  estimated_prep_minutes INT DEFAULT 15,
  estimated_delivery_minutes INT DEFAULT 20,
  sop_last_run_at DATETIME,
  is_qris_enabled TINYINT(1) NOT NULL DEFAULT 1,
  qris_merchant_name VARCHAR(64),
  qris_nmid VARCHAR(32),
  qris_static_payload TEXT,
  fonnte_token TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS activity_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  actor_role VARCHAR(24) NOT NULL,
  actor_id VARCHAR(64),
  actor_name VARCHAR(191),
  action VARCHAR(64) NOT NULL,
  entity_type VARCHAR(32),
  entity_id VARCHAR(64),
  summary VARCHAR(255),
  metadata JSON,
  ip_address VARCHAR(64),
  user_agent VARCHAR(255),
  status VARCHAR(16) NOT NULL DEFAULT 'success',
  created_at DATETIME NOT NULL,
  KEY activity_created_idx (created_at),
  KEY activity_role_created_idx (actor_role, created_at),
  KEY activity_action_created_idx (action, created_at),
  KEY activity_entity_idx (entity_type, entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  role VARCHAR(16) NOT NULL,
  subject_id VARCHAR(64) NOT NULL,
  endpoint VARCHAR(512) NOT NULL,
  endpoint_hash VARCHAR(64) NOT NULL,
  p256dh VARCHAR(255) NOT NULL,
  auth VARCHAR(255) NOT NULL,
  user_agent VARCHAR(255),
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  UNIQUE KEY push_sub_endpoint_hash_uq (endpoint_hash),
  KEY push_sub_role_subject_idx (role, subject_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;