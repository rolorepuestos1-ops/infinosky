<?php
// ============================================================
//  Infinosky Super — Factura electrónica de ARCA (WSAA + WSFEv1, CAE)
//  · El dueño genera desde la app el pedido de certificado (.csr), lo sube en ARCA,
//    baja el certificado (.crt) y lo pega acá. La clave privada nunca sale del servidor.
//  · Factura A / B (responsable inscripto) o C (monotributo), con la condición de IVA
//    del receptor (obligatoria desde el 1/12/2026) y el QR fiscal para el ticket.
//  · Si ARCA no responde, la venta queda "factura pendiente" y se reintenta sola.
// ============================================================
require_once __DIR__ . '/ia.php'; // ajuste_leer / ajuste_guardar

const ARCA_ENT = 'FacturaElectronica';
const ARCA_COND_RECEPTOR = [5 => 'Consumidor final', 1 => 'Responsable inscripto', 6 => 'Monotributo', 4 => 'Exento', 7 => 'No categorizado'];
const ARCA_ALIC = ['0' => 3, '2.5' => 9, '5' => 8, '10.5' => 4, '21' => 5, '27' => 6]; // % → Id de ARCA

function arca_conf(): array {
    $c = json_decode((string)ajuste_leer('arca_conf'), true);
    return (is_array($c) ? $c : []) + ['cuit' => '', 'razon_social' => '', 'condicion' => 'RI', 'domicilio' => '', 'iibb' => '', 'inicio' => '', 'pv' => 0, 'entorno' => 'homo', 'auto' => false];
}
function arca_listo(): bool { $c = arca_conf(); return $c['cuit'] !== '' && (int)$c['pv'] > 0 && (string)ajuste_leer('arca_crt') !== '' && (string)ajuste_leer('arca_key') !== ''; }
function arca_url(string $svc): string {
    $c = arca_conf(); $prod = $c['entorno'] === 'prod';
    $cfg = $GLOBALS['CFG'] ?? [];
    if ($svc === 'wsaa') return (string)($cfg['arca_wsaa'] ?? ($prod ? 'https://wsaa.afip.gov.ar/ws/services/LoginCms' : 'https://wsaahomo.afip.gov.ar/ws/services/LoginCms'));
    return (string)($cfg['arca_wsfe'] ?? ($prod ? 'https://servicios1.afip.gov.ar/wsfev1/service.asmx' : 'https://wswhomo.afip.gov.ar/wsfev1/service.asmx'));
}
function arca_soap(string $url, string $accion, string $cuerpo, int $tiempo = 20): string {
    $xml = '<?xml version="1.0" encoding="UTF-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="http://ar.gov.afip.dif.FEV1/" xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov"><soap:Body>' . $cuerpo . '</soap:Body></soap:Envelope>';
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true, CURLOPT_POSTFIELDS => $xml, CURLOPT_TIMEOUT => $tiempo, CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_HTTPHEADER => ['Content-Type: text/xml; charset=utf-8', 'SOAPAction: "' . $accion . '"']]);
    $r = curl_exec($ch); $cod = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE); $err = curl_error($ch); curl_close($ch);
    if ($r === false || $r === '') throw new RuntimeException('ARCA no responde (' . ($err ?: 'sin respuesta') . ')');
    if ($cod >= 500 && !str_contains($r, 'Fault')) throw new RuntimeException('ARCA respondió con error ' . $cod);
    if (preg_match('#<faultstring>(.*?)</faultstring>#s', $r, $m)) throw new RuntimeException('ARCA: ' . html_entity_decode($m[1]));
    return $r;
}
// Saca el contenido de una etiqueta sin importar el prefijo
function arca_tag(string $xml, string $tag): ?string { return preg_match('#<(?:\w+:)?' . $tag . '(?:\s[^>]*)?>(.*?)</(?:\w+:)?' . $tag . '>#s', $xml, $m) ? html_entity_decode($m[1], ENT_QUOTES | ENT_XML1) : null; }

