<?php
// ============================================================================
//  Lector de la libreta de campo: entiende lo que dice el productor y lo
//  ubica en la sección que corresponde. Sin IA y sin costo: reglas propias
//  pensadas para cómo habla la gente de campo en Argentina.
//
//  "llovió 40"                         -> lluvia 40 mm
//  "nacieron 13 terneros y 12 terneras" -> dos nacimientos
//  "vendí 30 novillos de 420 kilos a 2500 el kilo" -> venta con kilos y plata
//  "pulvericé el lote 2 con 2 litros de glifosato" -> aplicación con stock
//  "pagué 50 lucas de gasoil"          -> gasto $50.000
// ============================================================================

function cl_sin_tildes(string $s): string {
    return strtr($s, ['á' => 'a', 'é' => 'e', 'í' => 'i', 'ó' => 'o', 'ú' => 'u', 'ü' => 'u', 'Á' => 'a', 'É' => 'e', 'Í' => 'i', 'Ó' => 'o', 'Ú' => 'u', 'ñ' => 'n', 'Ñ' => 'n']);
}

// Número escrito como lo dicta el celular: "1.500" = 1500, "2,5" = 2.5
function cl_num(string $s): float {
    $s = trim($s);
    if (preg_match('/^\d{1,3}(\.\d{3})+$/', $s)) return (float)str_replace('.', '', $s);
    return (float)str_replace(',', '.', $s);
}

// Palabras de números y de plata a cifras: "cincuenta lucas" -> 50000, "2 palos" -> 2000000
function cl_normalizar(string $txt): string {
    $t = mb_strtolower(trim($txt));
    $t = preg_replace('/(\d)\s*(?:millones|millón|millon|palos?)\s+y\s+medio\b/u', '$1.5 millones', $t);
    $t = preg_replace('/(\d)\s*(?:mil|lucas?)\s+y\s+medio\b/u', '$1.5 mil', $t);
    $mult = function (string $t): string {
        $t = preg_replace_callback('/(\d+(?:[.,]\d+)?)\s*(?:millones|millón|millon|palos?)\b/u', fn($m) => (string)round(cl_num($m[1]) * 1000000), $t);
        return preg_replace_callback('/(\d+(?:[.,]\d+)?)\s*(?:mil|lucas?)\b/u', fn($m) => (string)round(cl_num($m[1]) * 1000), $t);
    };
    $t = $mult($t);
    $t = campo_numeros($t);
    $t = cl_sin_tildes($t);
    $t = preg_replace('/\$\s*/', ' $', $t);
    $t = preg_replace_callback('/\b(\d{1,3}(?:\.\d{3})+)(?!\d)/', fn($m) => str_replace('.', '', $m[1]), $t); // 1.500.000
    $t = preg_replace('/(\d),(\d)/', '$1.$2', $t);                                                         // 2,5
    $t = preg_replace('/(\d)\s+y\s+medio\b/', '$1.5', $t);                                                 // 12 y medio
    $t = $mult($t);
    $t = preg_replace('/\bun palo\b/', '1000000', $t);
    $t = preg_replace('/\buna luca\b/', '1000', $t);
    $t = preg_replace('/\s+/', ' ', $t);
    return trim($t);
}

const CL_CATS = [
    'vaquillonas' => 'vaquillona|vaquillonas|vaquilla|vaquillas',
    'novillitos' => 'novillito|novillitos',
    'novillos' => 'novillo|novillos',
    'terneras' => 'ternera|terneras|ternerita|terneritas',
    'terneros' => 'ternero|terneros|ternerito|terneritos|crias|cria|guachos|guacho',
    'toros' => 'toro|toros|torito|toritos',
    'vacas' => 'vaca|vacas|vaquita|vaquitas|madres',
];
const CL_CULTIVOS = ['soja' => 'Soja', 'maiz' => 'Maíz', 'trigo' => 'Trigo', 'girasol' => 'Girasol', 'cebada' => 'Cebada', 'avena' => 'Avena', 'sorgo' => 'Sorgo', 'centeno' => 'Centeno',
    'alfalfa' => 'Alfalfa', 'raigras' => 'Raigrás', 'rye grass' => 'Raigrás', 'colza' => 'Colza', 'arveja' => 'Arveja', 'moha' => 'Moha', 'vicia' => 'Vicia', 'mijo' => 'Mijo', 'pastura' => 'Pastura', 'garbanzo' => 'Garbanzo', 'mani' => 'Maní'];

function cl_cat_re(): string { return implode('|', CL_CATS); }
function cl_cat_de(string $w): string { foreach (CL_CATS as $k => $re) if (preg_match('/^(?:' . $re . ')$/', $w)) return $k; return ''; }

// Fecha dicha: hoy, ayer, anteayer, "el lunes", "el día 3", "el 3 de noviembre", "3/11"
function cl_fecha(string &$t): string {
    $hoy = strtotime(date('Y-m-d'));
    $f = $hoy;
    $meses = ['enero' => 1, 'febrero' => 2, 'marzo' => 3, 'abril' => 4, 'mayo' => 5, 'junio' => 6, 'julio' => 7, 'agosto' => 8, 'septiembre' => 9, 'setiembre' => 9, 'octubre' => 10, 'noviembre' => 11, 'diciembre' => 12];
    $dias = ['domingo' => 0, 'lunes' => 1, 'martes' => 2, 'miercoles' => 3, 'jueves' => 4, 'viernes' => 5, 'sabado' => 6];
    $armar = function (int $d, int $m) use ($hoy) { $y = (int)date('Y', $hoy); if (!checkdate($m, $d, $y)) return null; $x = mktime(0, 0, 0, $m, $d, $y); if ($x > $hoy) $x = mktime(0, 0, 0, $m, $d, $y - 1); return $x; };
    if (preg_match('/\b(?:el )?(?:dia )?(\d{1,2}) de (' . implode('|', array_keys($meses)) . ')\b/', $t, $m) && ($x = $armar((int)$m[1], $meses[$m[2]]))) { $f = $x; $t = str_replace($m[0], ' ', $t); }
    elseif (preg_match('/\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b/', $t, $m) && ($x = $armar((int)$m[1], (int)$m[2]))) { $f = $x; $t = str_replace($m[0], ' ', $t); }
    elseif (preg_match('/\bel dia (\d{1,2})\b/', $t, $m)) {
        $d = (int)$m[1]; $mm = (int)date('n', $hoy);
        if ($d >= 1 && $d <= 31) { $x = $armar($d, $mm); if ($x === null || $d > (int)date('j', $hoy)) { $p = strtotime('first day of last month', $hoy); $x = checkdate((int)date('n', $p), $d, (int)date('Y', $p)) ? mktime(0, 0, 0, (int)date('n', $p), $d, (int)date('Y', $p)) : null; } if ($x) { $f = $x; $t = str_replace($m[0], ' ', $t); } }
    }
    elseif (preg_match('/\b(anteayer|antes de ayer|antier)\b/', $t, $m)) { $f = strtotime('-2 days', $hoy); $t = str_replace($m[0], ' ', $t); }
    elseif (preg_match('/\b(ayer|anoche)\b/', $t, $m)) { $f = strtotime('-1 day', $hoy); $t = str_replace($m[0], ' ', $t); }
    elseif (preg_match('/\b(?:el |este |el pasado |el ultimo )?(' . implode('|', array_keys($dias)) . ')(?: pasado)?\b/', $t, $m)) {
        $hd = (int)date('w', $hoy); $back = ($hd - $dias[$m[1]] + 7) % 7; if ($back === 0) $back = 7;
        $f = strtotime("-$back days", $hoy); $t = str_replace($m[0], ' ', $t);
    }
    elseif (preg_match('/\b(hoy|esta manana|esta tarde|recien)\b/', $t, $m)) { $t = str_replace($m[0], ' ', $t); }
    return date('Y-m-d', $f);
}

// Busca un nombre (lote, campo, insumo) en el texto: primero el nombre entero, después sus palabras distintivas
function cl_buscar(string $t, array $items, array $ignorar = []): ?array {
    $mejor = null; $largo = 0;
    foreach ($items as $it) {
        if (trim($it['nombre'] ?? '') === '') continue;
        $n = cl_normalizar($it['nombre']);
        if (preg_match('/(?<![\w])' . preg_quote($n, '/') . '(?![\w])/u', $t) && mb_strlen($n) > $largo) { $mejor = $it + ['_txt' => $n]; $largo = mb_strlen($n); }
    }
    if ($mejor) return $mejor;
    $cand = [];
    foreach ($items as $it) {
        $n = cl_normalizar($it['nombre'] ?? '');
        $pal = array_filter(preg_split('/[^\w]+/u', $n), fn($w) => mb_strlen($w) >= 4 && !in_array($w, array_merge(['lote', 'potrero', 'parcela', 'cuadro', 'campo', 'semilla', 'bolsa', 'vacuna', 'estancia', 'chacra'], $ignorar), true) && !preg_match('/^\d/', $w));
        $hits = array_filter($pal, fn($w) => preg_match('/\b' . preg_quote($w, '/') . '/u', $t));
        if ($hits) $cand[] = [count($hits), $it + ['_txt' => reset($hits)]];
    }
    if (!$cand) return null;
    usort($cand, fn($a, $b) => $b[0] <=> $a[0]);
    if (count($cand) > 1 && $cand[0][0] === $cand[1][0]) return null; // ambiguo: mejor preguntar
    return $cand[0][1];
}

