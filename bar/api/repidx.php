<?php
// ============================================================
//  Índice rápido de repuestos (para catálogos de más de 100.000 artículos)
//  Guarda código, código de barras, marca y texto de búsqueda en una tabla
//  con índices, así buscar no obliga a leer todo el catálogo.
//  Se mantiene solo: si no coincide con los repuestos guardados, se rearma.
// ============================================================

function rep_idx_tabla(): void {
    static $hecho = false;
    if ($hecho) return;
    $hecho = true;
    // Ojo: en MySQL crear o cambiar tablas cierra la transacción abierta. Por eso solo se hace si de verdad falta.
    try { db()->query('SELECT codigos FROM nf_rep_idx LIMIT 1'); return; } catch (Throwable $e) { /* falta la tabla o la columna */ }
    $mysql = db()->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql';
    $existe = true;
    try { db()->query('SELECT id FROM nf_rep_idx LIMIT 1'); } catch (Throwable $e) { $existe = false; }
    if (!$existe) {
        db()->exec('CREATE TABLE IF NOT EXISTS nf_rep_idx (
            id VARCHAR(32) PRIMARY KEY,
            codigo VARCHAR(80) NOT NULL DEFAULT \'\',
            codigo0 VARCHAR(80) NOT NULL DEFAULT \'\',
            barras VARCHAR(80) NOT NULL DEFAULT \'\',
            marca VARCHAR(80) NOT NULL DEFAULT \'\',
            en_stock INT NOT NULL DEFAULT 0,
            texto TEXT,
            codigos VARCHAR(600) NOT NULL DEFAULT \'\'
        )' . ($mysql ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : ''));
        foreach (['codigo', 'codigo0', 'barras', 'en_stock'] as $c) {
            try { db()->exec("CREATE INDEX idx_rep_$c ON nf_rep_idx ($c)"); } catch (Throwable $e) { /* ya existe */ }
        }
    } else {
        try { db()->exec("ALTER TABLE nf_rep_idx ADD COLUMN codigos VARCHAR(600) NOT NULL DEFAULT ''"); } catch (Throwable $e) { /* ya está */ }
    }
}