// ---------- WSAA: ticket de acceso (dura 12 horas, se guarda) ----------
function arca_ta(string $svc = 'wsfe'): array {
    $c = arca_conf();
    $ta = json_decode((string)ajuste_leer('arca_ta_' . $svc . '_' . $c['entorno']), true);
    if (is_array($ta) && strtotime($ta['vence'] ?? '') > time() + 600) return $ta;
    $tra = '<?xml version="1.0" encoding="UTF-8"?><loginTicketRequest version="1.0"><header><uniqueId>' . time() . '</uniqueId><generationTime>' . date('c', time() - 600)
        . '</generationTime><expirationTime>' . date('c', time() + 600) . '</expirationTime></header><service>' . $svc . '</service></loginTicketRequest>';
    $dir = tarea_dir(); $n = bin2hex(random_bytes(6));
    $fTra = "$dir/tra_$n.xml"; $fOut = "$dir/tra_$n.p7"; $fCrt = "$dir/crt_$n.pem"; $fKey = "$dir/key_$n.pem";
    file_put_contents($fTra, $tra); file_put_contents($fCrt, (string)ajuste_leer('arca_crt')); file_put_contents($fKey, (string)ajuste_leer('arca_key'));
    @chmod($fKey, 0600);
    $ok = openssl_pkcs7_sign($fTra, $fOut, 'file://' . $fCrt, ['file://' . $fKey, ''], [], PKCS7_BINARY);
    $smime = $ok ? (string)file_get_contents($fOut) : '';
    foreach ([$fTra, $fOut, $fCrt, $fKey] as $f) @unlink($f);
    if (!$ok) throw new RuntimeException('No se pudo firmar el pedido a ARCA: revisá que el certificado corresponda a la clave');
    $partes = preg_split("/\r?\n\r?\n/", $smime, 2);
    $cms = preg_replace('/\s+/', '', $partes[1] ?? '');
    $r = arca_soap(arca_url('wsaa'), '', '<wsaa:loginCms><wsaa:in0>' . $cms . '</wsaa:in0></wsaa:loginCms>');
    $ret = arca_tag($r, 'loginCmsReturn');
    if (!$ret) throw new RuntimeException('ARCA no devolvió el acceso');
    $ta = ['token' => arca_tag($ret, 'token'), 'sign' => arca_tag($ret, 'sign'), 'vence' => arca_tag($ret, 'expirationTime')];
    if (!$ta['token'] || !$ta['sign']) throw new RuntimeException('ARCA no devolvió el acceso');
    ajuste_guardar('arca_ta_' . $svc . '_' . $c['entorno'], json_encode($ta));
    return $ta;
}
function arca_auth(): string {
    $ta = arca_ta(); $c = arca_conf();
    return '<ar:Auth><ar:Token>' . htmlspecialchars($ta['token'], ENT_XML1) . '</ar:Token><ar:Sign>' . htmlspecialchars($ta['sign'], ENT_XML1) . '</ar:Sign><ar:Cuit>' . preg_replace('/\D/', '', $c['cuit']) . '</ar:Cuit></ar:Auth>';
}
function arca_errores(string $r): string {
    $o = [];
    if (preg_match_all('#<(?:\w+:)?(?:Err|Obs)>.*?<(?:\w+:)?Code>(\d+)</(?:\w+:)?Code>\s*<(?:\w+:)?Msg>(.*?)</(?:\w+:)?Msg>#s', $r, $m, PREG_SET_ORDER))
        foreach ($m as $x) $o[] = $x[1] . ': ' . html_entity_decode($x[2]);
    return implode(' · ', array_unique($o));
}
// Punto de venta: el de la sucursal en la que se trabaja (si tiene uno propio) o el general
function arca_pv(): int {
    require_once __DIR__ . '/sucursales.php';
    $sc = suc_contexto();
    if ($sc['activo']) foreach (suc_lista() as $s) if ($s['id'] === $sc['crear'] && (int)($s['pv_arca'] ?? 0) > 0) return (int)$s['pv_arca'];
    return (int)arca_conf()['pv'];
}
function arca_ultimo(int $tipo, ?int $pv = null): int {
    $pv = $pv ?? arca_pv();
    $r = arca_soap(arca_url('wsfe'), 'http://ar.gov.afip.dif.FEV1/FECompUltimoAutorizado',
        '<ar:FECompUltimoAutorizado>' . arca_auth() . '<ar:PtoVta>' . $pv . '</ar:PtoVta><ar:CbteTipo>' . $tipo . '</ar:CbteTipo></ar:FECompUltimoAutorizado>');
    $n = arca_tag($r, 'CbteNro');
    if ($n === null) throw new RuntimeException('ARCA: ' . (arca_errores($r) ?: 'no devolvió el último número'));
    return (int)$n;
}