// Cantidad + categoría ("30 novillos", "30 de los novillos"); si no hay número pegado, la categoría sola
function cl_hacienda_qty(string $t): array {
    $re = cl_cat_re();
    if (preg_match('/(\d+)\s+(?:(?:de\s+)?(?:las|los|mis|unas|unos|esas|esos)\s+)?(?:\w+\s+)?(' . $re . ')\b/', $t, $m)) return [(int)$m[1], cl_cat_de($m[2])];
    if (preg_match('/\b(' . $re . ')\s*:?\s*(\d+)\b/', $t, $m)) return [(int)$m[2], cl_cat_de($m[1])];
    if (preg_match('/\b(' . $re . ')\b/', $t, $m)) return [0, cl_cat_de($m[1])];
    return [0, ''];
}

function cl_primer_num(string $t): float { return preg_match('/(\d+(?:\.\d+)?)/', $t, $m) ? (float)$m[1] : 0; }

// Plata dicha: "$50000", "50000 pesos", "a 2500"
function cl_plata(string $t): float {
    if (preg_match('/\$\s?(\d+(?:\.\d+)?)/', $t, $m)) return (float)$m[1];
    if (preg_match('/(\d+(?:\.\d+)?)\s*(?:pesos|mangos)\b/', $t, $m)) return (float)$m[1];
    return 0;
}

function cl_actividad(string $t, bool $conLote): string {
    if (preg_match('/\b(veterinari|vacuna|hacienda|vacas?|terner|novill|toros?|rollos?|fardos?|balanceado|alimento|silo|sal mineral|manga|corral|aguada|bebedero|molino)/', $t)) return 'ganaderia';
    if ($conLote || preg_match('/\b(semilla|siembra|sembr|cosech|trill|pulveri|fumig|herbicida|glifosato|fertiliz|urea|fosfato|contratista|flete|acopio|cerealera|cosechadora|sembradora|soja|maiz|trigo|girasol|cebada|sorgo|granos?|cereal)/', $t)) return 'agricultura';
    return 'general';
}

