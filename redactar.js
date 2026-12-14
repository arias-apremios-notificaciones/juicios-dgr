/**
 * redactar.js — Escritos guiados por voz o por texto (pedido 6 (c) de Carlos, 08/12/2026). Lo usan la app y el Apps Script.
 *
 * Dos formas (Carlos eligió "LAS DOS"):
 *   - "Tal cual lo dicto": tus palabras, solo con la puntuación y las mayúsculas arregladas (acá, sin Claude y sin costo).
 *   - "Que lo redacte Claude": decís la idea y Claude la escribe como un escrito judicial (Opus 5.5, en el servidor).
 * Se cambia, agrega o borra de a un párrafo (o el título); los cambios valen solo para ese escrito: el modelo sellado no se toca.
 * Si no hay modelo que sirva, Claude puede redactar un escrito GENÉRICO completo para que Carlos lo revise.
 *
 * Reglas que se controlan siempre (en los dos modos):
 *   - Nunca números de cuenta ni CBU (la cuenta vieja no puede volver a aparecer; la de la DGR la pone el sistema en los modelos que la llevan).
 *   - Honorarios: art. 611 (no 608). No usar el texto del art. 334 del CTP.
 */
var Redactar = (function () {
  var MAX_INSTRUCCION = 3000, MAX_PARRAFOS = 40;

  // ───────── "Tal cual lo dicto": puntuación dictada y mayúsculas ─────────
  // Lo que se dice en voz alta → el signo. El orden importa ("punto y coma" antes que "punto").
  var DICHOS = [
    [/\s*\b(punto y aparte|nuevo p[aá]rrafo|otro p[aá]rrafo)\b[.,]?\s*/gi, '.\n\n'],
    [/\s*\bpunto y coma\b\s*/gi, '; '],
    [/\s*\b(punto y seguido|punto seguido)\b\s*/gi, '.\u0001 '],
    [/\s*\bpunto final\b\s*/gi, '.\u0001 '],
    [/\s*\bdos puntos\b\s*/gi, ': '],
    [/\s*\bcoma\b\s*/gi, ', '],
    [/\s*\b(abro|abre|abrir) comillas\b\s*/gi, ' "'],
    [/\s*\b(cierro|cierra|cerrar) comillas\b/gi, '"'],
    [/\s*\b(abro|abre|abrir) par[eé]ntesis\b\s*/gi, ' ('],
    [/\s*\b(cierro|cierra|cerrar) par[eé]ntesis\b/gi, ')'],
    [/\s*\bpunto\b(?!\s*(\d|[IVXLC]+\b|de\b|del\b|n[uú]mero\b))\s*/gi, '.\u0001 ']   // "punto" solo, salvo "punto 3", "punto II", "punto de la sentencia"
  ];

  function mayusculaInicial(t) { return t.replace(/^(\s*["(¿¡]*)(\p{Ll})/u, function (m, a, b) { return a + b.toUpperCase(); }); }

  /** Texto dictado o escrito → párrafos limpios (un "punto y aparte" dictado abre otro párrafo). */
  function talCual(texto) {
    var t = String(texto || '').replace(/\r/g, '');
    DICHOS.forEach(function (d) { t = t.replace(d[0], d[1]); });
    // Mayúscula solo después de un punto DICTADO (así "V.S. que" o "S.A. con" no cambian); \u0001 marca esos puntos.
    t = t.replace(/\.\u0001\s*(["(]*)(\p{Ll})/gu, function (m, a, b) { return '. ' + a + b.toUpperCase(); }).replace(/\u0001/g, '');
    return t.split(/\n\s*\n/).map(function (p) {
      p = p.replace(/[ \t\n]+/g, ' ')
           .replace(/\s+([.,;:)])/g, '$1')            // sin espacio antes del signo
           .replace(/([(])\s+/g, '$1')
           .replace(/([,;:])(?=[^\s\d"')])/g, '$1 ')   // un espacio después (salvo números: 1.500,50)
           .replace(/\.(?=\p{L}{2,})/gu, '. ')           // "sentencia.Solicito" → con espacio; "V.S." y "S.A." quedan
           .replace(/([.;:,])\1+/g, '$1').replace(/[,;:]\./g, '.')
           .trim();
      if (!p || /^[.,;:]+$/.test(p)) return '';
      p = p.replace(/^[.,;:]\s*/, '');
      p = mayusculaInicial(p);
      if (!/[.:;!?)"\]]$/.test(p)) p += '.';
      return p;
    }).filter(Boolean);
  }

  // ───────── Controles (los dos modos) ─────────
  /** { ok, error, avisos }: bloquea cuentas/CBU; avisa si aparece el art. 608 o el 334. */
  function controlar(textos) {
    var t = [].concat(textos || []).join('\n'), avisos = [];
    var sinLlaves = t.replace(/\{[^}]*\}/g, '');
    if (/19332647|193326\s*\/\s*4|\d{13,}|(\d[\s.-]?){20,}/.test(sinLlaves))
      return { ok: false, error: 'El texto tiene un número de cuenta o CBU: eso no va en el escrito. La cuenta de la DGR la pone el sistema en los modelos de transferencia. Sacalo y probá de nuevo.', avisos: [] };
    if (/\b(art(\.|[ií]culo)?s?\.?\s*)608\b/i.test(t)) avisos.push('Dice art. 608: para honorarios va el art. 611.');
    if (/\b334\b/.test(t)) avisos.push('Menciona el art. 334: revisá que no sea el texto que no se usa.');
    if (/\[COMPLETAR/i.test(t)) avisos.push('Hay datos para completar ([COMPLETAR: …]): llenalos antes de generar.');
    return { ok: true, avisos: avisos };
  }

  // ───────── Lo que se le pide a Claude ─────────
  var REGLAS = [
    'Sos el asistente del Dr. Carlos E. Arias, Apoderado Fiscal de la Dirección General de Rentas de Tucumán (Mat. 4831).',
    'Redactás escritos para juicios de ejecución fiscal (apremios) que la Provincia de Tucumán (DGR) tramita ante la Oficina de Gestión Asociada en Cobros y Apremios.',
    'Reglas:',
    '- Escribí como en los escritos de Carlos: castellano formal y forense, claro y breve ("Que vengo a…", "solicito a V.S.…"), en oraciones normales (no todo en mayúsculas).',
    '- Solo el texto que te piden: sin encabezado, sin carátula, sin "CARLOS E. ARIAS, apoderado en autos…" y sin el cierre ("Proveer de conformidad… JUSTICIA"): eso lo pone el sistema.',
    '- No inventes datos: montos, fechas, números de expediente, bancos, nombres, fojas ni normas. Si hace falta uno que no está en la instrucción ni en los datos, escribí [COMPLETAR: qué dato falta].',
    '- No cites artículos ni leyes que Carlos no mencionó, salvo que ya estén en el escrito. Para honorarios es el art. 611 (nunca el 608). No uses el texto del art. 334 del CTP.',
    '- Nunca escribas números de cuenta bancaria ni CBU. Si hace falta la cuenta de la DGR, poné [COMPLETAR: cuenta de la DGR (va con el modelo de transferencia)] y avisalo.',
    '- Lo que está entre llaves, como {MONTO} o {CUENTA_DGR}, son datos que completa el sistema: dejalos tal cual, sin cambiarlos ni completarlos.',
    '- En "avisos" contá en pocas palabras lo que Carlos tiene que revisar o completar (vacío si no hay nada).'
  ].join('\n');

  function str(desc) { return { type: 'string', description: desc }; }
  var ESQ_PARRAFO = {
    type: 'object', additionalProperties: false, required: ['parrafos', 'avisos'],
    properties: {
      parrafos: { type: 'array', items: { type: 'string' }, description: 'El texto nuevo: uno o más párrafos (para un título, uno solo).' },
      avisos: { type: 'array', items: { type: 'string' } }
    }
  };
  var ESQ_ESCRITO = {
    type: 'object', additionalProperties: false, required: ['modelo', 'porque', 'titulo', 'parrafos', 'avisos'],
    properties: {
      modelo: str('Si uno de los modelos de la app sirve para lo que pide Carlos, su nombre exacto; si no, "NINGUNO".'),
      porque: str('Por qué ese modelo sirve (o por qué ninguno), en una oración.'),
      titulo: str('Título del escrito, en mayúsculas, como los de Carlos (ej.: "SOLICITA SE LIBRE OFICIO").'),
      parrafos: { type: 'array', items: { type: 'string' }, description: 'El cuerpo del escrito genérico, párrafo por párrafo.' },
      avisos: { type: 'array', items: { type: 'string' } }
    }
  };

  function datosJuicio(j) {
    j = j || {};
    return ['DATOS DEL JUICIO:',
      'Expte. ' + (j.e || 's/d') + (j.cuaderno ? '-' + j.cuaderno + ' (cuaderno de prueba)' : ''),
      'Demandado: ' + (j.d || 's/d') + (j.c ? ' · CUIT ' + j.c : ''),
      j.caratula ? 'Carátula: ' + j.caratula : '',
      j.juzgado ? 'Juzgado: ' + j.juzgado : '',
      j.estado ? 'Estado (MAESTRO): ' + j.estado : ''].filter(Boolean).join('\n');
  }

  function cuerpoApi(texto, esquema, opc) {
    opc = opc || {};
    return { model: opc.modelo || 'claude-opus-5-5', max_tokens: opc.maxTokens || 8000, system: REGLAS,
             messages: [{ role: 'user', content: texto }],
             output_config: { effort: opc.esfuerzo || 'low', format: { type: 'json_schema', schema: esquema } } };
  }

  /**
   * Cambiar o agregar un párrafo (o el título).
   * b = { accion: 'cambiar'|'agregar'|'titulo', indice, titulo, parrafos[], instruccion, nombreEscrito, juicio{} }
   */
  function pedidoParrafo(b) {
    var ps = (b.parrafos || []).slice(0, MAX_PARRAFOS), i = Number(b.indice);
    var escrito = ['TÍTULO: ' + (b.titulo || '(sin título)')].concat(ps.map(function (p, k) { return '[' + (k + 1) + '] ' + p; })).join('\n');
    var que = b.accion === 'titulo' ? 'Reescribí el TÍTULO del escrito según la instrucción. Devolvé un solo elemento en "parrafos".'
            : b.accion === 'agregar' ? 'Redactá el párrafo (o los párrafos) nuevo(s) que va(n) ' + (i < 0 ? 'al principio del cuerpo' : 'después del párrafo [' + (i + 1) + ']') + ', según la instrucción. No repitas los otros párrafos.'
            : 'Reescribí el párrafo [' + (i + 1) + '] según la instrucción. Devolvé solo ese párrafo (o, si conviene, partilo en varios). No toques los otros.';
    var texto = [datosJuicio(b.juicio), '',
      'ESCRITO: ' + (b.nombreEscrito || 'escrito genérico'), escrito, '',
      que, '',
      'INSTRUCCIÓN DE CARLOS (dictada o escrita): ' + String(b.instruccion || '').trim().slice(0, MAX_INSTRUCCION)].join('\n');
    return cuerpoApi(texto, ESQ_PARRAFO, { maxTokens: 6000 });
  }

  /** Escrito completo: Claude sugiere un modelo de la app si sirve, y si no, redacta uno genérico para revisar. */
  function pedidoEscrito(b) {
    var texto = [datosJuicio(b.juicio), '',
      'Modelos de escritos que la app ya tiene:', (b.modelos || []).map(function (n) { return '- ' + n; }).join('\n'), '',
      'Carlos necesita este escrito. Si uno de los modelos sirve tal cual (o casi), indicalo en "modelo"; igual redactá el escrito genérico con título y párrafos, para que elija.',
      '', 'LO QUE PIDE CARLOS (dictado o escrito): ' + String(b.instruccion || '').trim().slice(0, MAX_INSTRUCCION)].join('\n');
    return cuerpoApi(texto, ESQ_ESCRITO, { maxTokens: 10000, esfuerzo: 'medium' });
  }

  /** Lo que devolvió Claude (ya leído con Estudio.leer) → { ok, parrafos, titulo, modelo, porque, avisos } con los controles hechos. */
  function revisar(datos, accion) {
    datos = datos || {};
    var ps = (datos.parrafos || []).map(function (p) { return String(p || '').replace(/\s+/g, ' ').trim(); }).filter(Boolean);
    if (!ps.length && accion !== 'escrito') return { ok: false, error: 'Claude no devolvió texto: probá de nuevo con otras palabras.' };
    var titulo = accion === 'escrito' ? String(datos.titulo || '').trim() : '';
    var c = controlar(ps.concat(titulo ? [titulo] : []));
    if (!c.ok) return { ok: false, error: 'Claude escribió un número de cuenta: no lo uso. ' + c.error };
    return { ok: true, parrafos: ps, titulo: titulo, modelo: String(datos.modelo || '').trim(), porque: String(datos.porque || '').trim(),
             avisos: (datos.avisos || []).map(String).filter(Boolean).concat(c.avisos) };
  }

  // ───────── En la app: aplicar un cambio al cuerpo ─────────
  function partir(cuerpo) { return String(cuerpo || '').split(/\n\s*\n/).map(function (x) { return x.trim(); }).filter(Boolean); }

  /** Aplica { accion, indice, parrafos } a la lista de párrafos (cambiar / agregar después de indice; -1 = al principio / borrar). */
  function aplicar(lista, cambio) {
    var l = lista.slice(), i = Number(cambio.indice), nuevos = cambio.parrafos || [];
    if (cambio.accion === 'cambiar') l.splice.apply(l, [i, 1].concat(nuevos));
    else if (cambio.accion === 'agregar') l.splice.apply(l, [i + 1, 0].concat(nuevos));
    else if (cambio.accion === 'borrar') l.splice(i, 1);
    return l;
  }

  // ───────── Modelos propios ("Guardar como modelo nuevo", 08/12/2026; servidor en ModelosPropiosSrv.gs) ─────────
  function normal(t) { return String(t || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function mismoNombre(a, b) { return normal(a) === normal(b); }
  function escRe(t) { return String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  /**
   * Antes de guardar: el nombre del demandado, su CUIT y el Nº de expediente de ESTE juicio pasan a {DEMANDADO}, {CUIT} y {EXPTE},
   * para que el modelo sirva para otros juicios (y no quede guardado el dato de un contribuyente). → { texto, cambios }
   */
  function sacarDatosDelJuicio(texto, f) {
    var t = String(texto || ''), cambios = 0;
    function cambiar(re, por) { t = t.replace(re, function () { cambios++; return typeof por === 'function' ? por.apply(null, arguments) : por; }); }
    var d = String((f && f.d) || '').trim();
    if (d.length >= 4) cambiar(new RegExp(escRe(d).replace(/\s+/g, '\\s+'), 'gi'), '{DEMANDADO}');
    var c = String((f && f.c) || '').replace(/\D/g, '');
    if (c.length === 11) cambiar(new RegExp(c.slice(0, 2) + '[-\\s.]?' + c.slice(2, 10) + '[-\\s.]?' + c.slice(10), 'g'), '{CUIT}');
    var e = String((f && f.e) || '').trim();
    if (e) cambiar(new RegExp('(^|[^\\d])' + escRe(e) + '(?![\\d/])', 'g'), function (m, a) { return a + '{EXPTE}'; });
    return { texto: t, cambios: cambios };
  }

  /** Al usarlo: {DEMANDADO}, {CUIT} y {EXPTE} con los datos del juicio elegido (salvo que el modelo base ya los tenga como datos). */
  function ponerDatosDelJuicio(texto, f, idsDeLaBase) {
    var ids = idsDeLaBase || [], t = String(texto || '');
    var datos = { DEMANDADO: (f && f.d) || '', CUIT: (f && f.c) || '', EXPTE: (f && f.e) || '' };
    Object.keys(datos).forEach(function (k) { if (ids.indexOf(k) < 0 && datos[k]) t = t.split('{' + k + '}').join(datos[k]); });
    return t;
  }

  /** Controla lo que se va a guardar. selladas = [{ id, nombre }] de los modelos de la app. → { ok, modelo } | { ok:false, error } */
  function validarPropio(b, selladas) {
    var nombre = String((b && b.nombre) || '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 120);
    var titulo = String((b && b.titulo) || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    var cuerpo = partir((b && b.cuerpo) || '').join('\n\n');
    var base = String((b && b.base) || '');
    if (normal(nombre).length < 3) return { ok: false, error: 'Poné un nombre para el modelo (por ejemplo, "OFICIO A CATASTRO").' };
    if (!cuerpo) return { ok: false, error: 'El escrito no tiene texto: no hay nada para guardar.' };
    if (!(selladas || []).some(function (m) { return m.id === base; })) return { ok: false, error: 'No sé sobre qué modelo se apoya: volvé a elegirlo.' };
    if ((selladas || []).some(function (m) { return mismoNombre(m.nombre, nombre); })) return { ok: false, error: 'Ese nombre es el de un modelo de la app: elegí otro.' };
    if (cuerpo.length > 20000) return { ok: false, error: 'El texto es demasiado largo para un modelo.' };
    var c = controlar([titulo, cuerpo]);
    if (!c.ok) return { ok: false, error: c.error };
    return { ok: true, modelo: { nombre: nombre, base: base, titulo: titulo, cuerpo: cuerpo, cierre: !!b.cierre, arca: !!b.arca }, avisos: c.avisos };
  }

  function propioParaApp(p) {
    return { id: p.id, nombre: p.nombre, base: p.base, titulo: p.titulo, cuerpo: p.cuerpo, cierre: !!p.cierre, arca: !!p.arca, creado: p.creado || '', modificado: p.modificado || '' };
  }

  /** Buscador de modelos propios (cada palabra en el nombre, el título o el texto). */
  function buscarPropios(lista, texto) {
    var palabras = normal(texto).split(' ').filter(Boolean);
    return (lista || []).filter(function (p) {
      var donde = ' ' + normal(p.nombre + ' ' + p.titulo + ' ' + p.cuerpo);
      return palabras.every(function (w) { return donde.indexOf(' ' + w) >= 0 || (w.length > 3 && donde.indexOf(w) >= 0); });
    });
  }

  return { talCual: talCual, controlar: controlar, pedidoParrafo: pedidoParrafo, pedidoEscrito: pedidoEscrito, revisar: revisar,
           partir: partir, aplicar: aplicar, mismoNombre: mismoNombre, sacarDatosDelJuicio: sacarDatosDelJuicio, ponerDatosDelJuicio: ponerDatosDelJuicio,
           validarPropio: validarPropio, propioParaApp: propioParaApp, buscarPropios: buscarPropios, REGLAS: REGLAS, ESQ_PARRAFO: ESQ_PARRAFO, ESQ_ESCRITO: ESQ_ESCRITO, MAX_INSTRUCCION: MAX_INSTRUCCION };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Redactar;
