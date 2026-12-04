<?php
// ============================================================
//  Infinosky Super — Stock de la casa de repuestos
//  Importar lista del proveedor, ingreso por factura / voz /
//  lector de códigos, salidas seguras y registro de movimientos.
// ============================================================

require_once __DIR__ . '/ia.php';
require_once __DIR__ . '/memoria.php';

const FUNCIONES_STOCK = [
    'stockConfig', 'stockLeerArchivo', 'stockAplicarLista', 'stockLeerFactura', 'stockInterpretarVoz',
    'stockBuscar', 'stockIngresar', 'stockSalida', 'stockAsociarCodigo', 'stockAjustar', 'stockEtiquetasImpresas', 'stockVencimientoListo', 'stockVentaAnular',
    'stockProveedores', 'stockProveedorEditar', 'stockProveedorQuitar', 'stockUnir', 'stockLeerVideo', 'stockEmparejar', 'stockLeerEstante', 'stockBuscarWeb', 'stockAsesor', 'stockAsesorVerificar', 'stockLeerCedula', 'stockMarcasPreferidas', 'stockAsesorElegido', 'stockMemoria', 'stockEncarguesRanking', 'stockAumentoPrecios', 'stockAumentosHistorial', 'stockAumentoDeshacer', 'stockLeerCaptura', 'stockAuditarLista',
];


// Respuesta del asesor guardada en la memoria → con stock y precios de HOY
function asesor_desde_memoria(array $m, array $u): array {
    $r = (array)($m['resultado'] ?? []);
    $ids = array_map(fn($e) => (string)$e['id'], (array)($r['encontrados'] ?? []));
    $eleg = (array)($m['elegidos'] ?? []);
    arsort($eleg);
    $todos = array_values(array_unique(array_merge(array_map('strval', array_keys($eleg)), $ids)));
    $reps = []; foreach (rep_cargar($todos) as $x) $reps[$x['id']] = $x;
    $motivos = []; foreach ((array)($r['encontrados'] ?? []) as $e) $motivos[(string)$e['id']] = (string)($e['motivo'] ?? '');
    $enc = [];
    foreach ($todos as $id) {
        if (!isset($reps[$id])) continue;
        $n = (int)($eleg[$id] ?? 0);
        $enc[] = ['repuesto' => rep_publico($reps[$id], $u), 'motivo' => $n ? "Ya lo eligieron $n " . ($n == 1 ? 'vez' : 'veces') . ' para este pedido' . ($motivos[$id] ?? '' ? ' · ' . $motivos[$id] : '') : ($motivos[$id] ?? ''),
                  'preferida' => es_preferida((string)($reps[$id]['marca'] ?? '')), 'elegido' => $n];
    }
    $ase = $r['asesoramiento'] ?? null;
    if (is_array($ase)) foreach ((array)($ase['complementarios'] ?? []) as $i => $c) {
        $ase['complementarios'][$i]['en_catalogo'] = array_map(fn($x) => rep_publico($x, $u), rep_cargar(array_map('strval', (array)($c['en_catalogo_ids'] ?? []))));
    }
    return ['vehiculo' => $r['vehiculo'] ?? null, 'repuesto' => (string)($r['repuesto'] ?? ''), 'explicacion' => (string)($r['explicacion'] ?? ''), 'especificaciones' => (string)($r['especificaciones'] ?? ''),
            'opciones' => (array)($r['opciones'] ?? []), 'preguntas' => (array)($r['preguntas'] ?? []), 'encontrados' => $enc, 'asesoramiento' => $ase,
            'memoria' => ['id' => $m['id'], 'fecha' => substr((string)($m['fecha'] ?? ''), 0, 10), 'veces' => (int)($m['veces'] ?? 1), 'desde_memoria' => true]];
}

// Marcas con las que trabaja la casa: el asesor las busca primero y las muestra primero
function marcas_preferidas(): array {
    $v = json_decode((string)ajuste_leer('marcas_preferidas'), true);
    return is_array($v) ? $v : ['SKF', 'Sachs', 'Stark', 'Corven', 'Wildbrake'];
}
function es_preferida(string $marca): bool {
    $f = rep_fam($marca);
    if ($f === '') return false;
    foreach (marcas_preferidas() as $m) if (rep_fam($m) === $f) return true;
    return false;
}

// Reglas para leer etiquetas de cajas sin inventar
const REGLAS_ETIQUETAS = 'REGLAS MUY IMPORTANTES:
- Poné SOLO códigos que se lean COMPLETOS y con claridad en alguna de las imágenes, copiados carácter por carácter tal como están impresos (espacios, barras, guiones y letras incluidos).
- Si un dígito o letra no se distingue bien, NO pongas ese código. Es mucho mejor que falte un repuesto a que aparezca uno equivocado.
- Nunca completes, adivines ni inventes códigos. No supongas números correlativos ni parecidos a otros que viste.
- El código del producto es el que está impreso junto al logo de la marca o en el renglón principal de la etiqueta del fabricante.
- Ignorá: anotaciones escritas a mano, la lista de piezas que trae adentro (renglones que empiezan con "1 -" o "2 -"), números de lote, fechas, precios y los números debajo de los códigos de barras.
- Si hay una etiqueta adhesiva de un distribuidor pegada encima, el código válido es el del fabricante.
- seguridad: "alta" solo si leíste el código entero sin ninguna duda; si no, "media".';
// Deja solo lo confiable: lo que está en el catálogo, o lo que la IA leyó con seguridad alta
function lectura_filtrar(array $items): array {
    $ok = []; $desc = 0;
    foreach ($items as $it) {
        if (!is_array($it)) continue;
        $cod = trim((string)($it['codigo'] ?? ''));
        if ($cod === '' || strlen(rep_cod($cod)) < 3) { $desc++; continue; }
        $existe = rep_por_codigo($cod) || rep_por_prefijo($cod, 3);
        if (!$existe && ($it['seguridad'] ?? '') !== 'alta') { $desc++; continue; }
        $ok[] = ['codigo' => $cod, 'marca' => trim((string)($it['marca'] ?? '')), 'descripcion' => trim((string)($it['descripcion'] ?? '')),
                 'cantidad' => max(1, (int)round((float)($it['cantidad'] ?? 1)))];
    }
    return [$ok, $desc];
}

// ---------- Utilidades ----------
function codigo_norm($s): string {
    return strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string)$s));
}
function texto_norm($s): string {
    $s = mb_strtolower((string)$s);
    $s = strtr($s, ['á' => 'a', 'é' => 'e', 'í' => 'i', 'ó' => 'o', 'ú' => 'u', 'ü' => 'u', 'ñ' => 'n']);
    return trim(preg_replace('/[^a-z0-9]+/', ' ', $s));
}
// "1.234,56" / "1,234.56" / "$ 12.500" / 12500 → número
function numero_ar($v): float {
    if (is_int($v) || is_float($v)) return (float)$v;
    $s = preg_replace('/[^0-9,.\-]/', '', (string)$v);
    if ($s === '' || $s === '-') return 0.0;
    $coma = strrpos($s, ','); $punto = strrpos($s, '.');
    if ($coma !== false && $punto !== false) {
        if ($coma > $punto) { $s = str_replace('.', '', $s); $s = str_replace(',', '.', $s); }
        else { $s = str_replace(',', '', $s); }
    } elseif ($coma !== false) {
        // "12,5" decimal  |  "12,500" miles
        $s = (strlen($s) - $coma - 1) === 3 && substr_count($s, ',') >= 1 && strlen($s) > 4 ? str_replace(',', '', $s) : str_replace(',', '.', $s);
    } elseif ($punto !== false && substr_count($s, '.') > 1) {
        $s = str_replace('.', '', $s);
    } elseif ($punto !== false && (strlen($s) - $punto - 1) === 3) {
        $s = str_replace('.', '', $s); // "12.500" = doce mil quinientos
    }
    return (float)$s;
}

function margen_repuestos(): float {
    $m = ajuste_leer('margen_repuestos');
    return $m === null ? 40.0 : (float)$m;
}
// % de ganancia de cada proveedor (si no tiene uno propio, el general)
function margen_proveedor(string $nombre): float {
    $m = prov_datos()[rep_txt($nombre)]['margen'] ?? null;
    return is_numeric($m) ? (float)$m : margen_repuestos();
}
function precio_con_margen(float $costo, ?float $margen = null): float {
    if ($costo <= 0) return 0.0;
    $m = $margen ?? margen_repuestos();
    return ceil($costo * (1 + $m / 100) / 10) * 10; // redondeado hacia arriba a $10
}

// Lo que se le devuelve a la pantalla de un repuesto (sin costo si no corresponde)
function rep_publico(array $r, array $u): array {
    $o = ['id' => $r['id'], 'codigo' => $r['codigo'] ?? '', 'codigo_barras' => $r['codigo_barras'] ?? '', 'nombre' => $r['nombre'] ?? '',
          'marca' => $r['marca'] ?? '', 'rubro' => $r['rubro'] ?? '', 'categoria' => $r['categoria'] ?? 'otros',
          'cantidad' => (float)($r['cantidad'] ?? 0), 'stock_minimo' => (float)($r['stock_minimo'] ?? 0), 'precio_venta' => (float)($r['precio_venta'] ?? 0)];
    if (ve_ganancias($u)) {
        $o['precio_costo'] = (float)($r['precio_costo'] ?? 0);
        $o['proveedor'] = $r['proveedor'] ?? '';
        $o['precios_proveedor'] = rep_lista_proveedores($r);
    }
    return $o;
}
// Precios de cada proveedor, del más barato al más caro
function rep_lista_proveedores(array $r): array {
    $l = array_values(array_filter((array)($r['precios_proveedor'] ?? []), fn($x) => is_array($x) && (float)($x['costo'] ?? 0) > 0));
    usort($l, fn($a, $b) => (float)$a['costo'] <=> (float)$b['costo']);
    return $l;
}
// Guarda el costo de ese proveedor y deja como costo del artículo el del más barato.
// Así el mismo repuesto (misma marca y código) aparece una sola vez, con el stock junto,
// pero se ve qué cobra cada proveedor.
//   $lista = precio de la lista del proveedor; el costo real es la lista menos su bonificación
function rep_poner_costo(array &$r, string $proveedor, float $lista, string $codProv = '', ?float $margen = null, bool $actVenta = true, string $desc = '', ?float $bonif = null, ?float $iva = null, bool $forzar = false): void {
    if ($lista <= 0) return;
    $pp = is_array($r['precios_proveedor'] ?? null) ? $r['precios_proveedor'] : [];
    $viejo = trim((string)($r['proveedor'] ?? ''));
    // Artículos cargados antes de esto: el costo que tenían queda como el de su proveedor
    if (!$pp && $viejo !== '' && (float)($r['precio_costo'] ?? 0) > 0) {
        $pp[rep_txt($viejo)] = ['proveedor' => $viejo, 'costo' => (float)$r['precio_costo'], 'fecha' => substr((string)($r['updated_date'] ?? ''), 0, 10), 'heredado' => true];
    }
    $nom = $proveedor !== '' ? $proveedor : ($viejo !== '' ? $viejo : 'Sin nombre');
    $k = rep_txt($nom) ?: 'sin nombre';
    $b = $bonif ?? (float)(prov_datos()[$k]['bonif'] ?? 0);
    $i = $iva ?? (float)(prov_datos()[$k]['iva'] ?? 0);
    $e = ['proveedor' => $nom, 'costo' => costo_real($lista, $b, $i), 'fecha' => date('Y-m-d')];
    if ($b > 0 || $i > 0) $e['lista'] = round($lista, 2);
    if ($b > 0) $e['bonif'] = $b;
    if ($i > 0) $e['iva'] = $i;
    if ($codProv !== '') $e['codigo'] = $codProv; elseif (!empty($pp[$k]['codigo'])) $e['codigo'] = $pp[$k]['codigo'];
    if ($desc !== '') $e['descripcion'] = $desc; elseif (!empty($pp[$k]['descripcion'])) $e['descripcion'] = $pp[$k]['descripcion'];
    $pp[$k] = $e;
    $r['precios_proveedor'] = $pp;
    rep_elegir_barato($r, $margen, $actVenta, $forzar && rep_txt((string)(rep_lista_proveedores($r)[0]['proveedor'] ?? '')) === $k);
}
// Lo que realmente se paga: precio de lista, menos la bonificación del proveedor, más el IVA (si la lista viene sin IVA)
function costo_real(float $lista, float $bonif, float $iva): float {
    return round($lista * (1 - $bonif / 100) * (1 + $iva / 100), 2);
}
// Deja como costo del artículo el del proveedor más barato, y el precio de venta con el % de ganancia de ESE proveedor
//   $forzar: recalcular el precio de venta aunque el costo no haya cambiado (cuando se cambió el % del proveedor)
function rep_elegir_barato(array &$r, ?float $margen = null, bool $actVenta = true, bool $forzar = false): void {
    $l = rep_lista_proveedores($r);
    if (!$l) return;
    $cambia = (float)$l[0]['costo'] !== (float)($r['precio_costo'] ?? 0) || $l[0]['proveedor'] !== ($r['proveedor'] ?? '');
    $r['precio_costo'] = (float)$l[0]['costo'];
    $r['proveedor'] = $l[0]['proveedor'];
    if (($actVenta && ($cambia || $forzar)) || empty($r['precio_venta'])) $r['precio_venta'] = precio_con_margen((float)$l[0]['costo'], $margen ?? margen_proveedor((string)$l[0]['proveedor']));
}
// Datos guardados de cada proveedor: nombre, bonificación, cantidad de artículos, última lista
function prov_datos(): array {
    if (!isset($GLOBALS['__prov'])) $GLOBALS['__prov'] = json_decode((string)ajuste_leer('proveedores_repuestos'), true) ?: [];
    return $GLOBALS['__prov'];
}
function prov_guardar(array $d): void {
    $GLOBALS['__prov'] = $d;
    ajuste_guardar('proveedores_repuestos', json_encode($d, JSON_UNESCAPED_UNICODE));
}
// Lee los artículos con precios de proveedores de a tandas (catálogos de más de 100.000 sin llenar la memoria)
function prov_tandas(string $extra, array $par, callable $fn): void {
    $ult = '';
    $st = db()->prepare("SELECT id, datos FROM nf_registros WHERE entidad = 'Repuesto' AND id > ? AND datos LIKE '%precios_proveedor%' $extra ORDER BY id LIMIT 3000");
    do {
        $st->execute(array_merge([$ult], $par));
        $filas = $st->fetchAll();
        foreach ($filas as $f) { $ult = $f['id']; $fn($f['id'], json_decode($f['datos'], true) ?: []); }
    } while (count($filas) === 3000);
}
// Recorre los artículos de ese proveedor ($fn devuelve true si cambió el artículo)
function prov_recorrer(string $clave, callable $fn): int {
    @set_time_limit(600);
    $pdo = db(); $pdo->beginTransaction();
    $upd = $pdo->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?');
    $t = ahora(); $n = 0;
    prov_tandas('AND datos LIKE ?', ['%' . json_encode($clave, JSON_UNESCAPED_UNICODE) . ':%'], function ($id, $r) use ($clave, $fn, $upd, $t, &$n) {
        if (!isset($r['precios_proveedor'][$clave])) return;
        if ($fn($r, $id)) { $upd->execute([json_encode($r, JSON_UNESCAPED_UNICODE), $t, $id]); rep_idx_guardar($id, $r); $n++; }
    });
    if ($pdo->inTransaction()) $pdo->commit();
    return $n;
}
// Reparación (una sola vez): la lista de Distrisuper se cargó primero con el nombre "RSF Lista11"
// y después con el suyo; quedaron precios "RSF Lista11" que son copia exacta del otro proveedor.
// Se quita el precio copiado (mismo costo que otro proveedor y sin datos propios de la lista).
function prov_reparar_copias(): void {
    if (ajuste_leer('reparacion_copias_v1') === 'ok') return;
    @set_time_limit(600);
    $d = prov_datos(); $hay = false;
    foreach ($d as $k => $x) if (str_starts_with((string)$k, 'rsf')) $hay = true;
    if ($hay || !$d) {
        foreach (array_keys(prov_datos() ?: ['rsf lista11' => 1]) as $k) {
            if (!str_starts_with((string)$k, 'rsf')) continue;
            prov_recorrer($k, function (array &$r) use ($k) {
                $e = $r['precios_proveedor'][$k];
                if (!empty($e['descripcion']) || !empty($e['codigo']) || !empty($e['lista'])) return false;
                foreach ($r['precios_proveedor'] as $k2 => $e2) {
                    if ($k2 === $k) continue;
                    if (abs((float)($e2['costo'] ?? 0) - (float)($e['costo'] ?? 0)) < 0.01) {
                        unset($r['precios_proveedor'][$k]);
                        $r['proveedor'] = $e2['proveedor'];
                        rep_elegir_barato($r);
                        return true;
                    }
                }
                return false;
            });
        }
        prov_recalcular();
    }
    ajuste_guardar('reparacion_copias_v1', 'ok');
}
// Pasa al formato nuevo los artículos cargados antes de los precios por proveedor:
// el costo que tenían queda como el precio de su proveedor (por ejemplo, los de RSF).
function prov_migrar_viejos(): void {
    if (ajuste_leer('migracion_proveedores_v2') === 'ok') return;
    @set_time_limit(900);
    $pdo = db();
    $st = $pdo->prepare("SELECT id, datos, updated_date FROM nf_registros WHERE entidad = 'Repuesto' AND id > ? AND datos NOT LIKE '%precios_proveedor%' ORDER BY id LIMIT 3000");
    $upd = $pdo->prepare('UPDATE nf_registros SET datos = ? WHERE id = ?');
    $ult = '';
    do {
        $st->execute([$ult]);
        $filas = $st->fetchAll();
        $pdo->beginTransaction();
        foreach ($filas as $f) {
            $ult = $f['id'];
            $r = json_decode($f['datos'], true) ?: [];
            $prov = trim((string)($r['proveedor'] ?? ''));
            $costo = (float)($r['precio_costo'] ?? 0);
            if ($prov === '' || $costo <= 0) continue;
            $r['precios_proveedor'] = [rep_txt($prov) => ['proveedor' => $prov, 'costo' => $costo, 'fecha' => substr((string)$f['updated_date'], 0, 10)]];
            $upd->execute([json_encode($r, JSON_UNESCAPED_UNICODE), $f['id']]);
        }
        if ($pdo->inTransaction()) $pdo->commit();
    } while (count($filas) === 3000);
    ajuste_guardar('migracion_proveedores_v2', 'ok');
    prov_recalcular();
}
// Une los artículos que son el mismo repuesto pero quedaron separados porque cada proveedor
// los escribe distinto (marca abreviada, código con prefijo). Solo une pares claros:
// una sola coincidencia, proveedores distintos y sin stock en los dos.
function prov_fusionar(bool $simular): array {
    @set_time_limit(900); @ini_set('memory_limit', '768M');
    rep_idx_asegurar();
    $porClave = [];
    foreach (db()->query('SELECT id, codigo, marca, codigos FROM nf_rep_idx') as $f) {
        $ks = rep_claves_cruce($f['codigo'], $f['marca']);
        foreach (array_filter(explode(' ', (string)$f['codigos'])) as $o) $ks = array_merge($ks, rep_claves_cruce($o, $f['marca']));
        foreach (array_unique($ks) as $k) $porClave[$k][$f['id']] = 1;
    }
    $pares = [];
    foreach ($porClave as $k => $ids) if (count($ids) === 2) { $p = array_keys($ids); sort($p); $pares[$p[0] . '|' . $p[1]] = $p; }
    unset($porClave);
    $usados = []; $hechos = 0; $saltados = ['mismo_proveedor' => 0, 'sin_proveedor' => 0, 'con_stock' => 0, 'ya_usado' => 0];
    $ej = [];
    $pdo = db();
    if (!$simular) $pdo->beginTransaction();
    $upd = $pdo->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?');
    $del = $pdo->prepare('DELETE FROM nf_registros WHERE id = ?');
    $t = ahora();
    foreach (array_chunk(array_values($pares), 500) as $grupo) {
        $ids = []; foreach ($grupo as [$a, $b]) { $ids[] = $a; $ids[] = $b; }
        $datos = []; foreach (rep_cargar($ids) as $d) $datos[$d['id']] = $d;
        foreach ($grupo as [$a, $b]) {
            if (isset($usados[$a]) || isset($usados[$b])) { $saltados['ya_usado']++; continue; }
            $A = $datos[$a] ?? null; $B = $datos[$b] ?? null;
            if (!$A || !$B) continue;
            $pa = (array)($A['precios_proveedor'] ?? []); $pb = (array)($B['precios_proveedor'] ?? []);
            if (!$pa || !$pb) { $saltados['sin_proveedor']++; continue; }
            if (array_intersect_key($pa, $pb)) { $saltados['mismo_proveedor']++; continue; }
            $stA = (float)($A['cantidad'] ?? 0) != 0 || (float)($A['stock_minimo'] ?? 0) > 0;
            $stB = (float)($B['cantidad'] ?? 0) != 0 || (float)($B['stock_minimo'] ?? 0) > 0;
            if ($stA && $stB) { $saltados['con_stock']++; continue; }
            // Queda el que tiene stock; si ninguno, el de descripción más completa
            [$P, $S] = $stA ? [$A, $B] : ($stB ? [$B, $A] : (mb_strlen((string)($A['nombre'] ?? '')) >= mb_strlen((string)($B['nombre'] ?? '')) ? [$A, $B] : [$B, $A]));
            $pp = [];
            foreach ([$P, $S] as $X) foreach ((array)$X['precios_proveedor'] as $k => $e) { if (empty($e['codigo'])) $e['codigo'] = (string)($X['codigo'] ?? ''); $pp[$k] = $e; }
            $N = $P; $N['precios_proveedor'] = $pp;
            if (mb_strlen((string)($S['marca'] ?? '')) > mb_strlen((string)($N['marca'] ?? ''))) $N['marca'] = $S['marca']; // la marca escrita completa
            if (empty($N['rubro']) && !empty($S['rubro'])) $N['rubro'] = $S['rubro'];
            rep_elegir_barato($N);
            if (count($ej) < 40) $ej[] = [($A['codigo'] ?? '') . ' ' . ($A['marca'] ?? '') . ' [' . implode(',', array_keys($pa)) . ']', ($B['codigo'] ?? '') . ' ' . ($B['marca'] ?? '') . ' [' . implode(',', array_keys($pb)) . ']', mb_substr((string)($P['nombre'] ?? ''), 0, 40)];
            $usados[$a] = 1; $usados[$b] = 1; $hechos++;
            if ($simular) continue;
            $id = $P['id']; $sid = $S['id'];
            unset($N['id']);
            $upd->execute([json_encode($N, JSON_UNESCAPED_UNICODE), $t, $id]);
            $del->execute([$sid]);
            rep_idx_borrar($sid);
            rep_idx_guardar($id, $N);
        }
    }
    if (!$simular) { if ($pdo->inTransaction()) $pdo->commit(); prov_recalcular(); }
    return ['pares_posibles' => count($pares), 'unidos' => $hechos, 'saltados' => $saltados, 'ejemplos' => $ej];
}
function prov_limpiar_falsos(): void {
    if (ajuste_leer('limpieza_prov_falsos_v1') === 'ok') return;
    foreach (prov_datos() as $k => $x) {
        if ((int)($x['articulos'] ?? 0) > 20 || !empty($x['iva_ok'])) continue;
        // ¿todos sus precios vienen de un ingreso (sin datos de lista)? → no es un proveedor con lista
        $deLista = false;
        prov_tandas('AND datos LIKE ?', ['%' . json_encode($k, JSON_UNESCAPED_UNICODE) . ':%'], function ($id, $r) use ($k, &$deLista) {
            $e = $r['precios_proveedor'][$k] ?? null;
            if ($e && (!empty($e['descripcion']) || !empty($e['lista']) || !empty($e['codigo']))) $deLista = true;
        });
        if ($deLista) continue;
        prov_recorrer($k, function (array &$r) use ($k) {
            $costo = (float)($r['precios_proveedor'][$k]['costo'] ?? 0);
            unset($r['precios_proveedor'][$k]);
            if ($r['precios_proveedor']) rep_elegir_barato($r, null, false); else { unset($r['precios_proveedor']); if ($costo > 0) $r['precio_costo'] = $costo; }
            return true;
        });
        $d = prov_datos(); unset($d[$k]); prov_guardar($d);
    }
    prov_recalcular();
    ajuste_guardar('limpieza_prov_falsos_v1', 'ok');
}
function prov_fusionar_auto(): void {
    $estado = (string)ajuste_leer('fusion_proveedores_v1');
    if ($estado === 'ok') return;
    // si otra vez está corriendo (hace menos de 10 minutos) no se repite; si se cortó, se vuelve a hacer
    if (str_starts_with($estado, 'en_curso:') && time() - (int)substr($estado, 9) < 600) return;
    ignore_user_abort(true); @set_time_limit(900);
    ajuste_guardar('fusion_proveedores_v1', 'en_curso:' . time());
    $r = prov_fusionar(false);
    ajuste_guardar('fusion_resultado', json_encode($r, JSON_UNESCAPED_UNICODE));
    ajuste_guardar('fusion_proveedores_v1', 'ok');
}
// Cuenta de nuevo cuántos artículos tiene cada proveedor
function prov_recalcular(): array {
    $d = prov_datos(); $cuenta = [];
    $comp = [];
    prov_tandas('', [], function ($id, $r) use (&$cuenta, &$comp) {
        foreach ((array)($r['precios_proveedor'] ?? []) as $k => $e) {
            if (!isset($cuenta[$k])) $cuenta[$k] = ['nombre' => $e['proveedor'] ?? $k, 'articulos' => 0, 'fecha' => ''];
            $cuenta[$k]['articulos']++;
            if (($e['fecha'] ?? '') > $cuenta[$k]['fecha']) $cuenta[$k]['fecha'] = $e['fecha'];
        }
        $pp = (array)($r['precios_proveedor'] ?? []);
        if (count($pp) > 1) foreach ($pp as $k => $e) foreach ($pp as $k2 => $e2) {
            if ($k === $k2) continue;
            $comp[$k][$k2][0] = ($comp[$k][$k2][0] ?? 0) + 1;
            if (abs((float)($e['costo'] ?? 0) - (float)($e2['costo'] ?? 0)) < 0.01) $comp[$k][$k2][1] = ($comp[$k][$k2][1] ?? 0) + 1;
        }
    });
    $nuevo = [];
    foreach ($cuenta as $k => $c) {
        $cmp = [];
        foreach ($comp[$k] ?? [] as $k2 => $x) $cmp[] = ['nombre' => $cuenta[$k2]['nombre'] ?? $k2, 'compartidos' => $x[0], 'mismo_precio' => $x[1] ?? 0];
        $nuevo[$k] = $c + ['bonif' => (float)($d[$k]['bonif'] ?? 0), 'iva' => (float)($d[$k]['iva'] ?? 0), 'iva_ok' => !empty($d[$k]['iva_ok']), 'compara' => $cmp];
        if (isset($d[$k]['margen']) && is_numeric($d[$k]['margen'])) $nuevo[$k]['margen'] = (float)$d[$k]['margen'];
    }
    prov_guardar($nuevo);
    return $nuevo;
}
// Para cada renglón leído (factura o voz) busca el repuesto del catálogo.
// Por código: si hay uno solo, queda elegido; si hay varios (misma numeración en distintas marcas)
// se usa la marca leída para desempatar, y si no alcanza se muestran como opciones.
function emparejar(array $items, array $u): array {
    $out = [];
    foreach ($items as $it) {
        if (!is_array($it)) continue;
        $codigo = trim((string)($it['codigo'] ?? ''));
        $desc = trim((string)($it['descripcion'] ?? ''));
        $marca = rep_txt($it['marca'] ?? '');
        $fam = rep_fam($it['marca'] ?? '');
        // En el súper: primero el código de barras (EAN), que es único
        $ean = preg_replace('/\D/', '', (string)($it['codigo_barras'] ?? ''));
        $porCod = strlen($ean) >= 8 ? rep_por_codigo($ean) : [];
        if (!$porCod) $porCod = $codigo !== '' ? rep_por_codigo($codigo) : [];
        // Si no está exacto, los códigos que empiezan así o el mismo número sin prefijo ("VKMA 01000 A" / "01000 A")
        if (!$porCod && $codigo !== '' && strlen(rep_cod($codigo)) >= 3) $porCod = rep_por_prefijo($codigo, 12);
        // mal escuchado o mal escrito: números en palabras, B/V, "a" de más...
        if (!$porCod && $codigo !== '') $porCod = rep_por_codigo_flexible($codigo);
        if (count($porCod) > 1 && $fam !== '') {
            $m = array_values(array_filter($porCod, fn($r) => rep_fam($r['marca'] ?? '') === $fam));
            if ($m) $porCod = $m;
        }
        if (count($porCod) > 1 && $codigo !== '') {
            // si uno coincide exacto con el código leído (sin espacios), es ese
            $z = rep_codz($codigo);
            $m = array_values(array_filter($porCod, fn($r) => rep_codz($r['codigo'] ?? '') === $z || str_contains(rep_codigos_todos($r), ' ' . $z . ' ')));
            if (count($m) === 1) $porCod = $m;
        }
        if (count($porCod) > 1 && $desc !== '') {
            // desempate por descripción
            $dn = rep_txt($desc);
            $m = array_values(array_filter($porCod, fn($r) => $dn !== '' && (str_contains(rep_txt($r['nombre'] ?? ''), $dn) || str_contains($dn, rep_txt($r['marca'] ?? '___')))));
            if (count($m) === 1) $porCod = $m;
        }
        $r = count($porCod) === 1 ? $porCod[0] : null;
        $cands = $r ? [] : $porCod;
        // si no aparece, los parecidos (mismos números, misma marca) para elegir
        // Súper: el código del proveedor casi nunca está cargado; si hay descripción, se busca por el nombre
        if (!$r && !$cands && $desc !== '') $cands = rep_candidatos_desc($desc, (string)($it['marca'] ?? ''));
        if (!$r && !$cands && $codigo !== '') $cands = rep_parecidos($codigo, (string)($it['marca'] ?? ''), 12);
        $out[] = [
            'codigo' => $codigo, 'descripcion' => $desc, 'marca' => trim((string)($it['marca'] ?? '')),
            'cantidad' => max(0, (float)($it['cantidad'] ?? 1)) ?: 1,
            'precio_unitario' => isset($it['precio_unitario']) && numero_ar($it['precio_unitario']) > 0 ? numero_ar($it['precio_unitario']) : null,
            'codigo_barras' => preg_replace('/[^0-9A-Za-z]/', '', (string)($it['codigo_barras'] ?? '')),
            'repuesto' => $r ? rep_publico($r, $u) : null,
            'candidatos' => array_map(fn($c) => rep_publico($c, $u), array_slice($cands, 0, 12)),
        ];
    }
    return $out;
}