// ---------------------------------------------------------------------------
// Entiende una frase (o una parte de la frase). $hac = hacienda actual por campo y categoría
// ---------------------------------------------------------------------------
function cl_una(string $frase, array $lotes, array $campos, array $insumos, array $hac = [], bool $sinTarea = false): array {
    $t = ' ' . cl_normalizar($frase) . ' ';
    $t = preg_replace('/\besta manana\b/', ' hoy ', $t);
    $t = preg_replace('/\b(?:a la|por la|de la|en la|de) manana\b/', ' ', $t); // "a la mañana" es la hora, no mañana
    // lo que se anuncia o lo que no pasó no es un dato ni una tarea: queda como nota
    $prediccion = preg_match('/\b(va a llover|van a llover|va a caer|va a helar|dice que|dicen que|pronostic\w*|anuncian|ojala|parece que)\b/', $t) || preg_match('/\bno\s+(?:llovio|llueve|cayo|cayeron|nacio|nacieron|se murio|vendi|vacune)\b/', $t);
    if (!$sinTarea && !$prediccion && cl_es_tarea($t)) return cl_tarea($frase, $t, $lotes, $campos, $insumos, $hac);
    $fecha = cl_fecha($t);
    $lote = cl_buscar($t, $lotes);
    if ($lote) $t = preg_replace('/(?:(?:en|al|del|de)\s+)?(?:el\s+)?' . preg_quote($lote['_txt'], '/') . '(?![\w])/u', ' §lote ', $t, 1);
    if (!$lote && preg_match('/\b(?:parcela|parcelas|lote|potrero|cuadro|chacra|piquete)\s+(?:n(?:umero|ro)?\s*)?(\d{1,3}|[a-h])\b/', $t, $m)) {
        $hit = array_values(array_filter($lotes, fn($l) => preg_match('/(?:^|\s)' . preg_quote($m[1], '/') . '$/', cl_normalizar($l['nombre']))));
        if (count($hit) === 1) { $lote = $hit[0] + ['_txt' => $m[1]]; $t = preg_replace('/(?:(?:en|al|del|de)\s+)?(?:el\s+|la\s+)?' . preg_quote($m[0], '/') . '/', ' §lote ', $t, 1); }
    }
    if (!$lote && preg_match('/\b(?:en el|al|del|el|en)\s+(\d{1,3}|[a-h])\b(?!\s*(?:de |mm|milimetros|kilos|kg|litros|lts|hectareas|has|ha\b|dias|%|terner|vac|novill|toro|cabezas|quintales|qq|toneladas|tn|rollos|fardos|animales|pesos|y medio))/', $t, $m)) {
        $hit = array_values(array_filter($lotes, fn($l) => preg_match('/\s' . preg_quote($m[1], '/') . '$/', cl_normalizar($l['nombre']))));
        if (count($hit) === 1) { $lote = $hit[0] + ['_txt' => $m[1]]; $t = str_replace($m[0], ' §lote ', $t); }
    }
    $campo = cl_buscar($t, $campos);
    if ($campo) $t = preg_replace('/(?:(?:en|de)\s+)?(?:la\s+|el\s+)?' . preg_quote($campo['_txt'], '/') . '/u', ' §campo ', $t, 1);
    if (!$campo && !$lote && count($campos) === 1) $campo = $campos[0];
    $campoId = $lote['campo_id'] ?? ($campo['id'] ?? '');
    // hectáreas dichas ("en 80 hectáreas"), aparte de las dosis "por hectárea"
    $ha = 0;
    if (preg_match('/(\d+(?:\.\d+)?)\s*(?:hectareas|has|ha)\b(?!\s*(?:de rinde))/', $t, $m) && !preg_match('/por\s*$/', substr($t, 0, strpos($t, $m[0])))) { $ha = (float)$m[1]; $t = str_replace($m[0], ' §ha ', $t); }
    $futuro = (bool)$prediccion;
    $base = ['fecha' => $fecha, 'lote_id' => $lote['id'] ?? '', 'campo_id' => $campoId, 'nota' => campo_t($frase, 300)];
    if ($ha > 0) $base['ha'] = $ha;
    $tiene = fn($re) => (bool)preg_match($re, $t);
    if ($futuro) return $base + ['tipo' => 'nota'];
    $catRe = cl_cat_re();
    [$q, $cat] = cl_hacienda_qty($t);
    // "todas las vacas", "todo el rodeo": la cantidad que hay en el campo
    $todas = function (string $c) use ($t, $hac, $campoId) {
        if (!preg_match('/\b(todas|todos|todo el rodeo|toda la hacienda|el rodeo entero)\b/', $t) && !($c !== '' && preg_match('/\b(?:los|las|mis)\s+(?:\w+\s+)?(?:' . CL_CATS[$c] . ')\b/', $t) && !preg_match('/\d/', preg_replace('/§\w+/', '', $t)))) return 0;
        $h = $campoId !== '' ? ($hac[$campoId] ?? []) : (count($hac) === 1 ? reset($hac) : []);
        return $c !== '' ? (int)($h[$c] ?? 0) : (int)array_sum($h);
    };
    $kilosPrecio = function (int $cant) use ($t) {
        $kg = 0; $precio = 0;
        if (preg_match('/(\d+(?:\.\d+)?)\s*(?:kilos|kgs?|kg)\b/', $t, $m)) {
            $kg = (float)$m[1];
            $porCabeza = preg_match('/(?:de|con|promedio|promedio de|cada un[oa]|por cabeza)\s*' . preg_quote($m[0], '/') . '|' . preg_quote($m[0], '/') . '\s*(?:de\s+)?(?:promedio|cada un[oa]|por cabeza|por animal|c\/u)/', $t);
            if ($porCabeza || ($cant > 0 && $kg < 1500 && !preg_match('/en total|totales/', $t))) $kg = $kg * max(1, $cant);
        }
        if (preg_match('/(?:a|por|en)?\s*\$?\s?(\d+(?:\.\d+)?)\s*(?:pesos\s*)?(?:el|por|x)\s*(?:kilo|kg)\b/', $t, $m) || preg_match('/(?:kilo|kg)\s*(?:a|en)\s*\$?\s?(\d+(?:\.\d+)?)/', $t, $m)) {
            if ($kg > 0) $precio = (float)$m[1] * $kg;
        } elseif (preg_match('/\$?\s?(\d+(?:\.\d+)?)\s*(?:pesos\s*)?(?:por cabeza|cada un[oa]|cada 1|c\/u|por animal|la cabeza)/', $t, $m)) {
            $precio = (float)$m[1] * max(1, $cant);
        } elseif (preg_match('/(?:por|en|total(?: de)?|a)\s*\$\s?(\d+(?:\.\d+)?)|\$\s?(\d+(?:\.\d+)?)|(?:por|en)\s+(\d{5,})\b/', $t, $m)) {
            $precio = (float)($m[1] ?: ($m[2] ?? '') ?: ($m[3] ?? 0));
        }
        return [$kg, $precio];
    };
    $compraIns = function () use ($t, $insumos, $base) {
        $ins = cl_buscar($t, $insumos);
        if ($ins && preg_match('/(\d+(?:\.\d+)?)\s*(?:litros|lts|l|kilos|kg|kgs|bolsas?|dosis|rollos?|unidades|bidones?|toneladas|tn)\b/', $t, $m)) {
            $cant = (float)$m[1]; if (preg_match('/toneladas|\btn\b/', $m[0]) && in_array(mb_strtolower($ins['unidad']), ['kg', 'kilos'], true)) $cant *= 1000;
            $pu = 0;
            if ((preg_match('/\ba\s+\$?\s?(\d+(?:\.\d+)?)/', $t, $m2) || preg_match('/\$\s?(\d+(?:\.\d+)?)\s*(?:pesos\s*)?(?:el|cada|por|la|c\/u|x)\b/', $t, $m2) || preg_match('/(\d+(?:\.\d+)?)\s*(?:pesos\s*)?(?:el|cada|por|la|c\/u|x)\s*(?:litro|kilo|kg|bolsa|dosis|rollo|unidad|bidon)\b/', $t, $m2)) && (float)$m2[1] !== $cant) $pu = (float)$m2[1];
            elseif (preg_match('/(?:por|en|total)\s*\$?\s?(\d{4,})/', $t, $m2)) $pu = $cant > 0 ? round((float)$m2[1] / $cant, 2) : 0;
            $prov = preg_match('/\b(?:en|a)\s+(?:la\s+|el\s+)?((?:agronomia|cooperativa|coope|semillero|acopio|veterinaria|estacion de servicio|ypf|shell|axion|corralon)(?:\s+[a-z]+){0,2})/', $t, $m3) ? campo_t(ucfirst($m3[1]), 60) : '';
            return $base + ['tipo' => 'compra_insumo', 'insumo_id' => $ins['id'], 'cantidad' => $cant, 'precio_unit' => $pu, 'proveedor' => $prov];
        }
        return null;
    };
    $contraparte = function () use ($t) { return preg_match('/\b((?:remate|feria|frigorifico|consignataria|matadero)(?:\s+(?!a\b|por\b|en\b|de\s+\d)[a-z]+){0,3})/', $t, $m) ? campo_t(ucfirst(trim($m[1])), 60) : ''; };
    $dinero = '/^\s*(pague|pagamos|gaste|gastamos|abone|me cobraron|cobre|cobramos|me pagaron|me depositaron|me liquidaron|liquidaron|entro|entraron)\b/';

    $leerPlata = function () use ($t, $tiene, $base, $frase, $lote) {
        $monto = cl_plata($t) ?: (preg_match('/(?:pague|pagamos|gaste|gastamos|gastaron|abone|cobraron|cobre|cobramos|pagaron|depositaron|liquidaron|entro|entraron|salio|costo|gasto|ingreso|vendi|vendimos|vendieron|pago)\D{0,25}?(\d+(?:\.\d+)?)/', $t, $m) ? (float)$m[1] : 0);
        if ($monto <= 0) return null;
        $ing = $tiene('/\b(cobre|cobramos|me pagaron|me depositaron|me liquidaron|liquidaron|liquidacion|entro|entraron|ingreso|ingresaron|vendi|vendimos|vendieron|me pago|nos pago|nos pagaron)\b/') && !$tiene('/\b(pague|pagamos|gaste|gastamos|abone|me cobraron)\b/');
        $conc = preg_replace(['/§lote|§campo|§ha/', '/\$?\s?\d+(?:\.\d+)?\s*(?:pesos|mangos)?/', '/\b(pague|pagamos|gaste|gastamos|gastaron|se|abone|me|cobraron|cobre|cobramos|pagaron|depositaron|liquidaron|entro|entraron|plata|salio|costo|un|una|gasto|ingreso|vendi|vendimos|vendieron|de|del|en|por|al|a|el|la|los|las|lo|fue|total|que)\b/', '/\s+/'], ' ', $t);
        $conc = trim($conc);
        $usd = $tiene('/\b(dolares|dolar|usd|u\$s|verdes)\b/');
        if ($ing && ($cli = cl_buscar($t, cl_clientes(), ['senor', 'senora', 'campo']))) { $r = $base + ['tipo' => 'cobro', 'cliente_id' => $cli['id'], 'monto' => $monto, 'moneda' => $usd ? 'USD' : 'ARS']; unset($r['lote_id']); $r['campo_id'] = ''; return $r; }
        $r = $base + ['tipo' => $ing ? 'ingreso' : 'gasto', 'monto' => $usd ? 0 : $monto, 'concepto' => campo_t(ucfirst($conc ?: ($ing ? 'Ingreso' : 'Gasto')), 80), 'actividad' => cl_actividad($t, (bool)$lote)];
        if ($usd) $r['nota'] = campo_t($frase . ' (en dólares: pasalo a pesos)', 300);
        return $r;
    };
    // ---- primero lo de plata cuando la frase arranca con eso ("pagué...", "cobré...")
    if (preg_match('/^\s*(pague|pagamos|gaste|gastamos|abone|me cobraron|cobre|cobramos|me pagaron|me depositaron|me liquidaron|liquidaron)\b/', $t)) {
        $r = $leerPlata(); if ($r) return $r;
        return $base + ['tipo' => 'gasto', 'concepto' => campo_t(ucfirst(trim(preg_replace('/^\s*\w+\s*/', '', $t))), 80)];
    }

    // ---- compra al galpón dicha primero ("compré 300 dosis de vacuna aftosa")
    if (!$cat && preg_match('/^\s*(compr\w*|traje|trajimos|llego|llegaron|recibi|recibimos)\b/', $t) && ($r = $compraIns())) return $r;
    // ---- caravanas ("caravaneé 40 terneros", "del 1001 al 1040")
    if ($tiene('/caravan/')) {
        $r = $base + ['tipo' => 'caravanas'];
        if (preg_match('/del?\s+(?:numero\s+)?(\d+)\s+(?:al|hasta(?: el)?)\s+(\d+)/', $t, $m)) { $r['desde'] = $m[1]; $r['hasta'] = $m[2]; $t = str_replace($m[0], ' ', $t); if ((int)$m[2] >= (int)$m[1]) $r['cantidad'] = (int)$m[2] - (int)$m[1] + 1; }
        [$q2] = cl_hacienda_qty($t); $n = $q2 ?: (int)cl_primer_num($t);
        if ($n > 0) $r['cantidad'] = $n; elseif (empty($r['cantidad'])) $r['cantidad'] = $todas($cat);
        return $r;
    }
    // ---- muertes ("se murieron 2 terneros por diarrea", "apareció una vaca muerta")
    if ($tiene('/\b(muri[oe]\w*|muert[oa]s?|muertes?|mortandad|se me (?:fue|fueron)|se nos (?:fue|fueron)|perdi(?:mos)?|cuere(?:e|amos)|carnee)\b/') && ($cat || $tiene('/\b(animal|animales|cabezas?)\b/'))) {
        $causa = preg_match('/\b(?:de|por|con)\s+((?!\d)[a-z ]{3,40}?)\s*$/', trim($t), $m) && !preg_match('/§|' . $catRe . '/', $m[1]) ? campo_t(ucfirst(trim($m[1])), 60) : '';
        return $base + ['tipo' => 'hacienda', 'mov' => 'muerte', 'cantidad' => $q ?: max(1, (int)cl_primer_num($t)), 'categoria' => $cat, 'causa' => $causa];
    }
    // ---- nacimientos ("tuve 25 nacimientos", "parieron 12 vacas", "nacieron 13 machos")
    if ($tiene('/\b(naci(?:eron|o|miento|mientos|da|das|do|dos)|pari(?:eron|o|cion|ciones|endo)|parto|partos)\b|nuev[oa]s terner|terner[oa]s nuev[oa]s/')) {
        $n = $q ?: (int)cl_primer_num($t);
        $c = ($tiene('/\b(ternera|terneras|hembra|hembras|hembrita|hembritas)\b/') && !$tiene('/\b(ternero|terneros|macho|machos|machito|machitos)\b/')) ? 'terneras' : 'terneros';
        if (!$n && $tiene('/\bmellizo/')) $n = 2;
        if (!$q && preg_match('/(\d+)\s+(?:hembras?|hembritas?|machos?|machitos?)\b/', $t, $mm)) $n = (int)$mm[1];
        return $base + ['tipo' => 'hacienda', 'mov' => 'nacimiento', 'cantidad' => $n, 'categoria' => $c];
    }
    // ---- destete
    if ($tiene('/\bdestet/')) return $base + ['tipo' => 'hacienda', 'mov' => 'destete', 'cantidad' => $q ?: (int)cl_primer_num($t) ?: $todas($cat ?: 'terneros'), 'categoria' => $cat ?: 'terneros'];
    // ---- sanidad ("vacuné 200 vacas contra aftosa", "desparasité los terneros", "hicimos tacto")
    $SAN = ['aftosa' => 'Aftosa', 'brucel' => 'Brucelosis', 'sangr' => 'Sangrado (brucelosis)', 'carbunc' => 'Carbunclo', 'mancha' => 'Mancha y gangrena', 'clostrid' => 'Clostridiales', 'queratoconjuntivitis' => 'Queratoconjuntivitis',
        'ibr' => 'Reproductiva (IBR/DVB)', 'dvb' => 'Reproductiva (IBR/DVB)', 'reproductiva' => 'Reproductiva (IBR/DVB)', 'lepto' => 'Leptospirosis', 'tact' => 'Tacto', 'desparasit' => 'Desparasitación', 'ivermectina' => 'Desparasitación (ivermectina)',
        'doramectina' => 'Desparasitación (doramectina)', 'antiparasit' => 'Desparasitación', 'levamisol' => 'Desparasitación', 'albendazol' => 'Desparasitación', 'garrapata' => 'Baño garrapata', 'bane' => 'Baño', 'banamos' => 'Baño', 'mosca' => 'Mosca de los cuernos',
        'vitamin' => 'Vitaminas', 'cobre' => 'Cobre', 'castr' => 'Castración', 'cape' => 'Castración', 'capamos' => 'Castración', 'descorn' => 'Descornado', 'raspaje' => 'Raspaje de toros', 'bichera' => 'Curación de bichera', 'neumonia' => 'Neumonía', 'diarrea' => 'Diarrea'];
    if ($tiene('/\b(vacun(?:e|amos|aron|o|acion|ar|ando)|desparasit\w*|sangr(?:e|amos|ado|aron)|dosifi(?:c|qu)\w*|tact(?:e|amos|o|aron)|inyect\w*|cure|curamos|bane|banamos|castr\w*|cape|capamos|descorn\w*|raspaje|ivermectina|doramectina|antiparasit\w*|aftosa|brucelosis|carbunclo|queratoconjuntivitis|bichera|vitamin\w*|le (?:di|dimos|pusimos|puse))\b/') && ($cat || $tiene('/\b(animal|animales|cabezas?|hacienda|rodeo|todas|todos)\b/') || $tiene('/\b(vacun|desparasit|aftosa|brucel|tact|sangr)/'))) {
        $trs = []; foreach ($SAN as $k => $v) if (preg_match('/\b' . $k . '/', $t)) { foreach ($trs as $i => $x) { if (str_starts_with($v, $x)) { $trs[$i] = $v; continue 2; } if (str_starts_with($x, $v)) continue 2; } $trs[] = $v; }
        $vacunas = ['Aftosa', 'Brucelosis', 'Carbunclo', 'Mancha y gangrena', 'Clostridiales', 'Queratoconjuntivitis', 'Reproductiva (IBR/DVB)', 'Leptospirosis'];
        if ($tiene('/vacun/') && !array_intersect($trs, $vacunas)) array_unshift($trs, 'Vacunación');
        $tr = implode(' + ', $trs);
        if ($tr === '') $tr = $tiene('/vacun/') ? 'Vacunación' : 'Tratamiento';
        $cab = $q ?: ($todas($cat) ?: (int)cl_primer_num(preg_replace('/\b(?:dosis|ml|cc)\b.*/', '', $t)));
        $r = $base + ['tipo' => 'sanidad', 'tratamiento' => campo_t($tr, 60), 'cabezas' => $cab, 'categoria' => $cat];
        $ins = cl_buscar($t, array_values(array_filter($insumos, fn($i) => ($i['tipo'] ?? '') === 'veterinario')), ['dosis']);
        if ($ins && $cab > 0 && in_array(mb_strtolower($ins['unidad'] ?? ''), ['dosis', 'dosis.'], true)) { $r['insumo_id'] = $ins['id']; $r['cantidad_insumo'] = $cab; }
        return $r;
    }
    // ---- cambio de categoría ("pasé 20 terneras a vaquillonas")
    if (preg_match('/(\d+)\s+(?:\w+\s+)?(' . $catRe . ')\b.*?\b(?:a|para|pasan a|pasaron a|como)\s+(' . $catRe . ')\b/', $t, $m) && $tiene('/\b(pase|pasamos|pasaron|pasan|paso|cambie|cambiamos|recategoriz\w*|las hice|los hice|quedan como)\b/') && cl_cat_de($m[2]) !== cl_cat_de($m[3]))
        return $base + ['tipo' => 'hacienda', 'mov' => 'cambio', 'cantidad' => (int)$m[1], 'categoria' => cl_cat_de($m[2]), 'a_categoria' => cl_cat_de($m[3])];
    // ---- pastoreo ("metí 100 vacas al lote 3 por 20 días")
    if ($lote && ($cat || $tiene('/\b(animales|cabezas|hacienda|rodeo)\b/')) && $tiene('/\b(meti|metimos|entre|entraron|entramos|largue|largamos|eche|echamos|movi|movimos|pastore\w*|pastan|pastando|lleve|llevamos|pase|pasamos|encerre|encerramos|estan en|comiendo)\b/')) {
        $dias = preg_match('/(\d+)\s*dias?\b/', $t, $m) ? (int)$m[1] : (preg_match('/una semana/', $t) ? 7 : (preg_match('/(\d+)\s*semanas?/', $t, $m2) ? 7 * (int)$m2[1] : 0));
        $cab = preg_match('/(\d+)\s+(?:\w+\s+)?(?:' . $catRe . '|animales|cabezas)\b/', $t, $m) ? (int)$m[1] : $todas($cat);
        if (!$cab && $cat) { $tt = $t; $t2 = preg_replace('/\d+\s*(?:dias?|semanas?)\b/', '', $tt); $cab = (function () use ($t2, $hac, $campoId, $cat) { if (!preg_match('/\b(?:los|las|mis|todas|todos)\s+(?:\w+\s+)?(?:' . CL_CATS[$cat] . ')\b/', $t2)) return 0; $h = $campoId !== '' ? ($hac[$campoId] ?? []) : []; return (int)($h[$cat] ?? 0); })(); }
        return $base + ['tipo' => 'pastoreo', 'cabezas' => $cab, 'dias' => $dias];
    }
    // ---- venta y compra de hacienda
    if ($cat && $tiene('/\b(vend\w*|venta|cargue|cargamos|salieron|mande al remate|mandamos|remate|consigne)\b/')) {
        $n = $q ?: $todas($cat); [$kg, $precio] = $kilosPrecio($n);
        return $base + ['tipo' => 'hacienda', 'mov' => 'venta', 'cantidad' => $n, 'categoria' => $cat, 'kg' => $kg, 'precio' => $precio, 'contraparte' => $contraparte()];
    }
    if ($cat && $tiene('/\b(compr\w*|entraron|llegaron|ingresaron|trajimos|traje|recibi|recibimos)\b/')) {
        [$kg, $precio] = $kilosPrecio($q);
        return $base + ['tipo' => 'hacienda', 'mov' => 'compra', 'cantidad' => $q, 'categoria' => $cat, 'kg' => $kg, 'precio' => $precio, 'contraparte' => $contraparte()];
    }
    // ---- recuento ("conté 180 vacas", "tengo 35 terneros", "quedan 60 novillitos")
    if ($cat && $q > 0 && $tiene('/\b(conte|contamos|recuento|conteo|hay|tengo|tenemos|quedan|quedaron|quedo|son|rodeo de|recont\w*)\b/'))
        return $base + ['tipo' => 'hacienda', 'mov' => 'recuento', 'cantidad' => $q, 'categoria' => $cat];

    // ---- trabajo para un cliente (siembra, fumigación, cosecha... para otro)
    $cultivoS = ''; foreach (CL_CULTIVOS as $k => $v) if (preg_match('/\b' . $k . '\b/', $t)) { $cultivoS = $v; break; }
    if (!$lote && ($r = cl_servicio($t, $base, $insumos, $cultivoS, (float)$ha))) return $r;

    // ---- lluvia ("llovió 40", "cayeron 25 mm", "el pluviómetro marcó 12 y medio")
    if (!$cat && $tiene('/(llov|lluvia|cayeron|cayo|garu|chaparron|tormenta|granizo|piedra|pluviometro|milimetros|\bmm\b|\bagua\b)/')) {
        if (preg_match('/(\d+(?:\.\d+)?)\s*(?:mm|milimetros|milimetro)\b/', $t, $m) || preg_match('/(?:llov\w*|lluvia\w*|cayeron|cayo|garu\w*|chaparron|tormenta|pluviometro\w*|marco|agua)\D{0,18}?(\d+(?:\.\d+)?)(?!\s*(?:litros|lts|hectareas|dias|cabezas|piedra|piedras|granizo|vez|rato|horas?|semanas?))/', $t, $m) || preg_match('/(\d+(?:\.\d+)?)\s*(?:de\s+)?(?:agua|lluvia)\b/', $t, $m)) {
            $r = $base + ['tipo' => 'lluvia', 'mm' => (float)$m[1]];
            if ($tiene('/granizo|piedra/')) $r['nota'] = campo_t($frase . ' (con piedra)', 300);
            return $r;
        }
        if ($tiene('/llov|lluvia/')) return $base + ['tipo' => 'lluvia', 'mm' => 0];
    }
    // ---- cosecha ("cosechamos el lote 2: 320 toneladas", "la soja rindió 35 quintales")
    $cultivo = ''; foreach (CL_CULTIVOS as $k => $v) if (preg_match('/\b' . $k . '\b/', $t)) { $cultivo = $v; break; }
    if ($tiene('/\b(cosech\w*|trill\w*|levant(?:e|amos|aron) (?:el|la|los)|rindi\w*|rinde|rendimiento|rendio|dio \d+ (?:quintales|qq))/')) {
        $haL = $ha ?: (float)($lote['ha'] ?? 0); $tn = 0;
        if (preg_match('/(\d+(?:\.\d+)?)\s*(?:toneladas|tn|ton|tt)\b/', $t, $m)) $tn = (float)$m[1];
        elseif (preg_match('/(\d+(?:\.\d+)?)\s*(?:quintales|qq)\b/', $t, $m)) { $v = (float)$m[1]; $tn = ($v < 150 || $tiene('/por (?:hectarea|ha)|rindi|rinde|promedio|de rinde/')) ? ($haL > 0 ? $v * 0.1 * $haL : 0) : $v / 10; }
        elseif (preg_match('/(\d+(?:\.\d+)?)\s*(?:kilos|kgs?|kg)\b/', $t, $m)) { $v = (float)$m[1]; $tn = $tiene('/por (?:hectarea|ha)|rindi|rinde|promedio/') ? ($haL > 0 ? $v * $haL / 1000 : 0) : $v / 1000; }
        $dest = preg_match('/\b(?:a la|al|a|en)\s+((?:cooperativa|acopio|silo ?bolsa|silobolsas?|silo|puerto|planta|cerealera|molino)(?:\s+[a-z]+){0,2})/', $t, $m) ? campo_t(ucfirst($m[1]), 60) : '';
        $r = $base + ['tipo' => 'cosecha', 'tn' => round($tn, 3), 'destino' => $dest];
        if ($cultivo) $r['cultivo'] = $cultivo;
        return $r;
    }
    // ---- siembra ("sembré soja en el lote 1", "terminamos la siembra de maíz")
    if ($tiene('/\b(sembr\w*|siembra|resembr\w*)\b/')) {
        $r = $base + ['tipo' => 'siembra', 'cultivo' => $cultivo];
        if (preg_match('/(\d+(?:\.\d+)?)\s*(?:kilos|kg|kgs)\s*(?:por|x|\/)\s*(?:hectarea|ha)\b/', $t, $m)) $r['densidad'] = $m[1] . ' kg/ha';
        elseif (preg_match('/(\d+(?:\.\d+)?)\s*(?:plantas|semillas)\s*(?:por|x|\/)\s*(?:hectarea|ha|metro)/', $t, $m)) $r['densidad'] = $m[0];
        if (preg_match('/\b(?:de segunda|segunda)\b/', $t) && $cultivo) $r['cultivo'] = $cultivo . ' de segunda';
        cl_semilla($t, $insumos, $r);
        return $r;
    }
    // ---- aplicación y fertilización ("pulvericé el lote 2 con 2 litros de glifosato y medio de atrazina")
    $esFert = $tiene('/\b(fertili(?:z|c)\w*|urea|fosfato|nitrogeno|\bmap\b|\bdap\b|uan|tiré urea|eche urea)/');
    if ($esFert || $tiene('/\b(pulveri\w*|fumig\w*|apli(?:c|qu)\w*|curacion|cure el|curamos el|tire|tiramos|eche|echamos|barbecho|herbicida|insecticida|fungicida|mosquito|mochila)\b/')) {
        $prods = cl_productos($t, $insumos);
        $tieneFertIns = false; foreach ($prods as $p) foreach ($insumos as $i) if ($i['id'] === $p['insumo_id'] && ($i['tipo'] ?? '') === 'fertilizante') $tieneFertIns = true;
        if ($prods || $tiene('/\b(pulveri|fumig|apli(?:c|qu)|fertili(?:z|c)|barbecho)/')) {
            $r = $base + ['tipo' => ($esFert || $tieneFertIns) ? 'fertilizacion' : 'aplicacion', 'productos' => $prods];
            if (preg_match('/\breceta\s*(?:n(?:umero|ro)?\.?\s*)?([a-z0-9-]+)/', $t, $m)) $r['receta'] = strtoupper($m[1]);
            return $r;
        }
    }
    // ---- labores ("pasé la rastra en el lote 4", "hicimos rollos en el 3")
    $LAB = ['rastra' => 'Rastra', 'rastre' => 'Rastra', 'disco' => 'Disco', 'disque' => 'Disco', 'cincel' => 'Cincel', 'rolo' => 'Rolo', 'arado' => 'Arado', 'are\b' => 'Arado', 'aramos' => 'Arado', 'rollo' => 'Rollos', 'enrolle' => 'Rollos', 'fardo' => 'Fardos', 'enfard' => 'Fardos',
        'corte' => 'Corte', 'cortamos' => 'Corte', 'desmalez' => 'Desmalezado', 'pique' => 'Picado', 'picado' => 'Picado', 'picamos' => 'Picado', 'embols' => 'Embolsado', 'cultivador' => 'Cultivador', 'escardill' => 'Escardillo',
        'nivel' => 'Nivelación', 'hilerad' => 'Hilerado', 'hilere' => 'Hilerado', 'vibrocultivador' => 'Vibrocultivador', 'subsol' => 'Subsolado', 'quema' => 'Quema', 'desmont' => 'Desmonte', 'trituradora' => 'Trituradora', 'desmenuz' => 'Trituradora'];
    $esCompra = (bool)preg_match('/^\s*(compr\w*|traje|trajimos|llego|llegaron|recibi|recibimos)\b/', $t);
    if (!$esCompra) foreach ($LAB as $k => $v) if (preg_match('/\b' . $k . '/', $t)) {
        $lab = $v; if ($v === 'Corte' && $cultivo) $lab = 'Corte de ' . mb_strtolower($cultivo); if (in_array($v, ['Rollos', 'Fardos'], true) && preg_match('/(\d+)\s*(?:rollos|fardos)/', $t, $m)) $lab .= ' (' . $m[1] . ')';
        return $base + ['tipo' => 'labor', 'labor' => $lab];
    }
    // ---- compra de insumos al galpón ("compré 200 litros de glifosato a 8500")
    if ($tiene('/\b(compr\w*|traje|trajimos|llego|llegaron|entraron|recibi|recibimos|cargue|cargamos)\b/') && ($r = $compraIns())) return $r;
    // ---- venta de granos ("vendí 100 toneladas de soja a 350 dólares")
    if ($tiene('/\b(vend\w*|venta)\b/') && preg_match('/(\d+(?:\.\d+)?)\s*(toneladas|tn|ton|quintales|qq|kilos|kg)\b/', $t, $m)) {
        $cant = (float)$m[1]; $tn = in_array($m[2], ['quintales', 'qq'], true) ? $cant / 10 : (in_array($m[2], ['kilos', 'kg'], true) ? $cant / 1000 : $cant);
        $usd = $tiene('/\b(dolares|dolar|usd|u\$s|verdes)\b/'); $monto = 0;
        if (preg_match('/\ba\s+\$?\s?(\d+(?:\.\d+)?)/', $t, $m2)) $monto = (float)$m2[1] * ($tiene('/(?:la|por|x)\s*(?:tonelada|tn)/') || (float)$m2[1] < 2000000 ? $tn : 1);
        if (preg_match('/(?:por|en|total)\s*\$?\s?(\d{6,})/', $t, $m2)) $monto = (float)$m2[1];
        $r = $base + ['tipo' => 'ingreso', 'monto' => $usd ? 0 : round($monto, 2), 'concepto' => campo_t('Venta de ' . rtrim(rtrim(number_format($tn, 2, ',', '.'), '0'), ',') . ' tn' . ($cultivo ? ' de ' . mb_strtolower($cultivo) : ''), 80), 'actividad' => 'agricultura'];
        if ($usd) $r['nota'] = campo_t($frase . ' (en dólares: pasalo a pesos)', 300);
        return $r;
    }
    if ($esCompra && preg_match('/(\d+(?:\.\d+)?)\s*(?:litros|lts|kilos|kg|kgs|bolsas?|dosis|rollos?|fardos?|bidones?|toneladas|tn|unidades)\b/', $t, $m) && ($n = (float)$m[1]) > 0) return $base + ['tipo' => 'compra_insumo', 'cantidad' => $n];
    // ---- plata dicha en otro orden ("se gastaron 50 mil en gasoil", "la vacuna salió 200 mil")
    if ($tiene('/\b(pague|pagamos|gaste|gastamos|gastaron|abone|cobre|cobramos|pagaron|depositaron|liquidaron|salio|costo|gasto|ingreso|factura|vendi|vendimos|vendieron|me pago|nos pago)\b/') && (cl_plata($t) > 0 || preg_match('/\d{4,}/', $t)) && ($r = $leerPlata())) return $r;

    return $base + ['tipo' => 'nota'];
}

