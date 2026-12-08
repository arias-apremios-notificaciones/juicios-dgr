/**
 * listado.js — Listados personalizados (pedido 6 de Carlos, 02/12/2026; parte (a), sin IA).
 *
 * Carlos tilda juicios en Buscar (de una o de varias búsquedas, o pegando números de expediente) y arma un listado:
 * elige el orden, si agrupa (por deudor, estado o juzgado) y qué columnas lleva; después lo imprime / guarda en PDF,
 * lo descarga para Excel (CSV con ";" y coma decimal, como lo abre Excel en castellano) o lo copia como texto.
 * Los tildados se guardan en el dispositivo (localStorage) hasta que los saque o vacíe el listado.
 * Acá solo está la lógica (sin pantalla): se prueba con pruebas/prueba_listado.js.
 */
var Listado = (function () {
  'use strict';

  var B = typeof Buscador !== 'undefined' ? Buscador : require('./buscar.js');

  var COLUMNAS = [
    { id: 'd', t: 'Deudor', fija: true },
    { id: 'c', t: 'CUIT' },
    { id: 'e', t: 'Expte.', fija: true },
    { id: 'n', t: 'Juzgado' },
    { id: 'g', t: 'Estado' },
    { id: 'i', t: 'Importe', num: true },
    { id: 'fm', t: 'Últ. mov.' },
    { id: 'um', t: 'Último movimiento' }
  ];
  var POR_DEFECTO = ['d', 'e', 'n', 'g', 'i', 'fm'];

  var ORDENES = [
    { id: 'tildado', t: 'En el orden en que los tildé' },
    { id: 'deudor', t: 'Deudor (A → Z)' },
    { id: 'importe', t: 'Importe (de mayor a menor)' },
    { id: 'expte', t: 'Expediente (del más viejo al más nuevo)' },
    { id: 'ultimo', t: 'Último movimiento (el más viejo primero)' },
    { id: 'estado', t: 'Estado' },
    { id: 'juzgado', t: 'Juzgado' }
  ];
  var GRUPOS = [
    { id: '', t: 'Sin agrupar' },
    { id: 'd', t: 'Por deudor (con subtotal)' },
    { id: 'g', t: 'Por estado (con subtotal)' },
    { id: 'n', t: 'Por juzgado (con subtotal)' }
  ];

  // ───────── Datos de cada juicio ─────────
  function normal(s) { return String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim(); }
  function cuit(c) { c = String(c || '').replace(/\D/g, ''); return c.length === 11 ? c.slice(0, 2) + '-' + c.slice(2, 10) + '-' + c.slice(10) : c; }
  function numero(v) {
    if (typeof v === 'number') return v;
    if (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim())) return Number(v);
    return null;
  }
  function pesos(v) {
    var n = numero(v);
    if (n == null) return '';
    var p = n.toFixed(2).split('.');
    return '$ ' + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + p[1];
  }
  /** Fecha del último movimiento (ISO): col. K; si está vacía, la última línea fechada del SEGUIMIENTO. */
  function ultimoIso(f) {
    if (f.k) return String(f.k).slice(0, 10);
    var l = B.seguimiento(f.f).filter(function (x) { return x.fecha; })[0];
    return l ? l.fecha.split('/').reverse().join('-') : '';
  }
  function fechaDmy(iso) { return iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : ''; }

  /** Texto de una celda (pantalla, impresión y texto copiado). */
  function valor(f, col) {
    switch (col) {
      case 'd': return f.d || '';
      case 'c': return cuit(f.c);
      case 'e': return f.e || '';
      case 'n': return f.n ? B.nominacion(f.n).texto : '';
      case 'g': return f.g || 'SIN ESTADO';
      case 'i': return pesos(f.i);
      case 'fm': return fechaDmy(ultimoIso(f));
      case 'um': return B.ultimaLinea(f.f).texto || '';
    }
    return '';
  }

  // ───────── Orden y grupos ─────────
  /** Clave para ordenar expedientes: año (2 dígitos → 19xx/20xx) y número. */
  function claveOrdenExpte(e) {
    var k = B.exptesDe(e)[0];
    if (!k) return [9999, 0];
    var p = k.split('/'), a = Number(p[1]);
    return [a < 70 ? 2000 + a : 1900 + a, Number(p[0])];
  }
  function comparar(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

  /** Devuelve una copia ordenada (no toca la original). Empates: por deudor y expediente. */
  function ordenar(filas, criterio) {
    var conPos = filas.map(function (f, i) { return { f: f, i: i }; });
    if (!criterio || criterio === 'tildado') return filas.slice();
    function porDeudorExpte(x, y) {
      return comparar(normal(x.f.d), normal(y.f.d)) || comparar(claveOrdenExpte(x.f.e)[0], claveOrdenExpte(y.f.e)[0]) ||
             comparar(claveOrdenExpte(x.f.e)[1], claveOrdenExpte(y.f.e)[1]) || x.i - y.i;
    }
    var fn = {
      deudor: porDeudorExpte,
      importe: function (x, y) {
        var a = numero(x.f.i), b = numero(y.f.i);
        if (a == null && b == null) return porDeudorExpte(x, y);
        if (a == null) return 1;
        if (b == null) return -1;
        return b - a || porDeudorExpte(x, y);
      },
      expte: function (x, y) {
        var a = claveOrdenExpte(x.f.e), b = claveOrdenExpte(y.f.e);
        return a[0] - b[0] || a[1] - b[1] || x.i - y.i;
      },
      ultimo: function (x, y) {
        var a = ultimoIso(x.f), b = ultimoIso(y.f);
        if (!a && !b) return porDeudorExpte(x, y);
        if (!a) return 1;
        if (!b) return -1;
        return comparar(a, b) || porDeudorExpte(x, y);
      },
      estado: function (x, y) { return comparar(normal(x.f.g || 'ZZZ'), normal(y.f.g || 'ZZZ')) || porDeudorExpte(x, y); },
      juzgado: function (x, y) { return comparar(valor(x.f, 'n') || 'ZZZ', valor(y.f, 'n') || 'ZZZ') || porDeudorExpte(x, y); }
    }[criterio];
    if (!fn) return filas.slice();
    return conPos.sort(fn).map(function (x) { return x.f; });
  }

  function total(filas) {
    return filas.reduce(function (s, f) { var n = numero(f.i); return s + (n || 0); }, 0);
  }

  /** Grupos en el orden en que aparecen en la lista ya ordenada: [{ nombre, filas, total }]. Sin "por": un solo grupo. */
  function agrupar(filas, por) {
    if (!por) return [{ nombre: '', filas: filas, total: total(filas) }];
    var grupos = [], idx = {};
    filas.forEach(function (f) {
      var nombre = por === 'd' ? (f.d || 'SIN DEUDOR') : valor(f, por) || 'SIN DATO';
      var k = por === 'd' ? (String(f.c || '').replace(/\D/g, '') || normal(f.d)) : normal(nombre);
      if (!(k in idx)) { idx[k] = grupos.length; grupos.push({ nombre: nombre, filas: [] }); }
      grupos[idx[k]].filas.push(f);
    });
    grupos.forEach(function (g) { g.total = total(g.filas); });
    return grupos;
  }

  // ───────── Salidas ─────────
  function columnasDe(ids) {
    var lista = COLUMNAS.filter(function (c) { return c.fija || (ids || POR_DEFECTO).indexOf(c.id) >= 0; });
    return lista;
  }

  function celdaCsv(v) {
    v = String(v == null ? '' : v);
    return /[";\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function numeroCsv(v) { var n = numero(v); return n == null ? '' : n.toFixed(2).replace('.', ','); }

  /**
   * CSV para Excel en castellano: BOM (acentos bien), ";" como separador e importes con coma decimal, sin "$" (Excel los suma).
   * Si está agrupado, la primera columna dice el grupo y al pie de cada grupo va su subtotal.
   */
  function csv(titulo, filas, opc) {
    opc = opc || {};
    var cols = columnasDe(opc.columnas), grupos = agrupar(ordenar(filas, opc.orden), opc.agrupar);
    var cab = (opc.agrupar ? ['Grupo'] : []).concat(cols.map(function (c) { return c.t; }));
    var lineas = [celdaCsv(titulo), '', cab.map(celdaCsv).join(';')];
    var conImporte = cols.some(function (c) { return c.id === 'i'; });
    function filaTotal(etiqueta, monto) {
      var celdas = (opc.agrupar ? [''] : []).concat(cols.map(function (c, i) { return c.id === 'i' ? numeroCsv(monto) : i === 0 ? etiqueta : ''; }));
      return celdas.map(celdaCsv).join(';');
    }
    grupos.forEach(function (g) {
      g.filas.forEach(function (f) {
        var celdas = (opc.agrupar ? [g.nombre] : []).concat(cols.map(function (c) { return c.id === 'i' ? numeroCsv(f.i) : valor(f, c.id); }));
        lineas.push(celdas.map(celdaCsv).join(';'));
      });
      if (opc.agrupar && conImporte) lineas.push(filaTotal('Subtotal ' + g.nombre + ' (' + g.filas.length + ')', g.total));
    });
    if (conImporte) lineas.push(filaTotal('TOTAL (' + filas.length + ' juicios)', total(filas)));
    return '﻿' + lineas.join('\r\n') + '\r\n';
  }

  /** Texto para pegar en un mail o WhatsApp: una línea por juicio, numeradas; subtotales si está agrupado. */
  function texto(titulo, filas, opc) {
    opc = opc || {};
    var cols = columnasDe(opc.columnas).filter(function (c) { return c.id !== 'd'; });
    var grupos = agrupar(ordenar(filas, opc.orden), opc.agrupar), n = 0, sal = [titulo, ''];
    var conImporte = cols.some(function (c) { return c.id === 'i'; });
    grupos.forEach(function (g) {
      if (opc.agrupar) sal.push(g.nombre.toUpperCase() + (conImporte ? ' — subtotal ' + pesos(g.total) : '') + ' (' + g.filas.length + ')');
      g.filas.forEach(function (f) {
        n++;
        var partes = cols.map(function (c) {
          var v = valor(f, c.id);
          if (!v) return '';
          return c.id === 'e' ? 'Expte. ' + v : c.id === 'c' ? 'CUIT ' + v : c.id === 'fm' ? 'últ. mov. ' + v : v;
        }).filter(Boolean);
        sal.push(n + '. ' + (opc.agrupar === 'd' ? '' : (f.d || '') + ' · ') + partes.join(' · '));
      });
      if (opc.agrupar) sal.push('');
    });
    if (conImporte) sal.push((opc.agrupar ? '' : '\n') + 'Total: ' + pesos(total(filas)) + ' (' + filas.length + ' juicios)');
    return sal.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  /**
   * Números de expediente pegados (de un mail, una lista, un Excel) → juicios del MAESTRO.
   * Devuelve { exptes: [f.e de cada juicio encontrado, sin repetir], faltan: ['123/24', …] }.
   */
  function desdeTexto(filas, txt) {
    var buscados = B.exptesDe(txt), vistos = {}, sal = { exptes: [], faltan: [] };
    buscados.forEach(function (k) {
      if (vistos[k]) return;
      vistos[k] = true;
      var hallados = filas.filter(function (f) { return B.exptesDe(f.e).indexOf(k) >= 0; });
      if (!hallados.length) sal.faltan.push(k);
      hallados.forEach(function (f) { if (sal.exptes.indexOf(f.e) < 0) sal.exptes.push(f.e); });
    });
    return sal;
  }

  /** Nombre de archivo sin caracteres raros: "Listado - <titulo>.csv". */
  function nombreArchivo(titulo, ext) {
    var t = String(titulo || 'Listado').replace(/[\\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80);
    return t + '.' + ext;
  }

  return { COLUMNAS: COLUMNAS, POR_DEFECTO: POR_DEFECTO, ORDENES: ORDENES, GRUPOS: GRUPOS,
           valor: valor, ordenar: ordenar, agrupar: agrupar, total: total, columnasDe: columnasDe, pesos: pesos,
           csv: csv, texto: texto, desdeTexto: desdeTexto, nombreArchivo: nombreArchivo };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Listado;
