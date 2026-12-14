/**
 * subir.js — Subir al Drive lo de la PC del trabajo, SOLO lo que falta (pedido de Carlos, 14/12/2026).
 * Carlos elige todos los archivos del mes (o la carpeta entera); la app decide a qué carpeta va cada uno, pregunta al
 * servidor qué hay en esas carpetas y sube únicamente los que no están. Antes de subir muestra la lista para revisarla.
 * Lo usan la app (pantalla) y las pruebas. El servidor (SubirDriveSrv.gs) vuelve a controlar que no esté antes de crear.
 *
 * Destinos (los mismos de siempre, dentro de JUICIOS/<n>. ESCRITOS E INFORMES <año>/<n>. <MES>):
 *   facturas     → …/HONORARIOS <año>/FACTURA ELECTRONICA/FACTURAS <año>   (por año)
 *   word         → <MES>/JUDICIAL (o el mes, si no tiene JUDICIAL)
 *   firmados     → <MES>/JUDICIAL/FIRMADO DIGITALMENTE
 *   digitalizado → <MES>/JUDICIAL/DIGITALIZADO PARA LA FIRMA   (PDF sin firma digital)
 *   demandas     → <MES>/DEMANDAS/FIRMADAS DIGITALMENTE
 *   demandasSF   → <MES>/DEMANDAS                                (demanda sin firma digital)
 * El mes sale de la fecha del archivo (última modificación).
 */
var Subir = (function () {
  'use strict';

  var MAX_BYTES = 20 * 1024 * 1024;
  var EXT_OK = /\.(pdf|docx?|rtf|odt|jpe?g|png)$/i;
  var MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
  var DESTINOS = {
    facturas: 'Facturas', word: 'Escritos en Word', firmados: 'PDF firmados', digitalizado: 'PDF para firmar (sin firma)',
    demandas: 'Demandas firmadas', demandasSF: 'Demandas sin firma'
  };

  function sinTildes(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, ''); }

  /** Para comparar nombres: mayúsculas, sin tildes, espacios simples, sin el " (1)" que agrega Windows a las copias. */
  function normal(nombre) {
    return sinTildes(nombre).toUpperCase().replace(/\s+/g, ' ').replace(/\s*\(\d{1,2}\)(?=\.[A-Z0-9]+$)/, '').trim();
  }

  /** Nombre seguro para el Drive (sin barras ni caracteres de control). */
  function limpio(nombre) {
    return String(nombre || '').replace(/[\\/\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  }

  /** ¿El PDF tiene firma digital? (los firmados llevan /ByteRange y un /Sig; basta con leer el texto "latin1" del archivo). */
  function pdfFirmado(texto) {
    return /\/ByteRange\s*\[/.test(texto) && /\/(adbe\.pkcs7|ETSI\.CAdES|Sig\b)/.test(texto);
  }

  /** "AAAA-MM" de la fecha del archivo (hora local). */
  function mesDe(ms) {
    var d = new Date(ms);
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
  }

  function nombreMes(m) { var p = String(m).split('-'); var n = MESES[Number(p[1]) - 1] || ''; return n.charAt(0) + n.slice(1).toLowerCase() + ' ' + p[0]; }

  /**
   * A qué carpeta va un archivo. a: {nombre, ruta?, firmado?}  (ruta: la carpeta de la PC, si se eligió una carpeta entera).
   * Devuelve {clave} o {clave: null, motivo}.
   */
  function clasificar(a) {
    var n = sinTildes(a.nombre).toUpperCase(), r = sinTildes(a.ruta || '').toUpperCase();
    if (/^~\$|^\./.test(a.nombre)) return { clave: null, motivo: 'archivo temporal' };
    if (!EXT_OK.test(a.nombre)) return { clave: null, motivo: 'tipo de archivo que no se sube' };
    if (a.tam > MAX_BYTES) return { clave: null, motivo: 'pesa más de 20 MB' };
    var pdf = /\.PDF$/.test(n), word = /\.(DOCX?|RTF|ODT)$/.test(n);
    if (word) return { clave: 'word' };
    if (pdf && /FACTURA/.test(n + ' ' + r)) return { clave: 'facturas' };
    var firmado = a.firmado === true || (pdf && a.firmado == null && /FIRMAD/.test(r)) || (!pdf && /FIRMAD/.test(r));
    var demanda = /DEMANDA/.test(n) || /(^|\/)DEMANDAS(\/|$)/.test(r);
    if (demanda) return { clave: firmado ? 'demandas' : 'demandasSF' };
    return { clave: firmado ? 'firmados' : 'digitalizado' };
  }

  /** Clave del destino en el servidor: facturas van por año, lo demás por mes. */
  function destino(clave, mes) { return clave === 'facturas' ? 'facturas|' + mes.slice(0, 4) : clave + '|' + mes; }

  /**
   * items: [{nombre, tam, mes, clave}]; existentes: {destino: [{n, s}]}
   * → cada item con estado: 'falta' (se sube), 'ya' (mismo nombre), 'distinto' (mismo nombre, otro tamaño: no se sube salvo que lo tildes),
   *   'repetido' (el mismo archivo elegido dos veces).
   */
  function comparar(items, existentes) {
    var vistos = {};
    return items.map(function (it) {
      if (!it.clave) return Object.assign({}, it, { estado: 'no' });
      var d = destino(it.clave, it.mes), k = d + '|' + normal(it.nombre);
      if (vistos[k]) return Object.assign({}, it, { destino: d, estado: 'repetido' });
      vistos[k] = true;
      var igual = (existentes[d] || []).filter(function (x) { return normal(x.n) === normal(it.nombre); });
      var estado = !igual.length ? 'falta' : igual.some(function (x) { return !x.s || Math.abs(Number(x.s) - it.tam) <= 2048; }) ? 'ya' : 'distinto';
      return Object.assign({}, it, { destino: d, estado: estado });
    });
  }

  /** Meses que hacen falta consultar (sin repetir, ordenados). */
  function meses(items) {
    var m = {};
    items.forEach(function (it) { if (it.clave) m[it.mes] = true; });
    return Object.keys(m).sort();
  }

  return { clasificar: clasificar, comparar: comparar, meses: meses, mesDe: mesDe, nombreMes: nombreMes, destino: destino, normal: normal,
           limpio: limpio, pdfFirmado: pdfFirmado, DESTINOS: DESTINOS, MAX_BYTES: MAX_BYTES, MESES: MESES };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Subir;