// Productos de una aplicación: cada insumo del galpón nombrado con su dosis por hectárea
function cl_productos(string $t, array $insumos): array {
    $out = []; $usados = [];
    $partes = preg_split('/\s*(?:,|\by\b|\bmas\b|\bcon\b|\+)\s*/', $t);
    foreach ($partes as $p) {
        if ($out && $out[count($out) - 1]['dosis'] <= 0 && !cl_buscar($p, $insumos) && preg_match('/(\d+(?:\.\d+)?)\s*(?:litros|litro|lts|l|cc|kilos|kilo|kg|kgs)\b/', $p, $m)) { $out[count($out) - 1]['dosis'] = (float)$m[1]; continue; }
        $ins = cl_buscar($p, array_values(array_filter($insumos, fn($i) => !in_array($i['id'], $usados, true) && in_array($i['tipo'] ?? '', ['agroquimico', 'fertilizante', 'otro', 'semilla'], true))));
        if (!$ins) continue;
        $dosis = 0;
        if (preg_match('/(\d+(?:\.\d+)?)\s*(litros|litro|lts|l|cc|kilos|kilo|kg|kgs|gramos|gramo|gr|g)\b/', $p, $m)) { $dosis = (float)$m[1]; $u = mb_strtolower($ins['unidad']); if (in_array($m[2], ['cc'], true) && in_array($u, ['l', 'litros', 'lt'], true)) $dosis /= 1000; if (in_array($m[2], ['gramos', 'gramo', 'gr', 'g'], true) && in_array($u, ['kg', 'kilos'], true)) $dosis /= 1000; }
        elseif (preg_match('/(\d+(?:\.\d+)?)/', $p, $m)) $dosis = (float)$m[1];
        elseif (preg_match('/\bmedio\b/', $p)) $dosis = 0.5;
        $usados[] = $ins['id'];
        $out[] = ['insumo_id' => $ins['id'], 'dosis' => $dosis];
    }
    return $out;
}