// ---------- Armar y pedir el CAE de una venta ----------
function arca_venta_lineas(string $ventaId): array {
    $st = db()->prepare("SELECT datos FROM nf_registros WHERE entidad = 'SalidaRepuesto' AND datos LIKE ?");
    $st->execute(['%' . $ventaId . '%']);
    $l = [];
    foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; if (($d['venta_id'] ?? '') === $ventaId) $l[] = $d; }
    return $l;
}
function arca_factura_de(string $ventaId): ?array {
    $st = db()->prepare('SELECT id, datos FROM nf_registros WHERE entidad = ? AND datos LIKE ?');
    $st->execute([ARCA_ENT, '%"venta_id":"' . $ventaId . '"%']);
    $f = $st->fetch(); if (!$f) return null;
    $d = json_decode($f['datos'], true) ?: []; $d['id'] = $f['id']; return $d;
}
function arca_qr(array $fa): string {
    $c = arca_conf();
    $j = ['ver' => 1, 'fecha' => $fa['fecha'], 'cuit' => (int)preg_replace('/\D/', '', $c['cuit']), 'ptoVta' => (int)$fa['pv'], 'tipoCmp' => (int)$fa['tipo'], 'nroCmp' => (int)$fa['numero'],
          'importe' => round((float)$fa['total'], 2), 'moneda' => 'PES', 'ctz' => 1, 'tipoDocRec' => (int)$fa['doc_tipo'], 'nroDocRec' => (int)$fa['doc_nro'], 'tipoCodAut' => 'E', 'codAut' => (int)$fa['cae']];
    return 'https://www.afip.gob.ar/fe/qr/?p=' . base64_encode(json_encode($j));
}
// receptor: ['doc' => CUIT/DNI o '', 'cond' => 5|1|6|4|7, 'nombre' => '']
function arca_facturar(string $ventaId, array $receptor, array $u): array {
    if (!arca_listo()) throw new RuntimeException('La factura electrónica no está configurada');
    if ($ya = arca_factura_de($ventaId)) { if (($ya['estado'] ?? '') === 'autorizada') return $ya; }
    $lineas = array_values(array_filter(arca_venta_lineas($ventaId), fn($x) => ($x['tipo'] ?? '') === 'venta_mostrador'));
    if (!$lineas) throw new RuntimeException('No se encontró la venta (o está anulada)', 422);
    $c = arca_conf();
    $doc = preg_replace('/\D/', '', (string)($receptor['doc'] ?? ''));
    $cond = (int)($receptor['cond'] ?? 5); if (!isset(ARCA_COND_RECEPTOR[$cond])) $cond = 5;
    // Tipo de comprobante
    if ($c['condicion'] === 'MONO') $tipo = 11;                               // Factura C
    elseif (in_array($cond, [1, 6], true) && strlen($doc) === 11) $tipo = 1;  // Factura A
    else $tipo = 6;                                                           // Factura B
    if ($tipo === 1 && strlen($doc) !== 11) throw new RuntimeException('Para factura A hace falta el CUIT del cliente', 422);
    $docTipo = strlen($doc) === 11 ? 80 : (strlen($doc) >= 7 ? 96 : 99); if ($docTipo === 99) $doc = '0';
    // Importes: el IVA de cada producto (el que tiene cargado; si no, 21 %)
    require_once __DIR__ . '/repidx.php';
    $total = 0.0; $porAlic = [];
    $reps = []; foreach (rep_cargar(array_values(array_unique(array_map(fn($x) => (string)$x['repuesto_id'], $lineas)))) as $r) $reps[$r['id']] = $r;
    foreach ($lineas as $x) {
        $m = round((float)($x['monto_total'] ?? 0), 2); if ($m <= 0) continue;
        $total += $m;
        $iva = (string)(float)($reps[$x['repuesto_id']]['iva'] ?? 21); if (!isset(ARCA_ALIC[$iva])) $iva = '21';
        $porAlic[$iva] = ($porAlic[$iva] ?? 0) + $m;
    }
    $total = round($total, 2);
    if ($total <= 0) throw new RuntimeException('La venta no tiene importe', 422);
    $neto = 0.0; $ivaTot = 0.0; $alic = ''; $alicArr = [];
    if ($tipo !== 11) {
        foreach ($porAlic as $p => $m) {
            $base = round($m / (1 + (float)$p / 100), 2); $imp = round($m - $base, 2);
            $neto += $base; $ivaTot += $imp; $alicArr[] = [ARCA_ALIC[$p], $base, $imp];
            $alic .= '<ar:AlicIva><ar:Id>' . ARCA_ALIC[$p] . '</ar:Id><ar:BaseImp>' . number_format($base, 2, '.', '') . '</ar:BaseImp><ar:Importe>' . number_format($imp, 2, '.', '') . '</ar:Importe></ar:AlicIva>';
        }
        $neto = round($neto, 2); $ivaTot = round($total - $neto, 2);
    } else { $neto = $total; }
    $fecha = date('Ymd');
    // Número: el último autorizado + 1 (con candado para que dos cajas no pidan el mismo)
    // el punto de venta de la sucursal donde se hizo la venta (aunque la factura se haga después, desde otro lado)
    $pv = (int)$c['pv'];
    require_once __DIR__ . '/sucursales.php';
    if (suc_activo()) { $sv = suc_de($lineas[0]); foreach (suc_lista() as $s) if ($s['id'] === $sv && (int)($s['pv_arca'] ?? 0) > 0) $pv = (int)$s['pv_arca']; }
    $lock = fopen(tarea_dir() . '/arca_' . $pv . '_' . $tipo . '.lock', 'c'); if ($lock) flock($lock, LOCK_EX);
    try {
        $nro = arca_ultimo($tipo, $pv) + 1;
        $det = '<ar:FECAEDetRequest><ar:Concepto>1</ar:Concepto><ar:DocTipo>' . $docTipo . '</ar:DocTipo><ar:DocNro>' . $doc . '</ar:DocNro>'
            . '<ar:CbteDesde>' . $nro . '</ar:CbteDesde><ar:CbteHasta>' . $nro . '</ar:CbteHasta><ar:CbteFch>' . $fecha . '</ar:CbteFch>'
            . '<ar:ImpTotal>' . number_format($total, 2, '.', '') . '</ar:ImpTotal><ar:ImpTotConc>0.00</ar:ImpTotConc><ar:ImpNeto>' . number_format($neto, 2, '.', '') . '</ar:ImpNeto>'
            . '<ar:ImpOpEx>0.00</ar:ImpOpEx><ar:ImpTrib>0.00</ar:ImpTrib><ar:ImpIVA>' . number_format($ivaTot, 2, '.', '') . '</ar:ImpIVA>'
            . '<ar:MonId>PES</ar:MonId><ar:MonCotiz>1</ar:MonCotiz><ar:CondicionIVAReceptorId>' . $cond . '</ar:CondicionIVAReceptorId>'
            . ($alic !== '' ? '<ar:Iva>' . $alic . '</ar:Iva>' : '') . '</ar:FECAEDetRequest>';
        $r = arca_soap(arca_url('wsfe'), 'http://ar.gov.afip.dif.FEV1/FECAESolicitar',
            '<ar:FECAESolicitar>' . arca_auth() . '<ar:FeCAEReq><ar:FeCabReq><ar:CantReg>1</ar:CantReg><ar:PtoVta>' . $pv . '</ar:PtoVta><ar:CbteTipo>' . $tipo . '</ar:CbteTipo></ar:FeCabReq>'
            . '<ar:FeDetReq>' . $det . '</ar:FeDetReq></ar:FeCAEReq></ar:FECAESolicitar>', 30);
    } finally { if ($lock) { flock($lock, LOCK_UN); fclose($lock); } }
    $res = arca_tag($r, 'Resultado'); $cae = arca_tag($r, 'CAE');
    if ($res !== 'A' || !$cae) throw new RuntimeException('ARCA rechazó la factura: ' . (arca_errores($r) ?: 'sin detalle'), 422);
    $fa = ['venta_id' => $ventaId, 'estado' => 'autorizada', 'tipo' => $tipo, 'letra' => [1 => 'A', 6 => 'B', 11 => 'C'][$tipo], 'pv' => $pv, 'numero' => $nro,
           'fecha' => date('Y-m-d'), 'cae' => $cae, 'cae_vto' => arca_tag($r, 'CAEFchVto'), 'total' => $total, 'neto' => $neto, 'iva' => $ivaTot,
           'doc_tipo' => $docTipo, 'doc_nro' => $doc, 'cond_receptor' => $cond, 'receptor' => mb_substr(trim((string)($receptor['nombre'] ?? '')), 0, 80),
           'entorno' => $c['entorno'], 'obs' => arca_errores($r), 'alic' => $alicArr];
    $fa['qr'] = arca_qr($fa);
    $prev = arca_factura_de($ventaId);
    if ($prev) actualizar(ARCA_ENT, $prev['id'], $fa + ['error' => null], $u); else crear(ARCA_ENT, $fa, $u);
    return $fa;
}
// Venta anulada que ya tenía factura: Nota de Crédito por el mismo importe, asociada a la factura
function arca_nota_credito(string $ventaId, array $u): array {
    $fa = arca_factura_de($ventaId);
    if (!$fa || ($fa['estado'] ?? '') !== 'autorizada') throw new RuntimeException('Esa venta no tiene factura', 422);
    if (!empty($fa['nc']['cae'])) return $fa['nc'];
    $c = arca_conf();
    $tipo = [1 => 3, 6 => 8, 11 => 13][(int)$fa['tipo']];
    $alic = '';
    foreach ((array)($fa['alic'] ?? []) as [$id, $b, $i]) $alic .= '<ar:AlicIva><ar:Id>' . (int)$id . '</ar:Id><ar:BaseImp>' . number_format((float)$b, 2, '.', '') . '</ar:BaseImp><ar:Importe>' . number_format((float)$i, 2, '.', '') . '</ar:Importe></ar:AlicIva>';
    if ($tipo !== 13 && $alic === '') { // facturas viejas sin el detalle: todo al 21 %
        $alic = '<ar:AlicIva><ar:Id>5</ar:Id><ar:BaseImp>' . number_format((float)$fa['neto'], 2, '.', '') . '</ar:BaseImp><ar:Importe>' . number_format((float)$fa['iva'], 2, '.', '') . '</ar:Importe></ar:AlicIva>';
    }
    $lock = fopen(tarea_dir() . '/arca_' . (int)$fa['pv'] . '_' . $tipo . '.lock', 'c'); if ($lock) flock($lock, LOCK_EX);
    try {
        $nro = arca_ultimo($tipo, (int)$fa['pv']) + 1;
        $det = '<ar:FECAEDetRequest><ar:Concepto>1</ar:Concepto><ar:DocTipo>' . (int)$fa['doc_tipo'] . '</ar:DocTipo><ar:DocNro>' . preg_replace('/\D/', '', (string)$fa['doc_nro']) . '</ar:DocNro>'
            . '<ar:CbteDesde>' . $nro . '</ar:CbteDesde><ar:CbteHasta>' . $nro . '</ar:CbteHasta><ar:CbteFch>' . date('Ymd') . '</ar:CbteFch>'
            . '<ar:ImpTotal>' . number_format((float)$fa['total'], 2, '.', '') . '</ar:ImpTotal><ar:ImpTotConc>0.00</ar:ImpTotConc><ar:ImpNeto>' . number_format((float)$fa['neto'], 2, '.', '') . '</ar:ImpNeto>'
            . '<ar:ImpOpEx>0.00</ar:ImpOpEx><ar:ImpTrib>0.00</ar:ImpTrib><ar:ImpIVA>' . number_format((float)$fa['iva'], 2, '.', '') . '</ar:ImpIVA>'
            . '<ar:MonId>PES</ar:MonId><ar:MonCotiz>1</ar:MonCotiz><ar:CondicionIVAReceptorId>' . (int)($fa['cond_receptor'] ?? 5) . '</ar:CondicionIVAReceptorId>'
            . '<ar:CbtesAsoc><ar:CbteAsoc><ar:Tipo>' . (int)$fa['tipo'] . '</ar:Tipo><ar:PtoVta>' . (int)$fa['pv'] . '</ar:PtoVta><ar:Nro>' . (int)$fa['numero'] . '</ar:Nro><ar:Cuit>' . preg_replace('/\D/', '', $c['cuit']) . '</ar:Cuit><ar:CbteFch>' . str_replace('-', '', (string)$fa['fecha']) . '</ar:CbteFch></ar:CbteAsoc></ar:CbtesAsoc>'
            . ($tipo !== 13 ? '<ar:Iva>' . $alic . '</ar:Iva>' : '') . '</ar:FECAEDetRequest>';
        $r = arca_soap(arca_url('wsfe'), 'http://ar.gov.afip.dif.FEV1/FECAESolicitar',
            '<ar:FECAESolicitar>' . arca_auth() . '<ar:FeCAEReq><ar:FeCabReq><ar:CantReg>1</ar:CantReg><ar:PtoVta>' . (int)$fa['pv'] . '</ar:PtoVta><ar:CbteTipo>' . $tipo . '</ar:CbteTipo></ar:FeCabReq>'
            . '<ar:FeDetReq>' . $det . '</ar:FeDetReq></ar:FeCAEReq></ar:FECAESolicitar>', 30);
    } finally { if ($lock) { flock($lock, LOCK_UN); fclose($lock); } }
    $cae = arca_tag($r, 'CAE');
    if (arca_tag($r, 'Resultado') !== 'A' || !$cae) throw new RuntimeException('ARCA rechazó la nota de crédito: ' . (arca_errores($r) ?: 'sin detalle'), 422);
    $nc = ['tipo' => $tipo, 'letra' => $fa['letra'], 'pv' => (int)$fa['pv'], 'numero' => $nro, 'fecha' => date('Y-m-d'), 'cae' => $cae, 'cae_vto' => arca_tag($r, 'CAEFchVto'), 'total' => (float)$fa['total']];
    actualizar(ARCA_ENT, $fa['id'], ['nc' => $nc, 'nc_pendiente' => false, 'nc_error' => null], $u);
    return $nc;
}

