-- Local development bootstrap only.
--
-- Every service owns its own logical database and connects with a dedicated
-- role. The passwords below are LOCAL DEVELOPMENT defaults that match
-- docker-compose.yml and the per-service .env.example files. Production must
-- provision these roles through its secret manager and never reuse these
-- values.

CREATE ROLE jasakita_auth LOGIN PASSWORD 'auth_local_password';
CREATE ROLE jasakita_provider LOGIN PASSWORD 'provider_local_password';
CREATE ROLE jasakita_catalog LOGIN PASSWORD 'catalog_local_password';
CREATE ROLE jasakita_order LOGIN PASSWORD 'order_local_password';
CREATE ROLE jasakita_payment LOGIN PASSWORD 'payment_local_password';
CREATE ROLE jasakita_search LOGIN PASSWORD 'search_local_password';
CREATE ROLE jasakita_notification LOGIN PASSWORD 'notification_local_password';
CREATE ROLE jasakita_review LOGIN PASSWORD 'review_local_password';

CREATE DATABASE jasakita_auth OWNER jasakita_auth;
CREATE DATABASE jasakita_provider OWNER jasakita_provider;
CREATE DATABASE jasakita_catalog OWNER jasakita_catalog;
CREATE DATABASE jasakita_order OWNER jasakita_order;
CREATE DATABASE jasakita_payment OWNER jasakita_payment;
CREATE DATABASE jasakita_search OWNER jasakita_search;
CREATE DATABASE jasakita_notification OWNER jasakita_notification;
CREATE DATABASE jasakita_review OWNER jasakita_review;

-- A service role may only connect to its own database. PUBLIC keeps its
-- default CONNECT privilege on databases created after this script, so revoke
-- it explicitly and grant access to the owning role only.
REVOKE ALL ON DATABASE jasakita_auth FROM PUBLIC;
REVOKE ALL ON DATABASE jasakita_provider FROM PUBLIC;
REVOKE ALL ON DATABASE jasakita_catalog FROM PUBLIC;
REVOKE ALL ON DATABASE jasakita_order FROM PUBLIC;
REVOKE ALL ON DATABASE jasakita_payment FROM PUBLIC;
REVOKE ALL ON DATABASE jasakita_search FROM PUBLIC;
REVOKE ALL ON DATABASE jasakita_notification FROM PUBLIC;
REVOKE ALL ON DATABASE jasakita_review FROM PUBLIC;

GRANT CONNECT, TEMPORARY ON DATABASE jasakita_auth TO jasakita_auth;
GRANT CONNECT, TEMPORARY ON DATABASE jasakita_provider TO jasakita_provider;
GRANT CONNECT, TEMPORARY ON DATABASE jasakita_catalog TO jasakita_catalog;
GRANT CONNECT, TEMPORARY ON DATABASE jasakita_order TO jasakita_order;
GRANT CONNECT, TEMPORARY ON DATABASE jasakita_payment TO jasakita_payment;
GRANT CONNECT, TEMPORARY ON DATABASE jasakita_search TO jasakita_search;
GRANT CONNECT, TEMPORARY ON DATABASE jasakita_notification TO jasakita_notification;
GRANT CONNECT, TEMPORARY ON DATABASE jasakita_review TO jasakita_review;