// ---------------------------------------------------------------------------
// Una frase con varias cosas: "nacieron 13 terneros y 12 terneras", "llovió 40 en La Esperanza y 25 en El Ombú"
// ---------------------------------------------------------------------------
function campo_entender_todo(string $txt, array $lotes, array $campos, array $insumos, array $hac = []): array {
    $norm = cl_normalizar($txt);
    // se corta por punto o punto y coma siempre; por coma o "y" solo si de los dos lados hay números
    $nombres = array_filter(array_map(fn($x) => cl_normalizar($x['nombre'] ?? ''), array_merge($lotes, $campos, $insumos)));
    usort($nombres, fn($a, $b) => mb_strlen($b) <=> mb_strlen($a));
    $conNum = function (string $p) use ($nombres) { foreach ($nombres as $n) $p = preg_replace('/(?<![\w])' . preg_quote($n, '/') . '(?![\w])/u', ' ', $p); return (bool)preg_match('/\d/', $p); };
    $trozos = [];
    foreach (preg_split('/\s*[.;]\s+|\s*\.\s*$/', $norm) as $s) {
        $s = trim($s); if ($s === '') continue;
        $sub = preg_split('/\s*(?:,|\by\b|\btambien\b|\bademas\b|\bdespues\b|\bluego\b)\s*/', $s);
        $acc = '';
        foreach ($sub as $i => $p) {
            $p = trim($p); if ($p === '') continue;
            if ($acc === '') { $acc = $p; continue; }
            $tA = $tP = '';
            if (!($conNum($acc) && $conNum($p))) { $tA = cl_una($acc, $lotes, $campos, $insumos, $hac)['tipo']; $tP = cl_una($p, $lotes, $campos, $insumos, $hac)['tipo']; }
            if (($conNum($acc) && $conNum($p)) || ($tA !== 'nota' && $tP !== 'nota' && $tA !== $tP)) { $trozos[] = $acc; $acc = $p; }
            else $acc .= ' y ' . $p;
        }
        if ($acc !== '') $trozos[] = $acc;
    }
    if (!$trozos) return [cl_una($txt, $lotes, $campos, $insumos, $hac)];
    $verbo = ['lluvia' => 'llovio', 'caravanas' => 'caravanee'];
    $movs = ['nacimiento' => 'nacieron', 'muerte' => 'se murieron', 'venta' => 'vendi', 'compra' => 'compre', 'destete' => 'destete', 'recuento' => 'conte'];
    $res = []; $txts = [];
    foreach ($trozos as $tz) {
        $r = cl_una(count($trozos) === 1 ? $txt : $tz, $lotes, $campos, $insumos, $hac);
        $prev = $res ? $res[count($res) - 1] : null;
        $agro = ['siembra', 'cosecha', 'aplicacion', 'fertilizacion', 'labor', 'pastoreo'];
        $mismoLote = $prev && in_array($r['tipo'], $agro, true) && $r['tipo'] === $prev['tipo'] && empty($r['lote_id']);
        if (($r['tipo'] !== 'nota' && !$mismoLote) || !$prev) { $res[] = $r; $txts[] = $tz; continue; }
        // sin verbo propio: hereda lo que se venía diciendo ("... y 12 terneras", "... y 25 en El Ombú")
        $pref = $verbo[$prev['tipo']] ?? ($prev['tipo'] === 'hacienda' ? ($movs[$prev['mov']] ?? '') : ($prev['tipo'] === 'sanidad' ? 'vacune ' . mb_strtolower($prev['tratamiento']) : ''));
        if ($pref !== '') {
            $r2 = cl_una($pref . ' ' . $tz, $lotes, $campos, $insumos, $hac);
            $clave = ['lluvia' => 'mm', 'hacienda' => 'cantidad', 'sanidad' => 'cabezas', 'caravanas' => 'cantidad'][$r2['tipo']] ?? '';
            $ok = $r2['tipo'] === $prev['tipo'] && ($clave === '' || (float)($r2[$clave] ?? 0) > 0) && ($r2['tipo'] !== 'hacienda' || (($r2['mov'] ?? '') === ($prev['mov'] ?? '') && preg_match('/' . cl_cat_re() . '|\b(hembras?|machos?|hembritas?|machitos?)\b/', $tz)));
            if ($ok) {
                if (empty($r2['lote_id']) && empty($r2['campo_id']) && $r2['tipo'] !== 'lluvia') $r2['campo_id'] = $prev['campo_id'] ?? '';
                if ($r2['fecha'] === date('Y-m-d')) $r2['fecha'] = $prev['fecha'];
                $res[] = $r2; $txts[] = $tz; continue;
            }
        }
        // si no, es un detalle de lo anterior (kilos, precio, causa...): se vuelve a leer todo junto
        $txts[count($txts) - 1] .= ', ' . $tz;
        $res[count($res) - 1] = cl_una($txts[count($txts) - 1], $lotes, $campos, $insumos, $hac);
    }
    // una parte suelta sin sentido (ej. "cayó piedra") no queda como registro aparte si hay otros
    if (count($res) > 1) $res = array_values(array_filter($res, fn($r) => $r['tipo'] !== 'nota')) ?: $res;
    // la nota de cada registro es la frase completa que se dijo
    foreach ($res as &$r) if ($r['tipo'] !== 'nota' && count($res) > 1) $r['nota'] = campo_t($txt, 300);
    unset($r);
    if (count($res) === 1) { $suf = preg_match('/ (\([^()]+\))$/', (string)($res[0]['nota'] ?? ''), $m) ? ' ' . $m[1] : ''; $res[0]['nota'] = campo_t($txt . $suf, 300); }
    return $res;
}

