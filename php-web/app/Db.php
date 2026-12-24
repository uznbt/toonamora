<?php
declare(strict_types=1);

require_once __DIR__ . '/Config.php';

final class Db
{
    private static ?PDO $pdo = null;

    public static function pdo(): PDO
    {
        if (self::$pdo instanceof PDO) {
            return self::$pdo;
        }
        $cfg = Config::db();
        if (trim((string)$cfg['name']) === '' || trim((string)$cfg['user']) === '') {
            throw new RuntimeException('Database belum dikonfigurasi. Salin config.example.php ke storage/config.php.');
        }
        $socket = trim((string)$cfg['socket']);
        if ($socket !== '') {
            $dsn = sprintf('mysql:unix_socket=%s;dbname=%s;charset=%s', $socket, $cfg['name'], $cfg['charset']);
        } else {
            $host = (string)$cfg['host'];
            $port = (int)$cfg['port'];
            $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=%s', $host, $port, $cfg['name'], $cfg['charset']);
        }
        try {
            $pdo = new PDO($dsn, (string)$cfg['user'], (string)$cfg['pass'], [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false,
            ]);
        } catch (PDOException $e) {
            // Sebagian hosting memakai localhost hanya lewat socket.
            if ($socket === '' && $cfg['host'] === 'localhost') {
                $dsn = sprintf('mysql:unix_socket=/var/lib/mysql/mysql.sock;dbname=%s;charset=%s', $cfg['name'], $cfg['charset']);
                $pdo = new PDO($dsn, (string)$cfg['user'], (string)$cfg['pass'], [
                    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                    PDO::ATTR_EMULATE_PREPARES => false,
                ]);
            } else {
                throw $e;
            }
        }
        $pdo->exec("SET SESSION sql_mode = CONCAT_WS(',', @@sql_mode, 'NO_ENGINE_SUBSTITUTION')");
        $pdo->exec('SET NAMES utf8mb4');
        self::$pdo = $pdo;
        return $pdo;
    }

    public static function setPdo(?PDO $pdo): void
    {
        self::$pdo = $pdo;
    }

    public static function query(string $sql, array $params = []): PDOStatement
    {
        $stmt = self::pdo()->prepare($sql);
        $stmt->execute($params);
        return $stmt;
    }

    /** @return array<int,array<string,mixed>> */
    public static function all(string $sql, array $params = []): array
    {
        return self::query($sql, $params)->fetchAll();
    }

    /** @return array<string,mixed>|null */
    public static function one(string $sql, array $params = []): ?array
    {
        $row = self::query($sql, $params)->fetch();
        return $row === false ? null : $row;
    }

    public static function value(string $sql, array $params = [], mixed $default = null): mixed
    {
        $value = self::query($sql, $params)->fetchColumn();
        return $value === false ? $default : $value;
    }

    public static function execute(string $sql, array $params = []): int
    {
        return self::query($sql, $params)->rowCount();
    }

    public static function lastInsertId(): string
    {
        return self::pdo()->lastInsertId();
    }

    public static function begin(): void
    {
        if (!self::pdo()->inTransaction()) {
            self::pdo()->beginTransaction();
        }
    }

    public static function commit(): void
    {
        if (self::pdo()->inTransaction()) {
            self::pdo()->commit();
        }
    }

    public static function rollBack(): void
    {
        if (self::pdo()->inTransaction()) {
            self::pdo()->rollBack();
        }
    }

    public static function tableExists(string $table): bool
    {
        try {
            $count = (int)self::value(
                'SELECT COUNT(*) FROM information_schema.tables
                 WHERE table_schema = DATABASE() AND table_name = ?',
                [$table],
                0
            );
            return $count > 0;
        } catch (Throwable) {
            return false;
        }
    }

    public static function catalogReady(): bool
    {
        try {
            if (!self::tableExists('web_manga_detail')) {
                return false;
            }
            $count = (int)self::value('SELECT COUNT(*) FROM web_manga_detail', [], 0);
            return $count > 0;
        } catch (Throwable) {
            return false;
        }
    }
}
