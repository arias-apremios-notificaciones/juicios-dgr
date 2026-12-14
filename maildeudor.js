/**
 * maildeudor.js — Mail al deudor: "su deuda está en juicio" + la demanda firmada adjunta (pedido de Carlos, 14/12/2026).
 * Sirve sobre todo para deudores de otras jurisdicciones. Lo usan la app y el Apps Script.
 *
 * El mail sale SIEMPRE desde el correo oficial de Rentas (Outlook de la PC del trabajo), que la app no puede usar:
 * la app arma un archivo .eml "sin enviar" (X-Unsent: 1) con asunto, texto y la demanda adjunta; Outlook lo abre
 * como un mail nuevo y Carlos pone el destinatario (si falta) y lo manda. Respaldo: copiar el texto y bajar el PDF.
 *
 * Decisiones de Carlos (14/12/2026): en el mail NO va el detalle de deuda (solo la demanda firmada adjunta);
 * se agrega el recordatorio del plan de facilidades de pago vigente hasta el último día hábil del mes.
 * Nunca números de cuenta en el texto.
 */
var MailDeudor = (function () {
  'use strict';

  var FIRMA = ['Dr. Carlos E. Arias', 'Apoderado Fiscal – DGR Tucumán – Mat. 4831'];
  var PLAN = 'Le recordamos que hasta el último día hábil del mes se encuentra vigente el plan de facilidades de pago para regularizar la deuda en juicio, con importantes reducciones de intereses.';

  function caratulaPorDefecto(d) { return 'PROVINCIA DE TUCUMÁN -D.G.R.- c/ ' + d + ' s/ EJECUCIÓN FISCAL'; }

  /** datos: {e, d, caratula?, juzgado?} → {asunto, cuerpo} */
  function texto(datos) {
    var d = String(datos.d || '').trim(), e = String(datos.e || '').trim();
    var ante = datos.juzgado ? 'ante ' + String(datos.juzgado).trim().replace(/^(el|la)\s+/i, function (x) { return x.toLowerCase(); })
                             : 'ante los Tribunales de la Provincia de Tucumán';
    var cuerpo = [
      'De mi consideración:',
      '',
      'Me dirijo a Ud. en mi carácter de Apoderado Fiscal de la Dirección General de Rentas de la Provincia de Tucumán, a fin de comunicarle que la deuda que mantiene con la Provincia se encuentra en ejecución fiscal ' + ante + ', en los autos caratulados "' + (datos.caratula || caratulaPorDefecto(d)) + '", Expte. N° ' + e + '.',
      '',
      'Se adjunta copia de la demanda, en la que consta el detalle de la deuda reclamada.',
      '',
      PLAN,
      '',
      'Para cancelar o regularizar la deuda, puede comunicarse respondiendo este correo.',
      '',
      'Saludos cordiales.',
      ''
    ].concat(FIRMA).join('\n');
    return { asunto: 'Deuda con la Provincia de Tucumán (DGR) en ejecución fiscal – Expte. ' + e + ' – ' + d, cuerpo: cuerpo };
  }

  // ---- Elegir la demanda del Drive (los PDF se llaman "<DEMANDADO> - DEMANDA DIGITAL[_firmado].pdf", sin el Nº de expte) ----
  var SOCIEDAD = /^(S\.?A\.?|S\.?R\.?L\.?|S\.?A\.?S\.?|S\.?H\.?|S\.?C\.?|SOC|DE|DEL|LA|LAS|LOS|EL|Y|E|CIA)$/;
  function palabras(t) {
    return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9Ñ.]+/g, ' ').trim().split(/\s+/)
      .map(function (p) { return p.replace(/\.+$/, ''); }).filter(function (p) { return p && !SOCIEDAD.test(p); });
  }
  /** La palabra con la que se busca en el Drive (la primera que importa del nombre). */
  function palabraClave(d) { return (palabras(d).filter(function (p) { return p.replace(/\./g, '').length >= 3; })[0]) || ''; }

  function dmyAFecha(t) { var m = String(t || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : null; }

  /**
   * archivos: [{id, nombre, carpeta, fecha (ISO), bytes}] → los que corresponden al demandado, sin copias repetidas,
   * ordenados: firmados primero, más parecido el nombre, más cerca de la fecha de la demanda en el SAE.
   */
  function ordenarDemandas(archivos, d, fechaDemanda) {
    var buscadas = palabras(d), clave = palabraClave(d), ref = dmyAFecha(fechaDemanda), vistos = {};
    return (archivos || []).map(function (a) {
      var nombre = String(a.nombre || ''), quien = nombre.split(/\s+-\s+DEMANDA/i)[0];
      var tiene = palabras(quien), coinciden = buscadas.filter(function (p) { return tiene.indexOf(p) >= 0; }).length;
      var dias = ref != null && a.fecha ? Math.abs(Date.parse(a.fecha) - ref) / 86400000 : null;
      return Object.assign({}, a, { firmado: /firmad/i.test(nombre), parecido: buscadas.length ? coinciden / Math.max(buscadas.length, tiene.length) : 0, dias: dias == null ? null : Math.round(dias) });
    }).filter(function (a) {
      if (!/DEMANDA/i.test(a.nombre) || !/\.pdf$/i.test(a.nombre) || !clave) return false;
      if (palabras(a.nombre.split(/\s+-\s+DEMANDA/i)[0]).indexOf(clave) < 0) return false;
      var k = a.nombre + '|' + a.bytes;
      if (vistos[k]) return false;
      vistos[k] = true; return true;
    }).sort(function (x, y) {
      return (y.firmado - x.firmado) || (y.parecido - x.parecido) || ((x.dias == null ? 1e9 : x.dias) - (y.dias == null ? 1e9 : y.dias)) || String(y.fecha).localeCompare(String(x.fecha));
    });
  }

  // ---- Archivo .eml que Outlook abre como mail nuevo, sin enviar ----
  function b64(bytesOTexto) {
    if (typeof Buffer !== 'undefined') return Buffer.from(bytesOTexto).toString('base64');
    if (typeof bytesOTexto === 'string') bytesOTexto = new TextEncoder().encode(bytesOTexto);
    var s = '';
    for (var i = 0; i < bytesOTexto.length; i += 0x8000) s += String.fromCharCode.apply(null, bytesOTexto.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function cortar76(t) { return String(t).replace(/\s+/g, '').replace(/.{1,76}/g, '$&\r\n').replace(/\r\n$/, ''); }
  function ascii(t) { return /^[\x20-\x7e]*$/.test(t); }
  /** Encabezado con tildes en palabras codificadas cortas (RFC 2047), sin partir letras. */
  function encabezado(t) {
    if (ascii(t)) return t;
    var partes = [], actual = '';
    Array.from(t).forEach(function (c) {
      if (Buffer_len(actual + c) > 42) { partes.push(actual); actual = ''; }
      actual += c;
    });
    if (actual) partes.push(actual);
    return partes.map(function (p) { return '=?UTF-8?B?' + b64(p) + '?='; }).join('\r\n ');
  }
  function Buffer_len(s) { return typeof Buffer !== 'undefined' ? Buffer.byteLength(s) : new TextEncoder().encode(s).length; }
  function nombreAscii(n) { return String(n).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, ''); }

  /** {de?, para?, asunto, cuerpo, adjunto?: {nombre, base64}} → texto del .eml (CRLF). Sin "de", Outlook usa su cuenta. */
  function eml(m) {
    var limite = '----=_JuiciosDGR_' + Math.random().toString(36).slice(2, 12);
    var l = [];
    if (m.de) l.push('From: ' + String(m.de).replace(/[\r\n]/g, ' ').trim());
    if (m.para) l.push('To: ' + String(m.para).replace(/[\r\n]/g, ' ').trim());
    l.push('Subject: ' + encabezado(String(m.asunto || '').replace(/[\r\n]+/g, ' ')), 'X-Unsent: 1', 'MIME-Version: 1.0');
    var texto = ['Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', cortar76(b64(String(m.cuerpo || '').replace(/\r?\n/g, '\r\n')))];
    if (!m.adjunto) return l.concat(texto).join('\r\n') + '\r\n';
    var n = String(m.adjunto.nombre || 'demanda.pdf');
    var nomb = 'filename="' + nombreAscii(n) + '"' + (ascii(n) ? '' : '; filename*=UTF-8\'\'' + encodeURIComponent(n));
    l.push('Content-Type: multipart/mixed; boundary="' + limite + '"', '', 'This is a multi-part message in MIME format.', '--' + limite);
    l = l.concat(texto, ['--' + limite, 'Content-Type: application/pdf; name="' + nombreAscii(n) + '"', 'Content-Transfer-Encoding: base64',
      'Content-Disposition: attachment; ' + nomb, '', cortar76(m.adjunto.base64), '--' + limite + '--', '']);
    return l.join('\r\n');
  }

  return { texto: texto, ordenarDemandas: ordenarDemandas, palabraClave: palabraClave, eml: eml, b64: b64, PLAN: PLAN };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = MailDeudor;