function campo_entender(string $txt, array $lotes, array $campos, array $insumos, array $hac = []): array {
    $r = campo_entender_todo($txt, $lotes, $campos, $insumos, $hac);
    $r = $r[0]; if (($r['tipo'] ?? '') === 'nota') $r['nota'] = campo_t($txt, 300);
    return $r;
}

// ---------------------------------------------------------------------------
// Tareas: "hay que hacer el eléctrico en la parcela 20", "mañana vacunamos", "que Pedro arregle el molino"
// ---------------------------------------------------------------------------
function cl_usuarios(?array $set = null): array { static $u = []; if ($set !== null) $u = $set; return $u; }

const CL_TAREA_RE = '/\b(hay que|hay q|habria que|habra que|tengo que|tenemos que|tienen que|tiene que|tendria que|tendriamos que|acordarme de|acordate de|acordarse de|recordame|recordar|recordatorio|pendiente|para hacer|vamos a|voy a|van a|va a|manana|pasado manana|la semana que viene|la proxima semana|el mes que viene)\b/';

function cl_es_tarea(string $t): bool {
    if (preg_match(CL_TAREA_RE, $t)) return true;
    if (preg_match('/^\s*(?:decile|deci|avisale|pedile|recordale)\s+a\s+\w+/', $t)) return true;
    return (bool)preg_match('/\bque\s+(?:el\s+|la\s+)?\w+\s+(?:arregle|haga|pase|vacune|revise|limpie|cambie|ponga|lleve|traiga|busque|compre|mire|controle|cuente|repare|termine|empiece|desparasite|caravanee|siembre|fumigue|pulverice|coseche|corte|cargue|descargue|llame|vaya|recorra|saque|arme|pinte|tense|junte|aparte)\b/', $t);
}