function rep_cod($s): string { return strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string)$s)); }
// Código sin espacios ni ceros a la izquierda de cada número: "VKMA 01000" y "vkma1000" quedan iguales
function rep_codz($s): string { return preg_replace('/(?<![0-9])0+(?=[0-9])/', '', rep_cod($s)); }
const REP_IDX_VERSION = '5';
function rep_txt($s): string {
    $s = mb_strtolower((string)$s);
    $s = strtr($s, ['á' => 'a', 'é' => 'e', 'í' => 'i', 'ó' => 'o', 'ú' => 'u', 'ü' => 'u', 'ñ' => 'n', 'ë' => 'e', 'ï' => 'i', 'ö' => 'o', 'à' => 'a', 'è' => 'e', 'ç' => 'c']);
    return trim(preg_replace('/[^a-z0-9]+/', ' ', $s));
}
// Familia de marca para cruzar proveedores: las primeras 3 letras ("SKFVK", "SKF E" y "SKF" → SKF; "NAKTA" y "NAKATA" → NAK)
function rep_fam($marca): string {
    $c = preg_replace('/[^A-Z]/', '', strtoupper(strtr(mb_strtoupper((string)$marca), ['Á' => 'A', 'É' => 'E', 'Í' => 'I', 'Ó' => 'O', 'Ú' => 'U', 'Ñ' => 'N'])));
    return substr($c, 0, 3);
}
// Variantes del código sin el prefijo de marca que agregan algunos proveedores
// ("VTH5613" → 5613, "SKF-6PK2240" → 6PK2240, "VKMA 01000 A" → 1000A, "MATI26992D" de MAHLE → TI26992D)
function rep_cod_alts($cod, $marca): array {
    $cc = rep_cod($cod); $m = preg_replace('/[^A-Z]/', '', strtoupper((string)$marca));
    $r = [];
    if (preg_match('/^([A-Z]{2,5})(\d.*)$/', $cc, $x)) $r[] = rep_codz($x[2]);
    foreach ([5, 4, 3, 2] as $n) if (strlen($m) >= $n && str_starts_with($cc, substr($m, 0, $n)) && strlen($cc) > $n + 2) { $r[] = rep_codz(substr($cc, $n)); break; }
    $base = rep_codz($cc);
    return array_values(array_unique(array_filter($r, fn($a) => $a !== $base && strlen($a) >= 3 && preg_match('/\d/', $a))));
}
// Claves para reconocer el mismo artículo en listas de distintos proveedores
function rep_claves_cruce($cod, $marca): array {
    $f = rep_fam($marca); $base = rep_codz($cod);
    if ($f === '' || $base === '') return [];
    return array_map(fn($c) => $f . '|' . $c, array_merge([$base], rep_cod_alts($cod, $marca)));
}
// Códigos originales (OEM) del artículo, sin repetir
function rep_oem_sumar(string $ya, string $nuevo): string {
    $l = array_values(array_unique(array_filter(array_map('trim', preg_split('/[\s,;\/]+/', $ya . ' ' . $nuevo)))));
    return substr(implode(' ', $l), 0, 200);
}
// Todos los códigos con que figura el artículo (el suyo y el de cada proveedor), para buscar
function rep_codigos_todos(array $d): string {
    $m = (string)($d['marca'] ?? '');
    $l = array_merge([rep_codz($d['codigo'] ?? '')], rep_cod_alts($d['codigo'] ?? '', $m));
    foreach (preg_split('/[\s,;\/]+/', (string)($d['codigo_oem'] ?? '')) as $o) if (strlen(rep_codz($o)) >= 4) $l[] = rep_codz($o);
    foreach ((array)($d['precios_proveedor'] ?? []) as $e) if (is_array($e) && !empty($e['codigo'])) $l = array_merge($l, [rep_codz($e['codigo'])], rep_cod_alts($e['codigo'], $m));
    // código con que lo factura cada proveedor del súper (así la próxima factura lo reconoce sola)
    foreach ((array)($d['compras_prov'] ?? []) as $e) if (is_array($e) && !empty($e['codigo']) && strlen(rep_codz($e['codigo'])) >= 3) $l[] = rep_codz($e['codigo']);
    $l = array_values(array_unique(array_filter($l)));
    return substr(' ' . implode(' ', $l) . ' ', 0, 600);
}
function rep_fila_idx(string $id, array $d): array {
    $c = rep_cod($d['codigo'] ?? '');
    return [$id, substr($c, 0, 80), substr(rep_codz($c), 0, 80), substr(rep_cod($d['codigo_barras'] ?? ''), 0, 80), substr(rep_txt($d['marca'] ?? ''), 0, 80),
            ((float)($d['stock_minimo'] ?? 0) > 0 || (float)($d['cantidad'] ?? 0) != 0) ? 1 : 0,
            ' ' . rep_txt(($d['nombre'] ?? '') . ' ' . ($d['marca'] ?? '') . ' ' . ($d['codigo'] ?? '') . ' ' . ($d['rubro'] ?? '') . ' ' . ($d['codigo_barras'] ?? '')) . ' ',
            rep_codigos_todos($d)];
}
function rep_idx_guardar(string $id, array $d): void {
    rep_idx_tabla();
    static $del = null, $ins = null, $con = null;
    if ($con !== db()) { // si la conexión se renovó, se preparan de nuevo
        $con = db();
        $del = $con->prepare('DELETE FROM nf_rep_idx WHERE id = ?');
        $ins = $con->prepare('INSERT INTO nf_rep_idx (id, codigo, codigo0, barras, marca, en_stock, texto, codigos) VALUES (?,?,?,?,?,?,?,?)');
    }
    $del->execute([$id]);
    $ins->execute(rep_fila_idx($id, $d));
}
function rep_idx_borrar(string $id): void {
    rep_idx_tabla();
    db()->prepare('DELETE FROM nf_rep_idx WHERE id = ?')->execute([$id]);
}
// Si el índice no coincide con los repuestos guardados, se rearma (pasa una sola vez)
function rep_idx_asegurar(): void {
    rep_idx_tabla();
    static $ok = false;
    if ($ok) return;
    require_once __DIR__ . '/ia.php';
    $a = (int)db()->query("SELECT COUNT(*) FROM nf_registros WHERE entidad = 'Repuesto'")->fetchColumn();
    $b = (int)db()->query('SELECT COUNT(*) FROM nf_rep_idx')->fetchColumn();
    if ($a === $b && ajuste_leer('rep_idx_version') === REP_IDX_VERSION) { $ok = true; return; }
    @set_time_limit(600);
    $pdo = db(); $propia = !$pdo->inTransaction();
    if ($propia) $pdo->beginTransaction();
    $pdo->exec('DELETE FROM nf_rep_idx');
    $ins = $pdo->prepare('INSERT INTO nf_rep_idx (id, codigo, codigo0, barras, marca, en_stock, texto, codigos) VALUES (?,?,?,?,?,?,?,?)');
    $st = $pdo->query("SELECT id, datos FROM nf_registros WHERE entidad = 'Repuesto'");
    foreach ($st as $f) $ins->execute(rep_fila_idx($f['id'], json_decode($f['datos'], true) ?: []));
    if ($propia && $pdo->inTransaction()) $pdo->commit();
    ajuste_guardar('rep_idx_version', REP_IDX_VERSION);
    $ok = true;
}
function rep_cargar(array $ids): array {
    if (!$ids) return [];
    $out = [];
    foreach (array_chunk(array_values(array_unique($ids)), 500) as $grupo) {
        $st = db()->prepare("SELECT id, datos FROM nf_registros WHERE entidad = 'Repuesto' AND id IN (" . implode(',', array_fill(0, count($grupo), '?')) . ')');
        $st->execute($grupo);
        foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; $d['id'] = $f['id']; $out[$f['id']] = $d; }
    }
    return array_values(array_filter(array_map(fn($id) => $out[$id] ?? null, $ids)));
}
// Repuestos que tienen exactamente ese código (o código de barras). Puede haber varios de distinta marca.
function rep_por_codigo($codigo): array {
    $c = rep_cod($codigo);
    if ($c === '') return [];
    rep_idx_asegurar();
    $st = db()->prepare('SELECT id FROM nf_rep_idx WHERE codigo = ? OR barras = ? OR (codigo0 = ? AND codigo0 <> \'\') OR codigos LIKE ? LIMIT 30');
    $st->execute([$c, $c, rep_codz($c), '% ' . rep_codz($c) . ' %']);
    return rep_cargar($st->fetchAll(PDO::FETCH_COLUMN));
}
// ¿Lo que se escribió parece un código? (tiene números y pocas palabras: "vkma 1000", "W712", "1041")
function rep_parece_codigo(string $q): bool {
    $pal = preg_split('/\s+/', trim($q));
    return preg_match('/[0-9]/', $q) && count($pal) <= 3 && strlen(rep_cod($q)) >= 3;
}
// Códigos que empiezan con lo escrito ("VKMA 1000" encuentra VKMA 01000, VKMA 01000 A, VKMA 01000 AD)
function rep_por_prefijo(string $q, int $max = 60): array {
    $z = rep_codz($q);
    if (strlen($z) < 3) return [];
    rep_idx_asegurar();
    $st = db()->prepare('SELECT id FROM nf_rep_idx WHERE codigo0 LIKE ? OR barras LIKE ? OR codigos LIKE ? ORDER BY LENGTH(codigo0), codigo0 LIMIT ' . (int)$max);
    $st->execute([$z . '%', rep_cod($q) . '%', '% ' . $z . '%']);
    $ids = $st->fetchAll(PDO::FETCH_COLUMN);
    // Si se escribió con prefijo ("VKMA 01000"), también el mismo número sin prefijo, como lo escriben otros proveedores ("01000" de RSF)
    foreach (rep_cod_alts($q, '') as $a) {
        $st2 = db()->prepare('SELECT id FROM nf_rep_idx WHERE codigo0 = ? OR codigos LIKE ? LIMIT 10');
        $st2->execute([$a, '% ' . $a . ' %']);
        foreach ($st2->fetchAll(PDO::FETCH_COLUMN) as $id) if (!in_array($id, $ids, true)) $ids[] = $id;
    }
    return rep_cargar($ids);
}
// Año pedido en la búsqueda: "gol 1999", "gol año 99", "focus modelo 2018"
function rep_anio_de_busqueda(string $q): ?int {
    $t = rep_txt($q);
    if (preg_match('/\b(19[5-9]\d|20[0-3]\d)\b/', $t, $m)) return (int)$m[1];
    if (preg_match('/\b(?:ano|anio|mod|modelo)\s+(\d{2})\b/', $t, $m)) { $a = (int)$m[1]; return $a >= 50 ? 1900 + $a : 2000 + $a; }
    return null;
}
// Años que dice la descripción: "95-..", "88/92", "2013/2019", "07-14", "09/.." → [[desde, hasta], ...]
function rep_anios_desc(string $nombre): array {
    $out = [];
    $anio = function (string $x): ?int {
        $n = (int)$x;
        if (strlen($x) === 2) return $n >= 50 ? 1900 + $n : 2000 + $n;
        return ($n >= 1950 && $n <= 2039) ? $n : null;
    };
    if (preg_match_all('/(?<![\dx.,])(\d{4}|\d{2})\s*[\/-]\s*(\d{4}|\d{2}(?![\d.,x])|\.{2,}|\s*$)/i', $nombre, $mm, PREG_SET_ORDER)) {
        foreach ($mm as $m) {
            $a = $anio($m[1]); if ($a === null) continue;
            $abierto = !preg_match('/^\d+$/', $m[2]);  // "95-.." = del 95 en adelante
            $h = $abierto ? 2099 : $anio($m[2]);
            if ($h === null || $h < $a || (!$abierto && $h - $a > 40)) continue;
            $out[] = [$a, $h];
        }
    }
    return $out;
}
// Búsqueda por palabras: todas tienen que aparecer, como palabra (no "gol" dentro de "golf").
// Si se pide un año, se descartan los que dicen otros años. Los mejores primero.
function rep_por_texto(string $q, int $max = 8, bool &$aprox = false): array {
    $aprox = false;
    $vacias = ['de', 'del', 'la', 'el', 'los', 'las', 'para', 'con', 'sin', 'y', 'a', 'en', 'por', 'un', 'una', 'unos', 'unas', 'al', 'x',
               'ano', 'anio', 'mod', 'modelo', 'auto', 'necesito', 'busco', 'tenes', 'hay'];
    $anio = rep_anio_de_busqueda($q);
    $t = rep_txt($q);
    if ($anio !== null) $t = preg_replace(['/\b' . $anio . '\b/', '/\b(?:ano|anio|mod|modelo)\s+\d{2}\b/'], ' ', $t);
    $palabras = array_values(array_unique(array_filter(explode(' ', $t), fn($w) => strlen($w) >= 2 && !in_array($w, $vacias, true))));
    if (!$palabras) return [];
    rep_idx_asegurar();
    // raíz: plural y masculino/femenino ("delanteros" encuentra "delantera")
    $raiz = function (string $w): string {
        if (strlen($w) > 4 && !preg_match('/\d/', $w)) $w = preg_replace('/(es|s)$/', '', $w);
        if (strlen($w) > 5 && !preg_match('/\d/', $w)) $w = preg_replace('/[oa]$/', '', $w);
        return $w;
    };
    $buscar = function (array $ws) use ($raiz) {
        $sql = []; $par = [];
        foreach (array_slice($ws, 0, 8) as $w) {
            $r = $raiz($w);
            // palabras cortas ("gol", "ka", "c3"): completas; las largas: que la palabra empiece así
            if (strlen($r) <= 3) { $sql[] = 'texto LIKE ?'; $par[] = '% ' . $r . ' %'; }
            else { $sql[] = 'texto LIKE ?'; $par[] = '% ' . $r . '%'; }
        }
        $st = db()->prepare('SELECT id FROM nf_rep_idx WHERE ' . implode(' AND ', $sql) . ' ORDER BY en_stock DESC LIMIT 600');
        $st->execute($par);
        return $st->fetchAll(PDO::FETCH_COLUMN);
    };
    $ids = $buscar($palabras);
    // Si con todas las palabras no hay nada, se saca UNA palabra (la que deje el resultado más específico)
    if (!$ids && count($palabras) >= 3) {
        $mejor = null;
        foreach ($palabras as $k => $_) {
            $sub = $palabras; unset($sub[$k]);
            $r = $buscar(array_values($sub));
            if ($r && ($mejor === null || count($r) < count($mejor))) $mejor = $r;
        }
        if ($mejor) { $ids = $mejor; $aprox = true; }
    }
    $cands = rep_cargar($ids);
    $res = [];
    foreach ($cands as $r) {
        $nom = (string)($r['nombre'] ?? '');
        $pts = 0;
        if ($anio !== null) {
            $rangos = rep_anios_desc($nom);
            if ($rangos) {
                $dentro = false;
                foreach ($rangos as [$a, $h]) if ($anio >= $a && $anio <= $h) $dentro = true;
                if (!$dentro) continue;      // dice otros años: no es para ese auto
                $pts += 4;                   // dice el año justo
            }
        }
        $txt = ' ' . rep_txt($nom . ' ' . ($r['marca'] ?? '') . ' ' . ($r['codigo'] ?? '') . ' ' . ($r['rubro'] ?? '')) . ' ';
        foreach ($palabras as $w) $pts += strpos($txt, ' ' . $w . ' ') !== false ? 3 : (strpos($txt, ' ' . $raiz($w)) !== false ? 2 : 0);
        if (preg_match('/discontinuad/i', $nom)) $pts -= 3;
        if ((float)($r['cantidad'] ?? 0) > 0) $pts += 2;
        $res[] = [$pts, strlen($txt), $r];
    }
    usort($res, fn($a, $b) => [$b[0], $a[1]] <=> [$a[0], $b[1]]);
    return array_map(fn($x) => $x[2], array_slice($res, 0, $max));
}
function rep_total(): int {
    rep_idx_asegurar();
    return (int)db()->query('SELECT COUNT(*) FROM nf_rep_idx')->fetchColumn();
}
function rep_ids_en_stock(): array {
    rep_idx_asegurar();
    return db()->query('SELECT id FROM nf_rep_idx WHERE en_stock = 1')->fetchAll(PDO::FETCH_COLUMN);
}
// Mapas para importar listas sin leer todo el catálogo:
//   'clave' : "marca|código" → id     ·   'codigo' : "código" → [[id, marca], ...]
function rep_mapa_claves(): array {
    rep_idx_asegurar();
    $m = ['clave' => [], 'codigo' => [], 'cruce' => []];
    foreach (db()->query('SELECT id, codigo, marca, codigos FROM nf_rep_idx') as $f) {
        if ($f['codigo'] === '') continue;
        $m['clave'][$f['marca'] . '|' . $f['codigo']] = $f['id'];
        $m['codigo'][$f['codigo']][] = [$f['id'], $f['marca']];
        $claves = rep_claves_cruce($f['codigo'], $f['marca']);
        foreach (array_filter(explode(' ', (string)$f['codigos'])) as $otro) $claves = array_merge($claves, rep_claves_cruce($otro, $f['marca']));
        foreach (array_unique($claves) as $k) $m['cruce'][$k][$f['id']] = 1;
    }
    return $m;
}
// Mismo artículo de otro proveedor (marca escrita distinto y/o código con prefijo). Solo si hay uno solo posible.
function rep_cruce_buscar(array $m, string $marca, string $codigo): ?string {
    $ids = [];
    foreach (rep_claves_cruce($codigo, $marca) as $k) foreach (array_keys($m['cruce'][$k] ?? []) as $id) $ids[$id] = 1;
    return count($ids) === 1 ? (string)array_key_first($ids) : null;
}
// Busca el artículo existente de esa marca y código. Si la lista o el artículo no tienen marca,
// alcanza con el código cuando hay uno solo con ese código.
function rep_clave_buscar(array $m, string $marca, string $codigo): ?string {
    $id = $m['clave'][$marca . '|' . $codigo] ?? null;
    if ($id !== null) return $id;
    $mismos = $m['codigo'][$codigo] ?? [];
    if (count($mismos) === 1 && ($marca === '' || $mismos[0][1] === '')) return $mismos[0][0];
    // Otro proveedor escribe la marca distinto ("S.K.F." / "SKF", "BOSCH" / "BOSCH ARG"): se compara sin espacios
    if ($marca !== '' && $mismos) {
        $c = str_replace(' ', '', $marca);
        $igual = array_values(array_filter($mismos, fn($x) => $x[1] !== '' && str_replace(' ', '', $x[1]) === $c));
        if (count($igual) === 1) return $igual[0][0];
        if (strlen($c) >= 3) {
            $pref = array_values(array_filter($mismos, function ($x) use ($c) { $o = str_replace(' ', '', $x[1]); return strlen($o) >= 3 && (str_starts_with($o, $c) || str_starts_with($c, $o)); }));
            if (count($pref) === 1) return $pref[0][0];
        }
    }
    return null;
}