// Candidatos por descripción de factura, que suele venir abreviada ("GASEOSA COLA REG 1750", "YERBA PLAYAD 1K"):
// primero todas las palabras; si no aparece nada, solo las palabras largas; después de a pares. La IA elige después.
function rep_candidatos_desc(string $desc, string $marca): array {
    $c = rep_por_texto(trim($desc . ' ' . $marca), 6); if ($c) return $c;
    $c = rep_por_texto($desc, 6); if ($c) return $c;
    $ws = array_values(array_filter(explode(' ', rep_txt($desc . ' ' . $marca)), fn($w) => strlen($w) >= 4 && !preg_match('/^\d+$/', $w)));
    if (count($ws) >= 2) { $c = rep_por_texto(implode(' ', $ws), 6); if ($c) return $c; }
    $vistos = []; $out = [];
    for ($i = 0; $i < count($ws); $i++) for ($j = $i + 1; $j < count($ws); $j++) {
        foreach (rep_por_texto($ws[$i] . ' ' . $ws[$j], 4) as $x) if (!isset($vistos[$x['id']])) { $vistos[$x['id']] = 1; $out[] = $x; }
        if (count($out) >= 6) return $out;
    }
    return $out;
}

// Para los renglones que quedaron con varias opciones, la IA elige cuál es comparando con lo que se dijo o leyó
function ia_resolver(array $items, string $origen, array $u): array {
    $preg = [];
    foreach ($items as $i => $it) {
        if (!empty($it['repuesto']) || empty($it['candidatos'])) continue;
        $preg[] = ['renglon' => $i, 'leido' => trim(($it['codigo'] ?? '') . ' ' . ($it['marca'] ?? '') . ' ' . ($it['descripcion'] ?? '')),
                   'opciones' => array_map(fn($c) => ['id' => $c['id'], 'codigo' => $c['codigo'], 'marca' => $c['marca'], 'nombre' => mb_substr((string)$c['nombre'], 0, 90)], $it['candidatos'])];
    }
    if (!$preg) return $items;
    try {
        $d = ia_json("En " . rubro_lugar() . " se cargaron estos productos ($origen). La lectura puede tener errores o abreviaturas de proveedor (\"YERBA PLAYAD 1K\" = Yerba Playadito 1 kg, \"GASEOSA CC 1.5\" = Coca Cola 1,5 l).
Original: \"" . mb_substr($origen, 0, 600) . "\"
Para cada renglón elegí cuál de las opciones de su stock es el MISMO producto: misma marca, mismo tipo o sabor y mismo tamaño o contenido. Elegí SOLO si estás seguro. Si ninguna es igual (por ejemplo cambia el tamaño o el sabor), poné null.
" . json_encode($preg, JSON_UNESCAPED_UNICODE) . "
Devolvé JSON: {\"elecciones\":[{\"renglon\":0,\"id\":\"... o null\"}]}", [], 1500, ia_modelo_potente());
        foreach ((array)($d['elecciones'] ?? []) as $e) {
            $i = (int)($e['renglon'] ?? -1); $id = (string)($e['id'] ?? '');
            if (!isset($items[$i]) || $id === '' || $id === 'null') continue;
            foreach ($items[$i]['candidatos'] as $c) if ($c['id'] === $id) { $items[$i]['repuesto'] = $c; $items[$i]['candidatos'] = []; $items[$i]['corregido'] = true; break; }
        }
    } catch (Throwable $e) { /* si la IA falla, quedan las opciones para elegir a mano */ }
    return $items;
}

// Suma o resta stock dentro de una transacción ya abierta, leyendo el valor actual
function mover_stock(string $id, float $delta, array $u, string $tipo, string $detalle, array $extra = []): array {
    $f = obtener_fila('Repuesto', $id);
    if (!$f) error_api('No se encontró el producto');
    $d = json_decode($f['datos'], true) ?: [];
    $antes = (float)($d['cantidad'] ?? 0);
    $despues = $antes + $delta;
    // En la caja del supermercado se puede vender aunque el stock no esté cargado (queda en negativo para revisar)
    if ($despues < 0 && empty($GLOBALS['__permitir_negativo'])) error_api('Stock insuficiente de "' . ($d['nombre'] ?? '') . '". Hay ' . $antes . ' y se quieren sacar ' . abs($delta) . '.');
    $d['cantidad'] = $despues;
    // Varias sucursales: el movimiento se hace en la sucursal en la que se trabaja
    require_once __DIR__ . '/sucursales.php';
    $sc = suc_contexto();
    if ($sc['activo']) { $ss = suc_stock(array_merge($d, ['cantidad' => $antes])); $ss[$sc['crear']] = ($ss[$sc['crear']] ?? 0) + $delta; $d['stock_suc'] = $ss; }
    // La primera vez que entra mercadería de un artículo del catálogo, pasa a "Mi stock" con alerta en 1
    if ($tipo === 'entrada' && empty($d['stock_minimo'])) $d['stock_minimo'] = 1;
    foreach ($extra as $k => $v) $d[$k] = $v;
    db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?')->execute([json_encode($d, JSON_UNESCAPED_UNICODE), ahora(), $id]);
    rep_idx_guardar($id, $d);
    crear('MovimientoStock', [
        'repuesto_id' => $id, 'repuesto_nombre' => trim(($d['codigo'] ?? '') . ' ' . ($d['nombre'] ?? '')),
        'tipo' => $tipo, 'cantidad' => $delta, 'stock_anterior' => $antes, 'stock_nuevo' => $despues,
        'detalle' => $detalle, 'fecha' => date('Y-m-d'),
    ], $u);
    $d['id'] = $id;
    return $d;
}

// ---------- Lectura de listas (Excel / CSV) ----------
function leer_xlsx(string $ruta): array {
    if (!class_exists('ZipArchive')) error_api('El servidor no puede abrir archivos Excel. Guardalo como CSV.');
    $z = new ZipArchive();
    if ($z->open($ruta) !== true) error_api('No se pudo abrir el Excel. Si es un .xls viejo, guardalo como .xlsx o .csv.');
    $comp = [];
    if (($ss = $z->getFromName('xl/sharedStrings.xml')) !== false) {
        $x = @simplexml_load_string($ss);
        if ($x) foreach ($x->si as $si) {
            $t = '';
            if (isset($si->t)) $t = (string)$si->t;
            foreach ($si->r as $run) $t .= (string)$run->t;
            $comp[] = $t;
        }
    }
    // Primera hoja según el libro
    $hoja = 'xl/worksheets/sheet1.xml';
    $wb = @simplexml_load_string((string)$z->getFromName('xl/workbook.xml'));
    $rels = @simplexml_load_string((string)$z->getFromName('xl/_rels/workbook.xml.rels'));
    if ($wb && $rels && isset($wb->sheets->sheet[0])) {
        $rid = (string)$wb->sheets->sheet[0]->attributes('r', true)['id'];
        foreach ($rels->Relationship as $rel) if ((string)$rel['Id'] === $rid) { $t = (string)$rel['Target']; $hoja = str_starts_with($t, '/') ? ltrim($t, '/') : 'xl/' . $t; }
    }
    $xml = $z->getFromName($hoja);
    $z->close();
    if ($xml === false) error_api('El Excel no tiene hojas con datos.');
    $x = @simplexml_load_string($xml);
    if (!$x) error_api('No se pudo leer la hoja del Excel.');
    $filas = [];
    foreach ($x->sheetData->row as $row) {
        $f = [];
        foreach ($row->c as $c) {
            $ref = (string)$c['r'];
            $col = 0; foreach (str_split(preg_replace('/[0-9]/', '', $ref)) as $ch) $col = $col * 26 + (ord($ch) - 64);
            $tipo = (string)$c['t'];
            if ($tipo === 's') $v = $comp[(int)$c->v] ?? '';
            elseif ($tipo === 'inlineStr') $v = (string)$c->is->t;
            else { $v = (string)$c->v; if (is_numeric($v)) $v = (float)$v; } // números de Excel: tal cual
            $f[$col - 1] = $v;
        }
        if ($f) { $max = max(array_keys($f)); $fila = []; for ($i = 0; $i <= $max; $i++) $fila[] = $f[$i] ?? ''; $filas[] = $fila; }
        if (count($filas) > 300000) break;
    }
    return $filas;
}
// Archivo DBF (dBase), una de las opciones de exportación de RSF
function leer_dbf(string $ruta): array {
    $h = fopen($ruta, 'rb');
    if (!$h) error_api('No se pudo abrir el archivo DBF');
    $cab = fread($h, 32);
    if (strlen($cab) < 32) error_api('El archivo DBF está vacío o dañado');
    $n = unpack('V', substr($cab, 4, 4))[1];
    $largoCab = unpack('v', substr($cab, 8, 2))[1];
    $largoReg = unpack('v', substr($cab, 10, 2))[1];
    $idioma = ord($cab[29]);
    $origen = [0x01 => 'CP437', 0x02 => 'CP850', 0x03 => 'Windows-1252', 0x57 => 'Windows-1252', 0x64 => 'CP852', 0x26 => 'CP866'][$idioma] ?? 'CP850';
    $campos = [];
    while (ftell($h) < $largoCab - 1) {
        $c = fread($h, 32);
        if (strlen($c) < 32 || $c[0] === "\r") break;
        $campos[] = ['nombre' => rtrim(substr($c, 0, 11), "\0 "), 'tipo' => $c[11], 'largo' => ord($c[16])];
    }
    if (!$campos) error_api('El archivo DBF no tiene columnas');
    fseek($h, $largoCab);
    $filas = [array_column($campos, 'nombre')];
    for ($i = 0; $i < $n && $i < 300000; $i++) {
        $r = fread($h, $largoReg);
        if (strlen($r) < $largoReg) break;
        if ($r[0] === '*') continue; // registro borrado
        $pos = 1; $fila = [];
        foreach ($campos as $c) {
            $v = trim(substr($r, $pos, $c['largo']));
            $pos += $c['largo'];
            if ($c['tipo'] === 'N' || $c['tipo'] === 'F') $v = $v === '' ? '' : (float)$v;
            else $v = mb_convert_encoding($v, 'UTF-8', $origen);
            $fila[] = $v;
        }
        $filas[] = $fila;
    }
    fclose($h);
    return $filas;
}

function leer_csv(string $ruta): array {
    $txt = file_get_contents($ruta);
    if (!mb_check_encoding($txt, 'UTF-8')) $txt = mb_convert_encoding($txt, 'UTF-8', 'ISO-8859-1');
    $txt = preg_replace('/^\xEF\xBB\xBF/', '', $txt);
    $prim = strtok($txt, "\n");
    $sep = substr_count($prim, ';') >= substr_count($prim, ',') ? ';' : ',';
    if (substr_count($prim, "\t") > substr_count($prim, $sep)) $sep = "\t";
    $filas = [];
    foreach (preg_split('/\r\n|\n|\r/', $txt) as $linea) {
        if (trim($linea) === '') continue;
        $filas[] = str_getcsv($linea, $sep);
        if (count($filas) > 300000) break;
    }
    return $filas;
}
// Busca la fila de títulos y qué columna es cada dato
// Qué tan probable es que una columna sea TU costo (y no el precio de lista o al público)
// 100 = costo con IVA · 90 = costo/neto · 60 = precio con IVA · 50 = precio genérico · 20 = lista/público/sugerido
function precio_prioridad(string $t): ?array {
    if ($t === '' || preg_match('/^(%\s*)?(iva|alicuota|alic|tasa)(\s*%)?$/', $t) || preg_match('/\b(dto|desc|descuento|bonif|bonificacion|cant|cantidad|stock|minimo|codigo|cod)\b/', $t) && !preg_match('/\b(precio|costo|neto)\b/', $t)) return null;
    $conIva = preg_match('/\biva\b/', $t) && !preg_match('/\b(sin|s|mas|\+)\s*iva\b|\bsin\b|\bneto\b.*\bsin\b/', $t) || preg_match('/\b(final)\b/', $t);
    $esCosto = preg_match('/\b(costo|cost|neto|bonificado|bonif|cliente|su precio|compra|reventa|revendedor|mayorista|gremio|lub|lubricentro|taller|mecanico|repuestero|comerciante)\b/', $t);
    $esLista = preg_match('/\b(lista|publico|sugerido|pvp|venta al publico|pub)\b/', $t);
    $esPrecio = preg_match('/\b(precio|preciovta|precio vta|pcio|importe|valor|unitario|p unit|pu)\b|^precio/', $t);
    if ($esCosto && $conIva) return ['precio_con_iva', 100];
    if ($esCosto) return ['precio', 90];
    if ($conIva && ($esPrecio || $esLista)) return ['precio_con_iva', $esLista ? 15 : 60];
    if ($esLista) return ['precio', 20];
    if ($esPrecio) return ['precio', 50];
    return null;
}
function detectar_columnas(array $filas): array {
    $claves = [
        'codigo' => ['codigo', 'cod', 'cod art', 'codigo articulo', 'articulo', 'art', 'ref', 'referencia', 'sku', 'item', 'nro articulo', 'numero', 'codart', 'codigoart'],
        'descripcion' => ['descripcion', 'desc', 'detalle', 'nombre', 'producto', 'denominacion', 'articulo descripcion'],
        'marca' => ['marca', 'fabricante', 'proveedor'],
        'rubro' => ['rubro', 'categoria', 'familia', 'linea', 'grupo', 'tipotxt', 'tipo'],
    ];
    $mejor = null; $mejorPts = 0;
    foreach (array_slice($filas, 0, 30, true) as $i => $fila) {
        $map = []; $pts = 0; $precio = null;
        foreach ($fila as $j => $celda) {
            $t = texto_norm(preg_replace('/\+\s*iva/i', ' mas iva', (string)$celda));
            if ($t === '' || strlen($t) > 40) continue;
            // código original de la terminal (OEM): sirve para buscar, pero NO identifica el artículo
            // (varios productos de la marca comparten el mismo número original)
            if (!isset($map['codigo_oem']) && preg_match('/^(oem|original|cod original|codigo original|cod orig|nro original|equivalencia|equivalente)$|\b(oem|original|orig)\b/', $t) && !preg_match('/\b(fabrica|fabricante|marca)\b/', $t)) {
                $map['codigo_oem'] = $j; $pts++; continue;
            }
            // código del fabricante de la pieza (cuando la lista trae además el código interno del proveedor)
            if (!isset($map['codigo_real']) && preg_match('/^(cod|codigo|nro|numero|n|num|ref|referencia)\b.*\b(fabrica|fabricante|fab|pieza|real|marca)\b/', $t)) {
                $map['codigo_real'] = $j; $pts++; continue;
            }
            if (($pp = precio_prioridad($t)) !== null) {
                if ($precio === null || $pp[1] > $precio[2]) $precio = [$pp[0], $j, $pp[1]];
                continue;
            }
            foreach ($claves as $campo => $pal) {
                if (isset($map[$campo])) continue;
                foreach ($pal as $p) {
                    if ($t === $p || str_starts_with($t, $p . ' ') || ($campo !== 'codigo' && str_contains($t, $p))) { $map[$campo] = $j; $pts++; break 2; }
                }
            }
        }
        if ($precio) { $map[$precio[0]] = $precio[1]; $pts++; }
        if (isset($map['descripcion']) && $pts > $mejorPts) { $mejor = [$i, $map]; $mejorPts = $pts; }
    }
    if ($mejor && isset($mejor[1]['codigo_real'])) {
        // La lista trae el código propio del proveedor y el código de fábrica de la pieza: se usa el de fábrica
        if (isset($mejor[1]['codigo'])) $mejor[1]['codigo_prov'] = $mejor[1]['codigo'];
        $mejor[1]['codigo'] = $mejor[1]['codigo_real'];
        unset($mejor[1]['codigo_real']);
    }
    // Si solo hay código original y no hay otro código, se usa ese
    if ($mejor && !isset($mejor[1]['codigo']) && isset($mejor[1]['codigo_oem'])) { $mejor[1]['codigo'] = $mejor[1]['codigo_oem']; unset($mejor[1]['codigo_oem']); }
    return $mejor ?? [null, []];
}

// Lee una lista de precios subida a /uploads: Excel, CSV, TXT, DBF (completos) o PDF/foto (con IA)
// Columnas que tienen números (posibles precios), con unos ejemplos, para elegir la correcta
function columnas_numericas(array $filas, int $cab, array $map = []): array {
    $out = [];
    $muestra = array_slice($filas, $cab + 1, 400);
    foreach ((array)($filas[$cab] ?? []) as $j => $titulo) {
        $nums = []; $total = 0;
        foreach ($muestra as $f) { $v = $f[$j] ?? ''; if ($v === '' || $v === null) continue; $total++; $n = numero_ar($v); if ($n > 0 && (is_float($v) || is_int($v) || preg_match('/^\s*\$?\s*[\d.,]+\s*$/', (string)$v))) $nums[] = $n; }
        if ($total < 5 || count($nums) < $total * 0.7) continue;
        // no son precios: columnas de código y numeración de renglones (1, 2, 3, 4…)
        if (in_array($j, array_intersect_key($map, array_flip(['codigo', 'codigo_oem', 'codigo_prov', 'codigo_real'])), true)) continue;
        if (preg_match('/\b(cod|codigo|articulo|art|fabrica|oem|original|nro|numero|item|id|ean|barras|cant|cantidad|stock)\b/', texto_norm($titulo)) && !preg_match('/\b(precio|costo|neto|lista)\b/', texto_norm($titulo))) continue;
        $seg = 0; for ($k = 1; $k < count($nums); $k++) if (abs($nums[$k] - $nums[$k - 1] - 1) < 0.001) $seg++;
        if (count($nums) > 5 && $seg >= (count($nums) - 1) * 0.8) continue;
        $out[] = ['indice' => $j, 'titulo' => trim((string)$titulo) ?: ('Columna ' . ($j + 1)), 'ejemplos' => array_slice($nums, 0, 4)];
    }
    return $out;
}
function leer_lista(string $url, ?int $colPrecio = null): array {
    @set_time_limit(300);
    @ini_set('memory_limit', '512M');
    $base = realpath(dirname(__DIR__) . '/uploads');
    $ruta = realpath(dirname(__DIR__) . '/' . ltrim(parse_url($url, PHP_URL_PATH) ?? '', '/'));
    if (!$base || !$ruta || strpos($ruta, $base . DIRECTORY_SEPARATOR) !== 0) error_api('No se encontró el archivo subido');
    $ext = strtolower(pathinfo($ruta, PATHINFO_EXTENSION));
    if (in_array($ext, ['xlsx', 'csv', 'dbf', 'txt'], true)) {
        $filas = $ext === 'xlsx' ? leer_xlsx($ruta) : ($ext === 'dbf' ? leer_dbf($ruta) : leer_csv($ruta));
        [$cab, $map] = detectar_columnas($filas);
        if ($cab === null) error_api('No encontré la fila de títulos (código, descripción, precio). Revisá que la lista tenga esos encabezados.');
        // Sub-encabezados: renglones de títulos debajo del encabezado (ej. Wega: "PRECIO" arriba y "LISTA" / "LUB + IVA" abajo)
        $titulos = array_map(fn($v) => trim((string)$v), (array)$filas[$cab]);
        $finTit = $cab; $subTit = [];
        for ($k = $cab + 1; $k <= min($cab + 8, count($filas) - 1); $k++) {
            $nz = array_filter((array)$filas[$k], fn($v) => $v !== '' && $v !== null);
            if (!$nz) continue;
            if (array_filter($nz, fn($v) => is_int($v) || is_float($v) || preg_match('/\d{2,}/', (string)$v))) break; // ya son artículos
            $otras = array_diff_key($nz, array_flip(array_filter([$map['codigo'] ?? null, $map['descripcion'] ?? null], fn($x) => $x !== null)));
            if (!$otras) continue; // título de sección
            foreach ($nz as $j => $v) $titulos[$j] = trim(($titulos[$j] ?? '') . ' ' . trim((string)$v));
            $finTit = $k; $subTit[$k] = 1;
        }
        if ($finTit > $cab) {
            $filas[$cab] = $titulos + (array)$filas[$cab];
            // con los títulos completos, se vuelve a elegir la columna de costo
            $mejorP = null;
            foreach ($titulos as $j => $tt) {
                if (in_array($j, array_intersect_key($map, array_flip(['codigo', 'descripcion', 'codigo_oem', 'codigo_prov', 'marca', 'rubro'])), true)) continue;
                $pp = precio_prioridad(texto_norm(preg_replace('/\+\s*iva/i', ' mas iva', $tt)));
                if ($pp && (!$mejorP || $pp[1] > $mejorP[2])) $mejorP = [$pp[0], $j, $pp[1]];
            }
            if ($mejorP) { unset($map['precio'], $map['precio_con_iva']); $map[$mejorP[0]] = $mejorP[1]; }
        }
        // Columnas de equivalencias con otras marcas (FRAM, MANN…): sirven para buscar
        $equiv = [];
        foreach ($titulos as $j => $tt) if (!in_array($j, $map, true) && preg_match('/^(fram|mann|mahle|wix|tecfil|purflux|hengst|ufi|bosch|fleetguard|baldwin|donaldson|vox|seineca|equivalencia|equivalencias)$/', texto_norm($tt))) $equiv[] = $j;
        $candidatos = columnas_numericas($filas, $cab, $map);
        // el dueño eligió a mano qué columna es el precio
        if ($colPrecio !== null && $colPrecio >= 0) { $map['precio'] = $colPrecio; unset($map['precio_con_iva']); }
        $out = []; $seccion = '';
        $colPr = $map['precio_con_iva'] ?? ($map['precio'] ?? null);
        foreach (array_slice($filas, $cab + 1, null, true) as $kf => $f) {
            if (isset($subTit[$kf])) continue;
            $desc = trim((string)($f[$map['descripcion']] ?? ''));
            $cod = isset($map['codigo']) ? trim((string)($f[$map['codigo']] ?? '')) : '';
            if ($desc === '' && $cod === '') continue;
            if (preg_match('#^\d{1,2}/\d{1,2}/\d{2,4}#', $desc)) continue; // renglón con la fecha de la lista
            // renglón de título de sección ("FILTROS DE AIRE PANEL"): no es un artículo, es el rubro de los que siguen
            $pr0 = $colPr !== null ? numero_ar($f[$colPr] ?? 0) : 0;
            if ($pr0 <= 0 && ($desc === '' || $cod === '')) {
                $tit = $desc !== '' ? $desc : $cod;
                if (!preg_match('/\d/', $tit) && mb_strlen($tit) <= 60) $seccion = $tit;
                continue;
            }
            if (is_float($f[$map['codigo'] ?? -1] ?? null) && floor((float)$cod) == (float)$cod) $cod = (string)(int)(float)$cod;
            $out[] = [
                'codigo' => $cod, 'descripcion' => $desc,
                'precio' => isset($map['precio_con_iva']) ? numero_ar($f[$map['precio_con_iva']] ?? 0) : (isset($map['precio']) ? numero_ar($f[$map['precio']] ?? 0) : 0),
                'marca' => isset($map['marca']) ? trim((string)($f[$map['marca']] ?? '')) : '',
                'rubro' => isset($map['rubro']) ? trim((string)($f[$map['rubro']] ?? '')) : '',
                'codigo_prov' => isset($map['codigo_prov']) ? trim((string)($f[$map['codigo_prov']] ?? '')) : '',
                'codigo_oem' => isset($map['codigo_oem']) ? trim((string)($f[$map['codigo_oem']] ?? '')) : '',
            ];
            // lista sin columna de rubro (ej. Wega): el título de la sección dice qué es ("FILTROS DE AIRE PANEL - RENAULT Clio 1.8")
            if ($seccion !== '' && !isset($map['rubro'])) {
                $out[count($out) - 1]['rubro'] = $seccion;
                if (stripos($desc, $seccion) === false) $out[count($out) - 1]['descripcion'] = $seccion . ' - ' . $desc;
            }
            if (is_float($f[$map['codigo_oem'] ?? -1] ?? null) && floor((float)$f[$map['codigo_oem']]) == (float)$f[$map['codigo_oem']]) $out[count($out) - 1]['codigo_oem'] = (string)(int)(float)$f[$map['codigo_oem']];
            foreach ($equiv as $j) { $ev = trim((string)($f[$j] ?? '')); if ($ev !== '') $out[count($out) - 1]['codigo_oem'] = trim($out[count($out) - 1]['codigo_oem'] . ' ' . str_replace(' ', '', $ev)); }
        }
        $nombresCol = [];
        foreach ($map as $campo => $j) $nombresCol[$campo] = (string)($filas[$cab][$j] ?? '');
        $tPr = (string)($filas[$cab][$map['precio'] ?? -1] ?? '');
        $sinIvaCol = !isset($map['precio_con_iva']) && preg_match('/(\+|\bmas\b|\bsin\b|\bs\/)\s*iva/i', $tPr) ? true : false;
        return ['filas' => $out, 'columnas' => $nombresCol, 'origen' => $ext, 'candidatos' => $candidatos, 'indices' => $map, 'sin_iva_col' => $sinIvaCol];
    }
    if ($ext === 'xls') error_api('Ese es un Excel viejo (.xls). Exportá de nuevo eligiendo "DBF (Dbase)", o abrilo y guardalo como .xlsx.');
    $adj = ia_adjunto($url);
    $d = ia_json('Esta es una lista de precios de un proveedor de repuestos de autos. Extraé TODOS los renglones de productos.
Devolvé {"filas":[{"codigo":"...","descripcion":"...","precio":0,"marca":"","rubro":""}]}.
- codigo: el código del artículo tal como figura.
- precio: número sin símbolos (formato argentino: "12.500,50" = 12500.5).
- Si un dato no está, dejalo vacío o en 0. No inventes renglones.', [$adj], 16000, ia_modelo_potente());
    $out = [];
    foreach ((array)($d['filas'] ?? []) as $f) {
        if (!is_array($f) || (trim((string)($f['descripcion'] ?? '')) === '' && trim((string)($f['codigo'] ?? '')) === '')) continue;
        $out[] = ['codigo' => trim((string)($f['codigo'] ?? '')), 'descripcion' => trim((string)($f['descripcion'] ?? '')),
                  'precio' => numero_ar($f['precio'] ?? 0), 'marca' => trim((string)($f['marca'] ?? '')), 'rubro' => trim((string)($f['rubro'] ?? ''))];
    }
    return ['filas' => $out, 'columnas' => null, 'origen' => 'ia'];
}

// ---------- Funciones que llama la app ----------
function funcion_stock(string $nombre, array $p, array $u): void {
    if ($nombre === 'stockAuditarLista') {
        require_once __DIR__ . '/auditoria.php';
        auditar_lista($p, $u);
    }
    if (in_array($nombre, ['stockAumentoPrecios', 'stockAumentosHistorial', 'stockAumentoDeshacer'], true)) {
        require_once __DIR__ . '/precios.php';
        funcion_precios($nombre, $p, $u);
    }

    if ($nombre === 'stockConfig') {
        if (array_key_exists('margen', $p)) {
            if (!es_admin($u)) error_api('Solo el dueño puede cambiar el margen', 403);
            $m = (float)$p['margen'];
            if ($m < 0 || $m > 1000) error_api('Margen inválido');
            ajuste_guardar('margen_repuestos', (string)$m);
        }
        responder(['margen' => ve_ganancias($u) ? margen_repuestos() : null]);
    }

    // Unir a mano dos artículos que son el mismo repuesto (cada proveedor lo escribe distinto)
    if ($nombre === 'stockUnir') {
        if (!es_admin($u)) error_api('Solo el dueño puede unir artículos', 403);
        $a = (string)($p['id'] ?? ''); $b = (string)($p['con'] ?? '');
        if ($a === '' || $b === '' || $a === $b) error_api('Elegí el otro artículo');
        $l = rep_cargar([$a, $b]);
        if (count($l) !== 2) error_api('No encontré alguno de los dos artículos');
        [$A, $B] = $l;
        $pa = (array)($A['precios_proveedor'] ?? []); $pb = (array)($B['precios_proveedor'] ?? []);
        if ($comun = array_intersect_key($pa, $pb)) error_api('Los dos son de ' . ($pa[array_key_first($comun)]['proveedor'] ?? 'el mismo proveedor') . ': un mismo proveedor no tiene dos veces el mismo repuesto, así que deben ser distintos.');
        // Queda el que tiene stock (si los dos, se suman); si ninguno, el que se está mirando
        $stB = (float)($B['cantidad'] ?? 0) != 0 || (float)($B['stock_minimo'] ?? 0) > 0;
        $stA = (float)($A['cantidad'] ?? 0) != 0 || (float)($A['stock_minimo'] ?? 0) > 0;
        [$P, $S] = (!$stA && $stB) ? [$B, $A] : [$A, $B];
        $pp = [];
        foreach ([$P, $S] as $X) foreach ((array)($X['precios_proveedor'] ?? []) as $k => $e) { if (empty($e['codigo'])) $e['codigo'] = (string)($X['codigo'] ?? ''); $pp[$k] = $e; }
        $N = $P; $N['precios_proveedor'] = $pp;
        $N['cantidad'] = (float)($P['cantidad'] ?? 0) + (float)($S['cantidad'] ?? 0);
        $N['stock_minimo'] = max((float)($P['stock_minimo'] ?? 0), (float)($S['stock_minimo'] ?? 0));
        if (empty($N['codigo_barras']) && !empty($S['codigo_barras'])) $N['codigo_barras'] = $S['codigo_barras'];
        if (mb_strlen((string)($S['nombre'] ?? '')) > mb_strlen((string)($N['nombre'] ?? ''))) $N['nombre'] = $S['nombre'];
        rep_elegir_barato($N);
        $id = $P['id']; $sid = $S['id']; unset($N['id']);
        $pdo = db(); $pdo->beginTransaction();
        $pdo->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?')->execute([json_encode($N, JSON_UNESCAPED_UNICODE), ahora(), $id]);
        $pdo->prepare('DELETE FROM nf_registros WHERE id = ?')->execute([$sid]);
        // los movimientos del que se borra pasan al que queda
        $st = $pdo->prepare("SELECT id, datos FROM nf_registros WHERE entidad IN ('MovimientoStock','SalidaRepuesto') AND datos LIKE ?");
        $st->execute(['%' . $sid . '%']);
        $up = $pdo->prepare('UPDATE nf_registros SET datos = ? WHERE id = ?');
        foreach ($st->fetchAll() as $f) $up->execute([str_replace($sid, $id, $f['datos']), $f['id']]);
        if ($pdo->inTransaction()) $pdo->commit();
        rep_idx_borrar($sid); rep_idx_guardar($id, $N);
        prov_recalcular();
        $N['id'] = $id;
        responder(['ok' => true, 'repuesto' => rep_publico($N, $u)]);
    }

    if ($nombre === 'stockProveedores') {
        if (!ve_ganancias($u)) error_api('Solo el dueño ve los proveedores', 403);
        prov_reparar_copias();
        prov_migrar_viejos();
        prov_fusionar_auto();
        prov_limpiar_falsos();
        $d = prov_datos();
        if (!$d || !empty($p['recalcular']) || array_filter($d, fn($x) => !isset($x['compara']))) $d = prov_recalcular();
        $l = []; foreach ($d as $k => $x) $l[] = ['clave' => $k] + $x;
        usort($l, fn($a, $b) => strcmp((string)$a['nombre'], (string)$b['nombre']));
        responder(['proveedores' => $l, 'margen_general' => margen_repuestos()]);
    }

    // Cambiar nombre y/o bonificación de un proveedor (se aplica a todos sus artículos)
    if ($nombre === 'stockProveedorEditar') {
        if (!es_admin($u)) error_api('Solo el dueño puede editar proveedores', 403);
        $k = (string)($p['clave'] ?? ''); $d = prov_datos();
        if (!isset($d[$k])) error_api('No encontré ese proveedor');
        $nom = trim((string)($p['nombre'] ?? $d[$k]['nombre']));
        if ($nom === '') error_api('El nombre no puede quedar vacío');
        $kn = rep_txt($nom);
        $bonif = array_key_exists('bonificacion', $p) ? max(0, min(90, (float)$p['bonificacion'])) : (float)($d[$k]['bonif'] ?? 0);
        $iva = array_key_exists('iva', $p) ? max(0, min(50, (float)$p['iva'])) : (float)($d[$k]['iva'] ?? 0);
        // % de ganancia propio del proveedor (vacío = el general)
        $mAntes = margen_proveedor((string)$d[$k]['nombre']);
        $mPropio = array_key_exists('margen', $p) ? ($p['margen'] === '' || $p['margen'] === null ? null : max(0, min(1000, (float)$p['margen']))) : ($d[$k]['margen'] ?? null);
        $d[$kn] = ($d[$kn] ?? $d[$k]);
        if ($mPropio === null) unset($d[$kn]['margen']); else $d[$kn]['margen'] = $mPropio;
        if ($kn !== $k && $mPropio === null) unset($d[$k]['margen']); elseif ($kn !== $k) $d[$k]['margen'] = $mPropio;
        prov_guardar($d);
        $forzar = abs(margen_proveedor($nom) - $mAntes) > 0.0001;
        $n = prov_recorrer($k, function (array &$r) use ($k, $kn, $nom, $bonif, $iva, $forzar) {
            $e = $r['precios_proveedor'][$k];
            $lista = (float)($e['lista'] ?? $e['costo']);
            $e['proveedor'] = $nom;
            $e['costo'] = costo_real($lista, $bonif, $iva);
            unset($e['lista'], $e['bonif'], $e['iva']);
            if ($bonif > 0 || $iva > 0) $e['lista'] = round($lista, 2);
            if ($bonif > 0) $e['bonif'] = $bonif;
            if ($iva > 0) $e['iva'] = $iva;
            unset($r['precios_proveedor'][$k]);
            if (!isset($r['precios_proveedor'][$kn]) || $kn === $k) $r['precios_proveedor'][$kn] = $e;
            $l = rep_lista_proveedores($r);
            rep_elegir_barato($r, null, true, $forzar && $l && rep_txt((string)$l[0]['proveedor']) === $kn);
            return true;
        });
        $d = prov_datos();
        if ($kn !== $k) unset($d[$k]);
        $d[$kn] = ['nombre' => $nom, 'bonif' => $bonif, 'iva' => $iva] + ($d[$kn] ?? []) + ['articulos' => 0, 'fecha' => ''];
        $d[$kn]['nombre'] = $nom; $d[$kn]['bonif'] = $bonif; $d[$kn]['iva'] = $iva;
        if (array_key_exists('iva', $p)) $d[$kn]['iva_ok'] = true;
        prov_guardar($d);
        prov_recalcular();
        responder(['ok' => true, 'articulos' => $n]);
    }

    // Quitar los precios de un proveedor (por ejemplo, una lista cargada por error)
    if ($nombre === 'stockProveedorQuitar') {
        if (!es_admin($u)) error_api('Solo el dueño puede quitar proveedores', 403);
        $k = (string)($p['clave'] ?? '');
        $borrarSolos = !empty($p['borrar_articulos']);
        $n = prov_recorrer($k, function (array &$r) use ($k, $borrarSolos) {
            unset($r['precios_proveedor'][$k]);
            if (!$r['precios_proveedor']) {
                // Solo lo tenía ese proveedor: se borra si nunca tuvo stock ni se maneja
                if ($borrarSolos && (float)($r['cantidad'] ?? 0) == 0 && (float)($r['stock_minimo'] ?? 0) == 0) $r['__borrar'] = 1;
                unset($r['precios_proveedor']);
                return true;
            }
            rep_elegir_barato($r);
            return true;
        });
        $quitados = 0;
        if ($borrarSolos) {
            $ids = db()->query("SELECT id FROM nf_registros WHERE entidad = 'Repuesto' AND datos LIKE '%\"__borrar\":1%'")->fetchAll(PDO::FETCH_COLUMN);
            $pdo = db(); $pdo->beginTransaction();
            $del = $pdo->prepare('DELETE FROM nf_registros WHERE id = ?');
            foreach ($ids as $id) { $del->execute([$id]); rep_idx_borrar($id); $quitados++; }
            if ($pdo->inTransaction()) $pdo->commit();
        }
        $d = prov_datos(); unset($d[$k]); prov_guardar($d);
        prov_recalcular();
        responder(['ok' => true, 'articulos' => $n, 'borrados' => $quitados]);
    }

    if ($nombre === 'stockLeerArchivo') {
        if (!es_admin($u)) error_api('Solo el dueño puede importar listas', 403);
        $l = leer_lista((string)($p['file_url'] ?? ''), isset($p['col_precio']) && $p['col_precio'] !== '' ? (int)$p['col_precio'] : null);
        // Excel/CSV/DBF: se manda una muestra; al aplicar, el servidor vuelve a leer el archivo completo
        $grande = $l['origen'] !== 'ia';
        responder(['filas' => $grande ? array_slice($l['filas'], 0, 15) : $l['filas'], 'total' => count($l['filas']),
                   'columnas' => $l['columnas'], 'origen' => $l['origen'], 'file_url' => (string)($p['file_url'] ?? ''),
                   'candidatos' => $l['candidatos'] ?? [], 'sin_iva_col' => !empty($l['sin_iva_col']), 'col_precio' => $l['indices']['precio_con_iva'] ?? ($l['indices']['precio'] ?? null)]);
    }

    if ($nombre === 'stockAplicarLista') {
        if (!es_admin($u)) error_api('Solo el dueño puede importar listas', 403);
        @set_time_limit(600);
        prov_reparar_copias();
        prov_migrar_viejos();
        prov_fusionar_auto();
        prov_limpiar_falsos();
        $lectura = !empty($p['file_url']) ? leer_lista((string)$p['file_url'], isset($p['col_precio']) && $p['col_precio'] !== '' ? (int)$p['col_precio'] : null) : ['filas' => (array)($p['filas'] ?? []), 'columnas' => []];
        $filas = $lectura['filas'];
        $margenAntes = margen_proveedor(trim((string)($p['proveedor'] ?? '')));
        $margen = isset($p['margen']) && $p['margen'] !== '' ? max(0, min(1000, (float)$p['margen'])) : $margenAntes;
        $actVenta = !empty($p['actualizar_venta']);
        $proveedor = trim((string)($p['proveedor'] ?? ''));
        if ($proveedor === '') error_api('Escribí el nombre del proveedor de esta lista');
        $bonif = max(0, min(90, (float)($p['bonificacion'] ?? 0)));
        $iva = max(0, min(50, (float)($p['iva'] ?? 0)));
        if (!empty($lectura['columnas']['precio_con_iva'])) $iva = 0; // la lista ya trae el precio con IVA
        $pv = prov_datos(); $kp0 = rep_txt($proveedor);
        $pv[$kp0] = ['nombre' => $proveedor, 'bonif' => $bonif, 'iva' => $iva, 'articulos' => $pv[$kp0]['articulos'] ?? 0, 'fecha' => date('Y-m-d')] + ($pv[$kp0] ?? []);
        $pv[$kp0]['bonif'] = $bonif; $pv[$kp0]['iva'] = $iva; $pv[$kp0]['iva_ok'] = true; $pv[$kp0]['margen'] = $margen; // el % de ganancia queda para este proveedor
        prov_guardar($pv);
        $forzarVenta = $actVenta && abs($margen - $margenAntes) > 0.0001; // cambió el %: se recalculan sus precios de venta
        // Cada artículo se identifica por marca + código (RSF repite códigos en distintas marcas)
        $claves = rep_mapa_claves();
        $nuevos = 0; $act = 0; $sinCodigo = 0; $iguales = 0; $vistos = [];
        $completa = !empty($p['lista_completa']);
        $sinColMarca = ($lectura['origen'] ?? '') !== 'ia' && is_array($lectura['columnas'] ?? null) && !isset($lectura['columnas']['marca']) && !empty($lectura['columnas']);
        $t = ahora();
        $pdo = db(); $pdo->beginTransaction();
        $ins = $pdo->prepare('INSERT INTO nf_registros (id, entidad, datos, created_date, updated_date, created_by_id, created_by) VALUES (?,?,?,?,?,?,?)');
        $upd = $pdo->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?');
        $sel = $pdo->prepare("SELECT datos FROM nf_registros WHERE id = ? AND entidad = 'Repuesto'");
        foreach ($filas as $f) {
            if (!is_array($f)) continue;
            $cod = trim((string)($f['codigo'] ?? '')); $desc = trim((string)($f['descripcion'] ?? ''));
            $n = rep_cod($cod);
            if ($n === '') { $sinCodigo++; continue; }
            $marcaF = trim((string)($f['marca'] ?? ''));
            if ($marcaF === '' && $sinColMarca) $marcaF = $proveedor; // lista de fábrica (ej. Wega): la marca es el propio proveedor
            $oem = trim((string)($f['codigo_oem'] ?? ''));
            $clave = substr(rep_txt($marcaF), 0, 80) . '|' . substr($n, 0, 80);
            $costo = numero_ar($f['precio'] ?? 0);
            $id = rep_clave_buscar($claves, substr(rep_txt($marcaF), 0, 80), substr($n, 0, 80));
            $codProv = trim((string)($f['codigo_prov'] ?? '')) ?: $cod;
            if ($id === null && ($cid = rep_cruce_buscar($claves, $marcaF, $cod)) !== null && !isset($vistos[$cid])) {
                // Mismo artículo que ya trae otro proveedor (escrito distinto): se usa ese, salvo que ya tenga otro código de este proveedor
                $sel->execute([$cid]);
                $tmp = json_decode((string)$sel->fetchColumn(), true) ?: [];
                $ya = $tmp['precios_proveedor'][$kp0] ?? null;
                if (!$ya || rep_codz($ya['codigo'] ?? $tmp['codigo'] ?? '') === rep_codz($codProv)) $id = $cid;
            }
            if ($id !== null) {
                $vistos[$id] = 1;
                $sel->execute([$id]);
                $r = json_decode((string)$sel->fetchColumn(), true) ?: [];
                $antes = json_encode($r);
                $fechaVieja = null;
                $kp = rep_txt($proveedor ?: ($r['proveedor'] ?? '')) ?: 'sin nombre';
                if (isset($r['precios_proveedor'][$kp])) $fechaVieja = $r['precios_proveedor'][$kp]['fecha'] ?? null;
                $antesSinFecha = $antes;
                rep_poner_costo($r, $proveedor, $costo, $codProv, null, $actVenta, $desc, $bonif, $iva, $forzarVenta);
                if ($desc !== '' && ($r['nombre'] ?? '') !== $desc && (empty($r['nombre']) || count($r['precios_proveedor'] ?? []) <= 1)) $r['nombre'] = $desc;
                if ($marcaF !== '' && empty($r['marca'])) $r['marca'] = $marcaF;
                if ($oem !== '') $r['codigo_oem'] = rep_oem_sumar($r['codigo_oem'] ?? '', $oem);
                if (!empty($f['rubro']) && empty($r['rubro'])) $r['rubro'] = trim((string)$f['rubro']);
                // Si solo cambió la fecha del precio, no hace falta grabar
                $cmp = $r; if ($fechaVieja !== null && isset($cmp['precios_proveedor'][$kp])) $cmp['precios_proveedor'][$kp]['fecha'] = $fechaVieja;
                if (json_encode($cmp) === $antesSinFecha) { $iguales++; continue; }
                $upd->execute([json_encode($r, JSON_UNESCAPED_UNICODE), $t, $id]);
                rep_idx_guardar($id, $r);
                $act++;
            } else {
                $d = ['codigo' => $cod, 'nombre' => $desc ?: $cod, 'marca' => $marcaF, 'rubro' => trim((string)($f['rubro'] ?? '')),
                      'categoria' => 'otros', 'cantidad' => 0, 'stock_minimo' => 0, 'precio_costo' => $costo,
                      'precio_venta' => precio_con_margen($costo, $margen), 'proveedor' => $proveedor];
                if ($oem !== '') $d['codigo_oem'] = rep_oem_sumar('', $oem);
                rep_poner_costo($d, $proveedor, $costo, $codProv, null, true, $desc, $bonif, $iva);
                $id = nuevo_id(); $vistos[$id] = 1;
                $ins->execute([$id, 'Repuesto', json_encode($d, JSON_UNESCAPED_UNICODE), $t, $t, $u['id'], $u['email']]);
                rep_idx_guardar($id, $d);
                $claves['clave'][$clave] = $id;
                $claves['codigo'][substr($n, 0, 80)][] = [$id, substr(rep_txt($marcaF), 0, 80)];
                foreach (rep_claves_cruce($cod, $marcaF) as $kc) $claves['cruce'][$kc][$id] = 1;
                $nuevos++;
            }
        }
        if ($pdo->inTransaction()) $pdo->commit();
        // Lista completa: a los artículos que no figuran en esta lista se les quita el precio de este proveedor
        // (corrige precios viejos o mal asignados de ese proveedor)
        $quitados = 0;
        if ($completa && $vistos) {
            $quitados = prov_recorrer($kp0, function (array &$r, $id) use ($vistos, $kp0) {
                if (isset($vistos[$id])) return false;
                unset($r['precios_proveedor'][$kp0]);
                if (!$r['precios_proveedor']) unset($r['precios_proveedor']); else rep_elegir_barato($r);
                return true;
            });
        }
        prov_recalcular();
        responder(['ok' => true, 'nuevos' => $nuevos, 'actualizados' => $act, 'sin_cambios' => $iguales, 'sin_codigo' => $sinCodigo, 'quitados' => $quitados]);
    }

    if ($nombre === 'stockLeerFactura') {
        $adj = ia_adjunto((string)($p['file_url'] ?? ''));
        $d = ia_json('Es una foto que sacó ' . rubro_lugar() . ' al recibir mercadería de un proveedor. Puede ser una FACTURA (A, B o C), un REMITO, un TICKET o una nota ESCRITA A MANO por el preventista o el repartidor.
Devolvé SOLO este JSON:
{"papel":"factura|remito|ticket|a_mano","proveedor":"","cuit":"","numero":"","fecha":"AAAA-MM-DD","tipo":"factura_a|factura_b|factura_c|otro","precios_sin_iva":false,"neto":0,"iva":0,"total":0,
 "items":[{"codigo":"","codigo_barras":"","descripcion":"","marca":"","bultos":0,"unidades_por_bulto":0,"unidades":0,"importe":0,"iva_alicuota":21}]}
Reglas:
- items: TODOS los renglones de productos, en el orden de la hoja. Nada de subtotales, fletes, percepciones ni descuentos generales.
- codigo: el código del proveedor tal como figura (si hay). codigo_barras: solo si figura un EAN de 8 a 14 números.
- descripcion: tal como está escrita (ej: "YERBA PLAYADITO 1KG"). marca si se lee.
- Cantidades: muchos proveedores venden por bulto ("CAJA X 12", "PACK X6", "BULTO 12 UN"). bultos = cuántos bultos o cajas; unidades_por_bulto = cuántas unidades trae cada uno; unidades = total de unidades sueltas que entran al local (bultos × unidades_por_bulto). Si se vende por unidad, bultos = 0 y unidades = la cantidad. Si es por kilo, unidades = los kilos.
- importe: el importe TOTAL del renglón con los descuentos o bonificaciones del renglón ya aplicados. Si no figura el importe pero sí el precio unitario, multiplicalo.
- precios_sin_iva: true si los importes de los renglones NO incluyen IVA (lo normal en factura A, donde el IVA se suma abajo). iva_alicuota de cada renglón: 21, 10.5 o 0.
- Remito o nota a mano SIN precios: importe 0 en todos los renglones (no los inventes).
Números sin símbolos, formato argentino ("1.234,50" = 1234.5). Si un dato no se lee, vacío o 0. No inventes nada que no esté en la foto.', [$adj], 8000, ia_modelo_potente());
        $sinIva = !empty($d['precios_sin_iva']);
        $leidos = [];
        foreach ((array)($d['items'] ?? []) as $it) {
            if (!is_array($it)) continue;
            $uds = numero_ar($it['unidades'] ?? 0);
            $bul = numero_ar($it['bultos'] ?? 0); $upb = numero_ar($it['unidades_por_bulto'] ?? 0);
            if ($uds <= 0 && $bul > 0) $uds = $bul * max(1, $upb);
            if ($uds <= 0) $uds = 1;
            $imp = numero_ar($it['importe'] ?? 0);
            $al = (float)($it['iva_alicuota'] ?? 21); if (!in_array($al, [0.0, 10.5, 21.0], true)) $al = 21.0;
            // lo que realmente cuesta cada unidad: importe del renglón / unidades, con IVA si la factura lo suma abajo
            $pu = $imp > 0 ? round($imp / $uds * ($sinIva ? 1 + $al / 100 : 1), 2) : 0;
            $ean = preg_replace('/\D/', '', (string)($it['codigo_barras'] ?? ''));
            $leidos[] = ['codigo' => trim((string)($it['codigo'] ?? '')), 'codigo_barras' => strlen($ean) >= 8 && strlen($ean) <= 14 ? $ean : '', 'descripcion' => trim((string)($it['descripcion'] ?? '')),
                         'marca' => trim((string)($it['marca'] ?? '')), 'cantidad' => $uds, 'precio_unitario' => $pu,
                         'bulto' => $bul > 0 && $upb > 1 ? rtrim(rtrim(number_format($bul, 2, ',', ''), '0'), ',') . ' × ' . (int)$upb : ''];
        }
        if (!$leidos) error_api('No pude leer los productos de la foto. Probá con más luz, la hoja entera y derecha.');
        $items = ia_resolver(emparejar($leidos, $u), 'leído de una factura o remito', $u);
        foreach ($items as $i => $it) $items[$i]['bulto'] = $leidos[$i]['bulto'];
        $papel = in_array($d['papel'] ?? '', ['factura', 'remito', 'ticket', 'a_mano'], true) ? $d['papel'] : 'factura';
        $factura = [
            'proveedor' => solo_texto($d['proveedor'] ?? ''), 'cuit' => preg_replace('/\D/', '', (string)($d['cuit'] ?? '')),
            'numero' => solo_texto($d['numero'] ?? ''), 'fecha' => preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($d['fecha'] ?? '')) ? $d['fecha'] : date('Y-m-d'),
            'tipo' => in_array($d['tipo'] ?? '', ['factura_a', 'factura_b', 'factura_c'], true) ? $d['tipo'] : 'otro',
            'neto' => numero_ar($d['neto'] ?? 0), 'iva' => numero_ar($d['iva'] ?? 0), 'total' => numero_ar($d['total'] ?? 0),
            'imagen_url' => (string)($p['file_url'] ?? ''), 'tipo_foto' => 'factura', 'papel' => $papel === 'a_mano' ? 'remito' : $papel,
            'con_precios' => (bool)array_filter($leidos, fn($x) => $x['precio_unitario'] > 0),
        ];
        // El empleado no ve los precios: quedan guardados y se usan al confirmar el ingreso
        $lec = crear('CompraLeida', ['items' => array_map(fn($x) => ['precio' => $x['precio_unitario'], 'codigo' => $x['codigo']], $leidos), 'factura' => $factura], $u);
        if (!ve_ganancias($u)) {
            foreach ($items as $i => $it) $items[$i]['precio_unitario'] = null;
            foreach (['neto', 'iva', 'total'] as $c) $factura[$c] = 0;
        }
        foreach ($items as $i => $it) $items[$i]['ref'] = $i;
        responder(['factura' => $factura, 'items' => $items, 'lectura_id' => $lec['id']]);
    }

    // Video de una estantería: la app manda de a varios cuadros; acá se leen las etiquetas de esos cuadros
    if ($nombre === 'stockLeerVideo') {
        $urls = array_slice(array_values(array_filter((array)($p['cuadros'] ?? []), 'is_string')), 0, 4);
        if (!$urls) error_api('No llegaron cuadros del video');
        @set_time_limit(0);
        $adj = []; foreach ($urls as $u2) $adj = array_merge($adj, ia_adjunto_mitades($u2));
        $n = count($urls);
        $d = ia_json("Te paso $n cuadros consecutivos (en orden) de un video que filmó una casa de repuestos de autos recorriendo despacio una estantería con cajas de repuestos. Cada cuadro va partido en DOS imágenes ampliadas que se superponen un poco (primero una mitad y después la otra del mismo cuadro).
Hacé el inventario: encontrá las cajas cuya etiqueta se pueda leer y contá cuántas cajas físicas DISTINTAS hay de cada código. La cámara se mueve de a poco y cada cuadro está partido en dos: la misma caja aparece varias veces, contala UNA sola vez. Cajas iguales apiladas o una al lado de la otra sí son varias.
" . REGLAS_ETIQUETAS . "
Devolvé SOLO este JSON: {\"items\":[{\"codigo\":\"\",\"marca\":\"\",\"descripcion\":\"\",\"cantidad\":1,\"seguridad\":\"alta\"}]}", $adj, 6000, ia_modelo_potente());
        [$items, $desc] = lectura_filtrar((array)($d['items'] ?? []));
        responder(['items' => $items, 'descartados' => $desc]);
    }
    
    // Foto de una estantería: se manda entera (para contar) y en 4 partes ampliadas (para leer)
    if ($nombre === 'stockLeerEstante') {
        @set_time_limit(0);
        $adj = ia_adjunto_mosaico((string)($p['file_url'] ?? ''));
        $d = ia_json("Es la foto de una estantería de una casa de repuestos de autos, con cajas de repuestos. Te la paso 5 veces: primero la foto COMPLETA y después la misma foto dividida en 4 partes ampliadas (arriba izquierda, arriba derecha, abajo izquierda, abajo derecha) que se superponen un poco, para que puedas leer bien las etiquetas.
Hacé el inventario: usá las partes ampliadas para LEER los códigos y la foto completa para CONTAR cuántas cajas físicas hay de cada código (cada caja una sola vez: las partes se superponen, no cuentes dos veces la misma caja). Revisá caja por caja, de arriba a abajo y de izquierda a derecha, incluidas las de los bordes.
" . REGLAS_ETIQUETAS . "
Devolvé SOLO este JSON: {\"items\":[{\"codigo\":\"\",\"marca\":\"\",\"descripcion\":\"\",\"cantidad\":1,\"seguridad\":\"alta\"}]}", $adj, 6000, ia_modelo_potente());
        [$items, $desc] = lectura_filtrar((array)($d['items'] ?? []));
        responder(['items' => $items, 'descartados' => $desc]);
    }
    // El mostrador eligió un artículo desde el asesor: la casa aprende qué va para ese pedido
    if ($nombre === 'stockAsesorElegido') {
        $mid = (string)($p['memoria_id'] ?? ''); $rid = (string)($p['repuesto_id'] ?? '');
        $f = $mid !== '' ? obtener_fila(MEM_ENTIDAD, $mid) : null;
        if (!$f || $rid === '' || !obtener_fila('Repuesto', $rid)) responder(['ok' => false]);
        $d = json_decode($f['datos'], true) ?: [];
        $el = (array)($d['elegidos'] ?? []); $el[$rid] = (int)($el[$rid] ?? 0) + 1; $d['elegidos'] = $el;
        mem_guardar($mid, $d, $u);
        responder(['ok' => true]);
    }
    // Memoria de la casa: ver, anotar y borrar (borrar: solo el dueño)
    if ($nombre === 'stockMemoria') {
        $acc = (string)($p['accion'] ?? 'listar');
        if ($acc === 'nota') {
            $t = trim((string)($p['texto'] ?? ''));
            if (mb_strlen($t) < 5) error_api('Escribí la nota');
            mem_nota($t, $u);
        } elseif ($acc === 'borrar') {
            if (!es_admin($u)) error_api('Solo el dueño puede borrar de la memoria', 403);
            db()->prepare('DELETE FROM nf_registros WHERE entidad = ? AND id = ?')->execute([MEM_ENTIDAD, (string)($p['id'] ?? '')]);
        } elseif ($acc === 'olvidar_elegido') {
            if (!es_admin($u)) error_api('Solo el dueño puede corregir la memoria', 403);
            $f = obtener_fila(MEM_ENTIDAD, (string)($p['id'] ?? ''));
            if ($f) { $d = json_decode($f['datos'], true) ?: []; $el = (array)($d['elegidos'] ?? []); unset($el[(string)($p['repuesto_id'] ?? '')]); $d['elegidos'] = (object)$el; mem_guardar($f['id'], $d, $u); }
        }
        $q = trim((string)($p['q'] ?? ''));
        $lista = $q !== '' ? mem_buscar($q, 50) : mem_todas(200);
        responder(['memoria' => array_map(fn($m) => [
            'id' => $m['id'], 'tipo' => $m['tipo'] ?? '', 'fecha' => substr((string)($m['fecha'] ?? $m['updated_date'] ?? ''), 0, 10), 'por' => $m['por'] ?? '',
            'texto' => ($m['tipo'] ?? '') === 'nota' ? (string)$m['texto'] : trim(($m['consulta'] ?? '') . (($m['auto'] ?? '') !== '' ? ' · ' . $m['auto'] : '')),
            'repuesto' => (string)($m['resultado']['repuesto'] ?? ''), 'veces' => (int)($m['veces'] ?? 0),
            'elegidos' => array_map(fn($x) => ['id' => $x['id'], 'codigo' => $x['codigo'] ?? '', 'marca' => $x['marca'] ?? '', 'veces' => (int)(((array)($m['elegidos'] ?? []))[$x['id']] ?? 0)], rep_cargar(array_map('strval', array_keys((array)($m['elegidos'] ?? []))))),
        ], $lista), 'total' => (int)db()->query("SELECT COUNT(*) FROM nf_registros WHERE entidad = '" . MEM_ENTIDAD . "'")->fetchColumn()]);
    }

    // Lo más pedido: encargues del mostrador agrupados con inteligencia (mismo repuesto escrito distinto) + lo más vendido
    if ($nombre === 'stockEncarguesRanking') {
        $dias = max(7, min(730, (int)($p['dias'] ?? 30)));
        $desde = date('Y-m-d', time() - $dias * 86400);
        $st = db()->prepare("SELECT id, datos, created_date FROM nf_registros WHERE entidad = 'Encargue' AND created_date >= ? ORDER BY created_date DESC LIMIT 1500");
        $st->execute([$desde]);
        $enc = [];
        foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; $enc[] = ['id' => $f['id'], 'texto' => trim((string)($d['texto'] ?? '')), 'auto' => trim((string)($d['vehiculo'] ?? '')), 'cantidad' => max(1, (float)($d['cantidad'] ?? 1)), 'estado' => (string)($d['estado'] ?? 'pendiente')]; }
        $enc = array_reverse(array_values(array_filter($enc, fn($e) => $e['texto'] !== ''))); // en orden de llegada
        // más vendido en el mismo período (salidas del mostrador)
        $st = db()->prepare("SELECT datos FROM nf_registros WHERE entidad = 'SalidaRepuesto' AND created_date >= ? LIMIT 20000");
        $st->execute([$desde]);
        $vend = [];
        foreach ($st as $f) {
            $d = json_decode($f['datos'], true) ?: [];
            if (($d['tipo'] ?? '') !== 'venta_mostrador') continue;
            $k = (string)($d['repuesto_id'] ?? $d['repuesto_nombre'] ?? '');
            if (!isset($vend[$k])) $vend[$k] = ['nombre' => (string)($d['repuesto_nombre'] ?? ''), 'cantidad' => 0, 'veces' => 0, 'monto' => 0];
            $vend[$k]['cantidad'] += (float)($d['cantidad'] ?? 0); $vend[$k]['veces']++; $vend[$k]['monto'] += (float)($d['monto_total'] ?? 0);
        }
        usort($vend, fn($a, $b) => $b['veces'] <=> $a['veces']);
        $vend = array_slice(array_values($vend), 0, 15);
        if (!ve_ganancias($u)) foreach ($vend as &$v) unset($v['monto']); unset($v);

        // Agrupar encargues: la IA reconoce que "kit distri gol" y "kit de distribución VW Gol 1.6" son lo mismo
        $grupos = null; $sugerencia = '';
        $firma = md5($dias . '|' . implode(',', array_map(fn($e) => $e['id'] . $e['texto'] . $e['auto'], $enc)));
        $cache = json_decode((string)ajuste_leer('encargues_ranking_cache'), true) ?: [];
        if (($cache['firma'] ?? '') === $firma) { $grupos = $cache['grupos']; $sugerencia = (string)($cache['sugerencia'] ?? ''); }
        elseif (count($enc) >= 2 && ia_clave() !== '') {
            try {
                tarea_estado('Agrupando los encargues parecidos…');
                $lista = array_map(fn($i, $e) => ['n' => $i, 'pedido' => mb_substr($e['texto'], 0, 160), 'auto' => mb_substr($e['auto'], 0, 60), 'cantidad' => $e['cantidad']], array_keys(array_slice($enc, 0, 400)), array_slice($enc, 0, 400));
                $r = ia_json("Estos son los encargues que anotó el mostrador de una casa de repuestos de Argentina (cosas que pidieron los clientes y no había en stock). Agrupá los que son EL MISMO repuesto aunque esté escrito distinto, abreviado o con errores (por ejemplo \"kit distri gol\" y \"kit de distribución VW Gol 1.6\"). Si el repuesto es el mismo pero para autos claramente distintos, van en grupos distintos.
" . json_encode($lista, JSON_UNESCAPED_UNICODE) . "
Devolvé JSON: {\"grupos\":[{\"nombre\":\"nombre claro del repuesto y el auto\",\"rubro\":\"tipo de repuesto\",\"n\":[números de los encargues de este grupo]}],\"sugerencia\":\"1 a 3 frases: qué conviene tener en stock según estos pedidos\"}", [], 3000, ia_modelo_potente());
                $grupos = [];
                foreach ((array)($r['grupos'] ?? []) as $g) {
                    $ns = array_values(array_filter(array_map('intval', (array)($g['n'] ?? [])), fn($n) => isset($enc[$n])));
                    if (!$ns) continue;
                    $grupos[] = ['nombre' => (string)($g['nombre'] ?? $enc[$ns[0]]['texto']), 'rubro' => (string)($g['rubro'] ?? ''), 'ids' => array_map(fn($n) => $enc[$n]['id'], $ns)];
                }
                $sugerencia = (string)($r['sugerencia'] ?? '');
                if (!$grupos) throw new RuntimeException('sin grupos');
                ajuste_guardar('encargues_ranking_cache', json_encode(['firma' => $firma, 'grupos' => $grupos, 'sugerencia' => $sugerencia], JSON_UNESCAPED_UNICODE));
            } catch (Throwable $e) { $grupos = null; }
        }
        // sin IA (o si falla): se agrupan por las mismas palabras
        if ($grupos === null) {
            $grupos = []; $idx = [];
            foreach ($enc as $e) {
                $t = mem_tokens($e['texto'] . ' ' . $e['auto']); sort($t); $k = implode(' ', $t);
                if (!isset($idx[$k])) { $idx[$k] = count($grupos); $grupos[] = ['nombre' => $e['texto'] . ($e['auto'] !== '' ? ' — ' . $e['auto'] : ''), 'rubro' => '', 'ids' => []]; }
                $grupos[$idx[$k]]['ids'][] = $e['id'];
            }
        }
        $porId = []; foreach ($enc as $e) $porId[$e['id']] = $e;
        $res = [];
        foreach ($grupos as $g) {
            $ids = array_values(array_filter((array)$g['ids'], fn($id) => isset($porId[$id])));
            if (!$ids) continue;
            $res[] = ['nombre' => $g['nombre'], 'rubro' => $g['rubro'], 'veces' => count($ids), 'unidades' => array_sum(array_map(fn($id) => $porId[$id]['cantidad'], $ids)),
                      'pendientes' => count(array_filter($ids, fn($id) => $porId[$id]['estado'] !== 'resuelto'))];
        }
        usort($res, fn($a, $b) => [$b['veces'], $b['unidades']] <=> [$a['veces'], $a['unidades']]);
        responder(['dias' => $dias, 'total' => count($enc), 'grupos' => array_slice($res, 0, 30), 'sugerencia' => $sugerencia, 'vendidos' => $vend]);
    }

    if ($nombre === 'stockMarcasPreferidas') {
        if (array_key_exists('marcas', $p)) {
            if (!es_admin($u)) error_api('Solo el dueño puede cambiar las marcas preferidas', 403);
            $l = array_values(array_unique(array_filter(array_map(fn($x) => trim(mb_substr((string)$x, 0, 40)), (array)$p['marcas']))));
            ajuste_guardar('marcas_preferidas', json_encode(array_slice($l, 0, 30), JSON_UNESCAPED_UNICODE));
        }
        responder(['marcas' => marcas_preferidas()]);
    }

    // Foto de la cédula verde (o azul / título): solo los datos del VEHÍCULO, nunca los del titular
    if ($nombre === 'stockLeerCedula') {
        @set_time_limit(0);
        $adj = ia_adjunto_mosaico((string)($p['file_url'] ?? ''));
        $d = ia_json('Te paso la foto de una cédula de identificación de un automotor de Argentina (cédula verde o azul) o de un título: primero la foto completa y después la misma foto en 4 partes ampliadas para leer mejor los números.
Extraé SOLO los datos del vehículo (NO el nombre, documento ni domicilio del titular).
Leé cada campo por su rótulo impreso en la cédula: DOMINIO, MARCA, MODELO, TIPO, CHASIS, MOTOR. Copiá los valores carácter por carácter, tal cual están impresos. No confundas el rótulo con el valor ni pongas textos del fondo (DNRPA, escudos, leyendas, número de serie de la cédula al costado).
Controles: el chasis (VIN) tiene 17 caracteres y no usa las letras I, O ni Q; sus 3 primeros caracteres corresponden al fabricante (por ejemplo 8A1 = Renault Argentina, 9BW = Volkswagen Brasil, 8AF = Ford Argentina, 9BG = Chevrolet Brasil) y tienen que coincidir con la MARCA. El número de motor empieza con el código del motor (por ejemplo K4M, CDJA, EA111). Si algo no cierra, volvé a mirar las partes ampliadas antes de responder.
Si un dato no se lee con seguridad, dejalo vacío.
Devolvé JSON: {"marca":"","modelo":"","tipo":"","anio":"","dominio":"","motor_marca":"","motor_numero":"","chasis_marca":"","chasis_numero":""}
- anio: el año del modelo solo si está escrito en la cédula; si no, vacío.', $adj, 1500, ia_modelo_potente());
        $out = [];
        foreach (['marca', 'modelo', 'tipo', 'anio', 'dominio', 'motor_marca', 'motor_numero', 'chasis_marca', 'chasis_numero'] as $k) $out[$k] = trim((string)($d[$k] ?? ''));
        $out['chasis_numero'] = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', $out['chasis_numero']));
        if (!$out['marca'] && !$out['modelo'] && !$out['chasis_numero']) error_api('No pude leer la cédula. Sacá la foto de frente, con buena luz y sin reflejos.');
        responder(['vehiculo' => $out]);
    }

    // Asesor de repuestos: el cliente pide algo para su auto (o da el número de chasis) y la IA dice qué lleva y qué tenemos
    if ($nombre === 'stockAsesor' && in_array($p['paso'] ?? 'todo', ['investigar', 'todo'], true)) {
        $p['paso'] = $p['paso'] ?? 'todo';
        $consulta = trim((string)($p['consulta'] ?? ''));
        tarea_estado('Investigando en internet qué lleva ese auto…');
        if (mb_strlen($consulta) < 3) error_api('Escribí o decí qué necesita el cliente y para qué auto');
        @set_time_limit(0);
        $historial = trim((string)($p['contexto'] ?? ''));
        // ¿Ya se averiguó exactamente esto? Sale al instante desde la memoria (con stock y precios de hoy)
        $clave = mem_clave($consulta, $historial);
        if (empty($p['refrescar'])) {
            foreach (mem_todas() as $m) {
                if (($m['tipo'] ?? '') !== 'consulta' || ($m['clave'] ?? '') !== $clave) continue;
                if (strtotime(substr((string)($m['fecha'] ?? ''), 0, 19)) < time() - MEM_DIAS_VIGENTE * 86400) break;
                $m['veces'] = (int)($m['veces'] ?? 1) + 1; mem_guardar($m['id'], array_diff_key($m, ['id' => 1, 'updated_date' => 1]), $u);
                responder(asesor_desde_memoria($m, $u));
            }
        }
        $memCtx = mem_contexto(mem_buscar($consulta . ' ' . $historial, 4));
        $sist = 'Sos un especialista técnico en repuestos de autos de Argentina, extremadamente riguroso: conocés aplicaciones, motores, versiones y equivalencias entre marcas (originales y alternativas). NUNCA das un código que no hayas confirmado en una fuente para ese vehículo exacto. Si no estás seguro, lo decís.';
        try {
            // 1) Investigación
            $r = ia_json_web($sist,
"Consulta del mostrador: \"$consulta\"" . ($historial !== '' ? "\nDatos firmes del vehículo y aclaraciones (de la cédula o del cliente): \"$historial\"" : '') . $memCtx . "
Pasos:
1) Identificá el vehículo exacto. Si hay número de chasis (VIN de 17 caracteres), decodificalo buscando en internet (fabricante, modelo, versión, año por el carácter 10). Si hay número de motor, el código del principio identifica el motor exacto (por ejemplo, en Ford distingue Rocam de Sigma/Zetec): buscalo. Con estos datos ya NO preguntes motor, versión ni año: decidí vos y respondé concreto.
2) Identificá qué repuesto pide (y la posición: delantero/trasero, izquierdo/derecho, si corresponde).
3) MARCAS PREFERIDAS de la casa: " . implode(', ', marcas_preferidas()) . ". Empezá por los catálogos oficiales de ESTAS marcas: para cada una que fabrique el repuesto pedido, dá su código exacto para ese vehículo. Son las primeras opciones de la respuesta.
   Después, si hace falta, otras marcas que también trabaja la casa (algunas abreviadas como en sus listas): " . implode(', ', array_slice(rep_marcas_catalogo(), 0, 80)) . ". Y el código original (OEM) si lo encontrás.
4) Buscá en internet las referencias exactas para ESE vehículo, priorizando catálogos oficiales de fabricantes (SKF, Schaeffler/FAG/INA/LuK, NTN-SNR, Bosch, Mann, Mahle, Gates, Dayco, Fras-le, Monroe, Sachs, Valeo, Corven, etc.), catálogos tipo TecDoc y fichas técnicas de distribuidores. Buscá el código original (OEM) y los de las marcas alternativas que se venden en Argentina.
5) Para cada código anotá las especificaciones que lo identifican (medidas, cantidad de dientes, diámetros, si trae ABS/sensor, etc.) y la dirección web donde lo confirmaste.
6) Si la elección depende de un dato que falta (motor, ABS, año exacto, versión, lado), no adivines: ponelo en preguntas y aclaralo en cada opción.
Devolvé JSON:
{\"vehiculo\":{\"marca\":\"\",\"modelo\":\"\",\"anio\":\"\",\"motor\":\"\",\"version\":\"\"},
 \"repuesto\":\"qué es, en pocas palabras\",
 \"explicacion\":\"respuesta corta y clara para el vendedor\",
 \"especificaciones\":\"medidas y datos técnicos del repuesto para ese auto\",
 \"opciones\":[{\"marca\":\"\",\"codigo\":\"\",\"especificaciones\":\"\",\"nota\":\"para qué versión aplica\",\"fuente\":\"https://...\"}],
 \"preguntas\":[\"qué conviene preguntarle al cliente, si hace falta\"],
 \"busqueda\":[\"2 o 3 frases cortas para buscar en un catálogo de repuestos: tipo de repuesto + posición + modelo del auto\"]}
Sé eficiente: hacé búsquedas bien dirigidas (incluí en cada una marca, modelo, año y el repuesto); un catálogo de equivalencias suele traer el código de muchas marcas juntas.", 4500, 8);
            if (($p['paso'] ?? '') === 'investigar') responder(['investigacion' => $r, 'clave_memoria' => $clave]);
            // "todo": se sigue directo con la verificación
            $nombre = 'stockAsesorVerificar'; $p['investigacion'] = $r; $p['consulta'] = $consulta; $p['clave_memoria'] = $clave;
        } catch (IAError $e) { error_api(str_contains($e->getMessage(), 'web search') || str_contains($e->getMessage(), 'web_search') ? 'La búsqueda en internet está desactivada en tu cuenta de IA: activala en platform.claude.com/settings/capabilities.' : $e->getMessage(), 502); }
    }
    // Paso 2 del asesor: verificar cada código en internet y cruzar con el catálogo
    if ($nombre === 'stockAsesorVerificar') {
        @set_time_limit(0);
        $consulta = trim((string)($p['consulta'] ?? ''));
        $r = is_array($p['investigacion'] ?? null) ? $p['investigacion'] : [];
        $sist = 'Sos un especialista técnico en repuestos de autos de Argentina, extremadamente riguroso. NUNCA confirmás un código que no hayas visto en una fuente para ese vehículo exacto.';
        try {
            // 2) Verificación independiente de cada código
            tarea_estado('Verificando cada código en otra búsqueda…');
            $ops = array_values(array_filter((array)($r['opciones'] ?? []), fn($o) => is_array($o) && trim((string)($o['codigo'] ?? '')) !== ''));
            if ($ops) {
                $v = (array)($r['vehiculo'] ?? []);
                $auto = trim(implode(' ', array_filter([$v['marca'] ?? '', $v['modelo'] ?? '', $v['anio'] ?? '', $v['motor'] ?? '', $v['version'] ?? ''])));
                $ver = ia_json_web($sist,
"Verificación: para el vehículo \"$auto\" y el repuesto \"" . ($r['repuesto'] ?? $consulta) . "\", confirmá en internet CADA una de estas referencias, buscando una fuente (catálogo del fabricante o ficha técnica) que diga explícitamente que ese código corresponde a ese vehículo y posición. Si encontrás que un código es de otro vehículo, otra posición o no existe, marcalo como no confirmado y explicá.
" . json_encode(array_map(fn($o) => ['marca' => $o['marca'] ?? '', 'codigo' => $o['codigo']], $ops), JSON_UNESCAPED_UNICODE) . "
Devolvé JSON: {\"verificacion\":[{\"codigo\":\"\",\"confirmado\":true,\"fuente\":\"https://...\",\"comentario\":\"corto\"}]}
Sé eficiente: una búsqueda por código como máximo.", 2500, 5);
                $vmap = [];
                foreach ((array)($ver['verificacion'] ?? []) as $x) if (is_array($x)) $vmap[rep_codz($x['codigo'] ?? '')] = $x;
                foreach ($ops as &$o) {
                    $x = $vmap[rep_codz($o['codigo'])] ?? null;
                    $o['confirmado'] = $x ? !empty($x['confirmado']) : false;
                    if ($x && !empty($x['fuente'])) $o['fuente_verificacion'] = (string)$x['fuente'];
                    if ($x && !empty($x['comentario'])) $o['comentario'] = (string)$x['comentario'];
                }
                unset($o);
                // primero las marcas preferidas, después los confirmados
                foreach ($ops as &$o) $o['preferida'] = es_preferida((string)($o['marca'] ?? '')); unset($o);
                usort($ops, fn($a, $b) => [(int)$b['preferida'], (int)$b['confirmado']] <=> [(int)$a['preferida'], (int)$a['confirmado']]);
                $r['opciones'] = $ops;
            }
        } catch (IAError $e) { error_api(str_contains($e->getMessage(), 'web search') || str_contains($e->getMessage(), 'web_search') ? 'La búsqueda en internet está desactivada en tu cuenta de IA: activala en platform.claude.com/settings/capabilities.' : $e->getMessage(), 502); }

        tarea_estado('Buscando en tu catálogo…');
        // Cruce con el catálogo: por los códigos encontrados y por las descripciones (RSF trae las aplicaciones)
        $porId = [];
        foreach ((array)($r['opciones'] ?? []) as $o) {
            $cod = trim((string)($o['codigo'] ?? '')); if ($cod === '' || empty($o['confirmado'])) continue;
            $fam = rep_fam($o['marca'] ?? '');
            foreach (rep_por_codigo_flexible($cod) as $x) {
                if ($fam !== '' && rep_fam($x['marca'] ?? '') !== $fam && !array_filter((array)($x['precios_proveedor'] ?? []), fn($e) => rep_codz($e['codigo'] ?? '') === rep_codz($cod))) continue;
                $porId[$x['id']] = ['rep' => $x, 'motivo' => 'Código ' . $cod . ' (' . ($o['marca'] ?? '') . ')'];
            }
        }
        // lo que el mostrador ya eligió para pedidos parecidos
        $memEleg = mem_elegidos($consulta . ' ' . (string)($p['contexto'] ?? ''));
        foreach (rep_cargar(array_map('strval', array_keys($memEleg))) as $x) {
            $n = $memEleg[$x['id']]['veces'];
            $porId[$x['id']] = ['rep' => $x, 'motivo' => "Ya lo eligieron $n " . ($n == 1 ? 'vez' : 'veces') . ' para un pedido igual', 'elegido' => $n];
        }
        $textuales = [];
        foreach (array_slice((array)($r['busqueda'] ?? []), 0, 3) as $q) foreach (rep_por_texto((string)$q, 40) as $x) if (!isset($porId[$x['id']])) $textuales[$x['id']] = $x;
        // las listas traen equivalencias en la descripción ("... / MANN W 7056"): se buscan los códigos confirmados ahí también
        foreach ((array)($r['opciones'] ?? []) as $o) {
            if (empty($o['confirmado']) || strlen(rep_cod($o['codigo'] ?? '')) < 4) continue;
            foreach (rep_por_texto(trim(($o['marca'] ?? '') . ' ' . $o['codigo']), 10) as $x) {
                $txt = rep_cod($x['nombre'] ?? '');
                if (!isset($porId[$x['id']]) && str_contains($txt, rep_cod($o['codigo']))) $porId[$x['id']] = ['rep' => $x, 'motivo' => 'Equivale a ' . ($o['marca'] ?? '') . ' ' . $o['codigo'] . ' (según la descripción)'];
            }
        }
        // La IA revisa cuáles de los encontrados por descripción sirven para ese vehículo
        if ($textuales) {
            try {
                $lista = array_map(fn($x) => ['id' => $x['id'], 'codigo' => $x['codigo'] ?? '', 'marca' => $x['marca'] ?? '', 'descripcion' => mb_substr((string)($x['nombre'] ?? ''), 0, 160)], array_values($textuales));
                $v = (array)($r['vehiculo'] ?? []);
                $f = ia_json("Vehículo: " . trim(implode(' ', array_filter([$v['marca'] ?? '', $v['modelo'] ?? '', $v['anio'] ?? '', $v['motor'] ?? '', $v['version'] ?? '']))) . ". Repuesto buscado: " . ($r['repuesto'] ?? $consulta) . ".
Estos artículos salieron de buscar en el catálogo de la casa de repuestos. La descripción suele traer los vehículos donde va. Elegí SOLO los que son ese repuesto Y sirven para ese vehículo (si la descripción no permite saberlo, no lo elijas).
" . json_encode($lista, JSON_UNESCAPED_UNICODE) . "
Devolvé JSON: {\"sirven\":[{\"id\":\"\",\"motivo\":\"por qué sirve, muy corto\"}]}", [], 1500, ia_modelo_potente());
                foreach ((array)($f['sirven'] ?? []) as $sv) { $id = (string)($sv['id'] ?? ''); if (isset($textuales[$id])) $porId[$id] = ['rep' => $textuales[$id], 'motivo' => (string)($sv['motivo'] ?? 'Por la descripción')]; }
            } catch (Throwable $e) { /* si falla, quedan solo los encontrados por código */ }
        }
        $encontrados = array_values(array_map(fn($x) => ['repuesto' => rep_publico($x['rep'], $u), 'motivo' => $x['motivo'], 'elegido' => (int)($x['elegido'] ?? 0)], $porId));
        foreach ($encontrados as &$e) $e['preferida'] = es_preferida((string)($e['repuesto']['marca'] ?? '')); unset($e);
        usort($encontrados, fn($a, $b) => [$b['elegido'] > 0, $b['preferida'], $b['repuesto']['cantidad'] > 0, $a['repuesto']['precio_venta'] ?: PHP_INT_MAX] <=> [$a['elegido'] > 0, $a['preferida'], $a['repuesto']['cantidad'] > 0, $b['repuesto']['precio_venta'] ?: PHP_INT_MAX]);
        $encontrados = array_slice($encontrados, 0, 20);

        // 3) Asesoramiento: diferencias entre opciones, recomendación, qué confirmar y qué más lleva el trabajo
        tarea_estado('Armando el asesoramiento…');
        $ase = null;
        $v = (array)($r['vehiculo'] ?? []);
        $auto = trim(implode(' ', array_filter([$v['marca'] ?? '', $v['modelo'] ?? '', $v['anio'] ?? '', $v['motor'] ?? '', $v['version'] ?? ''])));
        try {
            $enCat = array_map(fn($e) => ['id' => $e['repuesto']['id'], 'codigo' => $e['repuesto']['codigo'], 'marca' => $e['repuesto']['marca'],
                'descripcion' => mb_substr((string)$e['repuesto']['nombre'], 0, 200), 'stock' => $e['repuesto']['cantidad'], 'precio_venta' => $e['repuesto']['precio_venta'],
                'proveedores' => implode(', ', array_map(fn($x) => $x['proveedor'], (array)($e['repuesto']['precios_proveedor'] ?? [])))], $encontrados);
            $ase = ia_json("Sos el mejor vendedor técnico de una casa de repuestos de Argentina, asesorando al empleado del mostrador para que atienda al cliente de forma excelente.
Vehículo: \"$auto\". Consulta del cliente: \"$consulta\". Repuesto: \"" . ($r['repuesto'] ?? '') . "\". Especificaciones: \"" . ($r['especificaciones'] ?? '') . "\".
Referencias encontradas en internet (verificadas o no): " . json_encode(array_map(fn($o) => array_intersect_key($o, array_flip(['marca', 'codigo', 'especificaciones', 'nota', 'confirmado', 'comentario'])), (array)($r['opciones'] ?? [])), JSON_UNESCAPED_UNICODE) . "
Artículos que hay en el catálogo de la casa para ese auto: " . json_encode($enCat, JSON_UNESCAPED_UNICODE) . "
Armá el asesoramiento, claro y concreto, basado en estos datos y en tu conocimiento técnico (no inventes códigos):
- diferencias: cuando hay opciones parecidas (mismo fabricante con dos códigos, o marcas distintas), explicá qué cambia entre ellas (versión de motor, reforzada, con o sin polea, junta, material, calidad original o alternativa) y para qué caso va cada una.
- recomendacion: el artículo del catálogo (por id) que mejor corresponde, y por qué (aplicación exacta, calidad, precio, stock). Si hay uno de las marcas preferidas de la casa (" . implode(', ', marcas_preferidas()) . ") que corresponda exacto, preferilo. Si con los datos no se puede saber, dejalo vacío y explicalo en confirmar.
- economica: una alternativa más barata del catálogo si es razonable (por id), o vacío.
- confirmar: lo que hay que verificar con el cliente o en el auto antes de vender, explicando CÓMO saberlo (por el chasis, mirando el motor, la etiqueta, etc.) y qué corresponde en cada caso.
- complementarios: lo que conviene cambiar o revisar en el mismo trabajo (por ejemplo, con la bomba de agua: correa de distribución, tensor, refrigerante), con una frase corta para buscarlo en el catálogo que incluya el modelo del auto.
- consejos: consejos de instalación o de venta, cortos y útiles.
Devolvé JSON: {\"resumen\":\"2 o 3 líneas para el vendedor\",\"diferencias\":[{\"titulo\":\"\",\"detalle\":\"\"}],\"recomendacion\":{\"id\":\"\",\"por_que\":\"\"},\"economica\":{\"id\":\"\",\"por_que\":\"\"},\"confirmar\":[{\"que\":\"\",\"como_saberlo\":\"\",\"segun_el_caso\":\"\"}],\"complementarios\":[{\"repuesto\":\"\",\"por_que\":\"\",\"busqueda\":\"\"}],\"consejos\":[\"\"]}", [], 3000, ia_modelo_potente());
            // complementarios: buscarlos en el catálogo (que la descripción nombre el modelo del auto)
            $modeloTok = rep_txt($v['modelo'] ?? '');
            foreach ((array)($ase['complementarios'] ?? []) as $i => $c) {
                if (!is_array($c) || trim((string)($c['busqueda'] ?? '')) === '') continue;
                $hall = [];
                foreach (rep_por_texto((string)$c['busqueda'], 12) as $x) {
                    if ($modeloTok !== '' && !str_contains(rep_txt($x['nombre'] ?? ''), explode(' ', $modeloTok)[0])) continue;
                    $hall[] = rep_publico($x, $u);
                    if (count($hall) >= 3) break;
                }
                $ase['complementarios'][$i]['en_catalogo'] = $hall;
                $ase['complementarios'][$i]['en_catalogo_ids'] = array_map(fn($x) => $x['id'], $hall);
            }
        } catch (Throwable $e) { $ase = null; /* si falla, igual se muestran los resultados */ }

        $salida = ['vehiculo' => $r['vehiculo'] ?? null, 'repuesto' => (string)($r['repuesto'] ?? ''), 'explicacion' => (string)($r['explicacion'] ?? ''), 'especificaciones' => (string)($r['especificaciones'] ?? ''),
                   'opciones' => array_values(array_filter((array)($r['opciones'] ?? []), 'is_array')), 'preguntas' => array_values(array_filter((array)($r['preguntas'] ?? []), 'is_string')),
                   'encontrados' => $encontrados, 'asesoramiento' => $ase];
        // Queda en la memoria de la casa (si se vuelve a preguntar lo mismo, sale al instante)
        try {
            $ctx = (string)($p['contexto'] ?? '');
            $clave = (string)($p['clave_memoria'] ?? mem_clave($consulta, $ctx));
            $previa = null;
            foreach (mem_todas() as $m) if (($m['tipo'] ?? '') === 'consulta' && ($m['clave'] ?? '') === $clave) { $previa = $m; break; }
            $guardar = $salida;
            $guardar['encontrados'] = array_map(fn($e) => ['id' => $e['repuesto']['id'], 'motivo' => preg_replace('/^Ya lo eligieron.*?pedido igual$/', '', $e['motivo'])], $encontrados);
            if (is_array($guardar['asesoramiento'])) foreach ((array)($guardar['asesoramiento']['complementarios'] ?? []) as $i => $c) unset($guardar['asesoramiento']['complementarios'][$i]['en_catalogo']);
            $mid = mem_guardar($previa['id'] ?? null, ['tipo' => 'consulta', 'clave' => $clave, 'consulta' => $consulta, 'contexto' => $ctx, 'auto' => $auto, 'resultado' => $guardar,
                'tokens' => implode(' ', mem_tokens($consulta . ' ' . $ctx . ' ' . $auto . ' ' . ($r['repuesto'] ?? ''))), 'elegidos' => (object)(array)($previa['elegidos'] ?? []),
                'veces' => (int)($previa['veces'] ?? 0) + 1, 'fecha' => ahora(), 'por' => $u['full_name'] ?? ''], $u);
            $salida['memoria'] = ['id' => $mid, 'fecha' => substr(ahora(), 0, 10), 'veces' => (int)($previa['veces'] ?? 0) + 1, 'desde_memoria' => false];
        } catch (Throwable $e) { /* la memoria nunca frena la respuesta */ }
        responder($salida);
    }

    // Repuesto que no está en ningún catálogo: se busca en internet qué es
    // Captura de pantalla de un catálogo (TecDoc, partslink24, el de un proveedor…): se leen los códigos y se buscan en el catálogo de la casa
    if ($nombre === 'stockLeerCaptura') {
        @set_time_limit(0);
        tarea_estado('Leyendo la captura…');
        $adj = ia_adjunto((string)($p['file_url'] ?? ''));
        $r = ia_json("Es una captura de pantalla de un catálogo de repuestos de autos (por ejemplo TecDoc, partslink24, o la página de un fabricante o proveedor).
Extraé TODOS los repuestos que se ven, copiando los códigos EXACTAMENTE como aparecen (con sus letras, espacios y guiones). No inventes ni completes códigos que no se lean bien: si un código no se lee seguro, no lo pongas.
Si se ve el vehículo (marca, modelo, motor, año) anotalo.
Devolvé JSON: {\"vehiculo\":\"\",\"items\":[{\"marca\":\"\",\"codigo\":\"\",\"descripcion\":\"\",\"original\":false}]}  (original=true si es el código de fábrica / OE).", [$adj], 3000, ia_modelo_potente());
        tarea_estado('Buscando en tu catálogo…');
        $items = [];
        foreach (array_slice((array)($r['items'] ?? []), 0, 40) as $it) {
            if (!is_array($it) || strlen(rep_cod($it['codigo'] ?? '')) < 3) continue;
            $fam = rep_fam($it['marca'] ?? '');
            $hall = [];
            foreach (rep_por_codigo_flexible((string)$it['codigo']) as $x) {
                $mismo = $fam === '' || rep_fam($x['marca'] ?? '') === $fam || array_filter((array)($x['precios_proveedor'] ?? []), fn($e) => rep_codz($e['codigo'] ?? '') === rep_codz($it['codigo']));
                if ($mismo) $hall[$x['id']] = $x;
            }
            // la descripción de las listas suele traer equivalencias ("... / MANN W 7056")
            if (!$hall) foreach (rep_por_texto(trim(($it['marca'] ?? '') . ' ' . $it['codigo']), 8) as $x) if (str_contains(rep_cod($x['nombre'] ?? ''), rep_cod($it['codigo']))) $hall[$x['id']] = $x;
            $items[] = ['marca' => solo_texto($it['marca'] ?? ''), 'codigo' => solo_texto($it['codigo'] ?? ''), 'descripcion' => solo_texto($it['descripcion'] ?? ''), 'original' => !empty($it['original']),
                        'en_catalogo' => array_map(fn($x) => rep_publico($x, $u), array_slice(array_values($hall), 0, 3))];
        }
        usort($items, fn($a, $b) => [count($b['en_catalogo']) > 0, es_preferida($b['marca'])] <=> [count($a['en_catalogo']) > 0, es_preferida($a['marca'])]);
        foreach ($items as &$it) $it['preferida'] = es_preferida($it['marca']); unset($it);
        responder(['vehiculo' => solo_texto($r['vehiculo'] ?? ''), 'items' => $items]);
    }

    if ($nombre === 'stockBuscarWeb') {
        $cod = trim((string)($p['codigo'] ?? '')); $marca = trim((string)($p['marca'] ?? ''));
        if ($cod === '' && $marca === '') error_api('Falta el código o la marca');
        @set_time_limit(0);
        try { $r = ia_buscar_repuesto_web($cod, $marca, trim((string)($p['descripcion'] ?? ''))); }
        catch (IAError $e) { error_api(str_contains($e->getMessage(), 'web search') || str_contains($e->getMessage(), 'web_search') ? 'La búsqueda en internet está desactivada en tu cuenta de IA: activala en platform.claude.com/settings/capabilities.' : $e->getMessage(), 502); }
        // si con el código corregido sí está en el catálogo, se avisa
        $enCat = !empty($r['codigo']) ? rep_por_codigo_flexible((string)$r['codigo']) : [];
        responder(['web' => $r, 'en_catalogo' => array_map(fn($x) => rep_publico($x, $u), array_slice($enCat, 0, 3))]);
    }
    if ($nombre === 'stockEmparejar') {
        responder(['items' => ia_resolver(emparejar(array_slice((array)($p['items'] ?? []), 0, 300), $u), 'leído de fotos o video de una estantería', $u)]);
    }

    if ($nombre === 'stockInterpretarVoz') {
        $t = texto_dictado($p);
        $d = ia_json("Un empleado de una casa de repuestos de autos de Argentina habló por voz y el teléfono lo transcribió (la transcripción tiene errores).
Dictado: \"$t\"
Devolvé {\"accion\":\"entrada|salida|consulta\",\"items\":[{\"codigo\":\"\",\"marca\":\"\",\"descripcion\":\"\",\"cantidad\":1}],\"cliente\":\"\",\"medio_pago\":\"efectivo|transferencia|cheque\"}
- entrada: llegó mercadería (entraron, llegaron, ingresar, compré, cargá). salida: se vendió o se usó (vendí, salieron, sacá, llevó). consulta: pregunta cuánto hay o el precio.
- codigo: el código del repuesto si lo dictó, reconstruido como se escribe de verdad: los números van en dígitos (\"cero uno mil\" → 01000, \"nueve veinte\" → 920), las letras dictadas por su nombre van como letra (\"be ka eme a\" → BKMA, \"doble ve\" → W), sin espacios de más. La transcripción del teléfono suele confundir B con V, agregar una \"a\" suelta adelante y partir los números: corregilo según cómo son los códigos reales de esa marca (por ejemplo, los kits de distribución SKF empiezan con VKMA, nunca con BKMA). Si no dijo código, vacío.
- marca: la marca si la nombró (corregí la ortografía: \"esekaefe\" → SKF).
- descripcion: el repuesto como lo describió.
- cantidad: número (\"un par\" = 2, \"media docena\" = 6). Por defecto 1.", [], 1500, ia_modelo_potente());
        $accion = in_array($d['accion'] ?? '', ['entrada', 'salida', 'consulta'], true) ? $d['accion'] : 'consulta';
        responder(['accion' => $accion, 'items' => ia_resolver(emparejar((array)($d['items'] ?? []), $u), 'dictado por voz: ' . $t, $u), 'cliente' => solo_texto($d['cliente'] ?? ''),
                   'medio_pago' => in_array($d['medio_pago'] ?? '', ['efectivo', 'transferencia', 'cheque'], true) ? $d['medio_pago'] : 'efectivo',
                   'transcript' => $t]);
    }

    if ($nombre === 'stockBuscar') {
        prov_reparar_copias();
        prov_migrar_viejos();
        prov_fusionar_auto();
        prov_limpiar_falsos();
        $q = trim((string)($p['q'] ?? ''));
        $lim = max(1, min(100, (int)($p['limite'] ?? 8)));
        if ($q === '') responder(['exacto' => null, 'resultados' => [], 'total_catalogo' => rep_total()]);
        // Filtro por proveedor (solo el dueño): muestra solo los artículos de la lista de ese proveedor
        $kp = ve_ganancias($u) ? rep_txt((string)($p['proveedor'] ?? '')) : '';
        $deProv = fn(array $l) => $kp === '' ? $l : array_values(array_filter($l, fn($r) => isset($r['precios_proveedor'][$kp])));
        $porCod = $deProv(rep_por_codigo($q));
        if (count($porCod) === 1 && $kp === '') responder(['exacto' => rep_publico($porCod[0], $u), 'resultados' => [], 'total_catalogo' => rep_total()]);
        // Si parece un código, se busca solo por código (los que empiezan así); la descripción, solo si no aparece ninguno
        $res = $porCod;
        if (!$res && rep_parece_codigo($q)) $res = $deProv(rep_por_prefijo($q, $kp === '' ? $lim : 400));
        if (!$res && rep_parece_codigo($q)) $res = $deProv(rep_por_codigo_flexible($q));
        $aprox = false;
        $memIds = [];
        // Si se sabe para qué auto es (presupuesto, encargue), primero lo que dice ese auto en la descripción
        $vehAplicado = '';
        $veh = trim((string)($p['vehiculo'] ?? ''));
        if (!$res && $veh !== '') {
            $marcasAuto = ['fiat', 'ford', 'chevrolet', 'renault', 'peugeot', 'volkswagen', 'vw', 'toyota', 'citroen', 'nissan', 'honda', 'chery', 'jeep', 'kia', 'hyundai', 'mercedes', 'benz', 'bmw', 'audi', 'suzuki', 'mitsubishi', 'dodge', 'ram', 'seat', 'iveco'];
            $anioV = rep_anio_de_busqueda($veh);
            $pal = array_values(array_filter(explode(' ', rep_txt($veh)), fn($w) => strlen($w) >= 2 && !preg_match('/^\d+$/', $w)));
            $modelos = array_values(array_filter($pal, fn($w) => !in_array($w, $marcasAuto, true)));
            $intentos = [];
            if ($modelos) $intentos[] = implode(' ', array_slice($modelos, 0, 2));
            foreach ($modelos as $m) $intentos[] = $m;
            foreach (array_unique($intentos) as $vt) {
                $ap = false;
                $r = $deProv(rep_por_texto(trim($q . ' ' . $vt . ($anioV ? ' ' . $anioV : '')), $kp === '' ? $lim : 400, $ap));
                if ($r && !$ap) { $res = $r; $vehAplicado = trim($vt . ($anioV ? ' ' . $anioV : '')); break; }
            }
        }
        if (!$res) {
            $res = $deProv(rep_por_texto($q, $kp === '' ? $lim : 400, $aprox));
            // lo que el mostrador ya eligió para este mismo pedido va primero
            try {
                $memEl = mem_elegidos($q);
                if ($memEl) {
                    $prim = $deProv(rep_cargar(array_map('strval', array_keys($memEl))));
                    foreach ($prim as $x) $memIds[$x['id']] = $memEl[$x['id']]['veces'];
                    $res = array_merge($prim, array_values(array_filter($res, fn($x) => !isset($memIds[$x['id']]))));
                    if ($prim) $aprox = false;
                }
            } catch (Throwable $e) {}
        }
        $pub = function ($x) use ($u, $memIds) { $o = rep_publico($x, $u); if (isset($memIds[$x['id']])) $o['elegido_antes'] = $memIds[$x['id']]; return $o; };
        responder(['exacto' => null, 'resultados' => array_map($pub, array_slice($res, 0, $lim)), 'aproximado' => $aprox, 'vehiculo_aplicado' => $vehAplicado, 'total_catalogo' => rep_total()]);
    }

    if ($nombre === 'stockAsociarCodigo') {
        $id = (string)($p['repuesto_id'] ?? ''); $cb = codigo_norm($p['codigo_barras'] ?? '');
        if ($cb === '') error_api('Falta el código');
        foreach (rep_por_codigo($cb) as $otro) {
            if ($otro['id'] !== $id && rep_cod($otro['codigo_barras'] ?? '') === $cb) error_api('Ese código ya está asociado a "' . ($otro['nombre'] ?? '') . '"');
        }
        $f = obtener_fila('Repuesto', $id);
        if (!$f) error_api('No se encontró el producto');
        $d = json_decode($f['datos'], true) ?: []; $d['codigo_barras'] = $cb;
        db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?')->execute([json_encode($d, JSON_UNESCAPED_UNICODE), ahora(), $id]);
        rep_idx_guardar($id, $d);
        $d['id'] = $id;
        responder(['ok' => true, 'repuesto' => rep_publico($d, $u)]);
    }

    if ($nombre === 'stockIngresar') {
        $items = (array)($p['items'] ?? []);
        if (!$items) error_api('No hay renglones para ingresar');
        $actVenta = !array_key_exists('actualizar_venta', $p) || !empty($p['actualizar_venta']);
        $proveedor = trim((string)($p['proveedor'] ?? ''));
        $detalle = 'Ingreso' . ($proveedor ? ' — ' . $proveedor : '') . (!empty($p['numero']) ? ' (' . $p['numero'] . ')' : '');
        // Lectura de la factura guardada: el empleado no manda precios, se toman de lo que leyó la IA
        $lec = null;
        if (!empty($p['lectura_id']) && ($lf = obtener_fila('CompraLeida', (string)$p['lectura_id']))) $lec = json_decode($lf['datos'], true) ?: null;
        $veCosto = ve_ganancias($u);
        // La misma factura del mismo proveedor no se carga dos veces (duplicaría el stock)
        $nroFac = trim((string)($p['numero'] ?? ''));
        if ($nroFac !== '' && $proveedor !== '') {
            require_once __DIR__ . '/compras.php';
            $kp = prov_clave($proveedor); $pid = '';
            foreach (prov_todos() as $x) if (prov_clave((string)($x['nombre'] ?? '')) === $kp) { $pid = $x['id']; break; }
            if ($pid !== '') {
                $q = db()->prepare('SELECT datos FROM nf_registros WHERE entidad = ? AND datos LIKE ?');
                $q->execute([COMPRA_ENT, '%' . $pid . '%']);
                foreach ($q as $f) {
                    $c = json_decode($f['datos'], true) ?: [];
                    if (($c['proveedor_id'] ?? '') === $pid && rep_cod($c['numero'] ?? '') === rep_cod($nroFac) && empty($p['repetida_ok']))
                        error_api('La factura N° ' . $nroFac . ' de ' . $proveedor . ' ya se cargó el ' . date('d/m', strtotime((string)($c['fecha'] ?? 'now'))) . '. Si es otra, revisá el número.');
                }
            }
        }
        $pdo = db(); $pdo->beginTransaction();
        $hechos = 0; $creados = 0; $lineasCompra = [];
        foreach ($items as $it) {
            if (!is_array($it)) continue;
            $cant = (float)($it['cantidad'] ?? 0);
            if ($cant <= 0) continue;
            $costo = $veCosto && isset($it['precio_costo']) ? numero_ar($it['precio_costo']) : 0;
            $ref = isset($it['ref']) && is_numeric($it['ref']) ? (int)$it['ref'] : null;
            $leido = $lec && $ref !== null ? ($lec['items'][$ref] ?? null) : null;
            if (!$veCosto && $leido) $costo = (float)($leido['precio'] ?? 0);
            $id = (string)($it['repuesto_id'] ?? '');
            if ($id === '' && is_array($it['nuevo'] ?? null)) {
                $n = $it['nuevo'];
                if (trim((string)($n['nombre'] ?? '')) === '') error_api('Falta el nombre de un producto nuevo');
                $rep = crear('Repuesto', [
                    'codigo' => trim((string)($n['codigo'] ?? '')), 'codigo_barras' => codigo_norm($n['codigo_barras'] ?? ''),
                    'nombre' => trim((string)$n['nombre']), 'marca' => trim((string)($n['marca'] ?? '')), 'categoria' => preg_replace('/[^a-z_]/', '', (string)($n['categoria'] ?? '')) ?: 'otros',
                    'cantidad' => 0, 'stock_minimo' => 1, 'precio_costo' => $costo, 'precio_venta' => precio_con_margen($costo, margen_proveedor($proveedor)), 'proveedor' => $proveedor,
                    'contenido' => (float)($n['contenido'] ?? 0) ?: null, 'unidad' => in_array($n['unidad'] ?? '', ['g', 'kg', 'ml', 'l', 'u'], true) ? $n['unidad'] : null,
                    'iva' => in_array((string)($n['iva'] ?? ''), ['21', '10.5', '0'], true) ? (float)$n['iva'] : null,
                ], $u);
                $id = $rep['id']; $creados++;
            }
            if ($id === '') error_api('Hay un renglón sin producto elegido');
            $extra = []; $act = null;
            if ($costo > 0 && ($act = rep_cargar([$id])[0] ?? null)) {
                $kpIng = rep_txt($proveedor);
                if ($proveedor !== '' && isset(prov_datos()[$kpIng])) {
                    // proveedor con lista cargada: se actualiza su precio en la comparación
                    $cop = $act;
                    rep_poner_costo($cop, $proveedor, $costo, '', null, $actVenta, '', 0, 0);
                    foreach (['precio_costo', 'precio_venta', 'proveedor', 'precios_proveedor'] as $c) if (isset($cop[$c])) $extra[$c] = $cop[$c];
                } else {
                    // otro nombre (o vacío): solo el costo de lo que entró, sin crear un "proveedor" nuevo
                    $extra['precio_costo'] = $costo;
                    if ($actVenta) $extra['precio_venta'] = precio_con_margen($costo, margen_proveedor($proveedor));
                }
            }
            // Vencimiento del lote que entra (opcional): se guarda la lista y la fecha más próxima
            $vence = (string)($it['vence'] ?? '');
            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $vence)) {
                $act = $act ?? (rep_cargar([$id])[0] ?? []);
                $lotes = array_values(array_filter((array)($act['vencimientos'] ?? []), fn($l) => is_array($l) && ($l['fecha'] ?? '') >= date('Y-m-d', strtotime('-60 days'))));
                $lotes[] = ['fecha' => $vence, 'cantidad' => $cant, 'ingreso' => date('Y-m-d')];
                usort($lotes, fn($a, $b) => strcmp($a['fecha'], $b['fecha']));
                $extra['vencimientos'] = array_slice($lotes, -30);
                $extra['proximo_vence'] = $lotes[0]['fecha'];
            }
            mover_stock($id, $cant, $u, 'entrada', $detalle, $extra);
            $lineasCompra[] = ['repuesto_id' => $id, 'nombre' => (string)((rep_cargar([$id])[0]['nombre'] ?? '')), 'cantidad' => $cant, 'costo' => $costo, 'codigo_prov' => (string)($leido['codigo'] ?? '')];
            $act = null;
            $hechos++;
        }
        // La factura queda en el libro de compras
        $comp = $p['comprobante'] ?? null;
        // el empleado no recibió los importes: se toman de la lectura guardada
        if (is_array($comp) && !$veCosto && is_array($lec['factura'] ?? null)) foreach (['neto', 'iva', 'total', 'cuit', 'tipo', 'imagen_url'] as $c) $comp[$c] = $lec['factura'][$c] ?? ($comp[$c] ?? '');
        if (is_array($comp) && (float)($comp['total'] ?? 0) > 0) {
            $neto = (float)($comp['neto'] ?? 0); $iva = (float)($comp['iva'] ?? 0);
            crear('Comprobante', [
                'tipo' => in_array($comp['tipo'] ?? '', ['factura_a', 'factura_b', 'factura_c'], true) ? $comp['tipo'] : 'otro',
                'tipo_movimiento' => 'egreso', 'proveedor' => $proveedor, 'cuit' => (string)($comp['cuit'] ?? ''),
                'numero_factura' => (string)($p['numero'] ?? ''), 'neto' => $neto,
                'iva_alicuota' => $neto > 0 && $iva > 0 ? (abs($iva / $neto * 100 - 10.5) < 2 ? 10.5 : 21) : 21,
                'iva_credito' => $iva, 'iva_debito' => 0, 'monto_total' => (float)$comp['total'],
                'fecha' => (string)($comp['fecha'] ?? date('Y-m-d')), 'categoria' => 'compra_repuesto', 'negocio' => 'repuestos',
                'imagen_url' => (string)($comp['imagen_url'] ?? ''), 'descripcion' => 'Ingreso de mercadería (' . $hechos . ' renglones)',
            ], $u);
        }
        // Compra al proveedor: precio de cada producto en ese proveedor (comparador, aumentos, pedido)
        $resCompra = ['aumentos' => [], 'sin_precio' => 0];
        if ($lineasCompra) {
            require_once __DIR__ . '/compras.php';
            $fac = is_array($lec['factura'] ?? null) ? $lec['factura'] : (is_array($comp) ? $comp : []);
            $prov = prov_buscar_o_crear($proveedor !== '' ? $proveedor : 'Sin proveedor', (string)($fac['cuit'] ?? ''), $u);
            $resCompra = compra_registrar($prov, $lineasCompra, ['numero' => (string)($p['numero'] ?? ''), 'fecha' => (string)($p['fecha'] ?? ($fac['fecha'] ?? '')),
                'papel' => $lec ? (string)($fac['papel'] ?? 'factura') : 'sin_papel', 'imagen_url' => (string)($fac['imagen_url'] ?? '')], $u);
        }
        if ($pdo->inTransaction()) $pdo->commit();
        responder(['ok' => true, 'ingresados' => $hechos, 'nuevos' => $creados, 'sin_precio' => $resCompra['sin_precio'],
                   'aumentos' => $veCosto ? $resCompra['aumentos'] : []]);
    }

    if ($nombre === 'stockSalida') {
        $r = stock_salida_ejecutar($p, $u);
        // Venta hecha sin internet: si se factura cada venta, la factura queda pendiente y se hace sola enseguida
        if (!empty($p['offline_id']) && empty($r['repetida']) && ($vid = (string)($r['salidas'][0]['venta_id'] ?? '')) !== '') {
            require_once __DIR__ . '/arca.php';
            if (arca_listo() && !empty(arca_conf()['auto'])) { arca_marcar_pendiente($vid, ['doc' => '', 'cond' => 5], 'Venta hecha sin internet', $u); try { arca_reintentar($u, 1, true); } catch (Throwable $e) { /* sigue pendiente */ } }
        }
        responder(['ok' => true, 'salidas' => $r['salidas'], 'total' => $r['total'], 'puntos' => $r['puntos'], 'promos' => $r['promos'], 'descuento_promos' => $r['descuento_promos']]);
    }

    // Etiquetas de góndola impresas: se guarda el precio que quedó en la góndola (así se sabe cuáles hay que volver a imprimir)
    if ($nombre === 'stockEtiquetasImpresas') {
        $ids = array_slice(array_values(array_filter(array_map('strval', (array)($p['ids'] ?? [])))), 0, 3000);
        $pdo = db(); $pdo->beginTransaction(); $n = 0;
        foreach ($ids as $id) {
            $f = obtener_fila('Repuesto', $id); if (!$f) continue;
            $d = json_decode($f['datos'], true) ?: [];
            $d['precio_etiqueta'] = (float)($d['precio_venta'] ?? 0); $d['etiqueta_fecha'] = date('Y-m-d');
            db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?')->execute([json_encode($d, JSON_UNESCAPED_UNICODE), ahora(), $id]);
            rep_idx_guardar($id, $d); $n++;
        }
        if ($pdo->inTransaction()) $pdo->commit();
        responder(['ok' => true, 'marcadas' => $n]);
    }

    // Vencimiento revisado (se retiró o se vendió el lote): se saca de la lista y se recalcula el próximo
    if ($nombre === 'stockVencimientoListo') {
        $id = (string)($p['repuesto_id'] ?? '');
        $f = obtener_fila('Repuesto', $id); if (!$f) error_api('No se encontró el producto');
        $d = json_decode($f['datos'], true) ?: [];
        $fecha = (string)($p['fecha'] ?? '');
        $lotes = array_values(array_filter((array)($d['vencimientos'] ?? []), fn($l) => is_array($l) && ($l['fecha'] ?? '') !== $fecha));
        $d['vencimientos'] = $lotes; $d['proximo_vence'] = $lotes[0]['fecha'] ?? null;
        db()->prepare('UPDATE nf_registros SET datos = ?, updated_date = ? WHERE id = ?')->execute([json_encode($d, JSON_UNESCAPED_UNICODE), ahora(), $id]);
        rep_idx_guardar($id, $d);
        responder(['ok' => true, 'proximo_vence' => $d['proximo_vence']]);
    }

    // Anular una venta (se cobró mal, el cliente devolvió todo): la mercadería vuelve al stock y la plata sale de la caja
    // con un egreso por cada medio de pago. Solo el dueño, con motivo; queda en la auditoría.
    if ($nombre === 'stockVentaAnular') {
        if (!es_admin($u)) error_api('Solo el dueño puede anular una venta', 403);
        $vid = (string)($p['venta_id'] ?? '');
        $motivo = trim(mb_substr((string)($p['motivo'] ?? ''), 0, 120));
        if ($vid === '') error_api('Falta la venta');
        if ($motivo === '') error_api('Escribí el motivo de la anulación');
        $st = db()->prepare("SELECT id, datos FROM nf_registros WHERE entidad = 'SalidaRepuesto' AND datos LIKE ?");
        $st->execute(['%' . $vid . '%']);
        $lineas = [];
        foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; if (($d['venta_id'] ?? '') === $vid) $lineas[] = ['id' => $f['id'], 'd' => $d]; }
        if (!$lineas) error_api('No se encontró la venta');
        if (($lineas[0]['d']['tipo'] ?? '') === 'venta_anulada') error_api('Esa venta ya está anulada');
        $total = 0; foreach ($lineas as $l) $total += (float)($l['d']['monto_total'] ?? 0);
        $pagos = is_array($lineas[0]['d']['pagos'] ?? null) && $lineas[0]['d']['pagos'] ? $lineas[0]['d']['pagos'] : [['medio' => (string)($lineas[0]['d']['medio_pago'] ?? 'efectivo'), 'monto' => $total]];
        foreach ($pagos as $x) if (($x['medio'] ?? '') === 'cuenta_corriente') error_api('Esta venta se fió: anulala desde Fiado con "devolución" en la cuenta del cliente.');
        $pdo = db(); $pdo->beginTransaction();
        foreach ($lineas as $l) {
            mover_stock((string)$l['d']['repuesto_id'], (float)($l['d']['cantidad'] ?? 0), $u, 'devolucion', 'Venta anulada: ' . $motivo);
            actualizar('SalidaRepuesto', $l['id'], ['tipo' => 'venta_anulada', 'anulada_motivo' => $motivo, 'anulada_por' => (string)($u['full_name'] ?? $u['email'] ?? ''), 'anulada_en' => date('c')], $u);
        }
        require_once __DIR__ . '/cuentacliente.php';
        pts_anular_venta($lineas[0]['d'], $u);
        foreach ($pagos as $x) {
            if ((float)($x['monto'] ?? 0) <= 0 || ($x['medio'] ?? '') === 'puntos') continue; // lo pagado con puntos no salió de la caja
            crear('Movimiento', ['tipo' => 'egreso', 'monto' => round((float)$x['monto'], 2), 'medio_pago' => (string)$x['medio'], 'fecha' => date('Y-m-d'),
                'concepto' => 'Anulación de venta del ' . ($lineas[0]['d']['fecha'] ?? '') . ' — ' . $motivo, 'categoria' => 'anulacion_venta', 'negocio' => 'repuestos', 'venta_id' => $vid], $u);
        }
        if ($pdo->inTransaction()) $pdo->commit();
        $conPuntos = array_sum(array_map(fn($x) => ($x['medio'] ?? '') === 'puntos' ? (float)$x['monto'] : 0, $pagos));
        // Si la venta tenía factura electrónica: Nota de Crédito (si ARCA no responde, queda pendiente y se hace sola)
        $nc = null;
        require_once __DIR__ . '/arca.php';
        if (($fa = arca_factura_de($vid)) && ($fa['estado'] ?? '') === 'autorizada') {
            try { $nc = arca_nota_credito($vid, $u); }
            catch (Throwable $e) { actualizar(ARCA_ENT, $fa['id'], ['nc_pendiente' => true, 'nc_error' => mb_substr($e->getMessage(), 0, 200)], $u); $nc = ['pendiente' => true, 'error' => $e->getMessage()]; }
        } elseif ($fa && ($fa['estado'] ?? '') === 'pendiente') {
            actualizar(ARCA_ENT, $fa['id'], ['estado' => 'anulada_sin_factura'], $u); // no se llegó a facturar: ya no hace falta
        }
        responder(['ok' => true, 'devuelto' => round($total - $conPuntos, 2), 'renglones' => count($lineas), 'nota_credito' => $nc]);
    }

    if ($nombre === 'stockAjustar') {
        $id = (string)($p['repuesto_id'] ?? '');
        $real = (float)($p['cantidad_real'] ?? -1);
        if ($real < 0) error_api('Cantidad inválida');
        $f = obtener_fila('Repuesto', $id);
        if (!$f) error_api('No se encontró el producto');
        $antes = (float)((json_decode($f['datos'], true) ?: [])['cantidad'] ?? 0);
        $pdo = db(); $pdo->beginTransaction();
        $r = mover_stock($id, $real - $antes, $u, 'ajuste', 'Conteo de stock' . (!empty($p['motivo']) ? ': ' . $p['motivo'] : ''));
        if ($pdo->inTransaction()) $pdo->commit();
        responder(['ok' => true, 'repuesto' => rep_publico($r, $u)]);
    }
}


// Venta / salida de stock en un solo paso (stock, ventas y caja). La usan la caja, la venta rápida y el autocobro.
function stock_salida_ejecutar(array $p, array $u): array {
    $items = (array)($p['items'] ?? []);
    $tipo = in_array($p['tipo'] ?? '', ['uso_interno', 'merma'], true) ? $p['tipo'] : 'venta_mostrador';
    // Baja de mercadería (vencido, roto, faltante…): sale del stock al costo, sin tocar la caja
    $MOTIVOS = ['vencido' => 'Vencido', 'roto' => 'Roto / dañado', 'faltante' => 'Faltante / robo', 'consumo' => 'Consumo interno', 'devolucion' => 'Devolución al proveedor', 'otro' => 'Otro'];
    $motivo = isset($MOTIVOS[$p['motivo'] ?? '']) ? $p['motivo'] : 'otro';
    $fecha = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($p['fecha'] ?? '')) ? $p['fecha'] : date('Y-m-d');
    // Venta hecha sin internet (se sube cuando vuelve la conexión): número único para no cargarla dos veces
    $offId = preg_replace('/[^A-Za-z0-9\-]/', '', (string)($p['offline_id'] ?? ''));
    if ($offId !== '' && strlen($offId) < 12) $offId = '';
    if ($offId !== '') {
        $lockOff = fopen(sys_get_temp_dir() . '/infinosky-off-' . $offId . '.lock', 'c'); if ($lockOff) flock($lockOff, LOCK_EX);
        $st = db()->prepare("SELECT datos FROM nf_registros WHERE entidad = 'SalidaRepuesto' AND datos LIKE ?");
        $st->execute(['%"offline_id":"' . $offId . '"%']);
        $ya = []; foreach ($st as $f) $ya[] = json_decode($f['datos'], true) ?: [];
        if ($ya) return ['salidas' => $ya, 'total' => round(array_sum(array_column($ya, 'monto_total')), 2), 'puntos' => null, 'promos' => [], 'descuento_promos' => 0, 'repetida' => true];
    }
    // un empleado no puede cargar ventas en otro día (las hechas sin internet, hasta 3 días atrás)
    if (!es_admin($u) && !($offId !== '' && $fecha <= date('Y-m-d') && $fecha >= date('Y-m-d', strtotime('-3 days')))) $fecha = date('Y-m-d');
    $medio = in_array($p['medio_pago'] ?? '', ['efectivo', 'transferencia', 'tarjeta', 'debito', 'credito', 'mercadopago', 'cheque', 'cuenta_corriente', 'mixto'], true) ? $p['medio_pago'] : 'efectivo';
    $vehId = (string)($p['vehiculo_id'] ?? '');
    if ($tipo === 'uso_interno' && $vehId === '') error_api('Elegí el vehículo al que se le pone el repuesto');
    $vehDesc = '';
    if ($vehId !== '' && ($vf = obtener_fila('Vehiculo', $vehId))) { $vd = json_decode($vf['datos'], true) ?: []; $vehDesc = trim(($vd['marca'] ?? '') . ' ' . ($vd['modelo'] ?? '') . ' (' . ($vd['patente'] ?? '') . ')'); }
    if (!$items) error_api('No hay productos para sacar');
    $GLOBALS['__permitir_negativo'] = !empty($p['caja']);
    $pdo = db(); $pdo->beginTransaction();
    $salidas = []; $total = 0; $ventaId = nuevo_id();
    // 1) precios y controles de cada renglón
    $prep_l = [];
    foreach ($items as $it) {
        $cant = (float)($it['cantidad'] ?? 0);
        if ($cant <= 0) error_api('La cantidad tiene que ser mayor a 0');
        $id = (string)($it['repuesto_id'] ?? '');
        $f = obtener_fila('Repuesto', $id);
        if (!$f) error_api('No se encontró un producto');
        $rd = json_decode($f['datos'], true) ?: [];
        $pu = isset($it['precio_unitario']) && $it['precio_unitario'] !== '' ? (float)$it['precio_unitario'] : (float)($rd['precio_venta'] ?? 0);
        // Uso interno en un auto: se carga al costo (es gasto de reacondicionamiento)
        if ($tipo === 'uso_interno' && !isset($it['precio_unitario'])) $pu = (float)($rd['precio_costo'] ?? $pu);
        if ($tipo === 'merma') $pu = (float)($rd['precio_costo'] ?? 0);
        // Un empleado no puede vender a otro precio que el del sistema (2 % de tolerancia por las etiquetas de balanza)
        // (sin internet se cobra con el precio que tenía la caja guardado: queda anotado el del sistema para revisar)
        if ($tipo === 'venta_mostrador' && !es_admin($u) && $offId === '' && empty($GLOBALS['__precio_fijo']) && ($pv = (float)($rd['precio_venta'] ?? 0)) > 0 && abs($pu - $pv) > max(0.5, $pv * 0.021)) {
            error_api('El precio de "' . ($rd['nombre'] ?? '') . '" no coincide con el del sistema. Solo el dueño puede cambiar precios.', 403);
        }
        $prep_l[] = ['id' => $id, 'rd' => $rd, 'cant' => $cant, 'pu' => $pu];
    }
    // 2) promociones del día (2x1, 2da unidad, combos): el descuento queda en cada renglón que participó
    $promo = ['descuento' => 0, 'detalle' => [], 'por_linea' => []];
    if ($tipo === 'venta_mostrador' && empty($p['sin_promos'])) {
        require_once __DIR__ . '/promos.php';
        $promo = isset($GLOBALS['__promo_fija']) ? $GLOBALS['__promo_fija']
            : promo_aplicar(array_map(fn($x) => ['repuesto_id' => $x['id'], 'cantidad' => $x['cant'], 'precio_unitario' => $x['pu']], $prep_l), array_map('promo_publica', promo_vigentes($fecha)));
    }
    // 3) stock y renglones de la venta
    foreach ($prep_l as $i => $x) {
        $id = $x['id']; $rd = $x['rd']; $cant = $x['cant']; $pu = $x['pu'];
        $descL = round((float)($promo['por_linea'][$i] ?? 0), 2);
        $nombreRep = trim((!empty($rd['codigo']) ? $rd['codigo'] . ' - ' : '') . ($rd['nombre'] ?? ''));
        if ($tipo === 'merma') mover_stock($id, -$cant, $u, 'merma', 'Baja: ' . $MOTIVOS[$motivo] . (!empty($p['nota']) ? ' — ' . mb_substr((string)$p['nota'], 0, 120) : ''));
        elseif ($tipo === 'venta_mostrador' && !empty($rd['receta'])) {
            // Plato con receta (bar / restaurante): se descuentan los ingredientes, y el costo es la suma de ellos
            $costoR = 0.0;
            foreach ((array)$rd['receta'] as $ing) {
                $q = (float)($ing['cantidad'] ?? 0) * $cant; if ($q <= 0) continue;
                $di = mover_stock((string)$ing['repuesto_id'], -$q, $u, 'venta', 'Receta de ' . ($rd['nombre'] ?? '') . ' x' . (floor($cant) == $cant ? (int)$cant : $cant));
                $costoR += (float)($di['precio_costo'] ?? 0) * (float)$ing['cantidad'];
            }
            $rd['precio_costo'] = round($costoR, 2);
        }
        else mover_stock($id, -$cant, $u, $tipo === 'uso_interno' ? 'uso_interno' : 'venta', $tipo === 'uso_interno' ? 'Uso en ' . $vehDesc : 'Venta mostrador' . (!empty($p['cliente_nombre']) ? ' — ' . $p['cliente_nombre'] : ''));
        $salidas[] = crear('SalidaRepuesto', [
            'repuesto_id' => $id, 'repuesto_nombre' => $nombreRep, 'cantidad' => $cant, 'tipo' => $tipo,
            'vehiculo_id' => $tipo === 'uso_interno' ? $vehId : null, 'vehiculo_descripcion' => $tipo === 'uso_interno' ? $vehDesc : null,
            'precio_unitario' => $pu, 'monto_total' => round($pu * $cant - $descL, 2), 'fecha' => $fecha, 'costo_unitario' => (float)($rd['precio_costo'] ?? 0),
            'cliente_nombre' => (string)($p['cliente_nombre'] ?? ''), 'cliente_dni' => (string)($p['cliente_dni'] ?? ''), 'medio_pago' => $medio, 'venta_id' => $ventaId,
            'telefono' => (string)($p['telefono'] ?? ''),
            'motivo' => $tipo === 'merma' ? $motivo : null, 'motivo_texto' => $tipo === 'merma' ? $MOTIVOS[$motivo] : null,
        ] + ($descL > 0 ? ['descuento_promo' => $descL] : [])
          + ($offId !== '' ? ['offline_id' => $offId, 'sin_internet' => true, 'hora_caja' => mb_substr((string)($p['hora'] ?? ''), 0, 25), 'precio_sistema' => (float)($rd['precio_venta'] ?? 0)]
              // cobrado sin internet con un precio distinto al del sistema: queda marcado para que el dueño lo revise
              + (!es_admin($u) && ($pvs = (float)($rd['precio_venta'] ?? 0)) > 0 && abs($pu - $pvs) > max(0.5, $pvs * 0.021) ? ['precio_distinto' => true] : []) : []) + ($promo['detalle'] && $i === 0 ? ['promos' => $promo['detalle']] : []), $u);
        $total += $pu * $cant - $descL;
    }
    $total = round($total, 2);
    $puntos = null;
    if ($tipo === 'venta_mostrador' && $total > 0) {
        require_once __DIR__ . '/pagos.php';
        require_once __DIR__ . '/cuentacliente.php';
        // "Costeleta 1,280 kg" o "Yerba x3" (sin el número de PLU y con coma decimal)
        $desc1 = function ($x) {
            $n = preg_replace('/^\d{1,6} - /', '', (string)$x['repuesto_nombre']); $c = (float)$x['cantidad'];
            return floor($c) == $c ? $n . ' x' . (int)$c : $n . ' ' . number_format($c, 3, ',', '.') . ' kg';
        };
        $desc = count($salidas) === 1 ? $desc1($salidas[0]) : count($salidas) . ' productos';
        // Puntos del cliente: si usa puntos, ese descuento no entra a la caja
        $prep = pts_preparar_venta($p, $total, $u);
        // Lo que se fía queda en la cuenta con el detalle de cada producto (el cliente lo ve en su link)
        $GLOBALS['__cc_items'] = array_map(fn($sx) => ['nombre' => preg_replace('/^\S+ - /', '', (string)$sx['repuesto_nombre']), 'cantidad' => $sx['cantidad'], 'importe' => round((float)$sx['monto_total'], 2)], $salidas);
        // uno solo o mixto (efectivo + transferencia + cuenta corriente…)
        $pagos = pagos_leer($p, round($total - $prep['descuento'], 2));
        $reg = pagos_registrar($pagos, ['concepto' => (!empty($p['concepto_prefijo']) ? $p['concepto_prefijo'] : 'Venta: ') . $desc . (!empty($p['cliente_nombre']) ? ' — ' . $p['cliente_nombre'] : ''), 'fecha' => $fecha,
            'categoria' => 'venta_repuesto', 'negocio' => 'repuestos', 'venta_id' => $ventaId], (string)($p['cliente_nombre'] ?? ''), (string)($p['telefono'] ?? ''), $u);
        unset($GLOBALS['__cc_items']);
        if ($prep['descuento'] > 0) $pagos[] = ['medio' => 'puntos', 'monto' => $prep['descuento']];
        $puntos = pts_cerrar_venta($prep, $p, (float)$reg['a_caja'], $ventaId, $u);
        $extra = [];
        if (count($pagos) > 1 || ($pagos[0]['medio'] ?? '') !== $medio) $extra += ['medio_pago' => pagos_medio_texto($pagos), 'pagos' => $pagos];
        if ($puntos) $extra += ['cuenta_id' => $puntos['cuenta_id'], 'puntos_ganados' => $puntos['ganados'], 'puntos_usados' => $puntos['usados']];
        if ($extra) foreach ($salidas as $sx) actualizar('SalidaRepuesto', $sx['id'], $extra, $u);
    }
    if ($pdo->inTransaction()) $pdo->commit();
    return ['salidas' => $salidas, 'total' => $total, 'puntos' => $puntos, 'promos' => $promo['detalle'], 'descuento_promos' => $promo['descuento']];
}