// Fecha para cuándo hay que hacerlo (hacia adelante)
function cl_fecha_futura(string &$t): string {
    $hoy = strtotime(date('Y-m-d'));
    $meses = ['enero' => 1, 'febrero' => 2, 'marzo' => 3, 'abril' => 4, 'mayo' => 5, 'junio' => 6, 'julio' => 7, 'agosto' => 8, 'septiembre' => 9, 'setiembre' => 9, 'octubre' => 10, 'noviembre' => 11, 'diciembre' => 12];
    $dias = ['domingo' => 0, 'lunes' => 1, 'martes' => 2, 'miercoles' => 3, 'jueves' => 4, 'viernes' => 5, 'sabado' => 6];
    $fut = function (int $d, int $m) use ($hoy) { $y = (int)date('Y', $hoy); if (!checkdate($m, $d, $y)) return null; $x = mktime(0, 0, 0, $m, $d, $y); if ($x < $hoy) $x = mktime(0, 0, 0, $m, $d, $y + 1); return $x; };
    $f = null;
    if (preg_match('/\b(?:para |antes del? |el )?(?:dia )?(\d{1,2}) de (' . implode('|', array_keys($meses)) . ')\b/', $t, $m)) { $f = $fut((int)$m[1], $meses[$m[2]]); }
    elseif (preg_match('/\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b/', $t, $m)) { $f = $fut((int)$m[1], (int)$m[2]); }
    elseif (preg_match('/\bpasado manana\b/', $t, $m)) $f = strtotime('+2 days', $hoy);
    elseif (preg_match('/\bmanana\b/', $t, $m)) $f = strtotime('+1 day', $hoy);
    elseif (preg_match('/\b(?:la semana que viene|la proxima semana)\b/', $t, $m)) $f = strtotime('+7 days', $hoy);
    elseif (preg_match('/\bel mes que viene\b/', $t, $m)) $f = strtotime('first day of next month', $hoy);
    elseif (preg_match('/\b(?:para (?:el )?|antes del? |el (?:proximo )?|este |el )(' . implode('|', array_keys($dias)) . ')\b/', $t, $m) || preg_match('/\b(' . implode('|', array_keys($dias)) . ')\b/', $t, $m)) {
        $k = $m[1]; $hd = (int)date('w', $hoy); $adel = ($dias[$k] - $hd + 7) % 7; if ($adel === 0) $adel = 7; $f = strtotime("+$adel days", $hoy);
    }
    elseif (preg_match('/\b(?:para el|el dia|antes del)\s+(\d{1,2})\b/', $t, $m)) {
        $d = (int)$m[1]; $mm = (int)date('n', $hoy); $y = (int)date('Y', $hoy);
        if ($d < (int)date('j', $hoy)) { $mm++; if ($mm > 12) { $mm = 1; $y++; } }
        $f = checkdate($mm, $d, $y) ? mktime(0, 0, 0, $mm, $d, $y) : null;
    }
    elseif (preg_match('/\bhoy\b/', $t, $m)) $f = $hoy;
    if ($f !== null && isset($m[0])) $t = str_replace($m[0], ' ', $t);
    return $f ? date('Y-m-d', $f) : '';
}

function cl_tarea(string $frase, string $t, array $lotes, array $campos, array $insumos, array $hac): array {
    $vence = cl_fecha_futura($t);
    $asig = '';
    foreach (cl_usuarios() as $nom) {
        $nn = cl_normalizar($nom); $pri = explode(' ', $nn)[0] ?? '';
        if (mb_strlen($pri) < 3) continue;
        if (preg_match('/\b' . preg_quote($nn, '/') . '\b/', $t, $m) || preg_match('/\b' . preg_quote($pri, '/') . '\b/', $t, $m)) { $asig = $nom; $t = str_replace($m[0], ' ', $t); break; }
    }
    // lo que hay que hacer, sin las palabras de "a futuro", para anotarlo solo cuando se haga
    $acc = preg_replace([CL_TAREA_RE, '/^\s*(?:decile|deci|avisale|pedile|recordale)\s+a\s+/', '/\b(?:que|para|a)\s*$/'], ' ', $t);
    $acc = preg_replace('/^\s*(?:que|de|el|la)\s+/', ' ', $acc);
    $prop = cl_una($acc, $lotes, $campos, $insumos, $hac, true);
    $tit = trim($frase);
    for ($i = 0; $i < 3; $i++) $tit = preg_replace('/^\s*(?:hay que|hay q|habr[ií]a que|habr[aá] que|tenemos que|tengo que|tienen que|recordar|recordame|recordatorio:?|acordarme de|acord[aá]te de|para hacer:?|pendiente:?|ma[nñ]ana|pasado ma[nñ]ana|la semana que viene|vamos a|voy a|decile a|ped[ií]le a|avisale a|,)\s*/iu', '', $tit);
    // la fecha y la persona ya quedan aparte: se sacan del título
    $tit = preg_replace('/\s*,?\s*\b(?:(?:para|antes)\s+(?:del?|el)\s+|el\s+(?:pr[oó]ximo\s+)?|este\s+)?(?:pasado\s+)?(?:ma[nñ]ana|hoy|la semana que viene|la pr[oó]xima semana|el mes que viene|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|(?:el\s+)?d[ií]a\s+\d{1,2}|\d{1,2}\s+de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|sept?iembre|octubre|noviembre|diciembre)|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\b/iu', ' ', $tit);
    $tit = preg_replace('/\b(?:para|antes del?)\s+el\s+\d{1,2}\b/iu', ' ', $tit);
    if ($asig !== '') {
        $pri = preg_quote(explode(' ', trim($asig))[0], '/'); $full = preg_quote(trim($asig), '/');
        $tit = preg_replace('/^\s*(?:(?:dec[ií]le|ped[ií]le|avisale|recordale)\s+a\s+)?(?:que\s+)?(?:el\s+|la\s+)?(?:' . $full . '|' . $pri . ')\s+(?:que\s+)?/iu', '', $tit);
    }
    // el lote ya queda aparte
    if (!empty($prop['lote_id'])) foreach ($lotes as $l) if ($l['id'] === $prop['lote_id']) {
        $suf = preg_match('/(\d+|\b[a-h])$/i', trim($l['nombre']), $mm) ? $mm[1] : '';
        $alts = [preg_quote(trim($l['nombre']), '/')]; if ($suf !== '') $alts[] = '(?:parcela|lote|potrero|cuadro|chacra)\s+' . preg_quote($suf, '/');
        $tit = preg_replace('/\s*,?\s*\b(?:(?:en|del|de|al|a)\s+)?(?:(?:el|la)\s+)?(?:' . implode('|', $alts) . ')\b/iu', ' ', $tit, 1);
    }
    for ($i = 0; $i < 2; $i++) $tit = preg_replace('/^\s*(?:hay que|hay q|habr[ií]a que|tenemos que|tengo que|tienen que|que|y|,)\s+/iu', '', $tit);
    $tit = trim(preg_replace('/\s+/', ' ', $tit), " ,.");
    if ($tit === '') $tit = trim($frase);
    $tit = mb_strtoupper(mb_substr($tit, 0, 1)) . mb_substr($tit, 1);
    $r = ['tipo' => 'tarea', 'titulo' => campo_t($tit, 140), 'vence' => $vence, 'lote_id' => $prop['lote_id'] ?? '', 'campo_id' => $prop['campo_id'] ?? '', 'asignado' => $asig, 'nota' => campo_t($frase, 300)];
    if (in_array($prop['tipo'], ['labor', 'aplicacion', 'fertilizacion', 'siembra', 'sanidad', 'caravanas', 'pastoreo', 'cosecha'], true)) { $pp = $prop; unset($pp['fecha'], $pp['nota']); $r['propuesta'] = $pp; }
    return $r;
}

function cl_clientes(?array $set = null): array { static $c = []; if ($set !== null) $c = $set; return $c; }

// "150 cc" en un producto que se maneja en litros -> 0.15
function cl_dosis_en(float $v, string $u, array $ins): float {
    $ui = mb_strtolower($ins['unidad'] ?? '');
    $litros = in_array($ui, ['l', 'lt', 'lts', 'litro', 'litros'], true); $kilos = in_array($ui, ['kg', 'kgs', 'kilo', 'kilos'], true);
    if (in_array($u, ['cc', 'ml', 'cm3'], true) && $litros) return $v / 1000;
    if (in_array($u, ['gramos', 'gramo', 'gr', 'g'], true) && $kilos) return $v / 1000;
    return $v;
}

