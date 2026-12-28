-- Run on the MySQL server configured by MYSQL_HOST / MYSQL_PORT in .env.
-- MySQL 5.7 requires an administrator account with SUPER for SET GLOBAL.
-- This changes a server setting only; application tables are not modified.
-- Preserve the current value if it is already greater than 16 MiB.
SELECT @@GLOBAL.max_allowed_packet AS previous_packet_bytes;
SET @leinz_packet_bytes = GREATEST(@@GLOBAL.max_allowed_packet, 16777216);
SET GLOBAL max_allowed_packet = @leinz_packet_bytes;
SELECT @@GLOBAL.max_allowed_packet AS configured_packet_bytes;

-- Reconnect / restart the Node.js application so new connections inherit it.
-- To survive a MySQL restart, also set max_allowed_packet=16M (or higher)
-- in the active server configuration under [mysqld].