// ---------- Códigos dictados por voz o mal transcriptos ----------
// "ABKMA nueve 20" → "VKMA920" / "BKMA0314 cero a" → "VKMA03140A": números en palabras, nombres de letras, B↔V, "a" de más adelante
function cod_desde_dictado(string $s): string {
    $t = ' ' . mb_strtolower($s) . ' ';
    $t = strtr($t, ['á' => 'a', 'é' => 'e', 'í' => 'i', 'ó' => 'o', 'ú' => 'u']);
    $t = preg_replace('/[,;:]+/', ' ', $t);
    $frases = ['doble ve' => 'w', 'doble u' => 'w', 'be larga' => 'b', 'be grande' => 'b', 've corta' => 'v', 've chica' => 'v', 'uve' => 'v', 'i griega' => 'y', 'guion' => '-', 'barra' => '/'];
    foreach ($frases as $a => $b) $t = str_replace(' ' . $a . ' ', ' ' . $b . ' ', $t);
    $num = ['cero' => '0', 'uno' => '1', 'una' => '1', 'dos' => '2', 'tres' => '3', 'cuatro' => '4', 'cinco' => '5', 'seis' => '6', 'siete' => '7', 'ocho' => '8', 'nueve' => '9',
            'diez' => '10', 'once' => '11', 'doce' => '12', 'trece' => '13', 'catorce' => '14', 'quince' => '15', 'dieciseis' => '16', 'diecisiete' => '17', 'dieciocho' => '18', 'diecinueve' => '19',
            'veinte' => '20', 'treinta' => '30', 'cuarenta' => '40', 'cincuenta' => '50', 'sesenta' => '60', 'setenta' => '70', 'ochenta' => '80', 'noventa' => '90', 'cien' => '100', 'mil' => '000',
            'equis' => 'x', 'ka' => 'k', 'eme' => 'm', 'ene' => 'n', 'pe' => 'p', 'erre' => 'r', 'ere' => 'r', 'ese' => 's', 'te' => 't', 'ge' => 'g', 'jota' => 'j', 'zeta' => 'z',
            'ce' => 'c', 'efe' => 'f', 'hache' => 'h', 'ele' => 'l', 'cu' => 'q', 'be' => 'b', 've' => 'v'];
    $t = preg_replace_callback('/\b([a-zñ]+)\b/u', fn($m) => $num[$m[1]] ?? $m[1], $t);
    return rep_cod($t);
}
// Variantes razonables de un código mal escrito o mal escuchado
function cod_variantes(string $s): array {
    $base = [rep_cod($s), cod_desde_dictado($s)];
    $out = [];
    foreach (array_unique($base) as $c) {
        if ($c === '') continue;
        $vs = [$c];
        if (preg_match('/^A[BV]/', $c)) $vs[] = substr($c, 1);               // "a" de más adelante
        foreach ($vs as $v) {
            $out[] = $v;
            $out[] = strtr($v, ['B' => 'V', 'V' => 'B']);                     // B larga ↔ V corta
            if ($v[0] === 'B') $out[] = 'V' . substr($v, 1);
            if ($v[0] === 'V') $out[] = 'B' . substr($v, 1);
            $out[] = preg_replace('/(?<=\d)O|O(?=\d)/', '0', $v);             // O ↔ 0
        }
    }
    return array_values(array_unique(array_filter($out, fn($x) => strlen($x) >= 3)));
}
// Busca un código probando las variantes; devuelve los repuestos encontrados
function rep_por_codigo_flexible(string $cod): array {
    foreach (cod_variantes($cod) as $v) { $r = rep_por_codigo($v); if ($r) return $r; }
    foreach (cod_variantes($cod) as $v) { $r = rep_por_prefijo($v, 10); if ($r) return $r; }
    return [];
}
// Candidatos parecidos: mismo grupo de números (y misma familia de marca si se sabe), para que la IA elija
function rep_parecidos(string $cod, string $marca = '', int $max = 15): array {
    $dig = '';
    foreach ([cod_desde_dictado($cod), rep_cod($cod)] as $c) { preg_match_all('/\d+/', $c, $m); $d = implode('', $m[0]); if (strlen($d) > strlen($dig)) $dig = $d; }
    if (strlen($dig) < 3) return [];
    $d0 = ltrim($dig, '0') ?: $dig;
    rep_idx_asegurar();
    $st = db()->prepare('SELECT id, marca FROM nf_rep_idx WHERE codigo0 LIKE ? OR codigos LIKE ? LIMIT 200');
    $st->execute(['%' . $d0 . '%', '%' . $d0 . '%']);
    $fam = rep_fam($marca);
    $ids = [];
    foreach ($st->fetchAll() as $f) if ($fam === '' || rep_fam($f['marca']) === $fam) $ids[] = $f['id'];
    return rep_cargar(array_slice($ids, 0, $max));
}

// Marcas que hay en el catálogo (para que la IA busque los códigos de esas marcas)
function rep_marcas_catalogo(int $min = 15, int $max = 150): array {
    rep_idx_asegurar();
    $st = db()->prepare('SELECT marca, COUNT(*) c FROM nf_rep_idx WHERE marca <> \'\' GROUP BY marca HAVING COUNT(*) >= ? ORDER BY c DESC LIMIT ' . (int)$max);
    $st->execute([$min]);
    return array_map(fn($f) => strtoupper((string)$f['marca']), $st->fetchAll());
}