// Semilla y curasemilla dichos en la siembra: "70 kilos por hectárea, curada con 150 cc de Maxim"
function cl_semilla(string $t, array $insumos, array &$r): void {
    $sems = array_values(array_filter($insumos, fn($i) => ($i['tipo'] ?? '') === 'semilla'));
    $sem = cl_buscar($t, $sems, ['curada', 'curado']);
    if (!$sem && count($sems) === 1 && preg_match('/\bsemilla\b/', $t)) $sem = $sems[0];
    if ($sem && (preg_match('/(\d+(?:\.\d+)?)\s*(kilos|kilo|kg|kgs|bolsas?)\s*(?:por|x|\/|a la|la|de semilla por)\s*(?:hectarea|ha)\b/', $t, $m) || preg_match('/\ba\s+(\d+(?:\.\d+)?)\s*(kilos|kg|kgs)\b/', $t, $m))) {
        $r['semilla_id'] = $sem['id']; $r['semilla_dosis'] = (float)$m[1];
    }
    if (!preg_match('/\b(curad[ao]s?|curasemilla|curamos|cure|curada|tratad[ao]s?|inoculad[ao]s?|inoculante|inoculamos|inocule)\b(.*)$/', $t, $m)) return;
    $resto = $m[2]; $trs = []; $usados = [];
    foreach (preg_split('/\s*(?:,|\by\b|\be\b|\bmas\b|\+|\binoculad[ao]s?\b|\binoculamos\b|\btratad[ao]s?\b)\s*/', $resto) as $parte) {
        $ins = cl_buscar($parte, array_values(array_filter($insumos, fn($i) => ($i['tipo'] ?? '') !== 'semilla' && !in_array($i['id'], $usados, true))), ['curasemilla', 'inoculante']);
        if (!$ins) { if ($trs && $trs[count($trs) - 1]['dosis'] <= 0 && preg_match('/(\d+(?:\.\d+)?)\s*(cc|ml|litros?|lts|l|gramos?|gr|g|kilos?|kg)\b/', $parte, $mm)) $trs[count($trs) - 1]['dosis'] = cl_dosis_en((float)$mm[1], $mm[2], $trs[count($trs) - 1]['_i']); continue; }
        $d = preg_match('/(\d+(?:\.\d+)?)\s*(cc|ml|litros?|lts|l|gramos?|gr|g|kilos?|kg)\b/', $parte, $mm) ? cl_dosis_en((float)$mm[1], $mm[2], $ins) : 0;
        $usados[] = $ins['id']; $trs[] = ['insumo_id' => $ins['id'], 'dosis' => $d, '_i' => $ins];
    }
    foreach ($trs as &$x) unset($x['_i']); unset($x);
    if ($trs) $r['tratamientos'] = $trs;
}

// Trabajo hecho para un cliente: "fumigué 80 hectáreas a Pérez a 9 dólares la hectárea con 2 litros de glifosato"
function cl_servicio(string $t, array $base, array $insumos, string $cultivo, float $ha): ?array {
    $TRAB = ['sembr' => 'Siembra', 'siembra' => 'Siembra', 'fumig' => 'Fumigación', 'pulveri' => 'Fumigación', 'apli(?:c|qu)' => 'Fumigación', 'fertili(?:z|c)' => 'Fertilización', 'cosech' => 'Cosecha', 'trill' => 'Cosecha',
        'rollo' => 'Rollos', 'enroll' => 'Rollos', 'fardo' => 'Fardos', 'enfard' => 'Fardos', 'pique' => 'Picado', 'picado' => 'Picado', 'picamos' => 'Picado', 'embols' => 'Embolsado', 'rastr' => 'Labranza', 'disc' => 'Labranza', 'disque' => 'Labranza', 'cincel' => 'Labranza', 'arad' => 'Labranza', 'flete' => 'Flete'];
    $trab = ''; foreach ($TRAB as $k => $v) if (preg_match('/\b' . $k . '/', $t)) { $trab = $v; break; }
    if ($trab === '') return null;
    $cli = cl_buscar($t, cl_clientes(), ['senor', 'senora', 'campo']);
    $nuevo = '';
    $hayPrecio = (bool)preg_match('/\b(dolares|dolar|usd|u\$s|verdes|pesos|la hectarea|por hectarea|x ha|\$)/', $t);
    if (!$cli) {
        $stop = 'la|el|los|las|lo|un|una|lote|campo|hectareas?|ha|has|manana|tarde|noche|dolares?|pesos|verdes|mano|maquina|voleo|kilos?|litros?|razon|dosis|todo|toda|mitad|medias|cosechadora|sembradora|mosquito|pulverizadora|precio|cuenta|credito|siembra|soja|maiz|trigo|girasol|cebada|sorgo|avena|semilla|glifosato|atrazina|urea|full|tiempo|contado|plazo|cobrar|pagar|hoy|ayer|primera|segunda|razon|mi|su|nuestro|vecino|vecina|cliente|alfalfa|pasto|granos?|grano';
        $pref = '(?:para el vecino|para la vecina|para don|para dona|para el senor|para la senora|para|en lo de|en lo del|en el campo de|en campo de|al campo de|del campo de|a don|a dona|al senor|a la senora|del cliente|al cliente|al vecino|a la vecina)';
        if (preg_match('/\b' . $pref . '\s+((?!(?:' . $stop . ')\b)[a-z]{3,}(?:\s+(?!(?:' . $stop . ')\b)[a-z]{3,})?)/', $t, $m) || ($hayPrecio && preg_match('/\ba\s+((?!(?:' . $stop . ')\b)[a-z]{3,}(?:\s+(?!(?:' . $stop . '|a|con|por)\b)[a-z]{3,})?)\b/', $t, $m))) {
            $nuevo = mb_convert_case(trim($m[1]), MB_CASE_TITLE);
            if (preg_match('/(ar|er|ir|ando|iendo)$/', explode(' ', $m[1])[0])) $nuevo = ''; // un verbo no es un nombre
        }
        if ($nuevo === '') return null;
    }
    $moneda = preg_match('/\b(dolares|dolar|usd|u\$s|verdes)\b/', $t) ? 'USD' : 'ARS';
    $precioHa = 0; $monto = 0;
    if (preg_match('/(\d+(?:\.\d+)?)\s*(?:dolares|dolar|usd|u\$s|verdes|pesos)?\s*(?:la|por|x|cada|\/|el)\s*(?:hectarea|ha)\b/', $t, $m)) $precioHa = (float)$m[1];
    elseif (preg_match('/(?:en total|total|por todo|todo)\D{0,12}?\$?\s?(\d+(?:\.\d+)?)/', $t, $m) || preg_match('/\$\s?(\d+(?:\.\d+)?)/', $t, $m)) $monto = (float)$m[1];
    elseif (preg_match('/\ba\s+\$?\s?(\d+(?:\.\d+)?)\s*(?:dolares|dolar|usd|u\$s|verdes|pesos)?/', $t, $m)) { $v = (float)$m[1]; if ($ha > 0 && (($moneda === 'USD' && $v < 500) || ($moneda === 'ARS' && $v < 500000))) $precioHa = $v; else $monto = $v; }
    // por unidad: "a 15000 el rollo", "8 dólares el fardo"
    $cant = 0;
    if (!$precioHa && preg_match('/(\d+(?:\.\d+)?)\s*(?:dolares|dolar|usd|u\$s|verdes|pesos)?\s*(?:el|por|cada|x)\s*(rollo|fardo|tonelada|viaje|bolsa|silo ?bolsa)\b/', $t, $m) && preg_match('/(\d+)\s*' . substr($m[2], 0, 4) . '\w*/', str_replace($m[0], ' ', $t), $mc)) { $cant = (int)$mc[1]; $monto = round((float)$m[1] * $cant, 2); }
    $r = $base + ['tipo' => 'servicio', 'trabajo' => $trab, 'cultivo' => $cultivo, 'moneda' => $moneda, 'precio_ha' => $precioHa, 'monto' => $monto, 'ha' => $ha];
    unset($r['lote_id']); $r['campo_id'] = '';
    if ($cli) $r['cliente_id'] = $cli['id']; else $r['cliente_nuevo'] = $nuevo;
    if ($cant) $r['trabajo'] .= ' (' . $cant . ')';
    // el precio no es una dosis: se saca antes de buscar los productos
    $t = preg_replace('/\b(?:a\s+)?\$?\s?\d+(?:\.\d+)?\s*(?:dolares|dolar|usd|u\$s|verdes|pesos)(?:\s*(?:la|por|x|cada|el)\s*(?:hectarea|ha|rollo|fardo))?|\b\d+(?:\.\d+)?\s*(?:la|por|x|cada)\s*(?:hectarea|ha)\b/', ' ', $t);
    $delCliente = (bool)preg_match('/producto (?:del cliente|de el|de ella|suyo|lo puso|lo pone|lo trajo)|lo puso el cliente|sin producto|solo (?:el servicio|la mano de obra|la labor|el trabajo)|el producto (?:lo puso|lo trajo|es) (?:de )?(?:el|ella)/', $t);
    if (!$delCliente && in_array($trab, ['Fumigación', 'Fertilización', 'Siembra'], true)) {
        $prods = cl_productos($t, $insumos);
        $prods = array_values(array_filter($prods, fn($x) => $x['dosis'] > 0));
        if ($prods) $r['productos'] = $prods;
    }
    if ($delCliente) { $r['cobra_productos'] = false; }
    if (preg_match('/\breceta\s*(?:n(?:umero|ro)?\.?\s*)?([a-z0-9-]+)/', $t, $m)) $r['receta'] = strtoupper($m[1]);
    return $r;
}