// Si ARCA no respondió: la venta queda pendiente y se reintenta sola
function arca_marcar_pendiente(string $ventaId, array $receptor, string $error, array $u): void {
    $prev = arca_factura_de($ventaId);
    $d = ['venta_id' => $ventaId, 'estado' => 'pendiente', 'error' => mb_substr($error, 0, 300), 'receptor_datos' => $receptor, 'intentos' => (int)($prev['intentos'] ?? 0) + 1, 'ultimo_intento' => date('c')];
    if ($prev) actualizar(ARCA_ENT, $prev['id'], $d, $u); else crear(ARCA_ENT, $d, $u);
}
function arca_reintentar(array $u, int $max = 5, bool $forzar = false): int {
    if (!arca_listo()) return 0;
    $st = db()->prepare('SELECT id, datos FROM nf_registros WHERE entidad = ? AND datos LIKE ?');
    $st->execute([ARCA_ENT, '%"estado":"pendiente"%']);
    $n = 0;
    foreach ($st->fetchAll() as $f) {
        if ($n >= $max) break;
        $d = json_decode($f['datos'], true) ?: [];
        if (!$forzar && ((int)($d['intentos'] ?? 0) >= 20 || strtotime($d['ultimo_intento'] ?? '') > time() - 120)) continue;
        try { arca_facturar((string)$d['venta_id'], (array)($d['receptor_datos'] ?? []), $u); $n++; }
        catch (Throwable $e) { arca_marcar_pendiente((string)$d['venta_id'], (array)($d['receptor_datos'] ?? []), $e->getMessage(), $u); if ($e->getCode() !== 422) break; }
    }
    // Notas de crédito de ventas anuladas que quedaron pendientes
    $st = db()->prepare('SELECT datos FROM nf_registros WHERE entidad = ? AND datos LIKE ?');
    $st->execute([ARCA_ENT, '%"nc_pendiente":true%']);
    foreach ($st->fetchAll() as $f) {
        $d = json_decode($f['datos'], true) ?: [];
        try { arca_nota_credito((string)$d['venta_id'], $u); $n++; } catch (Throwable $e) { if ($e->getCode() !== 422) break; }
    }
    return $n;
}
function arca_publica(array $fa): array {
    $c = arca_conf();
    return $fa + ['emisor' => ['cuit' => $c['cuit'], 'razon_social' => $c['razon_social'], 'domicilio' => $c['domicilio'], 'iibb' => $c['iibb'], 'inicio' => $c['inicio'],
        'condicion' => $c['condicion'] === 'MONO' ? 'Responsable Monotributo' : 'IVA Responsable Inscripto'], 'cond_receptor_txt' => ARCA_COND_RECEPTOR[(int)($fa['cond_receptor'] ?? 5)] ?? ''];
}

