<?php
// ============================================================
//  Infinosky Super — Caja sin internet
//  La caja guarda en el equipo una copia liviana de los productos (precio y códigos) y de las promociones.
//  Si se corta internet sigue cobrando; las ventas quedan en el equipo y se suben solas al volver
//  la conexión (stockSalida con offline_id, que no deja cargar la misma venta dos veces).
// ============================================================

function funcion_offline(string $nombre, array $p, array $u): void {
    if ($nombre === 'offlineCatalogo') {
        $st = db()->prepare("SELECT id, datos FROM nf_registros WHERE entidad = 'Repuesto'");
        $st->execute();
        $l = [];
        foreach ($st as $f) {
            $d = json_decode($f['datos'], true) ?: [];
            if (!empty($d['eliminado']) || (float)($d['precio_venta'] ?? 0) <= 0) continue;
            $l[] = ['id' => $f['id'], 'n' => (string)($d['nombre'] ?? ''), 'm' => (string)($d['marca'] ?? ''), 'b' => (string)($d['codigo_barras'] ?? ''),
                    'c' => (string)($d['codigo'] ?? ''), 'p' => (float)$d['precio_venta'], 'q' => (float)($d['cantidad'] ?? 0), 'k' => (string)($d['categoria'] ?? '')];
        }
        require_once __DIR__ . '/promos.php';
        $promos = array_values(array_filter(promo_todas(), fn($x) => !empty($x['activa'])));
        $promos = array_map(fn($x) => promo_publica($x) + ['dias' => array_map('intval', (array)($x['dias'] ?? [])), 'desde' => (string)($x['desde'] ?? ''), 'hasta' => (string)($x['hasta'] ?? '')], $promos);
        responder(['productos' => $l, 'promos' => $promos, 'fecha' => date('c')]);
    }
    error_api('Función desconocida', 404);
}
