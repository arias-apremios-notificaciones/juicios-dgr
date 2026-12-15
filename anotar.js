/**
 * anotar.js — "Anotar" y "Reclamar" para el MAESTRO, como en Honorarios (pedido 8 de la lista del 02/12/2026; definido el 14/12/2026).
 * Lo usan la app y el Apps Script.
 *
 * Anotar: agrega "- dd/mm/aaaa: TEXTO" al SEGUIMIENTO de uno o varios juicios (con confirmación). Las frases rápidas son
 *   las más usadas por Carlos en 2025-2026; el texto es libre (Carlos: "lo dejamos abierto"). Puede cambiar el ESTADO a la vez:
 *   la app lo SUGIERE según la frase y Carlos lo confirma o lo deja como está.
 * Reclamar: mensaje al deudor por la deuda principal (WhatsApp / mail / copiar), SIN MONTO (Carlos, 14/12/2026), con el
 *   recordatorio del plan de facilidades. Celular y mail se guardan en la pestaña CONTACTOS de la planilla del motor (por CUIT).
 */
var AnotarMaestro = (function () {
  'use strict';

  var FRASES = ['PIDO SENTENCIA', 'PIDO SENTENCIA DE NUEVO', 'SALIÓ SENTENCIA', 'INICIO DEMANDA', 'SE INTIMÓ DE PAGO',
                'ENTREGO MANDAMIENTO A OFICIALES AD HOC PARA INTIMAR', 'ACOMPAÑO BONO DE MOVILIDAD', 'PIDO OFICIOS PARA INHIBICIÓN DE BIENES',
                'REMITO EXPTE A COBROS', 'DEVUELVO EXPTE A COBROS', 'DEUDA Y HONORARIOS CANCELADOS. ARCHIVAR'];

  // Frase → ESTADO sugerido (solo se sugiere; Carlos decide). El primero que coincide.
  var SUGERIDOS = [
    [/ARCHIVAR|CANCELAD[OA]S? (TOTAL|LA DEUDA Y|DEUDA Y)/, 'CANCELADO TOTAL'],
    [/SALI[OÓ] SENTENCIA|SE NOTIFIC[OÓ] SENTENCIA/, 'SENTENCIA'],
    [/SE INTIM[OÓ]|ENTREGO MANDAMIENTO/, 'INTIMACION'],
    [/INICIO DEMANDA/, 'DEMANDA'],
    [/PIDO (NUEVAMENTE )?SENTENCIA/, 'AUTOS P/RESOLVER'],
    [/EDICTO/, 'EDICTOS'],
    [/OPUSO EXCEPCION|CONTESTO EXCEPCION|EXCEPCIONES/, 'CON EXCEPCIONES'],
    [/PLAN DE PAGO/, 'PLAN DE PAGOS ACTIVO']
  ];

  function sinTildes(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, ''); }

  /** El texto como queda en el MAESTRO: mayúsculas, una sola línea, sin espacios de más. */
  function limpiar(t) { return String(t || '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 500); }

  /** ESTADO que conviene poner con esta anotación, o '' si no hay que cambiarlo (o ya está así). */
  function estadoSugerido(texto, actual) {
    var t = sinTildes(texto).toUpperCase();
    for (var i = 0; i < SUGERIDOS.length; i++) {
      if (SUGERIDOS[i][0].test(t) || SUGERIDOS[i][0].test(String(texto).toUpperCase())) return SUGERIDOS[i][1] === String(actual || '').trim() ? '' : SUGERIDOS[i][1];
    }
    return '';
  }

  /** "AAAA-MM-DD" → "- dd/mm/aaaa: TEXTO" */
  function linea(fechaIso, texto) { var f = String(fechaIso); return '- ' + f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4) + ': ' + limpiar(texto); }

  /** Celular para wa.me: solo dígitos, con 549 adelante (sin el 0 de la característica). Vacío si no sirve. */
  function celular(t) {
    var d = String(t || '').replace(/\D/g, '');
    if (!d) return '';
    if (/^549\d{10}$/.test(d)) return d;
    if (/^54\d{10}$/.test(d)) return '549' + d.slice(2);
    d = d.replace(/^0/, '');
    return /^\d{10}$/.test(d) ? '549' + d : '';
  }

  function mailValido(t) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(t || '').trim()); }

  /** Clave del contacto: el CUIT (solo dígitos) o, si no hay, el nombre del deudor. */
  function claveContacto(cuit, d) {
    var c = String(cuit || '').replace(/\D/g, '');
    return c.length >= 8 ? c : 'D:' + sinTildes(d).toUpperCase().replace(/\s+/g, ' ').trim();
  }

  var PLAN = 'Le recordamos que hasta el último día hábil del mes se encuentra vigente el plan de facilidades de pago para regularizar la deuda en juicio, con importantes reducciones de intereses.';

  /** Mensaje de reclamo de la deuda principal. SIN MONTO. j: {e, d} o varios juicios del mismo deudor [{e, d}, …]. */
  function reclamo(j) {
    var l = [].concat(j), d = l[0] ? l[0].d : '';
    var exptes = l.map(function (x) { return x.e; });
    var cual = exptes.length === 1 ? 'el juicio "PROVINCIA DE TUCUMÁN –D.G.R.– c/ ' + d + ' s/ Ejecución Fiscal", Expte. N° ' + exptes[0]
                                   : 'los juicios de ejecución fiscal que la Provincia de Tucumán (D.G.R.) le sigue, Exptes. N° ' + exptes.slice(0, -1).join(', ') + ' y ' + exptes[exptes.length - 1];
    return ['Estimados: me comunico en mi carácter de Apoderado Fiscal de la Dirección General de Rentas de Tucumán por la deuda reclamada en ' + cual + '.',
            '', PLAN,
            '', 'Para cancelar o regularizar la deuda, puede comunicarse respondiendo este mensaje. Quedo a disposición.',
            '', 'Dr. Carlos E. Arias', 'Apoderado Fiscal – DGR Tucumán – Mat. 4831'].join('\n');
  }

  function asuntoReclamo(j) {
    var l = [].concat(j);
    return 'Deuda en ejecución fiscal – ' + (l.length === 1 ? 'Expte. ' + l[0].e : 'Exptes. ' + l.map(function (x) { return x.e; }).join(', ')) + ' – ' + (l[0] ? l[0].d : '');
  }

  return { FRASES: FRASES, limpiar: limpiar, estadoSugerido: estadoSugerido, linea: linea, celular: celular, mailValido: mailValido,
           claveContacto: claveContacto, reclamo: reclamo, asuntoReclamo: asuntoReclamo, PLAN: PLAN };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = AnotarMaestro;