function funcion_arca(string $nombre, array $p, array $u): void {
    // ---- Pedir la factura de una venta (caja, autocobro o desde Ventas)
    if ($nombre === 'arcaFacturar') {
        $vid = preg_replace('/[^A-Za-z0-9_\-]/', '', (string)($p['venta_id'] ?? ''));
        $rec = ['doc' => (string)($p['doc'] ?? ''), 'cond' => (int)($p['cond'] ?? 5), 'nombre' => (string)($p['nombre'] ?? '')];
        if (!arca_listo()) responder(['estado' => 'sin_configurar']);
        try { responder(['estado' => 'autorizada', 'factura' => arca_publica(arca_facturar($vid, $rec, $u))]); }
        catch (Throwable $e) {
            if ($e->getCode() === 422) { arca_marcar_pendiente($vid, $rec, $e->getMessage(), $u); responder(['estado' => 'rechazada', 'error' => $e->getMessage()]); }
            arca_marcar_pendiente($vid, $rec, $e->getMessage(), $u);
            responder(['estado' => 'pendiente', 'error' => $e->getMessage()]);
        }
    }
    if ($nombre === 'arcaFacturaVer') {
        $fa = arca_factura_de(preg_replace('/[^A-Za-z0-9_\-]/', '', (string)($p['venta_id'] ?? '')));
        responder(['factura' => $fa ? arca_publica($fa) : null]);
    }
    if ($nombre === 'arcaEstadoCaja') {
        $c = arca_conf();
        responder(['activa' => arca_listo(), 'auto' => !empty($c['auto']), 'condicion' => $c['condicion'], 'entorno' => $c['entorno']]);
    }
    if (!es_admin($u)) error_api('Solo el dueño puede configurar la factura electrónica', 403);

    if ($nombre === 'arcaEstado') {
        $c = arca_conf(); $crt = (string)ajuste_leer('arca_crt');
        $vto = null; $sujeto = '';
        if ($crt !== '' && ($x = @openssl_x509_parse($crt))) { $vto = date('Y-m-d', $x['validTo_time_t']); $sujeto = (string)($x['subject']['CN'] ?? ''); }
        $st = db()->prepare('SELECT datos FROM nf_registros WHERE entidad = ?'); $st->execute([ARCA_ENT]);
        $pend = 0; $hoy = 0; foreach ($st as $f) { $d = json_decode($f['datos'], true) ?: []; if (($d['estado'] ?? '') === 'pendiente') $pend++; if (($d['fecha'] ?? '') === date('Y-m-d')) $hoy++; }
        responder(['conf' => $c, 'tiene_clave' => (string)ajuste_leer('arca_key') !== '', 'tiene_csr' => (string)ajuste_leer('arca_csr') !== '', 'tiene_crt' => $crt !== '',
                   'crt_vence' => $vto, 'crt_alias' => $sujeto, 'listo' => arca_listo(), 'pendientes' => $pend, 'hoy' => $hoy]);
    }
    if ($nombre === 'arcaConfigurar') {
        $c = arca_conf();
        $cuit = preg_replace('/\D/', '', (string)($p['cuit'] ?? $c['cuit']));
        if ($cuit !== '' && strlen($cuit) !== 11) error_api('El CUIT tiene 11 números');
        $n = ['cuit' => $cuit, 'razon_social' => trim(mb_substr((string)($p['razon_social'] ?? $c['razon_social']), 0, 100)),
              'condicion' => ($p['condicion'] ?? $c['condicion']) === 'MONO' ? 'MONO' : 'RI', 'domicilio' => trim(mb_substr((string)($p['domicilio'] ?? $c['domicilio']), 0, 120)),
              'iibb' => trim(mb_substr((string)($p['iibb'] ?? $c['iibb']), 0, 30)), 'inicio' => preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($p['inicio'] ?? '')) ? $p['inicio'] : $c['inicio'],
              'pv' => max(0, min(99998, (int)($p['pv'] ?? $c['pv']))), 'entorno' => ($p['entorno'] ?? $c['entorno']) === 'prod' ? 'prod' : 'homo', 'auto' => isset($p['auto']) ? !empty($p['auto']) : !empty($c['auto'])];
        if ($n['entorno'] !== $c['entorno']) ajuste_guardar('arca_ta_wsfe_' . $n['entorno'], null);
        ajuste_guardar('arca_conf', json_encode($n, JSON_UNESCAPED_UNICODE));
        responder(['ok' => true, 'conf' => $n]);
    }
    // Clave privada + pedido de certificado (.csr) para subir en ARCA
    if ($nombre === 'arcaGenerarCsr') {
        $c = arca_conf();
        if (strlen($c['cuit']) !== 11 || $c['razon_social'] === '') error_api('Primero guardá el CUIT y la razón social');
        $key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
        if (!$key) error_api('El servidor no pudo generar la clave');
        $alias = 'infinosky' . date('Ymd');
        $csr = openssl_csr_new(['countryName' => 'AR', 'organizationName' => mb_substr($c['razon_social'], 0, 60), 'commonName' => $alias, 'serialNumber' => 'CUIT ' . $c['cuit']], $key, ['digest_alg' => 'sha256']);
        if (!$csr) error_api('El servidor no pudo generar el pedido de certificado');
        openssl_pkey_export($key, $keyPem); openssl_csr_export($csr, $csrPem);
        ajuste_guardar('arca_key', $keyPem); ajuste_guardar('arca_csr', $csrPem); ajuste_guardar('arca_crt', null);
        responder(['ok' => true, 'csr' => $csrPem, 'alias' => $alias, 'archivo' => 'pedido-certificado-' . $c['cuit'] . '.csr']);
    }
    if ($nombre === 'arcaGuardarCrt') {
        $crt = trim((string)($p['crt'] ?? ''));
        if (!str_contains($crt, 'BEGIN CERTIFICATE')) error_api('Ese no parece el certificado que da ARCA (archivo .crt que empieza con -----BEGIN CERTIFICATE-----)');
        $key = (string)ajuste_leer('arca_key');
        if ($key === '') error_api('Primero generá el pedido de certificado desde acá');
        if (!@openssl_x509_check_private_key($crt, $key)) error_api('Ese certificado no corresponde al último pedido generado desde esta app. Generá uno nuevo y subilo en ARCA.');
        ajuste_guardar('arca_crt', $crt);
        foreach (['homo', 'prod'] as $e) ajuste_guardar('arca_ta_wsfe_' . $e, null);
        responder(['ok' => true]);
    }
    if ($nombre === 'arcaDescargarCsr') {
        responder(['csr' => (string)ajuste_leer('arca_csr'), 'archivo' => 'pedido-certificado-' . arca_conf()['cuit'] . '.csr']);
    }
    // Probar: inicia sesión en ARCA y pregunta el último número de cada tipo
    if ($nombre === 'arcaProbar') {
        if (!arca_listo()) error_api('Faltan datos: CUIT, punto de venta y certificado');
        try {
            $c = arca_conf();
            $tipos = $c['condicion'] === 'MONO' ? [11 => 'C'] : [6 => 'B', 1 => 'A'];
            $o = []; foreach ($tipos as $t => $l) $o[$l] = arca_ultimo($t);
            responder(['ok' => true, 'ultimos' => $o, 'entorno' => $c['entorno']]);
        } catch (Throwable $e) { error_api($e->getMessage(), 502); }
    }
    if ($nombre === 'arcaReintentar') {
        responder(['ok' => true, 'hechas' => arca_reintentar($u, 20, true)]);
    }
    error_api('Función de factura electrónica desconocida', 404);
}
