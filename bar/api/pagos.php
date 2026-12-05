<?php
// ============================================================
//  Cobros con uno o varios medios de pago (mixto):
//  ej. 300.000 = 150.000 transferencia + 150.000 a cuenta corriente.
//  Cada parte va a la caja con su medio; lo que va a cuenta corriente
//  se suma al saldo del cliente.
// ============================================================

const MEDIOS_PAGO = ['efectivo', 'transferencia', 'tarjeta', 'debito', 'credito', 'mercadopago', 'cheque', 'cuenta_corriente'];

// Lee lo que manda la app: 'pagos' [{medio, monto}] (mixto) o 'medio_pago' (uno solo, por el total)
function pagos_leer(array $p, float $total, bool $permiteCC = true): array {
    $l = [];
    foreach ((array)($p['pagos'] ?? []) as $x) {
        if (!is_array($x)) continue;
        $m = (string)($x['medio'] ?? ''); $v = round((float)($x['monto'] ?? 0), 2);
        if ($v <= 0) continue;
        if (!in_array($m, MEDIOS_PAGO, true) || (!$permiteCC && $m === 'cuenta_corriente')) error_api('Medio de pago no válido: ' . $m);
        $l[] = ['medio' => $m, 'monto' => $v];
    }
    if (!$l) {
        $m = in_array($p['medio_pago'] ?? '', MEDIOS_PAGO, true) ? $p['medio_pago'] : 'efectivo';
        if (!$permiteCC && $m === 'cuenta_corriente') $m = 'efectivo';
        return $total > 0 ? [['medio' => $m, 'monto' => round($total, 2)]] : [];
    }
    $suma = array_sum(array_column($l, 'monto'));
    if (abs($suma - $total) >= 1) error_api('Los montos del pago mixto suman $ ' . number_format($suma, 0, ',', '.') . ' y el total es $ ' . number_format($total, 0, ',', '.') . '. Revisalos.');
    return $l;
}
function pagos_medio_texto(array $pagos): string {
    if (count($pagos) === 1) return $pagos[0]['medio'];
    return 'mixto';
}
function pagos_detalle(array $pagos): string {
    $n = ['efectivo' => 'efectivo', 'transferencia' => 'transferencia', 'tarjeta' => 'tarjeta', 'debito' => 'débito', 'credito' => 'crédito', 'mercadopago' => 'QR Mercado Pago', 'cheque' => 'cheque', 'cuenta_corriente' => 'cuenta corriente', 'puntos' => 'con puntos'];
    return implode(' + ', array_map(fn($x) => '$ ' . number_format($x['monto'], 0, ',', '.') . ' ' . ($n[$x['medio']] ?? $x['medio']), $pagos));
}
// Registra cada parte: a la caja (Movimiento) o a la cuenta corriente del cliente
function pagos_registrar(array $pagos, array $mov, string $cliente, string $tel, array $u): array {
    $cc = 0;
    foreach ($pagos as $x) {
        if ($x['medio'] === 'cuenta_corriente') { $cc += $x['monto']; continue; }
        crear('Movimiento', array_merge($mov, ['tipo' => 'ingreso', 'monto' => $x['monto'], 'medio_pago' => $x['medio'],
            'concepto' => $mov['concepto'] . (count($pagos) > 1 ? ' (' . pagos_detalle($pagos) . ')' : '')]), $u);
    }
    if ($cc > 0) cuenta_corriente_sumar($cliente, $tel, $cc, (string)$mov['concepto'], $u, (string)($mov['negocio'] ?? 'repuestos'));
    return ['a_caja' => array_sum(array_column(array_filter($pagos, fn($x) => $x['medio'] !== 'cuenta_corriente'), 'monto')), 'a_cuenta' => $cc];
}
// Renglón del historial de una cuenta corriente (fiado, cobro o ajuste), con el saldo que quedó
const CC_RUBROS = ['repuesto' => 'Repuesto', 'mano_obra' => 'Mano de obra', 'otro' => 'Otro'];
function cc_historial(array $cc, string $tipo, float $monto, float $saldo, string $detalle, string $medio, array $u, string $rubro = '', string $fecha = ''): array {
    $h = is_array($cc['movimientos'] ?? null) ? $cc['movimientos'] : [];
    $e = ['fecha' => preg_match('/^\d{4}-\d{2}-\d{2}$/', $fecha) ? $fecha : date('Y-m-d'), 'hora' => date('H:i'), 'tipo' => $tipo, 'monto' => round($monto, 2), 'saldo' => round($saldo, 2),
            'detalle' => mb_substr($detalle, 0, 160), 'medio' => $medio, 'por' => trim((string)($u['full_name'] ?? '')) ?: (string)($u['email'] ?? '')];
    if (isset(CC_RUBROS[$rubro])) $e['rubro'] = $rubro;
    $h[] = $e;
    return array_slice($h, -400);
}
// Parte del saldo que todavía no tiene detalle (cuentas cargadas a mano solo con el total)
function cc_sin_detallar(array $cc): float {
    $s = (float)($cc['saldo'] ?? 0);
    foreach ((array)($cc['movimientos'] ?? []) as $m) {
        $v = (float)($m['monto'] ?? 0);
        $t = (string)($m['tipo'] ?? '');
        if (in_array($t, ['fiado', 'detalle', 'inicial'], true)) $s -= $v;
        elseif ($t === 'cobro' || $t === 'devolucion') $s += $v;
    }
    return (float)($cc['saldo'] ?? 0) <= 0 ? 0.0 : max(0, round($s, 2));
}
function cc_es_consumidor_final(string $n): bool { return (bool)preg_match('/^\s*(consumidor\s*final|cf|c\.f\.)?\s*$/i', $n); }
function cuenta_corriente_sumar(string $cliente, string $tel, float $monto, string $desc, array $u, string $negocio = 'repuestos'): void {
    if (cc_es_consumidor_final($cliente) && strlen(preg_replace('/\D/', '', $tel)) < 7) error_api('Para dejar una parte a cuenta corriente hace falta el nombre del cliente (no puede ser "consumidor final")');
    $nn = rep_txt($cliente); $t7 = substr(preg_replace('/\D/', '', $tel), -7);
    $cc = null;
    foreach (listar('CuentaCorriente', $u, [], '-created_date', 2000) as $c) {
        if (($nn !== '' && rep_txt($c['cliente_nombre'] ?? '') === $nn) || (strlen($t7) === 7 && substr(preg_replace('/\D/', '', (string)($c['telefono'] ?? '')), -7) === $t7)) { $cc = $c; break; }
    }
    if ($cliente === '' && !$cc) error_api('Para dejar una parte a cuenta corriente hace falta el nombre del cliente');
    $nuevo = round((float)($cc['saldo'] ?? 0) + $monto, 2);
    // Límite de fiado que puso el dueño (el dueño mismo puede pasarlo)
    $lim = (float)($cc['limite'] ?? 0);
    if ($lim > 0 && $nuevo > $lim + 0.5 && !es_admin($u)) error_api(($cc['cliente_nombre'] ?? 'El cliente') . ' tiene un límite de fiado de $ ' . number_format($lim, 0, ',', '.') . ' y ya debe $ ' . number_format((float)($cc['saldo'] ?? 0), 0, ',', '.') . '. Puede fiar hasta $ ' . number_format(max(0, $lim - (float)($cc['saldo'] ?? 0)), 0, ',', '.') . '.');
    $h = cc_historial($cc ?: [], 'fiado', $monto, $nuevo, $desc, '', $u);
    if (!empty($GLOBALS['__cc_items'])) $h[count($h) - 1]['items'] = array_slice($GLOBALS['__cc_items'], 0, 80);
    if ($cc) actualizar('CuentaCorriente', $cc['id'], ['saldo' => $nuevo, 'movimientos' => $h], $u);
    else crear('CuentaCorriente', ['cliente_nombre' => $cliente, 'telefono' => $tel, 'saldo' => $nuevo, 'notas' => '', 'negocio' => $negocio, 'movimientos' => $h], $u);
}
