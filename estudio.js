/**
 * Estudio.js — Estudio de un deudor con Claude (pedido 6 (b) de Carlos, 02/12/2026).
 *
 * Solo la lógica (sin servicios de Google): qué juicios entran, el texto que recibe Claude, los pedidos a la API
 * y la lectura de las respuestas. El servidor (EstudioSrv.gs) junta los datos del MAESTRO y del SAE, hace las llamadas
 * y guarda el resultado en Drive. Se prueba con pruebas/prueba_estudio.js.
 *
 * Cómo trabaja (pensado para que cada llamada sea corta y no se corte el Apps Script):
 *   1) los juicios van a Claude de a POR_LLAMADA: por cada uno devuelve estado procesal, embargos, qué falta y el próximo paso;
 *   2) con esas fichas, una segunda llamada arma la estrategia para el deudor.
 * Modelos (decisión de Carlos, 02/12/2026): Opus 5.5 para estudios y escritos; Sonnet 5.5 para consultas rápidas.
 * Los datos de los juicios son públicos (Carlos, 02/12/2026). La clave de la API vive SOLO en las propiedades del script.
 */
var Estudio = (function () {
  'use strict';

  var B = typeof Buscador !== 'undefined' ? Buscador : require('./buscar.js');
  // Este archivo lo usan la app (pantalla del estudio) y el Apps Script (se copia en TODO_EN_UNO.gs).

  var API = { URL: 'https://api.anthropic.com/v1/messages', VERSION: '2026-10-21' };
  var MODELO = { ESTUDIO: 'claude-opus-5-5', CONSULTA: 'claude-sonnet-5-5' };
  // US$ por millón de tokens (precios oficiales, consultados el 02/12/2026).
  var PRECIOS = { 'claude-opus-5-5': { entrada: 4, salida: 20, cache: 0.2 }, 'claude-sonnet-5-5': { entrada: 2, salida: 10, cache: 0.1 } };
  var POR_LLAMADA = 5, MAX_JUICIOS = 30, MAX_SEGUIMIENTO = 6000, MAX_SAE = 7000, MAX_DOC = 3000, MAX_PEDIDO = 2000;

  // Escritos que la app ya sabe hacer (para que Claude sugiera uno de estos y no invente).
  var AUTOMATICOS = ['SOLICITO DICTADO DE SENTENCIA (automático: lo arma el sistema los domingos y miércoles)'];

  function normal(s) { return String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function soloDigitos(c) { return String(c || '').replace(/\D/g, ''); }
  function clave(f) { var c = soloDigitos(f.c); return c.length === 11 ? c : normal(f.d); }
  function pesos(v) {
    var n = typeof v === 'number' ? v : (/^\d+(\.\d+)?$/.test(String(v || '').trim()) ? Number(v) : null);
    if (n == null) return String(v || '') || 'sin dato';
    var p = n.toFixed(2).split('.');
    return '$ ' + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + p[1];
  }
  function cortar(t, max) { t = String(t || ''); return t.length > max ? t.slice(0, max) + '\n[… recortado]' : t; }

  // ───────── Qué juicios entran ─────────
  /** Todos los juicios del mismo deudor que el expediente dado: mismo CUIT; sin CUIT, mismo nombre. */
  function juiciosDelDeudor(filas, expte) {
    var k = B.exptesDe(expte)[0];
    var base = filas.filter(function (f) { return f.e === expte; })[0] || filas.filter(function (f) { return k && B.exptesDe(f.e)[0] === k; })[0];
    if (!base) return [];
    var c = clave(base);
    return filas.filter(function (f) { return clave(f) === c; });
  }

  /** Nombre para el título y el archivo: el deudor (o "N deudores" si es un listado mezclado). */
  function nombreDe(filas) {
    var nombres = [];
    filas.forEach(function (f) { var n = String(f.d || '').trim(); if (n && nombres.indexOf(n) < 0) nombres.push(n); });
    return nombres.length === 1 ? nombres[0] : nombres.length + ' deudores';
  }

  function diasEntre(iso, hoyIso) {
    if (!iso) return null;
    return Math.round((Date.parse(hoyIso + 'T12:00:00Z') - Date.parse(iso + 'T12:00:00Z')) / 86400000);
  }
  function ultimoIso(f) {
    if (f.k) return String(f.k).slice(0, 10);
    var l = B.seguimiento(f.f).filter(function (x) { return x.fecha; })[0];
    return l ? l.fecha.split('/').reverse().join('-') : '';
  }

  // ───────── Lo que lee Claude ─────────
  /** Bloque de un juicio: datos del MAESTRO, el SEGUIMIENTO de Carlos y los movimientos del SAE. */
  function bloqueJuicio(f, sae, hoyIso, extra) {
    extra = extra || {};
    var dias = diasEntre(ultimoIso(f), hoyIso);
    var l = ['### JUICIO Expte. ' + f.e,
      'Demandado: ' + (f.d || 'sin dato') + (soloDigitos(f.c).length === 11 ? ' · CUIT ' + soloDigitos(f.c) : ''),
      'Juzgado: ' + (f.n ? B.nominacion(f.n).texto : 'sin dato'),
      'Monto reclamado (MAESTRO): ' + pesos(f.i),
      'Estado en el MAESTRO: ' + (f.g || 'sin estado'),
      'Último movimiento anotado: ' + (ultimoIso(f) || 'sin fecha') + (dias != null ? ' (hace ' + dias + ' días)' : ''),
      '',
      'SEGUIMIENTO (anotaciones de Carlos en el MAESTRO, de la más vieja a la más nueva):',
      cortar(String(f.f || '').trim() || '(vacío)', MAX_SEGUIMIENTO),
      ''];
    if (sae && sae.texto) l.push('SAE (expediente judicial; movimientos del más nuevo al más viejo):', cortar(sae.texto, MAX_SAE));
    else l.push('SAE: no se pudo consultar' + (sae && sae.error ? ' (' + sae.error + ')' : '') + '. Trabajá solo con el SEGUIMIENTO.');
    if (extra.deuda) l.push('', textoDemanda(extra.deuda));
    if (extra.hon) l.push('', textoHonorarios(extra.hon));
    (extra.docs || []).forEach(function (d) {
      l.push('', 'ACTUACIÓN DEL SAE LEÍDA COMPLETA: #' + d.hist + ' · ' + d.fecha + ' · ' + d.titulo, d.texto ? cortar(d.texto, MAX_DOC) : '(no se pudo leer: ' + (d.error || 'sin texto') + ')');
    });
    return l.join('\n');
  }

  /** La demanda leída con el "Detalle de deuda" (DetalleDeuda.gs → Deuda.parsear): boletas, impuestos y padrones. */
  function textoDemanda(d) {
    if (!d || d.error) return 'DEMANDA: no se pudo leer' + (d && d.error ? ' (' + d.error + ')' : '') + '.';
    if (!d.encontrado) return 'DEMANDA: ' + (d.motivo || 'no se encontró la demanda digital en el SAE') + '.';
    var l = ['DEMANDA (presentada el ' + (d.fechaDemanda || 's/f') + '): total ' + (d.total != null ? pesos(d.total) : 'no consta') +
             (d.domicilio ? ' · domicilio del demandado: ' + d.domicilio : '') + ((d.exptesAdm || []).length ? ' · Exptes. administrativos: ' + d.exptesAdm.join(', ') : '')];
    (d.boletas || []).forEach(function (b) {
      l.push('- Boleta ' + b.numero + ' · ' + (b.impuesto || 'impuesto s/d') + ' · ' + (b.padron || 'padrón s/d') + (b.periodos ? ' · períodos ' + b.periodos : '') +
             (b.importe != null ? ' · ' + pesos(b.importe) : '') + (b.concepto ? ' · ' + String(b.concepto).slice(0, 160) : ''));
    });
    if ((d.avisos || []).length) l.push('Avisos de la lectura: ' + d.avisos.join(' '));
    return l.join('\n');
  }

  /**
   * Lo que dice la planilla HONORARIOS de Carlos sobre el juicio (filas de Honor.filasDelExpte). Sin teléfonos ni contactos:
   * solo regulación, cobro, factura, registro en Fiscalía y el trámite anotado.
   */
  function textoHonorarios(items) {
    if (!items || !items.length) return 'HONORARIOS (planilla de Carlos): este juicio no figura en la planilla HONORARIOS.';
    var l = ['HONORARIOS (planilla HONORARIOS de Carlos; son los honorarios del Dr. Arias en este juicio, que paga el deudor):'];
    items.forEach(function (it, i) {
      var d = [];
      if (it.monto != null && it.monto !== '') d.push('honorarios regulados ' + pesos(it.monto));
      if (it.montoJuicio != null && it.montoJuicio !== '') d.push('monto del juicio en la planilla ' + pesos(it.montoJuicio));
      d.push(it.pago ? 'COBRADOS el ' + it.pago : (it.pagoTexto ? 'cobro: ' + it.pagoTexto : 'sin fecha de cobro'));
      if (it.modo) d.push('modo de pago ' + it.modo);
      if (it.factura) d.push('factura ' + it.factura);
      if (it.registro) d.push('Registro de Fiscalía N° ' + it.registro);
      if (it.presentado) d.push('formulario presentado el ' + it.presentado);
      if (it.autorizado) d.push('autorizado: ' + it.autorizado);
      if (it.notif) d.push('notificado el ' + it.notif);
      if (it.bienes) d.push('bienes anotados: ' + String(it.bienes).slice(0, 300));
      l.push((items.length > 1 ? 'Fila ' + (i + 1) + ': ' : '') + d.join(' · ') + '.');
      var movs = (it.movs || []).slice(-10);
      if (movs.length) {
        l.push('Trámite anotado en HONORARIOS (del más viejo al más nuevo' + ((it.movs || []).length > movs.length ? ', últimos ' + movs.length : '') + '):');
        movs.forEach(function (m) { l.push('- ' + (m.fecha || 's/f') + ': ' + cortar(m.texto, 400)); });
      }
    });
    return l.join('\n');
  }

  /** Actuaciones del SAE que conviene leer completas (contestaciones de oficios, informes): las más nuevas primero. */
  function actuacionesClave(saeTexto, max) {
    var sal = [], re = /^- #(\d+) · (\d{2}\/\d{2}\/\d{4}) · (.+)$/gm, m;
    while ((m = re.exec(String(saeTexto || ''))) && sal.length < (max || 3)) {
      if (/CONTESTACI[OÓ]N|INFORME|RESPUESTA|OFICIO.*(DILIGENCIAD|CONTEST)|EMBARGO.*(TRABAD|RESULT)/i.test(m[3]) && !/^DECRETO/i.test(m[3]))
        sal.push({ hist: m[1], fecha: m[2], titulo: m[3].trim() });
    }
    return sal;
  }

  /** Si el pedido habla de padrones, demanda o boletas, conviene leer la demanda; si habla de oficios, bancos o embargos, las actuaciones. */
  function opcionesDesdePedido(t) {
    var n = normal(t);
    return { demanda: /\b(PADRON|PADRONES|DEMANDA|DEMANDAS|BOLETA|BOLETAS|IMPUESTO|IMPUESTOS|DOMINIO|DOMINIOS|INMUEBLE|INMUEBLES|AUTOMOTOR|PERIODO|PERIODOS)\b/.test(n),
             actuaciones: /\b(OFICIO|OFICIOS|BANCO|BANCOS|CONTESTACION|CONTESTACIONES|INFORME|INFORMES|EMBARGO|EMBARGOS|CUENTA|CUENTAS)\b/.test(n),
             honorarios: /\b(HONORARIO|HONORARIOS|REGULACION|REGULACIONES|REGULADOS|FACTURA|FACTURAS|FISCALIA|RH)\b/.test(n) };
  }

  var REGLAS = [
    'Sos el asistente del Dr. Carlos E. Arias, Apoderado Fiscal de la Dirección General de Rentas de Tucumán (Mat. 4831).',
    'Estudiás juicios de ejecución fiscal (apremios) que la Provincia de Tucumán (DGR) le sigue a un deudor, para decidir cómo cobrarlos (sentencia, embargos, otras medidas).',
    'Reglas:',
    '- Usá SOLO los datos que te paso. No inventes movimientos, fechas, montos, bancos, bienes ni normas. Si algo no consta, decí "no consta".',
    '- El SAE es el expediente judicial oficial; el SEGUIMIENTO son anotaciones de Carlos. Si no coinciden, señalalo.',
    '- En los movimientos del SAE solo ves el título de cada actuación, no su contenido: si para decidir hace falta leer una (por ejemplo la contestación de un oficio de un banco), decilo con su fecha y su número (#…).',
    '- Si te paso datos de la planilla HONORARIOS, son los honorarios del Dr. Arias en cada juicio: decí si están regulados, cobrados o pendientes, qué falta (regulación, intimación, carta de pago, factura, registro en Fiscalía) y tenelo en cuenta en el plan (por ejemplo, que el cobro al deudor incluya los honorarios). Si no te paso esos datos, en el campo honorarios poné "no consta".',
    '- No redactes escritos. Para el próximo paso elegí, si corresponde, uno de los escritos que la app ya tiene (lista abajo), copiando el nombre exacto; si ninguno sirve, escribí "OTRO: " y qué haría falta; si hay que esperar, "NINGUNO".',
    '- Escribí en castellano rioplatense, claro y breve, en oraciones normales (no todo en mayúsculas).'
  ].join('\n');

  function listaEscritos(nombres) {
    return 'Escritos que la app ya tiene:\n' + nombres.concat(AUTOMATICOS).map(function (n) { return '- ' + n; }).join('\n');
  }

  // ───────── Esquemas de respuesta (salida estructurada) ─────────
  function str(desc) { return { type: 'string', description: desc }; }
  var FICHA = {
    type: 'object', additionalProperties: false,
    required: ['expte', 'pedido', 'estadoProcesal', 'sentencia', 'embargos', 'bienes', 'pagos', 'pendiente', 'proximoPaso', 'escritoSugerido', 'urgencia', 'motivoUrgencia', 'leerEnSae', 'diferencias', 'honorarios'],
    properties: {
      expte: str('El número de expediente tal como viene en el título del juicio.'),
      pedido: str('Respuesta al PEDIDO DE CARLOS para este juicio (con los datos concretos que pidió); "sin pedido" si no hay pedido.'),
      estadoProcesal: str('Dónde está el juicio hoy, en una o dos oraciones.'),
      sentencia: str('Si hay sentencia y su fecha, si está notificada/firme según conste; o "no consta".'),
      embargos: str('Embargos pedidos, ordenados, oficios librados, contestaciones y resultado, con fechas; o "no consta".'),
      bienes: str('Bienes, cuentas o ingresos del deudor que surjan de los datos; o "no consta".'),
      pagos: str('Pagos, planes de pago, IVP o cancelaciones que consten; o "no consta".'),
      pendiente: str('Qué está esperando o qué falta en el expediente.'),
      proximoPaso: str('La acción concreta que conviene hacer ahora.'),
      escritoSugerido: str('Nombre exacto de un escrito de la lista, u "OTRO: …", o "NINGUNO".'),
      urgencia: { type: 'string', enum: ['alta', 'media', 'baja'] },
      motivoUrgencia: str('Por qué esa urgencia (por ejemplo, mucho tiempo sin movimiento o fondos embargados sin transferir).'),
      leerEnSae: str('Actuaciones del SAE que conviene leer completas (fecha y #número), o "ninguna".'),
      diferencias: str('Diferencias entre el SAE y el SEGUIMIENTO, o "ninguna".'),
      honorarios: str('Según la planilla HONORARIOS: regulados (monto), cobrados o pendientes, y qué falta para cobrarlos; o "no consta" si no te pasé esos datos.')
    }
  };
  var ESQ_FICHAS = { type: 'object', additionalProperties: false, required: ['juicios'], properties: { juicios: { type: 'array', items: FICHA } } };
  var ESQ_ESTRATEGIA = {
    type: 'object', additionalProperties: false,
    required: ['respuestaPedido', 'resumen', 'situacion', 'pasos', 'alertas', 'preguntas'],
    properties: {
      respuestaPedido: str('Respuesta completa al PEDIDO DE CARLOS mirando todos los juicios juntos (por ejemplo, un cuadro en texto o una lista); "sin pedido" si no hay pedido.'),
      resumen: str('Tres o cuatro oraciones: quién es el deudor, cuántos juicios, cuánto se reclama y cómo vienen.'),
      situacion: str('Qué se sabe del patrimonio y de los pagos del deudor, sumando lo de todos los juicios.'),
      pasos: { type: 'array', description: 'Plan de acción en orden de prioridad (lo primero, lo que más acerca al cobro).', items: {
        type: 'object', additionalProperties: false, required: ['accion', 'exptes', 'porque', 'escrito'],
        properties: { accion: str('Qué hacer.'), exptes: { type: 'array', items: { type: 'string' } }, porque: str('Por qué conviene.'),
                      escrito: str('Nombre exacto de un escrito de la lista, u "OTRO: …", o "NINGUNO".') } } },
      alertas: { type: 'array', items: { type: 'string' }, description: 'Riesgos o cosas urgentes (tiempo sin movimiento, fondos embargados sin transferir, diferencias entre SAE y MAESTRO).' },
      preguntas: { type: 'array', items: { type: 'string' }, description: 'Datos que Carlos debería conseguir o confirmar para decidir mejor.' }
    }
  };

  // ───────── Pedidos a la API ─────────
  function cuerpo(sistema, texto, esquema, opc) {
    return {
      model: opc.modelo || MODELO.ESTUDIO,
      max_tokens: opc.maxTokens || 16000,
      system: sistema,
      messages: [{ role: 'user', content: texto }],
      output_config: { effort: opc.esfuerzo || 'medium', format: { type: 'json_schema', schema: esquema } }
    };
  }

  /** Un pedido por cada tanda de juicios: bloques = textos de bloqueJuicio. */
  function lineaPedido(pedido) {
    pedido = String(pedido || '').trim().slice(0, MAX_PEDIDO);
    return pedido ? 'PEDIDO DE CARLOS (respondelo con prioridad, con datos concretos de cada juicio): ' + pedido + '\n\n' : 'No hay pedido especial de Carlos.\n\n';
  }

  function pedidosFichas(bloques, nombresEscritos, hoyIso, opc) {
    opc = opc || {};
    var sistema = REGLAS + '\n\n' + listaEscritos(nombresEscritos);
    var pedidos = [];
    for (var i = 0; i < bloques.length; i += POR_LLAMADA) {
      var tanda = bloques.slice(i, i + POR_LLAMADA);
      pedidos.push(cuerpo(sistema, 'Hoy es ' + hoyIso + '. Hacé una ficha por cada juicio (' + tanda.length + ' en total, en el mismo orden).\n' + lineaPedido(opc.pedido) + tanda.join('\n\n'),
                          ESQ_FICHAS, { modelo: opc.modelo, esfuerzo: opc.esfuerzo || 'low', maxTokens: opc.maxTokens || 16000 }));
    }
    return pedidos;
  }

  /** La estrategia para el deudor, con las fichas ya hechas. */
  function pedidoEstrategia(titulo, juicios, fichas, nombresEscritos, hoyIso, opc) {
    opc = opc || {};
    var total = juicios.reduce(function (s, f) { return s + (typeof f.i === 'number' ? f.i : 0); }, 0);
    var texto = ['Hoy es ' + hoyIso + '. Deudor: ' + titulo + '. ' + juicios.length + ' juicios; total reclamado (MAESTRO): ' + pesos(total) + '.',
      lineaPedido(opc.pedido).trim(),
      'Fichas de cada juicio (hechas a partir del SAE y del SEGUIMIENTO):',
      JSON.stringify(fichas.map(function (x, i) {
        var f = juicios[i] || {};
        return Object.assign({ monto: pesos(f.i), estadoMaestro: f.g || '', juzgado: f.n ? B.nominacion(f.n).texto : '' }, x);
      }), null, 1),
      '',
      'Armá la estrategia para cobrarle a este deudor: qué hacer primero y en qué juicios, aprovechando lo que se sabe en todos (por ejemplo, un banco o un bien que apareció en un juicio sirve para los otros).'].join('\n');
    return cuerpo(REGLAS + '\n\n' + listaEscritos(nombresEscritos), texto, ESQ_ESTRATEGIA,
                  { modelo: opc.modelo, esfuerzo: opc.esfuerzo || 'medium', maxTokens: opc.maxTokens || 16000 });
  }

  // ───────── Respuestas ─────────
  function costoUsd(modelo, uso) {
    var p = PRECIOS[modelo] || PRECIOS[MODELO.ESTUDIO];
    uso = uso || {};
    var escritura = (uso.cache_creation_input_tokens || 0) * p.entrada * 1.25;
    return ((uso.input_tokens || 0) * p.entrada + (uso.output_tokens || 0) * p.salida + (uso.cache_read_input_tokens || 0) * p.cache + escritura) / 1e6;
  }

  /**
   * Lee la respuesta HTTP de la API.
   * → { ok:true, datos, uso:{entrada,salida,usd}, modelo }  ·  { ok:false, error, reintentar }
   */
  function leer(codigo, texto) {
    var j = null;
    try { j = JSON.parse(texto); } catch (e) { /* no es JSON */ }
    if (codigo !== 200 || !j || j.type === 'error') {
      var msg = (j && j.error && j.error.message) || String(texto || '').slice(0, 200);
      if (codigo === 401) return { ok: false, error: 'La clave de Claude no es válida: revisá ANTHROPIC_API_KEY en las propiedades del script.' };
      if (codigo === 403) return { ok: false, error: 'La clave de Claude no tiene permiso: ' + msg };
      if (/credit balance|billing|credits?/i.test(msg)) return { ok: false, error: 'Se terminaron los créditos de la API de este mes (se renuevan solos). Detalle: ' + msg };
      if (codigo === 429 || codigo === 529 || codigo >= 500) return { ok: false, reintentar: true, error: 'Claude está ocupado (' + codigo + '): probá de nuevo en un rato.' };
      return { ok: false, error: 'Claude respondió ' + codigo + ': ' + msg };
    }
    var uso = { entrada: (j.usage && j.usage.input_tokens) || 0, salida: (j.usage && j.usage.output_tokens) || 0, usd: costoUsd(j.model, j.usage) };
    if (j.stop_reason === 'refusal') return { ok: false, error: 'Claude no quiso responder este pedido.', uso: uso };
    if (j.stop_reason === 'max_tokens') return { ok: false, reintentar: true, error: 'La respuesta de Claude salió cortada.', uso: uso };
    var bloque = (j.content || []).filter(function (c) { return c.type === 'text'; })[0];
    var datos = null;
    try { datos = JSON.parse(bloque && bloque.text); } catch (e) { /* respuesta rara */ }
    if (!datos) return { ok: false, reintentar: true, error: 'Claude respondió algo que no se pudo leer.', uso: uso };
    return { ok: true, datos: datos, uso: uso, modelo: j.model };
  }

  /**
   * Junta todo en el estudio que se guarda y ve la app: las fichas emparejadas con su juicio
   * (por número de expediente; si Claude cambió el orden, igual cada ficha va a su juicio).
   */
  function armar(titulo, juicios, fichas, estrategia, extra) {
    var porClave = {};
    fichas.forEach(function (x) { var k = B.exptesDe(x.expte)[0]; if (k && !porClave[k]) porClave[k] = x; });
    var total = juicios.reduce(function (s, f) { return s + (typeof f.i === 'number' ? f.i : 0); }, 0);
    return Object.assign({
      version: 1, titulo: titulo,
      juicios: juicios.map(function (f, i) {
        var x = porClave[B.exptesDe(f.e)[0]] || fichas[i] || {};
        return { e: f.e, d: f.d, c: soloDigitos(f.c), n: f.n ? B.nominacion(f.n).texto : '', i: f.i, g: f.g || '', ficha: x };
      }),
      total: total,
      estrategia: estrategia
    }, extra || {});
  }

  /** Texto del estudio para copiar o pegar en un mail. */
  function texto(est) {
    var s = est.estrategia || {}, l = ['ESTUDIO: ' + est.titulo + (est.fecha ? ' · ' + est.fecha : ''), ''];
    if (est.pedido) l.push('TU PEDIDO: ' + est.pedido, '', 'RESPUESTA: ' + (s.respuestaPedido || '—'), '');
    if (s.resumen) l.push(s.resumen, '');
    if (s.situacion) l.push('Situación del deudor: ' + s.situacion, '');
    if ((s.pasos || []).length) {
      l.push('PLAN DE ACCIÓN');
      s.pasos.forEach(function (p, i) {
        l.push((i + 1) + '. ' + p.accion + (p.exptes && p.exptes.length ? ' (Exptes. ' + p.exptes.join(', ') + ')' : ''));
        if (p.porque) l.push('   Por qué: ' + p.porque);
        if (p.escrito && !/^NINGUNO/i.test(p.escrito)) l.push('   Escrito: ' + p.escrito);
      });
      l.push('');
    }
    if ((s.alertas || []).length) { l.push('ALERTAS'); s.alertas.forEach(function (a) { l.push('- ' + a); }); l.push(''); }
    if ((s.preguntas || []).length) { l.push('PARA AVERIGUAR'); s.preguntas.forEach(function (a) { l.push('- ' + a); }); l.push(''); }
    l.push('JUICIOS');
    (est.juicios || []).forEach(function (j) {
      var x = j.ficha || {};
      l.push('', 'Expte. ' + j.e + ' · ' + j.d + ' · ' + (j.n || '') + ' · ' + pesos(j.i) + ' · urgencia ' + (x.urgencia || '—'));
      [['Tu pedido', est.pedido ? x.pedido : ''], ['Estado', x.estadoProcesal], ['Sentencia', x.sentencia], ['Embargos', x.embargos], ['Bienes', x.bienes], ['Pagos', x.pagos],
       ['Pendiente', x.pendiente], ['Próximo paso', x.proximoPaso], ['Escrito', x.escritoSugerido], ['Honorarios', x.honorarios], ['Leer en el SAE', x.leerEnSae], ['Diferencias', x.diferencias]]
        .forEach(function (p) { if (p[1] && !/^(no consta|ninguna|ninguno|sin pedido)\.?$/i.test(String(p[1]).trim())) l.push('  ' + p[0] + ': ' + p[1]); });
    });
    if (est.uso) l.push('', 'Hecho con Claude (' + (est.modelo || '') + ') · costo aprox. US$ ' + est.uso.usd.toFixed(2).replace('.', ','));
    return l.join('\n');
  }

  // ───────── En la app (pantalla) ─────────
  /** Costo aproximado que se muestra antes de pedir el estudio (US$). */
  function estimadoUsd(n, opc) { opc = opc || {}; return 0.1 + n * (0.03 + (opc.demanda ? 0.01 : 0) + (opc.actuaciones ? 0.02 : 0) + (opc.honorarios ? 0.005 : 0)); }

  /** Id del modelo de la app cuyo nombre es el escrito sugerido (o null si es OTRO/NINGUNO/automático). */
  function modeloDe(nombre, modelos) {
    var t = normal(nombre);
    if (!t || /^(OTRO|NINGUNO)\b/.test(t)) return null;
    var ids = Object.keys(modelos || {});
    for (var i = 0; i < ids.length; i++) if (normal(modelos[ids[i]].nombre) === t) return ids[i];
    return null;
  }

  var URG = { alta: 'rojo', media: 'naranja', baja: 'verde' };
  function vacio(v) { return !v || /^(no consta|ninguna|ninguno|sin pedido)\.?$/i.test(String(v).trim()); }

  /**
   * Dibuja el estudio. x = { h, verJuicio(e), armarEscrito(idModelo, e), modelos }.
   * Lo que Claude no sabe ("no consta") no se muestra, para que se lea rápido.
   */
  function pintar(cont, est, x) {
    var s = est.estrategia || {};
    // El h() de la app aplana un solo nivel de listas: acá se aplana todo antes.
    function h(tag, attrs) {
      var hijos = [];
      (function aplanar(l) { l.forEach(function (c) { if (Array.isArray(c)) aplanar(c); else if (c != null && c !== false) hijos.push(c); }); })(Array.prototype.slice.call(arguments, 2));
      return x.h.apply(null, [tag, attrs].concat(hijos));
    }
    function exptes(lista) {
      return (lista || []).map(function (e, i) {
        return [i ? ', ' : '', h('a', { href: '#', onclick: function (ev) { ev.preventDefault(); x.verJuicio(e); }, text: e })];
      });
    }
    function botonEscrito(nombre, e) {
      var id = modeloDe(nombre, x.modelos);
      if (!nombre || /^NINGUNO/i.test(nombre)) return null;
      return h('div', { class: 'est-escrito' }, h('span', { text: '✎ ' + nombre }),
        id && e ? h('button', { class: 'btn chico', type: 'button', onclick: function () { x.armarEscrito(id, e); } }, 'Armar este escrito') : null);
    }
    cont.appendChild(h('div', { class: 'est-cab' },
      h('div', { class: 'ayuda chica', text: 'Estudio del ' + (est.fecha || '') + ' · ' + (est.juicios || []).length + ' juicios · total reclamado ' + pesos(est.total) +
        (est.uso ? ' · costo US$ ' + est.uso.usd.toFixed(2).replace('.', ',') : '') }),
      est.pedido ? h('div', { class: 'est-pedido' }, h('div', { class: 'ayuda chica', text: 'Tu pedido: ' + est.pedido }),
        h('div', { class: 'est-respuesta', text: s.respuestaPedido || '—' })) : null,
      s.resumen ? h('p', { class: 'est-resumen', text: s.resumen }) : null,
      s.situacion ? h('p', null, h('b', { text: 'Situación del deudor: ' }), s.situacion) : null));
    if ((s.pasos || []).length) {
      cont.appendChild(h('h3', { class: 'est-titulo', text: 'Plan de acción' }));
      cont.appendChild(h('ol', { class: 'est-pasos' }, s.pasos.map(function (p) {
        var unico = p.exptes && p.exptes.length === 1 ? p.exptes[0] : '';
        return h('li', null, h('b', { text: p.accion }), p.exptes && p.exptes.length ? [' (', exptes(p.exptes), ')'] : null,
          p.porque ? h('div', { class: 'est-porque', text: p.porque }) : null, botonEscrito(p.escrito, unico));
      })));
    }
    if ((s.alertas || []).length) cont.appendChild(h('div', { class: 'alerta est-alertas' }, h('b', { text: '⚠ Alertas' }), h('ul', null, s.alertas.map(function (a) { return h('li', { text: a }); }))));
    if ((s.preguntas || []).length) cont.appendChild(h('div', { class: 'panel est-preguntas' }, h('b', { text: 'Para averiguar o confirmar' }), h('ul', null, s.preguntas.map(function (a) { return h('li', { text: a }); }))));
    cont.appendChild(h('h3', { class: 'est-titulo', text: 'Juicio por juicio' }));
    (est.juicios || []).forEach(function (j) {
      var f = j.ficha || {};
      var filas = [['Tu pedido', est.pedido ? f.pedido : ''], ['Estado', f.estadoProcesal], ['Sentencia', f.sentencia], ['Embargos', f.embargos], ['Bienes', f.bienes], ['Pagos', f.pagos],
                   ['Pendiente', f.pendiente], ['Honorarios', f.honorarios], ['Leer en el SAE', f.leerEnSae], ['SAE vs. MAESTRO', f.diferencias]].filter(function (p) { return !vacio(p[1]); });
      cont.appendChild(h('article', { class: 'tarjeta est-juicio' },
        h('div', { class: 'fila1' },
          h('div', { class: 'deudor' }, h('a', { href: '#', onclick: function (ev) { ev.preventDefault(); x.verJuicio(j.e); }, text: 'Expte. ' + j.e }), ' · ' + j.d),
          f.urgencia ? h('span', { class: 'estado ' + (URG[f.urgencia] || ''), text: 'urgencia ' + f.urgencia }) : null),
        h('div', { class: 'fila2' }, h('span', { text: j.n || '' }), h('span', { text: j.g || '' }), h('span', { text: pesos(j.i) })),
        h('dl', { class: 'est-datos' }, filas.map(function (p) { return [h('dt', { text: p[0] }), h('dd', { text: p[1] })]; })),
        f.proximoPaso ? h('p', { class: 'est-proximo' }, h('b', { text: 'Próximo paso: ' }), f.proximoPaso, f.motivoUrgencia && !vacio(f.motivoUrgencia) ? h('span', { class: 'ayuda chica', text: ' (' + f.motivoUrgencia + ')' }) : null) : null,
        botonEscrito(f.escritoSugerido, j.e)));
    });
    if (est.opciones && (est.opciones.demanda || est.opciones.actuaciones))
      cont.appendChild(h('div', { class: 'ayuda chica', text: 'Además leyó: ' + [est.opciones.demanda ? 'la demanda de cada juicio' : '', est.opciones.actuaciones ? 'las contestaciones de oficios e informes' : ''].filter(Boolean).join(' y ') + '.' }));
    if ((est.avisos || []).length) cont.appendChild(h('div', { class: 'ayuda chica', text: est.avisos.join(' · ') }));
    cont.appendChild(h('p', { class: 'ayuda chica', text: 'Lo hizo Claude (' + (est.modelo || '') + ') con el MAESTRO' + (est.opciones && est.opciones.honorarios ? ', la planilla HONORARIOS' : '') + ' y los títulos de los movimientos del SAE. Revisalo antes de actuar: puede equivocarse.' }));
  }

  return { estimadoUsd: estimadoUsd, modeloDe: modeloDe, pintar: pintar, API: API, MODELO: MODELO, PRECIOS: PRECIOS, POR_LLAMADA: POR_LLAMADA, MAX_JUICIOS: MAX_JUICIOS,
           ESQ_FICHAS: ESQ_FICHAS, ESQ_ESTRATEGIA: ESQ_ESTRATEGIA,
           MAX_PEDIDO: MAX_PEDIDO, textoDemanda: textoDemanda, textoHonorarios: textoHonorarios, actuacionesClave: actuacionesClave, opcionesDesdePedido: opcionesDesdePedido,
           clave: clave, juiciosDelDeudor: juiciosDelDeudor, nombreDe: nombreDe, bloqueJuicio: bloqueJuicio,
           pedidosFichas: pedidosFichas, pedidoEstrategia: pedidoEstrategia, leer: leer, costoUsd: costoUsd, armar: armar, texto: texto, pesos: pesos };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Estudio;
