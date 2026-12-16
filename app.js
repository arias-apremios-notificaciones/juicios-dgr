/*
 * Juicios DGR — app del buscador (Fase 1).
 * Datos: MAESTRO_SEGUIMIENTO_SAE vía Apps Script (solo lectura), con copia local
 * para que funcione sin señal. SAE: a través del mismo Apps Script.
 */
(function () {
  'use strict';

  var LS = { cfg: 'jdgr.cfg', datos: 'jdgr.datos', recientes: 'jdgr.recientes', agenda: 'jdgr.agenda', seg: 'jdgr.seg', firmar: 'jdgr.firmar', cola: 'jdgr.cola', drive: 'jdgr.subirDrive', listado: 'jdgr.listado' };
  var PORTAL_SAE = 'https://consultaexpedientes.justucuman.gov.ar/';
  var REFRESCO_MS = 5 * 60 * 1000;

  var estado = { cfg: null, filas: [], indice: [], generado: null, ultimaCarga: 0, abierto: null, sync: '' };
  var $ = function (id) { return document.getElementById(id); };
  var q = $('q'), contenido = $('contenido');

  // ───────── Almacenamiento local (puede fallar en modo privado) ─────────
  function leer(clave) { try { return JSON.parse(localStorage.getItem(clave)); } catch (e) { return null; } }
  function guardar(clave, valor) { try { localStorage.setItem(clave, JSON.stringify(valor)); return true; } catch (e) { return false; } }

  // ───────── DOM ─────────
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || c === false) continue;
      (Array.isArray(c) ? c : [c]).forEach(function (x) {
        if (x != null && x !== false) el.appendChild(typeof x === 'string' ? document.createTextNode(x) : x);
      });
    }
    return el;
  }

  var avisoTimer;
  function aviso(texto) {
    var a = $('aviso');
    a.textContent = texto; a.hidden = false;
    clearTimeout(avisoTimer);
    avisoTimer = setTimeout(function () { a.hidden = true; }, 2400);
  }

  // ───────── Estados y formatos ─────────
  var COLOR_ESTADO = {
    'DEMANDA': '', 'INTIMACION': 'verde', 'CON EXCEPCIONES': 'verde', 'ABIERTO A PRUEBA': 'verde',
    'AUTOS P/RESOLVER': 'verde', 'PLANILLA FISCAL': 'verde', 'RECURSO': 'verde',
    'SENTENCIA': 'naranja', 'EJECUCION': 'naranja', 'HONORARIOS PENDIENTES': 'rojo',
    'CANCELADO PARCIAL': 'azul', 'CANCELADO TOTAL': 'amarillo',
    'DEUDA REGULARIZADA': 'celeste', 'PLAN DE PAGOS ACTIVO': 'celeste', 'PLAN DE PAGOS CADUCO': 'rojo',
    'EDICTOS': 'verde', 'SIN BIENES / INHIBICIÓN': 'violeta'
  };
  var pesos = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2 });

  function importe(v) {
    if (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim())) v = Number(v);
    return typeof v === 'number' ? pesos.format(v) : (v || '—');
  }

  // Fecha del último movimiento: col. K; si está vacía, la última línea fechada del seguimiento.
  function ultimoMovIso(f) {
    if (f.k) return f.k;
    var l = Buscador.seguimiento(f.f).filter(function (x) { return x.fecha; })[0];
    return l ? l.fecha.split('/').reverse().join('-') : '';
  }
  function cuit(c) { return c && c.length === 11 ? c.slice(0, 2) + '-' + c.slice(2, 10) + '-' + c.slice(10) : (c || '—'); }
  function diasTexto(d) {
    if (d == null) return '';
    if (d <= 0) return 'hoy';
    if (d === 1) return 'hace 1 día';
    if (d < 60) return 'hace ' + d + ' días';
    if (d < 730) return 'hace ' + Math.round(d / 30.4) + ' meses';
    return 'hace ' + (d / 365).toFixed(1).replace('.', ',') + ' años';
  }
  function haceCuanto(iso) {
    if (!iso) return '';
    var m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (m < 1) return 'recién';
    if (m < 60) return 'hace ' + m + ' min';
    if (m < 1440) return 'hace ' + Math.round(m / 60) + ' h';
    return new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
  }

  // ───────── API (Apps Script) ─────────
  /** fetch falló sin respuesta del servidor: no hay señal (o no se llega a Google). */
  function errorDeRed(e) { var x = new Error((e && e.message) || 'Sin conexión'); x.red = true; throw x; }

  function api(params) {
    var cfg = estado.cfg;
    if (!cfg) return Promise.reject(new Error('Falta configurar la app'));
    var qs = Object.keys(params).map(function (k) { return k + '=' + encodeURIComponent(params[k]); }).join('&');
    return fetch(cfg.u + '?' + qs + '&k=' + encodeURIComponent(cfg.k), { redirect: 'follow' }).catch(errorDeRed)
      .then(function (r) { if (!r.ok) throw new Error('Error ' + r.status); return r.json(); })
      .then(function (j) { if (!j.ok) throw new Error(j.error || 'Error del servidor'); return j; });
  }

  function cargarDatos(datos) {
    estado.filas = datos.filas || [];
    estado.indice = Buscador.indexar(estado.filas);
    estado.generado = datos.generado;
    estado.maestro = datos.maestro || null;
    estado.cuentaDgr = datos.cuentaDgr || null;
    estado.modelosPropios = datos.modelosPropios || [];
    var b = $('btn-maestro');
    if (estado.maestro && estado.maestro.url) { b.href = estado.maestro.url; b.hidden = false; }
    actualizarBtnHon();
    actualizarAlertasSeg();   // los avisos de Seguimientos dependen del estado y los movimientos del MAESTRO
  }

  /** Enlace al MAESTRO posicionado en la fila del juicio (para editarlo directo). */
  function urlFilaMaestro(f) {
    var m = estado.maestro;
    if (!m || !m.url) return '';
    return m.url.replace(/[?#].*$/, '') + '#gid=' + m.gid + '&range=A' + f.r;
  }

  function sync(texto, clase) {
    var b = $('estado-sync');
    b.textContent = texto;
    b.className = 'pildora ' + (clase || '');
  }

  function refrescar(forzado) {
    if (!estado.cfg) { sync('Sin configurar', 'error'); return Promise.resolve(); }
    if (!forzado && Date.now() - estado.ultimaCarga < REFRESCO_MS) return Promise.resolve();
    if (!navigator.onLine) { sync('Sin conexión · ' + haceCuanto(estado.generado), 'offline'); return Promise.resolve(); }
    sync('Actualizando…', 'cargando');
    return api({ a: 'datos' }).then(function (d) {
      cargarDatos(d);
      estado.ultimaCarga = Date.now();
      if (!guardar(LS.datos, d)) console.warn('No se pudo guardar la copia local');
      sync(estado.filas.length + ' juicios · ' + haceCuanto(d.generado));
      render();
      if (estado.vista === 'tablero') pintarTablero();
    }).catch(function (e) {
      sync(estado.filas.length ? 'Copia local · ' + haceCuanto(estado.generado) : 'Sin datos', 'error');
      if (forzado || !estado.filas.length) aviso('No se pudo actualizar: ' + e.message);
    });
  }

  // ───────── Render ─────────
  // setTimeout (y no requestAnimationFrame): rAF se pausa con la ventana en segundo plano.
  var renderPendiente;
  function render() {
    clearTimeout(renderPendiente);
    renderPendiente = setTimeout(pintar, 0);
  }

  function pintar() {
    var texto = q.value.trim();
    $('btn-limpiar').hidden = !texto;
    contenido.textContent = '';
    contenido.classList.toggle('ancho', !!(estado.verListado || estado.verEstudio));
    actualizarBarraListado();
    if (estado.verEstudio) return pintarEstudio();
    if (estado.verListado) return pintarListado();

    if (!estado.cfg && !estado.filas.length) {
      contenido.appendChild(h('div', { class: 'vacio' },
        h('h2', { text: 'Conectá la app con tu planilla' }),
        h('p', { text: 'Tocá el engranaje y pegá el código de configuración del Apps Script.' }),
        h('div', { class: 'ejemplos' }, h('button', { class: 'btn primario', type: 'button', onclick: abrirConfig, text: 'Configurar' }))));
      return;
    }
    if (!texto) return pintarInicio();

    var res = Buscador.buscar(estado.indice, texto, 60);
    if (!res.length) {
      contenido.appendChild(h('div', { class: 'vacio' },
        h('h2', { text: 'Sin resultados' }),
        h('p', { text: 'Probá con otra parte del nombre, el número sin el año o el CUIT.' })));
      contenido.appendChild(lineaBuscarHon(texto));
      return;
    }
    contenido.appendChild(h('p', { class: 'resumen' }, res.length === 1 ? '1 juicio' : res.length + (res.length === 60 ? '+' : '') + ' juicios',
      res.length > 1 ? h('a', { href: '#', class: 'imp-link', onclick: function (ev) { ev.preventDefault(); Impresion.listado('Búsqueda "' + texto + '"', res.map(function (r) { return estado.filas[r.i]; })); }, text: 'Imprimir lista' }) : null,
      linkTildarTodos(res.map(function (r) { return estado.filas[r.i]; }))));
    res.forEach(function (r) { contenido.appendChild(tarjeta(estado.filas[r.i], res.length === 1)); });
    contenido.appendChild(lineaBuscarHon(texto));
  }

  /** Al pie de la búsqueda: la misma búsqueda en la pestaña Honorarios. */
  function lineaBuscarHon(texto) {
    return h('div', { class: 'botones', style: 'margin:10px 0' },
      h('button', { class: 'btn', type: 'button', onclick: function () { abrirEnHonorarios(texto); } }, '$ Buscar «' + texto + '» en Honorarios'));
  }

  function pintarInicio() {
    var recientes = (leer(LS.recientes) || []).map(function (r) {
      return estado.filas.filter(function (f) { return f.e === r; })[0];
    }).filter(Boolean);
    var activos = estado.filas.filter(function (f) { return f.g !== 'CANCELADO TOTAL'; }).length;
    contenido.appendChild(h('div', { class: 'vacio' },
      h('h2', { text: 'Buscá un juicio' }),
      h('p', { text: 'Por deudor, número de expediente o CUIT. Podés dictarlo.' }),
      h('p', { class: 'ayuda chica', text: estado.filas.length + ' juicios en la planilla · ' + activos + ' activos' }),
      h('div', { class: 'ejemplos' }, h('button', { class: 'btn', type: 'button', onclick: abrirListado },
        lst.exptes.length ? '☑ Ver mi listado (' + lst.exptes.length + (lst.exptes.length === 1 ? ' juicio)' : ' juicios)') : '☑ Armar un listado (tildando juicios o pegando expedientes)'))));
    if (recientes.length) {
      contenido.appendChild(h('div', { class: 'seccion-titulo', text: 'Consultados recientemente' }));
      recientes.forEach(function (f) { contenido.appendChild(tarjeta(f, false)); });
    }
  }

  function tarjeta(f, abrir) {
    var nom = Buscador.nominacion(f.n);
    var ult = Buscador.ultimaLinea(f.f);
    var dias = Buscador.diasDesde(ultimoMovIso(f));
    var sem = Buscador.semaforo(dias, f.g);
    var det = h('div', { class: 'detalle', hidden: true });
    var cab = h('button', { class: 'tarjeta-cab', type: 'button', 'aria-expanded': 'false' },
      h('div', { class: 'fila1' },
        h('div', { class: 'deudor', text: f.d }),
        h('span', { class: 'estado ' + (COLOR_ESTADO[f.g] || ''), text: f.g || 'SIN ESTADO' })),
      h('div', { class: 'fila2' },
        h('span', { class: 'expte', text: 'Expte. ' + f.e }),
        h('span', { text: nom.texto }),
        dias != null ? h('span', { class: 'dias ' + sem, text: diasTexto(dias) }) : null),
      ult.texto ? h('div', { class: 'ultimo' },
        ult.fecha ? h('span', { class: 'fecha', text: ult.fecha + ' · ' }) : null, ult.texto) : null);
    var tilde = h('input', { type: 'checkbox', 'aria-label': 'Agregar ' + (f.d || '') + ' al listado' });
    tilde.checked = enListado(f.e);
    tilde.addEventListener('change', function () { tildar(f.e, tilde.checked); });
    var card = h('article', { class: 'tarjeta con-tilde' }, h('label', { class: 'tilde', title: 'Agregar al listado' }, tilde), cab, det);
    cab.addEventListener('click', function () {
      var abierta = det.hidden;
      det.hidden = !abierta;
      cab.setAttribute('aria-expanded', String(abierta));
      if (abierta && !det.firstChild) pintarDetalle(det, f);
      if (abierta) recordar(f.e);
    });
    if (abrir) { det.hidden = false; cab.setAttribute('aria-expanded', 'true'); pintarDetalle(det, f); recordar(f.e); }
    return card;
  }

  // ───────── Listado tildando juicios (pedido 6 (a), 02/12/2026; lógica en app/listado.js) ─────────
  var lst = (function () {
    var x = leer(LS.listado) || {};
    return { exptes: Array.isArray(x.exptes) ? x.exptes : [], titulo: x.titulo || '', orden: x.orden || 'tildado',
             agrupar: x.agrupar || '', columnas: Array.isArray(x.columnas) ? x.columnas : Listado.POR_DEFECTO.slice() };
  })();
  function guardarListado() { guardar(LS.listado, lst); actualizarBarraListado(); }
  function enListado(e) { return lst.exptes.indexOf(e) >= 0; }
  function tildar(e, si) {
    var i = lst.exptes.indexOf(e);
    if (si && i < 0) lst.exptes.push(e);
    if (!si && i >= 0) lst.exptes.splice(i, 1);
    guardarListado();
  }
  function filaDe(e) { return estado.filas.filter(function (f) { return f.e === e; })[0]; }
  function abrirListado() { estado.verListado = true; render(); window.scrollTo(0, 0); }
  function cerrarListado() { estado.verListado = false; render(); window.scrollTo(0, 0); }

  function actualizarBarraListado() {
    var n = lst.exptes.length, b = $('barra-listado');
    if (!b) return;
    b.hidden = !(n && estado.vista === 'buscar' && !estado.verListado && !estado.verEstudio);
    document.body.classList.toggle('con-barra-listado', !b.hidden);
    $('listado-texto').textContent = '☑ Listado: ' + n + (n === 1 ? ' juicio tildado' : ' juicios tildados');
  }

  /** En el resumen de la búsqueda: tildar (o destildar) todos los resultados de una vez. */
  function linkTildarTodos(filas) {
    var todos = filas.every(function (f) { return enListado(f.e); });
    return h('a', { href: '#', class: 'imp-link', onclick: function (ev) {
      ev.preventDefault();
      filas.forEach(function (f) { tildar(f.e, !todos); });
      render();
    }, text: todos ? 'Destildar los ' + filas.length : 'Tildar los ' + filas.length + ' para el listado' });
  }

  function tituloListado() { return lst.titulo || 'Listado de juicios · ' + new Date().toLocaleDateString('es-AR'); }

  function pintarListado() {
    var filas = lst.exptes.map(filaDe).filter(Boolean);
    var perdidos = lst.exptes.filter(function (e) { return !filaDe(e); });
    var opc = { orden: lst.orden, agrupar: lst.agrupar, columnas: lst.columnas };
    function cambio(campo, valor) { lst[campo] = valor; guardarListado(); render(); }

    contenido.appendChild(h('div', { class: 'botones', style: 'margin:0 0 10px' },
      h('button', { class: 'btn', type: 'button', onclick: cerrarListado }, '← Volver a la búsqueda (para tildar más)')));
    contenido.appendChild(h('h2', { class: 'titulo-listado', text: 'Mi listado · ' + filas.length + (filas.length === 1 ? ' juicio' : ' juicios') }));

    // Pegar expedientes
    var pegado = h('textarea', { class: 'campo-form', rows: '3', placeholder: 'Pegá números de expediente (de un mail, un Excel o una lista): 2041/04, 4741/22…' });
    var resPegado = h('p', { class: 'ayuda chica', hidden: true });
    contenido.appendChild(h('details', { class: 'avanzado', open: filas.length ? null : 'open' },
      h('summary', { text: 'Agregar pegando números de expediente' }),
      pegado,
      h('div', { class: 'botones', style: 'margin-top:6px' }, h('button', { class: 'btn', type: 'button', onclick: function () {
        var r = Listado.desdeTexto(estado.filas, pegado.value), nuevos = r.exptes.filter(function (e) { return !enListado(e); });
        nuevos.forEach(function (e) { tildar(e, true); });
        var msg = nuevos.length + (nuevos.length === 1 ? ' juicio agregado' : ' juicios agregados') +
          (r.exptes.length - nuevos.length ? ' · ' + (r.exptes.length - nuevos.length) + ' ya estaban' : '') +
          (r.faltan.length ? ' · no están en el MAESTRO: ' + r.faltan.join(', ') : '');
        if (!r.exptes.length && !r.faltan.length) msg = 'No encontré números de expediente en lo que pegaste (tienen que ser como 1234/24).';
        aviso(msg);
        if (nuevos.length) render(); else { resPegado.textContent = msg; resPegado.hidden = false; }
      } }, 'Agregar al listado')),
      resPegado));

    if (!filas.length) {
      contenido.appendChild(h('div', { class: 'vacio' },
        h('h2', { text: 'Todavía no tildaste ningún juicio' }),
        h('p', { text: 'Volvé a la búsqueda, buscá por deudor, expediente o CUIT y tildá el cuadrito de cada juicio (o «Tildar los N» para todos los resultados). Los tildados quedan guardados en este dispositivo.' })));
      if (perdidos.length) contenido.appendChild(lineaPerdidos(perdidos));
      return;
    }

    // Opciones
    var inTitulo = h('input', { class: 'campo-form', type: 'text', value: tituloListado(), 'aria-label': 'Título del listado' });
    inTitulo.addEventListener('change', function () { lst.titulo = inTitulo.value.trim(); guardarListado(); });
    function select(campo, lista, etiqueta) {
      var s = h('select', { class: 'campo-form', 'aria-label': etiqueta });
      lista.forEach(function (o) { var op = h('option', { value: o.id, text: o.t }); if (o.id === lst[campo]) op.selected = true; s.appendChild(op); });
      s.addEventListener('change', function () { cambio(campo, s.value); });
      return h('label', { class: 'opcion-listado' }, h('span', { class: 'etiqueta', text: etiqueta }), s);
    }
    var cols = h('div', { class: 'cols-listado' }, Listado.COLUMNAS.map(function (c) {
      var cb = h('input', { type: 'checkbox' });
      cb.checked = c.fija || lst.columnas.indexOf(c.id) >= 0;
      cb.disabled = !!c.fija;
      cb.addEventListener('change', function () {
        var nuevas = lst.columnas.filter(function (x) { return x !== c.id; });
        if (cb.checked) nuevas.push(c.id);
        cambio('columnas', Listado.COLUMNAS.map(function (x) { return x.id; }).filter(function (x) { return nuevas.indexOf(x) >= 0; }));
      });
      return h('label', null, cb, ' ' + c.t);
    }));
    contenido.appendChild(h('div', { class: 'opciones-listado' },
      h('label', { class: 'opcion-listado ancha' }, h('span', { class: 'etiqueta', text: 'Título' }), inTitulo),
      select('orden', Listado.ORDENES, 'Ordenar por'),
      select('agrupar', Listado.GRUPOS, 'Agrupar'),
      h('div', { class: 'opcion-listado ancha' }, h('span', { class: 'etiqueta', text: 'Columnas' }), cols)));

    // Acciones
    var anotarCaja = h('div', { class: 'area-accion' });
    function titulo() { lst.titulo = inTitulo.value.trim(); guardarListado(); return tituloListado(); }
    contenido.appendChild(h('div', { class: 'botones acciones-listado' },
      h('button', { class: 'btn primario', type: 'button', onclick: function () {
        var c = Listado.columnasDe(lst.columnas), ord = Listado.ordenar(filas, lst.orden);
        Impresion.listadoArmado(titulo(), Listado.agrupar(ord, lst.agrupar), c, Listado.valor, Listado.total(filas), filas.length);
      } }, iconoImpresora(), 'Imprimir / PDF'),
      h('button', { class: 'btn', type: 'button', onclick: function () {
        var t = titulo();
        exportarArchivo(Listado.csv(t, filas, opc), Listado.nombreArchivo(t, 'csv'), 'text/csv');
      } }, 'Descargar para Excel'),
      h('button', { class: 'btn', type: 'button', onclick: function () { copiar(Listado.texto(titulo(), filas, opc), 'Listado copiado: pegalo en el mail o en WhatsApp'); } }, 'Copiar como texto'),
      h('button', { class: 'btn', type: 'button', onclick: function () { abrirEstudio(Listado.ordenar(filas, lst.orden), true); } }, '✦ Estudiar con Claude'),
      h('button', { class: 'btn', type: 'button', onclick: function () { alternar(anotarCaja, 'anotar', function () { panelAnotar(anotarCaja, filas, function () { render(); }); }); } }, '✎ Anotar en los ' + filas.length),
      h('button', { class: 'btn', type: 'button', onclick: function () {
        if (!confirm('¿Vaciar el listado? Se destildan los ' + lst.exptes.length + ' juicios (no se borra nada de la planilla).')) return;
        lst.exptes = []; lst.titulo = ''; guardarListado(); render();
      } }, 'Vaciar listado')));
    contenido.appendChild(anotarCaja);

    // Vista previa
    var c = Listado.columnasDe(lst.columnas), n = 0;
    var grupos = Listado.agrupar(Listado.ordenar(filas, lst.orden), lst.agrupar);
    var conImporte = c.some(function (x) { return x.id === 'i'; });
    var tabla = h('table', { class: 'tabla-listado' },
      h('thead', null, h('tr', null, h('th', { class: 'num', text: 'N°' }), c.map(function (x) { return h('th', { class: x.num ? 'num' : null, text: x.t }); }), h('th', { text: '' }))),
      grupos.map(function (g) {
        return h('tbody', null,
          lst.agrupar ? h('tr', { class: 'grupo' }, h('td', { colspan: String(c.length + 2) }, h('b', { text: g.nombre }),
            ' · ' + g.filas.length + (g.filas.length === 1 ? ' juicio' : ' juicios') + (conImporte ? ' · subtotal ' + Listado.pesos(g.total) : ''))) : null,
          g.filas.map(function (f) {
            n++;
            return h('tr', null, h('td', { class: 'num', text: String(n) }),
              c.map(function (x) {
                if (x.id === 'e') return h('td', null, h('a', { href: '#', onclick: function (ev) { ev.preventDefault(); estado.verListado = false; verJuicio(f.e); }, text: f.e }));
                return h('td', { class: x.num ? 'num' : null, text: Listado.valor(f, x.id) });
              }),
              h('td', null, h('button', { class: 'quitar', type: 'button', title: 'Sacar del listado', 'aria-label': 'Sacar ' + f.e + ' del listado', onclick: function () { tildar(f.e, false); render(); } }, '✕')));
          }));
      }),
      conImporte ? h('tfoot', null, h('tr', null, h('td', null, ''), c.map(function (x, i) {
        return h('td', { class: x.num ? 'num' : null, text: x.id === 'i' ? Listado.pesos(Listado.total(filas)) : i === 0 ? 'TOTAL' : '' });
      }), h('td', null, ''))) : null);
    contenido.appendChild(h('div', { class: 'tabla-scroll' }, tabla));
    if (perdidos.length) contenido.appendChild(lineaPerdidos(perdidos));
  }

  // ───────── Estudio del deudor con Claude (pedido 6 (b), 02/12/2026; lógica en app/estudio.js, servidor en EstudioSrv.gs) ─────────
  // estado.verEstudio = { filas, desdeListado, previo, cargandoPrevio }  ·  estudioEnCurso = { job, exptes, paso, error, est }
  var estudioEnCurso = null;
  function claveEstudio(filas) {
    var c = filas.map(Estudio.clave).filter(function (x, i, a) { return a.indexOf(x) === i; });
    return c.length === 1 ? c[0] : '';
  }
  function mismosExptes(a, b) { return a.length === b.length && a.every(function (e) { return b.indexOf(e) >= 0; }); }

  function abrirEstudio(filas, desdeListado) {
    if (!filas.length) return;
    estado.verListado = false;
    estado.verEstudio = { filas: filas, desdeListado: !!desdeListado, previo: null, previoBloqueado: null, cargandoPrevio: false, pedido: '',
                          demanda: false, actuaciones: false, honorarios: !!hon.pin, tocadas: {} };
    if (estado.vista !== 'buscar') cambiarVista('buscar'); else render();
    window.scrollTo(0, 0);
    var k = claveEstudio(filas), v = estado.verEstudio;
    if (!k || !estado.cfg) return;
    v.cargandoPrevio = true;
    apiPost({ a: 'estudioPrevio', deudor: k, pin: hon.pin || '' }).then(function (r) {   // el PIN, por si el estudio guardado usó HONORARIOS
      v.cargandoPrevio = false;
      if (r.ok && r.estudio) v.previo = r.estudio;
      else if (r.ok && r.bloqueado) v.previoBloqueado = r.bloqueado;
      if (estado.verEstudio === v) render();
    }).catch(function () { v.cargandoPrevio = false; if (estado.verEstudio === v) render(); });
  }
  function cerrarEstudio() {
    var v = estado.verEstudio;
    estado.verEstudio = null;
    if (v && v.desdeListado) estado.verListado = true;
    render(); window.scrollTo(0, 0);
  }

  function pedirEstudio(filas, opc) {
    var exptes = filas.map(function (f) { return f.e; });
    var conHon = !!(opc.honorarios && hon.pin);
    if (conHon) usoHon();
    estudioEnCurso = { job: null, exptes: exptes, paso: 'Pidiendo el estudio…', error: '', est: null, pin: conHon ? hon.pin : null };   // el PIN solo en memoria
    render();
    apiPost({ a: 'estudioPedir', exptes: exptes, pedido: opc.pedido, demanda: opc.demanda, actuaciones: opc.actuaciones,
              honorarios: conHon, pin: conHon ? hon.pin : '' }).then(function (r) {
      if (!r.ok) throw new Error(r.error || 'No se pudo pedir el estudio');
      estudioEnCurso.job = r.job;
      seguirEstudio(estudioEnCurso, Date.now());
    }).catch(function (e) { estudioEnCurso.error = traducirError(e); render(); });
  }
  function seguirEstudio(x, t0) {
    if (estudioEnCurso !== x) return;
    setTimeout(function () {
      apiPost({ a: 'estudioEstado', j: x.job, pin: x.pin || hon.pin || '' }).then(function (r) {
        if (estudioEnCurso !== x) return;
        if (!r.ok || r.estado === 'ERROR') { x.error = r.error || 'El estudio no se pudo hacer'; }
        else if (r.bloqueado) { x.error = 'El estudio está listo, pero usa la planilla HONORARIOS: abrí la pestaña Honorarios con el PIN y volvé a abrir el estudio (queda guardado, no se paga de nuevo).'; }
        else if (r.estado === 'LISTO') { x.est = r.estudio; aviso('Estudio listo: ' + r.estudio.titulo); }
        else { x.paso = r.paso || 'Trabajando…'; if (Date.now() - t0 < 12 * 60000) seguirEstudio(x, t0); else x.error = 'Tarda demasiado: probá de nuevo en un rato.'; }
        if (estado.verEstudio) render();
      }).catch(function (e) {
        if (esDeRed(e) && Date.now() - t0 < 12 * 60000) return seguirEstudio(x, t0);   // sin señal: sigue preguntando
        if (estudioEnCurso === x) { x.error = traducirError(e); if (estado.verEstudio) render(); }
      });
    }, 4000);
  }

  // Desde el estudio: ir a poner el PIN de Honorarios y, si entra bien, volver al mismo estudio con HONORARIOS tildado.
  var volverAlEstudio = null;
  function irAlPinDesdeEstudio(v) {
    volverAlEstudio = v;
    cambiarVista('honorarios');
  }
  function volverDeHonorarios() {
    var v = volverAlEstudio;
    volverAlEstudio = null;
    if (!v || !hon.pin) return false;
    abrirEstudio(v.filas, v.desdeListado);   // vuelve a buscar el guardado, ahora con el PIN
    var n = estado.verEstudio;
    n.pedido = v.pedido; n.demanda = v.demanda; n.actuaciones = v.actuaciones; n.honorarios = true; n.tocadas = v.tocadas;
    render();
    return true;
  }

  function armarEscritoDesdeEstudio(id, e) {
    var f = filaDe(e) || estado.filas.filter(function (x) { return Buscador.exptesDe(x.e)[0] === Buscador.exptesDe(e)[0]; })[0];
    if (!f) { aviso('No encuentro el Expte. ' + e + ' en el MAESTRO'); return; }
    manual.tipo = id; manual.propio = null; manual.ed = null; manual.previa = null; manual.buscarModelo = ''; manual.cuaderno = '';
    cambiarVista('escritos');
    elegirJuicio(f);
  }

  function pintarEstudio() {
    var v = estado.verEstudio, filas = v.filas;
    var exptes = filas.map(function (f) { return f.e; });
    var titulo = filas.length ? (function () { var n = {}; filas.forEach(function (f) { n[f.d] = 1; }); var k = Object.keys(n); return k.length === 1 ? k[0] : k.length + ' deudores'; })() : '';
    contenido.appendChild(h('div', { class: 'botones', style: 'margin:0 0 10px' },
      h('button', { class: 'btn', type: 'button', onclick: cerrarEstudio }, v.desdeListado ? '← Volver al listado' : '← Volver a la búsqueda')));
    contenido.appendChild(h('h2', { class: 'titulo-listado', text: '✦ Estudio con Claude · ' + titulo }));

    var enCurso = estudioEnCurso && mismosExptes(estudioEnCurso.exptes, exptes) ? estudioEnCurso : null;
    var est = enCurso && enCurso.est || (!enCurso && v.previo && mismosExptes(v.previo.juicios.map(function (j) { return j.e; }), exptes) ? v.previo : null) || (enCurso ? null : v.previo);

    if (!estado.cfg) { contenido.appendChild(h('p', { class: 'alerta', text: 'Configurá la app primero (engranaje).' })); return; }
    if (filas.length > Estudio.MAX_JUICIOS) {
      contenido.appendChild(h('p', { class: 'alerta', text: 'Son ' + filas.length + ' juicios: el estudio admite hasta ' + Estudio.MAX_JUICIOS + '. Armá un listado más chico.' }));
      return;
    }

    // Qué se va a estudiar, el pedido de Carlos (escrito o dictado), qué más leer y cuánto sale
    var btnPedir = h('button', { class: 'btn primario', type: 'button', disabled: enCurso && !enCurso.est && !enCurso.error ? true : null,
                                 onclick: function () { pedirEstudio(filas, { pedido: v.pedido.trim(), demanda: v.demanda, actuaciones: v.actuaciones, honorarios: v.honorarios && !!hon.pin }); } });
    function textoBoton() {
      var costo = Estudio.estimadoUsd(filas.length, v).toFixed(2).replace('.', ',');
      btnPedir.textContent = (est ? '✦ Hacer un estudio nuevo' : '✦ Estudiar con Claude') + ' (aprox. US$ ' + costo + ')';
    }
    function casilla(campo, texto) {
      var cb = h('input', { type: 'checkbox' });
      cb.checked = v[campo];
      cb.addEventListener('change', function () { v[campo] = cb.checked; v.tocadas[campo] = true; textoBoton(); });
      return { cb: cb, el: h('label', { class: 'est-opcion' }, cb, ' ' + texto) };
    }
    var cDem = casilla('demanda', 'Leer la demanda de cada juicio (boletas, impuestos, padrones o dominios y montos)');
    var cAct = casilla('actuaciones', 'Leer completas las contestaciones de oficios e informes (bancos, registros): hasta 3 por juicio');
    if (!hon.pin) v.honorarios = false;   // HONORARIOS solo con el PIN puesto (pestaña Honorarios)
    var cHon = casilla('honorarios', 'Cruzar con la planilla HONORARIOS (regulaciones, cobros, facturas, registro en Fiscalía)');
    if (!hon.pin) {
      cHon.cb.disabled = true;
      cHon.el.appendChild(h('span', { class: 'ayuda chica' }, ' — pide el PIN: ',
        h('a', { href: '#', onclick: function (ev) { ev.preventDefault(); irAlPinDesdeEstudio(v); }, text: 'poné el PIN de Honorarios' }), ' (después vuelve solo acá).'));
    }
    var pedidoTxt = h('textarea', { class: 'campo-form', rows: '3', maxlength: String(Estudio.MAX_PEDIDO),
      placeholder: 'Opcional. Ej.: decime de qué padrones es cada juicio y si se repiten entre juicios; qué bancos contestaron los oficios; en cuáles conviene pedir inhibición…' });
    pedidoTxt.value = v.pedido;
    function alEscribir() {
      v.pedido = pedidoTxt.value;
      var o = Estudio.opcionesDesdePedido(v.pedido);   // tilda sola la casilla que hace falta (si no la tocaste vos)
      var cajas = { demanda: cDem, actuaciones: cAct, honorarios: cHon };
      Object.keys(cajas).forEach(function (k) {
        if (o[k] && !v.tocadas[k] && !v[k] && !cajas[k].cb.disabled) { v[k] = true; cajas[k].cb.checked = true; }
      });
      textoBoton();
    }
    pedidoTxt.addEventListener('input', alEscribir);
    textoBoton();
    contenido.appendChild(h('details', { class: 'panel est-incluye', open: est ? null : 'open' },
      h('summary', null, h('b', { text: filas.length + (filas.length === 1 ? ' juicio' : ' juicios') + ' · total ' + Estudio.pesos(filas.reduce(function (s, f) { return s + (typeof f.i === 'number' ? f.i : 0); }, 0)) })),
      h('ul', { class: 'est-lista' }, filas.map(function (f) { return h('li', { text: 'Expte. ' + f.e + ' · ' + (f.d || '') + ' · ' + (f.g || 'sin estado') + ' · ' + Estudio.pesos(f.i) }); })),
      h('p', { class: 'ayuda chica', text: 'Claude (Opus 5.5) lee el MAESTRO y los últimos movimientos del SAE de cada juicio, hace una ficha por juicio y arma un plan de acción; si le escribís un pedido, lo responde juicio por juicio y en general. Tarda uno o dos minutos (algo más si lee demandas y oficios); el costo sale de los créditos mensuales de la API. Queda guardado en Drive (ESTUDIOS DE DEUDORES).' }),
      h('label', { class: 'etiqueta', text: 'Tu pedido para Claude (escribilo o dictalo)' }), pedidoTxt,
      h('div', { class: 'botones', style: 'margin:6px 0' }, botonDictar(pedidoTxt, alEscribir)),
      h('div', { class: 'est-opciones' }, cDem.el, cAct.el, cHon.el),
      h('div', { class: 'botones' }, btnPedir)));

    if (enCurso && !enCurso.est) {
      contenido.appendChild(enCurso.error ? h('p', { class: 'alerta', text: '✗ ' + enCurso.error })
        : h('p', { class: 'cargando-txt est-trabajando', text: enCurso.paso + ' (tarda uno o dos minutos; podés seguir usando la app)' }));
      if (!enCurso.error) return;
    }
    if (v.cargandoPrevio && !est) contenido.appendChild(h('p', { class: 'ayuda chica', text: 'Buscando si ya hay un estudio guardado…' }));
    if (!est && !enCurso && v.previoBloqueado) contenido.appendChild(h('p', { class: 'alerta' },
      'Hay un estudio guardado' + (v.previoBloqueado.fecha ? ' del ' + v.previoBloqueado.fecha : '') + ' que usa la planilla HONORARIOS: para verlo, ',
      h('a', { href: '#', onclick: function (ev) { ev.preventDefault(); irAlPinDesdeEstudio(v); }, text: 'poné el PIN de Honorarios' }), ' (después vuelve solo acá).'));
    if (!est) return;
    if (!enCurso && est === v.previo && !mismosExptes(est.juicios.map(function (j) { return j.e; }), exptes))
      contenido.appendChild(h('p', { class: 'alerta', text: 'Este es el último estudio guardado del deudor, del ' + est.fecha + ': tenía otros juicios (' + est.juicios.length + '). Para incluir los de ahora, hacé un estudio nuevo.' }));
    contenido.appendChild(h('div', { class: 'botones acciones-listado' },
      h('button', { class: 'btn', type: 'button', onclick: function () { Impresion.estudio(est); } }, iconoImpresora(), 'Imprimir / PDF'),
      h('button', { class: 'btn', type: 'button', onclick: function () { copiar(Estudio.texto(est), 'Estudio copiado'); } }, 'Copiar como texto')));
    var cont = h('div', { class: 'estudio' });
    contenido.appendChild(cont);
    Estudio.pintar(cont, est, { h: h, modelos: Modelos.MODELOS, verJuicio: function (e) { estado.verEstudio = null; verJuicio(e); },
                                 armarEscrito: armarEscritoDesdeEstudio });
  }

  /** Tildados que ya no están en el MAESTRO (p. ej. se corrigió el número): se avisa y se pueden sacar. */
  function lineaPerdidos(perdidos) {
    return h('p', { class: 'alerta' }, 'No encuentro en el MAESTRO: ' + perdidos.join(', ') + '. ',
      h('a', { href: '#', onclick: function (ev) { ev.preventDefault(); perdidos.forEach(function (e) { tildar(e, false); }); render(); }, text: 'Sacarlos del listado' }));
  }

  function recordar(expte) {
    var r = (leer(LS.recientes) || []).filter(function (x) { return x !== expte; });
    r.unshift(expte);
    guardar(LS.recientes, r.slice(0, 6));
  }

  function pintarDetalle(det, f) {
    var lineas = Buscador.seguimiento(f.f);
    var saeCaja = h('div', { class: 'sae', hidden: true });
    var btnSae = h('button', { class: 'btn primario', type: 'button' }, iconoSae(), 'Ver en SAE');
    btnSae.addEventListener('click', function () { verSae(f, saeCaja, btnSae, false); });

    det.appendChild(h('dl', { class: 'datos' },
      dato('Importe', importe(f.i)),
      dato('CUIT', cuit(f.c)),
      dato('Último mov.', ultimoMovIso(f) ? ultimoMovIso(f).split('-').reverse().join('/') : '—'),
      dato('Fila MAESTRO', String(f.r))));
    det.appendChild(cajaEstado(f));
    if (urlFilaMaestro(f)) det.appendChild(h('div', { class: 'ayuda chica', style: 'margin:2px 0 4px' },
      h('a', { href: urlFilaMaestro(f), target: '_blank', rel: 'noopener', text: 'Abrir en el MAESTRO (fila ' + f.r + ') ↗' })));

    // Imprimir el estado del juicio: si todavía no se consultó el SAE, primero trae los movimientos
    // (y después pide un segundo toque: el iPhone solo deja imprimir desde un toque directo).
    var btnImp = h('button', { class: 'btn', type: 'button' }, iconoImpresora(), f._sae ? 'Imprimir estado del juicio' : 'Imprimir estado del juicio (con SAE)');
    btnImp.addEventListener('click', function () {
      if (f._sae || btnImp.dataset.sinSae) { Impresion.ficha(f, lineas, f._sae, f._deuda); return; }
      btnImp.disabled = true; btnImp.lastChild.textContent = 'Trayendo los movimientos del SAE…';
      api({ a: 'sae', e: f.e, d: f.d, f: '0' }).then(function (r) {
        if (r.texto) { f._sae = parsearSae(r.texto); f.p = r.procid; f.j = r.jurisdiction; }
        else btnImp.dataset.sinSae = '1';
        btnImp.disabled = false; btnImp.classList.add('primario'); btnImp.lastChild.textContent = 'Listo: tocá para imprimir';
      }).catch(function () {
        btnImp.dataset.sinSae = '1';
        btnImp.disabled = false; btnImp.lastChild.textContent = 'SAE sin respuesta: imprimir sin movimientos';
      });
    });
    det.appendChild(h('div', { class: 'botones', style: 'margin:4px 0 8px' }, btnImp,
      h('button', { class: 'btn', type: 'button', onclick: function () { nuevoAgenda({ e: f.e, d: f.d }); } }, 'Agendar'),
      h('button', { class: 'btn', type: 'button', onclick: function () { nuevoSeguido({ e: f.e, d: f.d }); } }, 'Seguir'),
      h('button', { class: 'btn', type: 'button', onclick: function () { abrirEnHonorarios(f.e); } }, 'Abrir en Honorarios'),
      h('button', { class: 'btn', type: 'button', title: 'Claude estudia todos los juicios de este deudor (MAESTRO + SAE) y propone qué hacer',
                    onclick: function () { abrirEstudio(Estudio.juiciosDelDeudor(estado.filas, f.e)); } }, '✦ Estudio del deudor (Claude)')));
    var enHon = hon.datos && hon.pin ? filasEnHon(hon.datos, f.e) : [];
    if (enHon.length) det.appendChild(h('div', { class: 'ayuda chica', style: 'margin:-4px 0 8px', text: '$ En HONORARIOS: fila ' + enHon.join(', ') }));
    var listasDe = seg.datos ? Seguimientos.activos(seg.datos).filter(function (s) { return s.e === f.e; })
      .map(function (s) { return (Seguimientos.lista(seg.datos, s.lista) || {}).nombre; }).filter(Boolean) : [];
    if (listasDe.length) det.appendChild(h('div', { class: 'ayuda chica', style: 'margin:-4px 0 8px', text: '👁 En seguimiento: ' + listasDe.join(' · ') }));

    // 1) SEGUIMIENTO del MAESTRO, completo (lo que anotó Carlos), la línea más reciente primero.
    var ul = h('ul', { class: 'lista-seg' });
    lineas.forEach(function (l) {
      ul.appendChild(h('li', null, h('span', { class: 'f', text: l.fecha || '—' }), h('span', { text: l.texto })));
    });
    var accCaja = h('div', { class: 'area-accion' });
    var repintar = function () { det.textContent = ''; pintarDetalle(det, filaDe(f.e) || f); };
    det.appendChild(h('section', { class: 'seccion' },
      h('h3', { text: 'Seguimiento · MAESTRO' + (lineas.length ? ' (' + lineas.length + ')' : '') }),
      h('div', { class: 'botones', style: 'margin-bottom:8px' },
        h('button', { class: 'btn', type: 'button', onclick: function () { alternar(accCaja, 'anotar', function () { panelAnotar(accCaja, [f], repintar); }); } }, '✎ Anotar'),
        h('button', { class: 'btn', type: 'button', onclick: function () { alternar(accCaja, 'reclamar', function () { panelReclamar(accCaja, f, repintar); }); } }, '📣 Reclamar la deuda')),
      accCaja,
      lineas.length ? ul : h('p', { class: 'ayuda chica', text: 'Sin seguimiento cargado en la planilla.' })));

    // 2) EXPEDIENTE en el SAE (lo que dice el juzgado), a pedido.
    det.appendChild(h('section', { class: 'seccion' },
      h('h3', { text: 'Expediente · SAE' }),
      h('div', { class: 'botones' },
        btnSae,
        h('button', { class: 'btn', type: 'button', onclick: function () { copiar(f.e, 'Expediente copiado'); } }, 'Copiar Nº'),
        h('a', { class: 'btn', href: PORTAL_SAE, target: '_blank', rel: 'noopener',
                 onclick: function () { copiar(f.e); } }, 'Portal SAE ↗')),
      f.s === 'DUDOSO' ? h('div', { class: 'alerta', text: 'Ojo: la carátula del SAE no coincide del todo con el deudor. Verificala.' }) : null,
      saeCaja));

    // 3) DETALLE DE DEUDA: boletas de la demanda (repositorio temporal, 30 días). No toca el MAESTRO.
    var deudaCaja = h('div', { class: 'deuda', hidden: true });
    var btnDeuda = h('button', { class: 'btn', type: 'button' }, 'Detalle de deuda');
    btnDeuda.addEventListener('click', function () { verDeuda(f, deudaCaja, btnDeuda, false); });
    det.appendChild(h('section', { class: 'seccion' }, h('h3', { text: 'Deuda · boletas de la demanda' }), h('div', { class: 'botones' }, btnDeuda), deudaCaja));

    // 4) MAIL AL DEUDOR: "su deuda está en juicio" + la demanda firmada (lo manda Carlos desde el Outlook oficial de Rentas).
    var mailCaja = h('div', { class: 'mail-deudor', hidden: true });
    var btnMail = h('button', { class: 'btn', type: 'button' }, '✉ Mail al deudor (deuda en juicio)');
    btnMail.addEventListener('click', function () { armarMailDeudor(f, mailCaja, btnMail); });
    det.appendChild(h('section', { class: 'seccion' }, h('h3', { text: 'Mail al deudor · con la demanda firmada' }), h('div', { class: 'botones' }, btnMail), mailCaja));
  }

  // ───────── Anotar y Reclamar en el MAESTRO (pedido 8, 14/12/2026). Ver app/anotar.js y apps-script/MaestroSrv.gs ─────────
  /** Abre/cierra un panel dentro de una caja (tocar el mismo botón lo cierra). */
  function alternar(caja, tipo, abrir) {
    if (caja.dataset.tipo === tipo) { caja.textContent = ''; caja.dataset.tipo = ''; return; }
    caja.textContent = ''; caja.dataset.tipo = tipo; abrir();
  }

  /** Anotar en el SEGUIMIENTO de uno o varios juicios (con la fecha y, si querés, el nuevo ESTADO). */
  function panelAnotar(caja, filas, alTerminar) {
    var varios = filas.length > 1;
    var ta = h('textarea', { class: 'campo-form', rows: '2', placeholder: 'Qué pasó o qué hiciste (se anota en MAYÚSCULAS)', 'aria-label': 'Texto para anotar' });
    var fe = h('input', { class: 'campo-form', type: 'date', value: hoyInput(), max: hoyInput(), 'aria-label': 'Fecha' });
    var est = h('select', { class: 'campo-form', 'aria-label': 'Estado' }, h('option', { value: '', text: 'No cambiar el ESTADO' }),
      ESTADOS.filter(function (x) { return x !== 'OTROS'; }).map(function (x) { return h('option', { value: x, text: 'Cambiar el ESTADO a ' + x }); }));
    var nota = h('div', { class: 'ayuda chica', hidden: true });
    var tocado = false;
    est.addEventListener('change', function () { tocado = true; });
    function sugerir() {
      if (tocado) return;
      var sug = AnotarMaestro.estadoSugerido(ta.value, varios ? '' : filas[0].g);
      est.value = sug;
      nota.hidden = !sug; nota.textContent = sug ? 'Sugerido: cambiar el ESTADO a ' + sug + (varios ? ' en los ' + filas.length + ' juicios' : '') + '. Si no corresponde, elegí "No cambiar el ESTADO".' : '';
    }
    ta.addEventListener('input', sugerir);
    var form = h('form', { class: 'form-hon' },
      varios ? h('div', { class: 'ayuda chica', text: 'Se anota lo mismo en los ' + filas.length + ' juicios del listado.' }) : null,
      ta, h('div', { class: 'botones' }, botonDictar(ta, sugerir)),
      h('div', { class: 'seg frases-anotar' }, AnotarMaestro.FRASES.map(function (t) { return h('button', { type: 'button', onclick: function () { ta.value = t; sugerir(); ta.focus(); } }, t); })),
      h('label', { class: 'ayuda chica', text: 'Fecha' }), fe, est, nota,
      h('div', { class: 'botones', style: 'margin-top:8px' }, h('button', { class: 'btn primario', type: 'submit' }, varios ? 'Anotar en los ' + filas.length + ' juicios' : 'Anotar en el MAESTRO')));
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var texto = AnotarMaestro.limpiar(ta.value);
      if (!texto) { aviso('Escribí qué anotar'); ta.focus(); return; }
      if (!fe.value || fe.value > hoyInput()) { aviso('La fecha no puede ser futura'); return; }
      var lin = AnotarMaestro.linea(fe.value, texto);
      var quien = varios ? filas.length + ' juicios:\n' + filas.slice(0, 12).map(function (x) { return '• ' + x.d + ' (' + x.e + ')'; }).join('\n') + (filas.length > 12 ? '\n• …y ' + (filas.length - 12) + ' más' : '')
                         : filas[0].d + ' (' + filas[0].e + ')';
      if (!confirm('¿Anotar en el SEGUIMIENTO del MAESTRO de ' + quien + '?\n\n' + lin + (est.value ? '\n\nY el ESTADO pasa a: ' + est.value : ''))) return;
      var btn = form.querySelector('button[type=submit]'); btn.disabled = true;
      apiPost({ a: 'maestroAnotar', exptes: filas.map(function (x) { return x.e; }), texto: texto, fecha: fe.value, estado: est.value }).then(function (r) {
        r.anotados.forEach(function (x) { var fl = filaDe(x.e); if (fl) { fl.f = x.f; if (x.g) fl.g = x.g; } });
        aviso('Anotado' + (varios ? ' en ' + r.anotados.length + ' juicios' : '') + ': ' + r.linea + (r.noEncontrados.length ? ' · No encontré: ' + r.noEncontrados.join(', ') : ''));
        caja.textContent = ''; caja.dataset.tipo = '';
        if (alTerminar) alTerminar(r);
        refrescar(true);
      }).catch(function (e) { btn.disabled = false; aviso('No se pudo: ' + traducirError(e)); });
    });
    caja.appendChild(form);
    setTimeout(function () { ta.focus(); }, 50);
  }

  function guardarMailContacto(e, mail) {
    api({ a: 'contacto', e: e }).then(function (c) {
      return apiPost({ a: 'contactoGuardar', e: e, celular: c.celular || '', mail: mail });
    }).catch(function () { /* no es grave: se vuelve a cargar la próxima vez */ });
  }

  /** Reclamo de la deuda principal (sin monto) por WhatsApp, mail o copiando el texto. Celular y mail quedan en CONTACTOS. */
  function panelReclamar(caja, f, alTerminar) {
    caja.appendChild(h('div', { class: 'cargando-txt', text: 'Buscando el contacto del deudor…' }));
    api({ a: 'contacto', e: f.e }).catch(function () { return { celular: '', mail: '' }; }).then(function (c) {
      caja.textContent = '';
      var cel = h('input', { class: 'campo-form', type: 'tel', value: c.celular || '', placeholder: 'Celular / WhatsApp: característica sin 0 y número sin 15 (ej. 381 5123456)', 'aria-label': 'Celular' });
      var mail = h('input', { class: 'campo-form', type: 'email', value: c.mail || '', placeholder: 'Mail del deudor', 'aria-label': 'Mail' });
      var msg = h('textarea', { class: 'campo-form', rows: '9', 'aria-label': 'Mensaje' });
      msg.value = AnotarMaestro.reclamo({ e: f.e, d: f.d });
      var despues = h('div');
      function guardarContacto() {
        var nc = cel.value.trim(), nm = mail.value.trim();
        if (nc === (c.celular || '') && nm === (c.mail || '')) return;
        if (nc && !AnotarMaestro.celular(nc)) { aviso('El celular no parece válido (ej. 381 5123456)'); return; }
        if (nm && !AnotarMaestro.mailValido(nm)) { aviso('El mail no parece válido'); return; }
        c.celular = nc; c.mail = nm;
        apiPost({ a: 'contactoGuardar', e: f.e, celular: nc, mail: nm }).then(function () { aviso('Contacto guardado en CONTACTOS'); })
          .catch(function (e) { aviso('No se guardó el contacto: ' + traducirError(e)); });
      }
      function ofrecerAnotar(t) {
        despues.textContent = '';
        despues.appendChild(h('div', { class: 'form-hon' }, h('div', { class: 'ayuda chica', text: '¿Lo mandaste? Anotalo en el MAESTRO:' }),
          h('button', { class: 'btn primario', type: 'button', onclick: function () {
            var lin = AnotarMaestro.linea(hoyInput(), t);
            if (!confirm('¿Anotar en el SEGUIMIENTO del MAESTRO de ' + f.d + ' (' + f.e + ')?\n\n' + lin)) return;
            apiPost({ a: 'maestroAnotar', exptes: [f.e], texto: t, fecha: hoyInput() }).then(function (r) {
              var fl = filaDe(f.e); if (fl && r.anotados[0]) fl.f = r.anotados[0].f;
              aviso('Anotado: ' + r.linea); caja.textContent = ''; caja.dataset.tipo = ''; if (alTerminar) alTerminar(r); refrescar(true);
            }).catch(function (e) { aviso('No se pudo: ' + traducirError(e)); });
          } }, 'Anotar: ' + t)));
      }
      var bWa = h('a', { class: 'btn primario', target: '_blank', rel: 'noopener' }, 'WhatsApp');
      var bMail = h('a', { class: 'btn' }, 'Mail');
      function actualizar() {
        var n = AnotarMaestro.celular(cel.value);
        bWa.href = 'https://wa.me/' + n + '?text=' + encodeURIComponent(msg.value);
        bWa.textContent = 'WhatsApp' + (n ? '' : ' (elegís el contacto)');
        bMail.href = 'mailto:' + encodeURIComponent(mail.value.trim()).replace(/%40/g, '@') + '?subject=' + encodeURIComponent(AnotarMaestro.asuntoReclamo({ e: f.e, d: f.d })) + '&body=' + encodeURIComponent(msg.value);
        bMail.textContent = 'Mail' + (mail.value.trim() ? ' a ' + mail.value.trim() : '');
      }
      [cel, mail, msg].forEach(function (x) { x.addEventListener('input', actualizar); });
      bWa.addEventListener('click', function () { guardarContacto(); ofrecerAnotar('LE MANDÉ WHATSAPP' + (cel.value.trim() ? ' AL ' + cel.value.trim() : '') + ' RECLAMANDO LA DEUDA'); });
      bMail.addEventListener('click', function () { guardarContacto(); ofrecerAnotar('LE MANDÉ MAIL' + (mail.value.trim() ? ' A ' + mail.value.trim() : '') + ' RECLAMANDO LA DEUDA'); });
      actualizar();
      caja.appendChild(h('div', { class: 'form-hon' },
        h('div', { class: 'ayuda chica', text: 'Mensaje sin monto, con el recordatorio del plan de facilidades. El celular y el mail quedan guardados para los otros juicios del mismo deudor. El mail sale del programa de correo de la compu (en el trabajo, Outlook).' }),
        cel, mail, msg,
        h('div', { class: 'botones' }, bWa, bMail,
          h('button', { class: 'btn', type: 'button', onclick: function () { copiar(msg.value, 'Mensaje copiado'); ofrecerAnotar('LE MANDÉ MENSAJE RECLAMANDO LA DEUDA'); } }, 'Copiar'),
          h('button', { class: 'btn', type: 'button', onclick: guardarContacto }, 'Guardar contacto')),
        despues));
    });
  }

  /** Arma el mail (texto + demanda del Drive) y lo baja como .eml para abrirlo en Outlook. No manda nada. */
  function armarMailDeudor(f, caja, btn) {
    if (!caja.hidden && caja.dataset.listo) { caja.hidden = true; caja.dataset.listo = ''; return; }
    caja.hidden = false; btn.disabled = true; caja.textContent = '';
    caja.appendChild(h('div', { class: 'cargando-txt', text: 'Buscando la carátula en el SAE y la demanda en el Drive…' }));
    api({ a: 'mailDeudor', e: f.e }).then(function (d) {
      btn.disabled = false; caja.textContent = ''; caja.dataset.listo = '1';
      var t = MailDeudor.texto(d);
      var de = h('input', { class: 'campo-form', type: 'email', value: d.remitente || '', placeholder: 'Tu correo oficial (si queda vacío, Outlook usa su cuenta)', 'aria-label': 'Remitente' });
      var para = h('input', { class: 'campo-form', type: 'email', value: d.mailDeudor || '', placeholder: 'Mail del deudor (opcional: también lo podés poner en Outlook)', 'aria-label': 'Mail del deudor' });
      var asunto = h('input', { class: 'campo-form', value: t.asunto, 'aria-label': 'Asunto' });
      var cuerpo = h('textarea', { class: 'campo-form', rows: '14', 'aria-label': 'Texto del mail' });
      cuerpo.value = t.cuerpo;
      var elegido = { pdf: null };   // {nombre, base64} o {id, nombre}
      var lista = h('div', { class: 'mail-demandas' });
      var radios = (d.demandas || []).map(function (x, i) {
        var r = h('input', { type: 'radio', name: 'dem-' + f.e, value: x.id });
        if (i === 0) { r.checked = true; elegido.pdf = { id: x.id, nombre: x.nombre }; }
        r.addEventListener('change', function () { elegido.pdf = { id: x.id, nombre: x.nombre }; });
        lista.appendChild(h('label', { class: 'mail-demanda' }, r,
          h('span', null, h('b', { text: x.nombre }), h('span', { class: 'ayuda chica', text: ' · ' + (x.carpeta || '') + ' · ' + new Date(x.fecha).toLocaleDateString('es-AR') + ' · ' + Math.round((x.bytes || 0) / 1024) + ' KB' }),
            ' ', h('a', { href: 'https://drive.google.com/file/d/' + encodeURIComponent(x.id) + '/view', target: '_blank', rel: 'noopener', text: 'Ver' }))));
        return r;
      });
      var archivo = h('input', { type: 'file', accept: 'application/pdf,.pdf', 'aria-label': 'Elegir la demanda desde la compu' });
      archivo.addEventListener('change', function () {
        var a = archivo.files[0]; if (!a) return;
        var lector = new FileReader();
        lector.onload = function () {
          radios.forEach(function (r) { r.checked = false; });
          elegido.pdf = { nombre: a.name, base64: String(lector.result).split(',')[1] };
          aviso('Se adjunta ' + a.name);
        };
        lector.readAsDataURL(a);
      });
      function traerPdf() {
        var p = elegido.pdf;
        if (!p) return Promise.reject(new Error('Elegí la demanda (del Drive o desde la compu)'));
        if (p.base64) return Promise.resolve(p);
        return api({ a: 'demandaPdf', id: p.id }).then(function (r) { p.base64 = r.base64; p.nombre = r.nombre; return p; });
      }
      function nombreArchivo(ext) { return 'Mail ' + f.d.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 60) + ' ' + f.e.replace(/\//g, '-') + ext; }
      // Dos pasos: "Preparar" trae la demanda del Drive y recién ahí aparece el enlace para guardar. El enlace lo toca
      // Carlos (clic directo), así el navegador no frena la descarga por haber pasado tiempo desde el clic (14/12/2026).
      var dondeQuedo = h('div', { class: 'ok-deuda mail-bajado', hidden: true });
      var enlaces = [];
      function limpiarEnlaces() { enlaces.forEach(function (u) { URL.revokeObjectURL(u); }); enlaces = []; }
      function enlaceGuardar(contenido, nombre, tipo, texto) {
        var u = URL.createObjectURL(new Blob([contenido], { type: tipo }));
        enlaces.push(u);
        return h('a', { class: 'btn primario', href: u, download: nombre, text: texto });
      }
      function pdfABytes(b64) { var bin = atob(b64), bytes = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return bytes; }
      function preparar(boton, conMail) {
        if (conMail && para.value.trim() && para.value.trim() !== (d.mailDeudor || '') && AnotarMaestro.mailValido(para.value)) {
          d.mailDeudor = para.value.trim();
          guardarMailContacto(f.e, d.mailDeudor);
        }
        boton.disabled = true; dondeQuedo.hidden = false; dondeQuedo.textContent = 'Trayendo la demanda del Drive…';
        traerPdf().then(function (p) {
          boton.disabled = false; limpiarEnlaces(); dondeQuedo.textContent = '';
          if (conMail) {
            var nom = nombreArchivo('.eml');
            dondeQuedo.appendChild(h('b', { text: '✓ Mail listo. Ahora tocá este botón para guardarlo en la compu:' }));
            dondeQuedo.appendChild(h('div', { class: 'botones' }, enlaceGuardar(MailDeudor.eml({ de: de.value.trim(), para: para.value.trim(), asunto: asunto.value, cuerpo: cuerpo.value, adjunto: p }), nom, 'message/rfc822', '📩 Guardar "' + nom + '"')));
            dondeQuedo.appendChild(h('ol', null,
              h('li', { text: 'Se guarda en la carpeta "Descargas" (o el navegador te pregunta dónde guardarlo). También lo ves con Ctrl + J.' }),
              h('li', { text: 'Hacé doble clic en el archivo: Outlook lo abre como mail nuevo con la demanda adjunta. Si lo abre otro programa: clic derecho → "Abrir con" → Outlook.' }),
              h('li', { text: 'Si el navegador dice que el archivo se bloqueó: en la lista de descargas (Ctrl + J) elegí "Conservar".' })));
          } else {
            dondeQuedo.appendChild(h('b', { text: '✓ Demanda lista. Tocá este botón para guardarla en la compu:' }));
            dondeQuedo.appendChild(h('div', { class: 'botones' }, enlaceGuardar(pdfABytes(p.base64), p.nombre, 'application/pdf', '📄 Guardar "' + p.nombre + '"')));
          }
        }).catch(function (e) { boton.disabled = false; dondeQuedo.textContent = ''; dondeQuedo.appendChild(h('span', { class: 'error', text: 'No se pudo: ' + traducirError(e) })); });
      }
      var btnEml = h('button', { class: 'btn primario', type: 'button' }, '✉ Preparar el mail para Outlook (con la demanda)');
      btnEml.addEventListener('click', function () { preparar(btnEml, true); });
      var btnPdf = h('button', { class: 'btn', type: 'button' }, '📄 Preparar solo la demanda (PDF)');
      btnPdf.addEventListener('click', function () { preparar(btnPdf, false); });
      caja.appendChild(h('div', { class: 'form-hon' },
        h('p', { class: 'ayuda chica', text: 'La app no manda el mail: lo mandás vos desde el correo oficial de Rentas. "Preparar el mail para Outlook" arma un archivo que guardás en la compu; Outlook lo abre como mail nuevo con todo cargado; ponés el destinatario (si falta) y tocás Enviar.' }),
        (d.avisos || []).map(function (a) { return h('div', { class: 'alerta', text: a }); }),
        h('label', { class: 'ayuda chica', text: 'De (remitente)' }), de,
        h('label', { class: 'ayuda chica', text: 'Para' }), para,
        h('label', { class: 'ayuda chica', text: 'Asunto' }), asunto,
        h('label', { class: 'ayuda chica', text: 'Texto (lo podés corregir acá)' }), cuerpo,
        h('div', { class: 'ayuda chica', text: (d.demandas || []).length ? 'Demanda que se adjunta (la primera es la más probable; tocá "Ver" para revisarla):' : 'Demanda que se adjunta:' }),
        lista,
        h('label', { class: 'ayuda chica' }, 'O elegí el PDF desde la compu: ', archivo),
        h('div', { class: 'botones' }, btnEml, btnPdf,
          h('button', { class: 'btn', type: 'button', onclick: function () { copiar(cuerpo.value, 'Texto copiado'); } }, 'Copiar el texto'),
          h('button', { class: 'btn', type: 'button', onclick: function () { copiar(asunto.value, 'Asunto copiado'); } }, 'Copiar el asunto')),
        dondeQuedo));
    }).catch(function (e) {
      btn.disabled = false; caja.textContent = '';
      caja.appendChild(h('p', { class: 'error', text: 'No se pudo: ' + traducirError(e) }));
    });
  }

  function iconoImpresora() {
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
    s.innerHTML = '<path d="M7 9V3.5h10V9M7 17H4.5A1.5 1.5 0 0 1 3 15.5v-5A1.5 1.5 0 0 1 4.5 9h15a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5H17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><rect x="7" y="13.5" width="10" height="7" rx="1" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="17.5" cy="12" r="1" fill="currentColor"/>';
    return s;
  }

  function verDeuda(f, caja, btn, forzar) {
    caja.hidden = false; btn.disabled = true;
    caja.textContent = '';
    caja.appendChild(h('div', { class: 'cargando-txt', text: forzar ? 'Leyendo la demanda en el SAE…' : 'Buscando la demanda en el SAE…' }));
    api({ a: 'deuda', e: f.e, f: forzar ? '1' : '0' }).then(function (d) {
      btn.disabled = false; caja.textContent = '';
      if (!d.encontrado) { caja.appendChild(h('p', { class: 'ayuda', text: d.motivo || 'No se encontró la demanda.' })); return; }
      f._deuda = d;                                                  // también sale en "Imprimir estado del juicio"
      var t = h('table', { class: 'tabla-deuda' }, h('thead', null, h('tr', null, h('th', { text: 'Boleta · impuesto · padrón · períodos' }), h('th', { class: 'num', text: 'Importe' }))));
      var tb = h('tbody');
      d.boletas.forEach(function (b) {
        tb.appendChild(h('tr', null,
          h('td', null, h('div', { class: 'nro-boleta', text: b.numero }), h('b', { text: b.impuesto || '—' }),
            b.concepto || b.detalle ? h('div', { class: 'concepto-boleta', text: b.concepto || b.detalle }) : null,   // concepto: texto completo de la demanda
            h('div', { class: 'ayuda chica', text: [b.padron, b.periodos].filter(Boolean).join(' · ') }),
            b.original != null ? h('div', { class: 'ayuda chica', text: 'Original ' + importe(b.original) + ' + intereses ' + importe(b.intereses) + (b.al ? ' (al ' + b.al + ')' : '') }) : null),
          h('td', { class: 'num', text: b.importe != null ? importe(b.importe) : '—' })));
      });
      t.appendChild(tb);
      t.appendChild(h('tfoot', null, h('tr', null, h('td', { text: 'Total reclamado en la demanda' }), h('td', { class: 'num', text: d.total != null ? importe(d.total) : '—' }))));
      caja.appendChild(h('div', { class: 'ayuda chica', text: 'Demanda del ' + (d.fechaDemanda || '—') + (d.exptesAdm && d.exptesAdm.length ? ' · Expte. adm. ' + d.exptesAdm.join(', ') : '') }));
      caja.appendChild(t);
      if (d.verificado) caja.appendChild(h('div', { class: 'ok-deuda', text: '✓ La suma de las boletas coincide con el total de la demanda.' }));
      (d.avisos || []).forEach(function (a) { caja.appendChild(h('div', { class: 'alerta', text: a })); });
      caja.appendChild(h('p', { class: 'ayuda chica', text: 'Importes a la fecha de emisión de las boletas; se agregan intereses hasta el pago. Consulta guardada temporalmente (30 días): no se incorpora al MAESTRO.' }));
      var nombre = 'Detalle de deuda ' + f.e.replace(/\//g, '-');
      caja.appendChild(h('div', { class: 'botones' },
        h('button', { class: 'btn primario', type: 'button', onclick: function () { Impresion.deuda(d, f); } }, 'Imprimir'),
        h('button', { class: 'btn', type: 'button', onclick: function () { exportarArchivo(d.csv, nombre + '.csv', 'text/csv'); } }, 'Exportar (Excel)'),
        h('button', { class: 'btn', type: 'button', onclick: function () { compartirTexto(textoDeuda(d, f), nombre); } }, 'Compartir / copiar'),
        h('button', { class: 'btn', type: 'button', onclick: function () { verDeuda(f, caja, btn, true); } }, 'Volver a leer del SAE')));
      if (d.guardado) caja.appendChild(h('div', { class: 'ayuda chica', text: 'Datos guardados el ' + new Date(d.consultado).toLocaleDateString('es-AR') + '.' }));
    }).catch(function (e) {
      btn.disabled = false; caja.textContent = '';
      caja.appendChild(h('p', { class: 'error', text: 'No se pudo: ' + traducirError(e) }));
    });
  }

  function textoDeuda(d, f) {
    var l = ['DETALLE DE LA DEUDA', d.caratula || f.d, 'Expte. ' + f.e + (d.juzgado ? ' · ' + d.juzgado : ''), ''];
    d.boletas.forEach(function (b) {
      l.push('• Boleta ' + b.numero + ' · ' + (b.impuesto || '') + (b.padron ? ' · ' + b.padron : '') + (b.periodos ? ' · ' + b.periodos : '') + (b.importe != null ? ' · ' + importe(b.importe) : ''));
      if (b.concepto) l.push('  Concepto: ' + b.concepto);
    });
    l.push('', 'Total reclamado en la demanda: ' + (d.total != null ? importe(d.total) : '—'));
    l.push('Importes a la fecha de emisión de las boletas; se agregan los intereses hasta la fecha de pago.');
    return l.join('\n');
  }

  /** En el iPhone abre el menú de compartir con el archivo (guardar en Archivos, WhatsApp, Mail); en la compu lo descarga. */
  function exportarArchivo(contenido, nombre, tipo) {
    var archivo = typeof File === 'function' ? new File([contenido], nombre, { type: tipo }) : null;
    if (archivo && navigator.canShare && navigator.canShare({ files: [archivo] })) {
      navigator.share({ files: [archivo], title: nombre }).catch(function (e) { if (!e || e.name !== 'AbortError') bajar(); });
      return;
    }
    bajar();
    function bajar() {
      var a = h('a', { href: URL.createObjectURL(new Blob([contenido], { type: tipo })), download: nombre });
      document.body.appendChild(a); a.click(); a.remove();
    }
  }

  function compartirTexto(texto, titulo) {
    if (navigator.share) navigator.share({ title: titulo, text: texto }).catch(function () {});
    else copiar(texto, 'Detalle copiado');
  }

  // Estados del MAESTRO (los 12 originales + los agregados el 28/10/2026). "OTROS" lleva subestado libre.
  var ESTADOS = ['DEMANDA', 'INTIMACION', 'CON EXCEPCIONES', 'ABIERTO A PRUEBA', 'AUTOS P/RESOLVER', 'PLANILLA FISCAL', 'EDICTOS',
                 'SENTENCIA', 'EJECUCION', 'SIN BIENES / INHIBICIÓN', 'HONORARIOS PENDIENTES', 'DEUDA REGULARIZADA',
                 'PLAN DE PAGOS ACTIVO', 'PLAN DE PAGOS CADUCO', 'CANCELADO PARCIAL', 'CANCELADO TOTAL', 'RECURSO', 'OTROS'];

  /** "Estado: X  [Cambiar estado]" → lista + subestado libre para OTROS → escribe en el MAESTRO con confirmación. */
  function cajaEstado(f) {
    var caja = h('div', { class: 'cambiar-estado' });
    var pintar = function (editando) {
      caja.textContent = '';
      if (!editando) {
        caja.appendChild(h('span', { class: 'ayuda chica', text: 'Estado en el MAESTRO: ' }));
        caja.appendChild(h('b', { text: f.g || 'SIN ESTADO' }));
        caja.appendChild(h('button', { class: 'leer', type: 'button', onclick: function () { pintar(true); } }, 'Cambiar estado'));
        return;
      }
      var actual = /^OTROS/i.test(f.g || '') ? 'OTROS' : f.g;
      var sel = h('select', { class: 'campo-form' });
      ESTADOS.forEach(function (e) { var o = h('option', { value: e, text: e }); if (e === actual) o.selected = true; sel.appendChild(o); });
      var sub = h('input', { class: 'campo-form', type: 'text', placeholder: 'Subestado (ej. ESPERANDO INFORME DEL BANCO)',
                             value: /^OTROS:/i.test(f.g || '') ? f.g.replace(/^OTROS:\s*/i, '') : '' });
      var verSub = function () { sub.hidden = sel.value !== 'OTROS'; };
      sel.addEventListener('change', verSub);
      var guardar = h('button', { class: 'btn primario', type: 'button' }, 'Guardar');
      guardar.addEventListener('click', function () {
        var nuevo = sel.value === 'OTROS' ? 'OTROS: ' + sub.value.trim().toUpperCase() : sel.value;
        if (sel.value === 'OTROS' && !sub.value.trim()) { aviso('Escribí el subestado'); return; }
        if (!confirm('¿Cambiar el ESTADO de ' + f.d + ' (' + f.e + ') en el MAESTRO?\n\n' + (f.g || 'SIN ESTADO') + '  →  ' + nuevo)) return;
        guardar.disabled = true;
        apiPost({ a: 'cambiarEstado', e: f.e, estado: sel.value, sub: sub.value }).then(function (r) {
          f.g = r.estado; aviso('ESTADO actualizado: ' + r.estado); pintar(false); refrescar(true);
        }).catch(function (e) { guardar.disabled = false; aviso('No se pudo: ' + traducirError(e)); });
      });
      caja.appendChild(h('div', { class: 'ayuda chica', text: 'Nuevo estado:' }));
      caja.appendChild(sel); caja.appendChild(sub);
      caja.appendChild(h('div', { class: 'botones', style: 'margin-top:8px' }, guardar,
        h('button', { class: 'btn', type: 'button', onclick: function () { pintar(false); } }, 'Cancelar')));
      verSub();
    };
    pintar(false);
    return caja;
  }

  function dato(t, v) { return h('div', null, h('dt', { text: t }), h('dd', { text: v })); }

  function iconoSae() {
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.innerHTML = '<path d="M14 3h7v7M21 3l-9 9M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
    return s;
  }

  function copiar(texto, msg) {
    if (navigator.clipboard) navigator.clipboard.writeText(texto).then(function () { if (msg) aviso(msg); }, function () {});
  }

  // ───────── Panel SAE ─────────
  function parsearSae(texto) {
    var out = { caratula: '', juzgado: '', movs: [], total: '' };
    texto.split(/\r?\n/).forEach(function (l) {
      var m;
      if ((m = l.match(/^Carátula:\s*(.+)/))) out.caratula = m[1].replace(/\s+/g, ' ');
      else if ((m = l.match(/^Juzgado:\s*(.+)/))) out.juzgado = m[1];
      else if ((m = l.match(/^Movimientos \((\d+) en total/))) out.total = m[1];
      else if ((m = l.match(/^- #(\d+) · (\d{2}\/\d{2}\/\d{4}) · (.*?)(?:\s*\[([^\]]*)\])?\s*$/))) {
        out.movs.push({ histid: m[1], fecha: m[2], desc: m[3], marcas: m[4] || '' });
      }
    });
    return out;
  }

  function verSae(f, caja, btn, forzar) {
    caja.hidden = false;
    caja.textContent = '';
    caja.appendChild(h('div', { class: 'cargando-txt', text: f.p ? 'Consultando el SAE…' : 'Buscando el expediente en el SAE (la primera vez tarda unos 10 segundos)…' }));
    btn.disabled = true;
    api({ a: 'sae', e: f.e, d: f.d, f: forzar ? '1' : '0' }).then(function (r) {
      btn.disabled = false;
      caja.textContent = '';
      if (!r.texto) {
        caja.appendChild(h('div', { class: 'alerta', text: r.estado === 'FORMATO'
          ? 'Este número de expediente tiene un formato antiguo y no se puede buscar en el SAE.'
          : 'No encontré este expediente en el fuero de Apremios del SAE.' }));
        if (r.estado !== 'FORMATO') caja.appendChild(h('button', { class: 'btn', type: 'button', onclick: function () { verSae(f, caja, btn, true); } }, 'Buscar de nuevo'));
        return;
      }
      f.p = r.procid; f.j = r.jurisdiction; f.s = r.estado;
      var s = parsearSae(r.texto);
      f._sae = s;                                                    // para "Imprimir ficha"
      caja.appendChild(h('div', { class: 'sae-cab' },
        h('b', { text: 'SAE · ' + (s.total ? s.total + ' movimientos' : 'expediente') }),
        h('button', { class: 'leer', type: 'button', onclick: function () { leerDoc(f, 'ultimo', 'Último proveído'); } }, 'Último proveído')));
      if (r.estado === 'DUDOSO') caja.appendChild(h('div', { class: 'alerta', text: 'La carátula del SAE no coincide del todo con el deudor de la planilla. Verificala.' }));
      if (s.caratula) caja.appendChild(h('div', { class: 'caratula', text: s.caratula }));
      if (s.juzgado) caja.appendChild(h('div', { class: 'juzgado', text: s.juzgado }));
      var ul = h('ul', { class: 'movs' });
      s.movs.forEach(function (m) {
        var legible = /texto|adjunto/.test(m.marcas);
        ul.appendChild(h('li', null,
          h('span', { class: 'f', text: m.fecha }),
          h('span', { text: m.desc }),
          legible ? h('button', { class: 'leer', type: 'button', onclick: function () { leerDoc(f, m.histid, m.fecha + ' · ' + m.desc); } }, 'Leer') : h('span')));
      });
      caja.appendChild(ul);
      if (!s.movs.length) caja.appendChild(h('pre', { class: 'doc-texto', text: r.texto }));
    }).catch(function (e) {
      btn.disabled = false;
      caja.textContent = '';
      caja.appendChild(h('p', { class: 'error', text: 'No se pudo consultar el SAE: ' + e.message }));
    });
  }

  function leerDoc(f, histid, titulo) {
    var dlg = $('dlg-doc');
    $('doc-titulo').textContent = titulo;
    var t = $('doc-texto');
    t.textContent = '';
    t.appendChild(h('div', { class: 'cargando-txt', text: 'Trayendo el texto del SAE…' }));
    if (!dlg.open) dlg.showModal();
    estado.doc = null;
    api({ a: 'doc', p: f.p, j: f.j, h: histid }).then(function (r) {
      t.textContent = r.texto;
      estado.doc = { titulo: titulo, texto: r.texto, f: f };
    }).catch(function (e) {
      t.textContent = 'No se pudo traer el texto: ' + e.message;
    });
  }

  // ───────── Voz ─────────
  // En iPhone/iPad el reconocimiento de voz del navegador se cuelga cuando la app está
  // instalada en la pantalla de inicio (probado el 22/10/2026). Ahí el botón abre el teclado
  // para usar el dictado de Apple (micrófono del teclado), que es el más confiable.
  var ES_IOS = /iP(hone|ad|od)/.test(navigator.userAgent) ||
               (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  function iniciarVoz() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    var btn = $('btn-voz');
    if (ES_IOS) {
      btn.hidden = false;
      btn.addEventListener('click', function () {
        q.focus();
        q.select();
        aviso('Tocá el 🎤 del teclado y decí el nombre o el número');
      });
      return;
    }
    if (!SR) return;   // queda el micrófono del teclado
    btn.hidden = false;
    var rec = null, vigia = null;
    function terminar() {
      clearTimeout(vigia);
      btn.classList.remove('escuchando');
      if (rec) { try { rec.abort(); } catch (e) { /* ya terminado */ } }
      rec = null;
    }
    btn.addEventListener('click', function () {
      if (rec) { terminar(); return; }
      rec = new SR();
      rec.lang = 'es-AR';
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.onresult = function (ev) {
        var txt = '';
        for (var i = 0; i < ev.results.length; i++) txt += ev.results[i][0].transcript;
        q.value = txt.replace(/\.$/, '');
        render();
      };
      rec.onerror = function (ev) {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') aviso('Permití el micrófono para buscar por voz');
        else if (ev.error !== 'aborted' && ev.error !== 'no-speech') aviso('No te escuché bien, probá de nuevo');
        terminar();
      };
      rec.onend = terminar;
      btn.classList.add('escuchando');
      vigia = setTimeout(terminar, 10000);   // nunca quedar escuchando para siempre
      try { rec.start(); } catch (e) { terminar(); }
    });
  }

  /**
   * Botón 🎤 para dictar en un cuadro de texto (estudio con Claude, 08/12/2026). En la compu usa el reconocimiento de voz
   * del navegador (Chrome) y agrega lo dictado al final; en el iPhone, el micrófono del teclado. Escucha hasta 60 s o hasta tocarlo de nuevo.
   */
  function botonDictar(campo, alCambiar) {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    var btn = h('button', { class: 'btn', type: 'button', title: 'Dictar' }, '🎤 Dictar');
    var rec = null, vigia = null, base = '';
    function terminar() {
      clearTimeout(vigia); btn.classList.remove('escuchando'); btn.lastChild.textContent = '🎤 Dictar';
      if (rec) { try { rec.stop(); } catch (e) { /* ya terminado */ } }
      rec = null;
    }
    btn.addEventListener('click', function () {
      if (ES_IOS || !SR) { campo.focus(); aviso(ES_IOS ? 'Tocá el 🎤 del teclado y hablá' : 'Este navegador no dicta: en la Mac usá el dictado del sistema (tocá dos veces la tecla Fn)'); return; }
      if (rec) { terminar(); return; }
      rec = new SR();
      rec.lang = 'es-AR'; rec.interimResults = true; rec.continuous = true; rec.maxAlternatives = 1;
      base = campo.value ? campo.value.replace(/\s*$/, ' ') : '';
      rec.onresult = function (ev) {
        var txt = '';
        for (var i = 0; i < ev.results.length; i++) txt += ev.results[i][0].transcript;
        campo.value = base + txt.trim();
        if (alCambiar) alCambiar();
      };
      rec.onerror = function (ev) {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') aviso('Permití el micrófono para dictar');
        else if (ev.error !== 'aborted' && ev.error !== 'no-speech') aviso('No te escuché bien, probá de nuevo');
        terminar();
      };
      rec.onend = terminar;
      btn.classList.add('escuchando'); btn.lastChild.textContent = '■ Terminar de dictar';
      vigia = setTimeout(terminar, 60000);
      try { rec.start(); } catch (e) { terminar(); }
    });
    return btn;
  }

  // ───────── Para firmar (motor de escritos) ─────────
  var firmar = { datos: null, sel: {}, cargando: false, lote: null, grupo: null };   // grupo: tarjeta abierta (null = las tarjetas)

  // Una tarjeta por tipo de escrito; al tocarla se abren sus escritos (como los botones del portal del SAE).
  var GRUPOS_FIRMAR = [
    { id: 'sentencia', nombre: 'Pedidos de sentencia', es: function (x) { return /SENTENCIA/.test(x.tipo) && !/^COMUNICO/.test(x.tipo); } },
    { id: 'ivp', nombre: 'Cancelaciones (IVP)', es: function (x) { return /^COMUNICO/.test(x.tipo); } },
    { id: 'otros', nombre: 'Honorarios y otros', es: function () { return true; } }
  ];
  // Qué lleva unido el PDF: anexo viene del servidor (Motor.gs, anexo_); los servidores viejos solo mandan adjunto.
  var NOMBRE_ANEXO = { IVP: 'IVP', ARCA: 'ARCA', ADJUNTO: 'adjunto', 'ADJUNTO + ARCA': 'adjunto y ARCA' };
  function chipAnexo(x) {
    if (x.anexo === undefined) return x.arca ? (x.adjunto ? '📎 con IVP' : '📎 con ARCA') : (x.adjunto ? 'uniendo IVP…' : 'sin ARCA');
    if (!x.anexo) return 'sin adjuntos';
    if (x.arca) return '📎 con ' + NOMBRE_ANEXO[x.anexo];
    return /ARCA/.test(x.anexo) ? 'sin ARCA' : 'uniendo ' + NOMBRE_ANEXO[x.anexo] + '…';
  }
  function grupoFirmar(x) { return GRUPOS_FIRMAR.filter(function (g) { return g.es(x); })[0].id; }

  // Tarjeta grande que abre una sección (Para firmar y Agenda), como los botones del portal del SAE.
  function tarjetaGrupo(o) {
    var b = h('button', { type: 'button', class: 'tarjeta-grupo' + (o.abierta ? ' abierta' : '') + (o.numero === 0 ? ' vacia' : '') + (o.grave ? ' grave' : ''),
                          'aria-expanded': o.abierta ? 'true' : 'false' },
      h('span', { class: 'tg-nombre', text: o.nombre }),
      o.numero == null ? null : h('span', { class: 'tg-cuenta' + (typeof o.numero === 'string' ? ' monto' : '') }, h('b', { text: String(o.numero) }), o.unidad ? ' ' + o.unidad : ''),
      (o.info || []).map(function (t) { return t ? h('span', { class: 'tg-info', text: t }) : null; }),
      o.alerta ? h('span', { class: 'tg-info tg-alerta', text: o.alerta }) : null,
      h('span', { class: 'tg-abrir', text: o.abierta ? 'Cerrar ▴' : o.entrar ? 'Abrir ›' : 'Abrir ▾' }));
    b.addEventListener('click', o.onclick);
    return b;
  }

  // Una tarjeta abierta ocupa toda la pestaña: arriba "← Tarjetas" y el nombre; abajo, "← Volver a las tarjetas".
  function cabeceraGrupo(nombre, volver) {
    return h('div', { class: 'cabecera-grupo' }, h('button', { class: 'btn', type: 'button', onclick: volver }, '← Tarjetas'), h('h2', { text: nombre }));
  }
  function pieGrupo(volver) {
    return h('div', { class: 'pie-grupo' }, h('button', { class: 'btn', type: 'button', onclick: volver }, '← Volver a las tarjetas'));
  }

  // Al cambiar de tarjeta se destilda todo: así nunca se marca como presentado un escrito que no está a la vista.
  function abrirGrupoFirmar(id) {
    firmar.grupo = id;
    firmar.sel = {};
    pintarFirmar();
    window.scrollTo(0, 0);
  }

  function imprimirLote() {
    var ids = Object.keys(firmar.sel);
    if (!ids.length) return;
    $('btn-imprimir-lote').disabled = true;
    apiPost({ a: 'lote', ids: ids }).then(function (r) {
      $('btn-imprimir-lote').disabled = false;
      firmar.lote = { job: r.job, ids: ids, estado: 'EN_COLA', desde: Date.now() };
      aviso('Armando el PDF para imprimir: 1 o 2 minutos');
      pintarFirmar(); seguirLote();
    }).catch(function (e) { $('btn-imprimir-lote').disabled = false; aviso('No se pudo: ' + traducirError(e)); });
  }
  // Pregunta cada 5 s si el PDF está listo. El iPhone frena los relojes con la app en segundo plano:
  // al volver a la app se pregunta en el acto.
  function seguirLote(ya) {
    var L = firmar.lote;
    if (!L || L.estado !== 'EN_COLA') return;
    clearTimeout(L.timer);
    L.timer = setTimeout(function () {
      api({ a: 'lote', j: L.job }).then(function (r) {
        if (firmar.lote !== L) return;
        Object.assign(L, r);
        if (estado.vista === 'firmar') pintarFirmar();
        if (L.estado === 'LISTO') aviso('PDF para imprimir listo'); else seguirLote();
      }).catch(function () { seguirLote(); });
    }, ya ? 0 : 5000);
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) seguirLote(true); });

  function apiPost(cuerpo) {
    var cfg = estado.cfg;
    if (!cfg) return Promise.reject(new Error('Falta configurar la app'));
    // Texto plano: así el navegador no hace el control previo de CORS que Apps Script no responde.
    return fetch(cfg.u, { method: 'POST', body: JSON.stringify(Object.assign({ k: cfg.k }, cuerpo)), redirect: 'follow' }).catch(errorDeRed)
      .then(function (r) { if (!r.ok) throw new Error('Error ' + r.status); return r.json(); })
      .then(function (j) { if (!j.ok) throw new Error(j.error || 'Error del servidor'); return j; });
  }

  // ───────── Sin conexión: los cambios quedan en una cola y se mandan solos, en orden, al volver la señal ─────────
  // Solo lo que se puede hacer sin respuesta del servidor: Agenda (agregar, editar, cumplido, borrar) y Para firmar (Presentado, Descartar).
  // Honorarios no: el PIN lo controla el servidor y esos datos no se guardan en el teléfono.
  var cola = { items: leer(LS.cola) || [], enviando: false };

  function hayRed() { return navigator.onLine !== false; }
  function esDeRed(e) { return !!(e && (e.red || /Failed to fetch|NetworkError|Load failed/i.test(String(e.message)))); }

  function encolar(cuerpo, desc) {
    cola.items.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), cuerpo: cuerpo, desc: desc, creado: Date.now() });
    guardar(LS.cola, cola.items);
    mostrarCola();
  }

  /** Manda al servidor. Sin señal (o si ya hay cambios esperando, para no desordenarlos) queda en la cola y devuelve null. */
  function mandar(cuerpo, desc) {
    if (!hayRed() || cola.items.length) { encolar(cuerpo, desc); enviarCola(); return Promise.resolve(null); }
    return apiPost(cuerpo).catch(function (e) { if (!esDeRed(e)) throw e; encolar(cuerpo, desc); return null; });
  }

  function enviarCola() {
    if (cola.enviando || !cola.items.length || !hayRed() || !estado.cfg) return Promise.resolve();
    cola.enviando = true;
    var enviados = 0, rechazados = [], agendaResp = null, segResp = null, firmarCambio = false;
    var sacar = function (x) { cola.items = cola.items.filter(function (y) { return y.id !== x.id; }); guardar(LS.cola, cola.items); };
    var paso = function () {
      var x = cola.items[0];
      if (!x) return Promise.resolve();
      return apiPost(x.cuerpo).then(function (r) {
        sacar(x); enviados++;
        if (r && r.items) agendaResp = r;
        if (r && r.seguidos) segResp = r;
        if (x.cuerpo.a === 'presentado' || x.cuerpo.a === 'descartar') firmarCambio = true;
        return paso();
      }, function (e) {
        if (esDeRed(e)) throw e;                                   // sigue sin señal: se reintenta después
        sacar(x); rechazados.push(x.desc + ': ' + traducirError(e));   // el servidor no lo aceptó (por ejemplo, ya no existe)
        return paso();
      });
    };
    return paso().catch(function () {}).then(function () {
      cola.enviando = false;
      mostrarCola();
      if (enviados) aviso(enviados === 1 ? 'Se envió 1 cambio hecho sin conexión' : 'Se enviaron ' + enviados + ' cambios hechos sin conexión');
      if (rechazados.length) alert('No se pudieron enviar estos cambios hechos sin conexión:\n\n' + rechazados.join('\n'));
      if (agendaResp && !cola.items.some(function (x) { return /^agenda/.test(x.cuerpo.a); })) {
        recibirAgenda(agendaResp);
        if (estado.vista === 'agenda' && !agenda.form) pintarAgenda();
      }
      if (segResp && !cola.items.some(function (x) { return /^seg/.test(x.cuerpo.a); })) {
        recibirSeg(segResp);
        if (estado.vista === 'seguimientos' && !seg.form) pintarSeg();
      }
      if (firmarCambio) { refrescar(true); if (estado.vista === 'firmar') cargarFirmar(); }
    });
  }

  function mostrarCola() {
    var b = $('aviso-cola'), n = cola.items.length;
    if (!b) return;
    b.hidden = !n;
    b.textContent = '⏳ ' + (n === 1 ? '1 cambio hecho sin conexión: se envía solo' : n + ' cambios hechos sin conexión: se envían solos') + ' al volver la señal';
  }

  /** Ids de escritos marcados sin conexión (todavía no llegaron al servidor). */
  function escritosEnCola() {
    var ids = {};
    cola.items.forEach(function (x) { if (x.cuerpo.a === 'presentado' || x.cuerpo.a === 'descartar') x.cuerpo.ids.forEach(function (i) { ids[i] = true; }); });
    return ids;
  }

  function cambiarVista(v) {
    estado.vista = v;
    document.querySelectorAll('.pestana').forEach(function (b) { b.classList.toggle('activa', b.dataset.vista === v); });
    $('barra-buscar').hidden = v !== 'buscar';
    contenido.hidden = v !== 'buscar';
    $('firmar').hidden = v !== 'firmar';
    $('escritos').hidden = v !== 'escritos';
    $('honorarios').hidden = v !== 'honorarios';
    $('agenda').hidden = v !== 'agenda';
    $('seguimientos').hidden = v !== 'seguimientos';
    $('tablero').hidden = v !== 'tablero';
    $('informes').hidden = v !== 'informes';
    if (v !== 'buscar') { estado.verListado = false; estado.verEstudio = null; }
    if (v !== 'honorarios') volverAlEstudio = null;
    actualizarBarraAcciones();
    actualizarBarraListado();
    actualizarAlertasAgenda();
    if (v === 'firmar') cargarFirmar();
    else if (v === 'escritos') pintarEscritos();
    else if (v === 'honorarios') cargarHonorarios();
    else if (v === 'agenda') { pintarAgenda(); cargarAgenda(); }
    else if (v === 'seguimientos') { pintarSeg(); cargarSeg(); }
    else if (v === 'tablero') pintarTablero();
    else if (v === 'informes') pintarInformes();
    else render();
    window.scrollTo(0, 0);
    var pest = document.querySelector('.pestana.activa');
    if (pest && pest.scrollIntoView) pest.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }

  // Tablero (app/tablero.js): juicios con los datos del MAESTRO; honorarios solo si la pestaña Honorarios está abierta con el PIN.
  function pintarTablero() {
    Tablero.pintar($('tablero'), {
      h: h, filas: estado.filas, hoy: hoyInput(), generado: estado.generado, importe: importe,
      hon: hon.datos && hon.datos.estadisticas, honPendiente: hon.datos && hon.datos.pendientes && hon.datos.pendientes.total,
      irAHonorarios: function () { cambiarVista('honorarios'); }
    });
  }

  // Informes (app/informes.js): los arma Claude Code y quedan en el Drive; acá se ven, ordenan, imprimen y copian.
  function pintarInformes() {
    Informes.pintar($('informes'), {
      h: h, api: api, apiPost: apiPost, importe: importe, aviso: aviso, traducirError: traducirError, botonDictar: botonDictar,
      verJuicio: verJuicio, copiar: copiar, exportar: exportarArchivo, compartir: compartirTexto, imprimir: function (inf) { Impresion.informe(inf); }
    });
  }

  function verJuicio(expte) {
    q.value = expte;
    cambiarVista('buscar');
  }

  function cargarFirmar() {
    if (!estado.cfg || firmar.cargando) return;
    firmar.cargando = true;
    if (!firmar.datos) pintarFirmar();
    api({ a: 'escritos' }).then(function (d) {
      d.guardado = Date.now();
      guardar(LS.firmar, d);
      quitarEnCola(d);
      firmar.datos = d; firmar.sinRed = false;
      Object.keys(firmar.sel).forEach(function (id) { if (!d.porFirmar.some(function (x) { return x.id === id; })) delete firmar.sel[id]; });
      firmar.cargando = false;
      pintarFirmar();
      if (d.enCurso || d.uniendoArca || d.revisandoIvp) setTimeout(function () { if (estado.vista === 'firmar') cargarFirmar(); }, 20000);
    }).catch(function (e) {
      firmar.cargando = false;
      var copia = esDeRed(e) && (firmar.datos || leer(LS.firmar));
      if (copia) { quitarEnCola(copia); firmar.datos = copia; firmar.sinRed = true; pintarFirmar(); return; }
      $('firmar').textContent = '';
      $('firmar').appendChild(h('p', { class: 'error', text: 'No se pudo cargar: ' + traducirError(e) }));
    });
  }

  /**
   * Sube la constancia de ARCA (el PDF que baja de ARCA) a la carpeta CONSTANCIA ARCA; desde ahí se une a los escritos nuevos.
   * Los escritos que ya están para firmar quedan con la constancia que tenían.
   */
  function botonSubirArca(texto, principal) {
    var elegir = h('input', { type: 'file', accept: 'application/pdf', hidden: true, 'aria-label': texto });
    var btn = h('button', { class: 'btn' + (principal ? ' primario' : ''), type: 'button', onclick: function () { elegir.click(); } }, texto);
    elegir.addEventListener('change', function () {
      var f = elegir.files[0];
      elegir.value = '';
      if (!f) return;
      if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') { aviso('Elegí el PDF de la constancia que baja de ARCA.'); return; }
      if (!confirm('¿Subir "' + f.name + '" como constancia de ARCA? Desde ahora se une a los escritos nuevos.')) return;
      btn.disabled = true; btn.textContent = 'Subiendo…';
      prepararArchivo(f).then(function (a) { return apiPost({ a: 'subirArca', mime: 'application/pdf', datos: a.datos }); }).then(function (r) {
        aviso('Constancia guardada: ' + r.nombre);
        firmar.datos = null; cargarFirmar();
      }).catch(function (e) { btn.disabled = false; btn.textContent = texto; aviso('No se pudo: ' + traducirError(e)); });
    });
    return h('span', null, btn, elegir);
  }

  /** Los escritos ya marcados sin conexión no se muestran como pendientes. */
  function quitarEnCola(d) {
    var ids = escritosEnCola();
    if (d && d.porFirmar) d.porFirmar = d.porFirmar.filter(function (x) { return !ids[x.id]; });
  }

  function contarFirmar(n) {
    var c = $('cuenta-firmar');
    c.textContent = String(n);
    c.hidden = !n;
  }

  function porAnio(lista) {
    var g = {};
    lista.forEach(function (x) { (g[x.anio] = g[x.anio] || []).push(x); });
    return Object.keys(g).sort(function (a, b) { return b - a; }).map(function (a) { return { anio: a, items: g[a] }; });
  }

  function pintarFirmar() {
    var cont = $('firmar'), d = firmar.datos;
    cont.textContent = '';
    if (!d) { cont.appendChild(h('div', { class: 'cargando-txt', text: 'Cargando escritos…' })); return; }
    if (!d.instalado) {
      cont.appendChild(h('div', { class: 'vacio' }, h('h2', { text: 'El motor todavía no está instalado' }),
        h('p', { text: 'En Apps Script, ejecutá la función instalarMotor (una sola vez).' })));
      return;
    }
    contarFirmar(d.porFirmar.length);
    if (firmar.sinRed) cont.appendChild(h('div', { class: 'panel caja-aviso' }, h('b', { text: 'Sin conexión' }),
      h('div', { class: 'ayuda chica', style: 'color:inherit', text: 'Es la lista guardada' + (d.guardado ? ' el ' + new Date(d.guardado).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '') +
        '. Podés tildar y marcar "Presentado" o "Descartar": se anota en el MAESTRO, con la fecha de hoy, al volver la señal. Los PDF necesitan conexión para abrirse.' })));

    // Errores del motor en los últimos 7 días (para enterarse sin mirar Google)
    if (d.errores && d.errores.length) {
      var pe = h('div', { class: 'panel caja-peligro' }, h('b', { text: '⚠ El motor tuvo ' + (d.errores.length === 1 ? 'un error' : d.errores.length + ' errores') + ' en los últimos días' }));
      d.errores.forEach(function (x) { pe.appendChild(h('div', { class: 'ayuda chica', style: 'color:inherit', text: x.fecha + ' · ' + x.origen + ': ' + x.error })); });
      pe.appendChild(h('div', { class: 'ayuda chica', style: 'color:inherit', text: 'Si se repite, avisale a Claude con esta captura. El detalle está en la pestaña ERRORES de la planilla de control.' }));
      cont.appendChild(pe);
    }

    // "Imprimir juntos": PDF único con los escritos seleccionados
    if (firmar.lote) {
      var L = firmar.lote;
      cont.appendChild(h('div', { class: 'panel ' + (L.estado === 'LISTO' ? 'caja-ok' : L.estado === 'ERROR' ? 'caja-peligro' : 'caja-aviso') },
        L.estado === 'LISTO' ? [h('b', { text: '🖨 PDF para imprimir listo (' + L.ids.length + ' escritos)' }), ' ',
                                 h('a', { class: 'btn primario', href: L.url, target: '_blank', rel: 'noopener', style: 'margin-left:8px' }, 'Abrir PDF'),
                                 L.faltan && L.faltan.length ? h('div', { class: 'ayuda chica', style: 'color:inherit', text: 'No se encontró el PDF de: ' + L.faltan.join(', ') }) : null]
        : L.estado === 'ERROR' ? 'No se pudo armar el PDF: ' + L.error
        : ['Armando un PDF con ' + L.ids.length + ' escritos para imprimir… (menos de 1 minuto; aparece acá con el botón "Abrir PDF")',
           Date.now() - L.desde > 180000 && L.carpeta ? h('div', null, h('a', { href: L.carpeta, target: '_blank', rel: 'noopener', text: 'Tarda más de lo normal: abrir la carpeta PARA IMPRIMIR en el Drive ↗' })) : null]));
    }

    // Tarjetas: una por tipo de escrito
    var grupos = {};
    GRUPOS_FIRMAR.forEach(function (g) { grupos[g.id] = []; });
    d.porFirmar.forEach(function (x) { grupos[grupoFirmar(x)].push(x); });
    var abierto = firmar.grupo && (firmar.grupo !== 'otros' || grupos.otros.length) ? firmar.grupo : null;
    if (abierto) {
      var volver = function () { abrirGrupoFirmar(null); };
      cont.appendChild(cabeceraGrupo(GRUPOS_FIRMAR.filter(function (g) { return g.id === abierto; })[0].nombre, volver));
      if (abierto === 'sentencia') seccionSentencia(cont, d, grupos.sentencia);
      else if (abierto === 'ivp') seccionIvp(cont, d, grupos.ivp);
      else seccionOtrosFirmar(cont, d, grupos.otros);
      cont.appendChild(pieGrupo(volver));
      actualizarBarraAcciones();
      return;
    }
    var cuando = function (iso) { return new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }); };
    var info = {
      sentencia: d.enCurso ? 'Analizando…' : d.ultimaCorrida ? 'Análisis del ' + cuando(d.ultimaCorrida) : 'Sin analizar',
      ivp: d.revisandoIvp ? 'Revisando Gmail…' : d.ultimoIvp ? 'Gmail revisado el ' + cuando(d.ultimoIvp) : 'Sin revisar',
      otros: 'Desde Honorarios'
    };
    var tarjetas = h('div', { class: 'tarjetas-grupo' });
    GRUPOS_FIRMAR.forEach(function (g) {
      if (g.id === 'otros' && !grupos.otros.length) return;
      var sinArca = g.id === 'sentencia' && d.arca && !d.arca.alDia;
      tarjetas.appendChild(tarjetaGrupo({
        nombre: g.nombre, numero: grupos[g.id].length, unidad: 'para firmar', entrar: true,
        info: [info[g.id], g.id === 'sentencia' && !sinArca && d.revision.length ? d.revision.length + ' en revisión manual' : ''],
        alerta: sinArca ? '⚠ Falta la constancia de ARCA' : '',
        onclick: function () { abrirGrupoFirmar(g.id); }
      }));
    });
    cont.appendChild(tarjetas);
    actualizarBarraAcciones();
  }

  // Escritos de una tarjeta, por año del juicio, con "Tildar todos".
  function escritosPorAnio(cont, lista, vacio) {
    if (!lista.length) {
      cont.appendChild(h('div', { class: 'vacio' }, h('h2', { text: 'No hay escritos para firmar' }), h('p', { text: vacio })));
      return;
    }
    var todos = lista.every(function (x) { return firmar.sel[x.id]; });
    cont.appendChild(h('div', { class: 'botones', style: 'margin:4px 0 0' },
      h('button', { class: 'btn', type: 'button', onclick: function () {
        lista.forEach(function (x) { if (todos) delete firmar.sel[x.id]; else firmar.sel[x.id] = true; });
        pintarFirmar();
      } }, todos ? 'Destildar todos' : 'Tildar todos (' + lista.length + ')'),
      h('button', { class: 'btn', type: 'button', onclick: function () { Impresion.paraFirmar(lista); } }, 'Imprimir lista para firmar')));
    porAnio(lista).forEach(function (g) {
      cont.appendChild(h('div', { class: 'anio' }, 'Juicios ' + g.anio, h('small', { text: g.items.length + (g.items.length === 1 ? ' escrito' : ' escritos') })));
      g.items.forEach(function (x) { cont.appendChild(tarjetaEscrito(x)); });
    });
  }

  function seccionSentencia(cont, d, lista) {
    var info = d.enCurso ? 'Analizando la cartera…' + (d.quedan ? ' quedan ' + d.quedan + ' juicios' : '')
                         : (d.ultimaCorrida ? 'Último análisis: ' + new Date(d.ultimaCorrida).toLocaleDateString('es-AR') + ' · se repite los domingos y los miércoles' : 'Todavía no se analizó la cartera');
    var btnAnalizar = h('button', { class: 'btn', type: 'button', disabled: d.enCurso }, d.enCurso ? 'Analizando…' : 'Analizar ahora');
    btnAnalizar.addEventListener('click', function () {
      btnAnalizar.disabled = true;
      api({ a: 'analizar' }).then(function () { aviso('Análisis en marcha: tarda unos minutos'); setTimeout(cargarFirmar, 3000); })
        .catch(function (e) { btnAnalizar.disabled = false; aviso('No se pudo: ' + traducirError(e)); });
    });
    cont.appendChild(h('div', { class: 'panel' }, h('div', { class: 'fila-panel' },
      h('div', null, h('h2', { text: 'Pedidos de sentencia (domingos y miércoles)' }), h('div', { class: 'ayuda chica', text: info })),
      btnAnalizar),
      h('div', { class: 'ayuda chica' }, h('a', { href: d.carpeta, target: '_blank', rel: 'noopener', text: 'Abrir la carpeta de escritos ↗' }))));

    // Constancia de ARCA del mes
    if (d.arca && !d.arca.alDia) {
      cont.appendChild(h('div', { class: 'panel aviso-arca' },
        h('b', { text: '⚠ Falta la constancia de ARCA de ' + d.arca.mes.toLowerCase() }),
        h('div', { text: 'Bajala de ARCA y guardala en la carpeta CONSTANCIA ARCA: cada pedido de sentencia se sube junto con ella.' }),
        h('div', { class: 'botones', style: 'margin-top:6px' }, botonSubirArca('Subir constancia de ARCA', true),
          h('a', { href: d.arca.carpeta, target: '_blank', rel: 'noopener', text: 'Abrir carpeta CONSTANCIA ARCA ↗' }))));
    } else if (d.arca && d.arca.archivo) {
      var sinArca = d.porFirmar.filter(function (x) { return !x.arca && grupoFirmar(x) !== 'ivp'; }).length;
      var panelArca = h('div', { class: 'panel ok-arca' }, '✓ Constancia de ARCA de ' + d.arca.mes.toLowerCase() + ': ',
        h('a', { href: d.arca.archivo.url, target: '_blank', rel: 'noopener', text: d.arca.archivo.nombre }));
      if (d.uniendoArca) panelArca.appendChild(h('div', { class: 'ayuda chica', text: 'Uniendo la constancia a los escritos… (unos minutos)' }));
      else if (sinArca) {
        var btnArca = h('button', { class: 'btn', type: 'button', style: 'margin-top:8px' }, 'Unir la constancia a ' + sinArca + (sinArca === 1 ? ' escrito' : ' escritos'));
        btnArca.addEventListener('click', function () {
          btnArca.disabled = true;
          api({ a: 'adjuntarArca' }).then(function () { aviso('Uniendo la constancia: tarda unos minutos'); setTimeout(cargarFirmar, 5000); })
            .catch(function (e) { btnArca.disabled = false; aviso('No se pudo: ' + traducirError(e)); });
        });
        panelArca.appendChild(h('div', null, btnArca));
      }
      panelArca.appendChild(h('div', { style: 'margin-top:8px' }, botonSubirArca('Subir una constancia nueva', false)));
      cont.appendChild(panelArca);
    }

    escritosPorAnio(cont, lista, d.enCurso ? 'Esperá a que termine el análisis.' : 'El próximo análisis los va a generar si corresponde.');

    // Revisión manual
    if (d.revision.length) {
      var det = h('details', { class: 'grupo' }, h('summary', { text: 'Revisión manual (' + d.revision.length + ')' }),
        h('p', { class: 'ayuda chica', text: 'El motor no genera escritos para estos juicios: necesitan tu criterio. Tocá uno para ver su ficha.' }),
        h('button', { class: 'btn', type: 'button', onclick: function () { Impresion.revision('Revisión manual', d.revision); } }, 'Imprimir'));
      porAnio(d.revision).forEach(function (g) {
        det.appendChild(h('div', { class: 'anio' }, 'Juicios ' + g.anio, h('small', { text: String(g.items.length) })));
        g.items.forEach(function (x) {
          det.appendChild(h('div', { class: 'item-rev', onclick: function () { verJuicio(x.e); } },
            h('b', { text: x.d }), h('div', { class: 'meta', text: 'Expte. ' + x.e + ' · ' + x.g }),
            h('div', { class: 'motivo', text: x.motivo + (x.detalle ? ' — ' + x.detalle : '') })));
        });
      });
      cont.appendChild(det);
    }

    // Juicios que ya tienen sentencia en el SAE: cambiar el ESTADO del MAESTRO (con aprobación)
    if (d.sentenciaYa.length) {
      var marcados = {};
      d.sentenciaYa.forEach(function (x) { marcados[x.e] = true; });
      var btn = h('button', { class: 'btn primario', type: 'button' });
      var refrescarBtn = function () { var n = Object.keys(marcados).length; btn.textContent = 'Cambiar ESTADO a SENTENCIA (' + n + ')'; btn.disabled = !n; };
      var det2 = h('details', { class: 'grupo' }, h('summary', { text: 'Ya tienen sentencia en el SAE (' + d.sentenciaYa.length + ')' }),
        h('p', { class: 'ayuda chica', text: 'En el MAESTRO figuran como INTIMACION / AUTOS P/RESOLVER, pero el SAE ya muestra la sentencia. Destildá los que no quieras cambiar.' }),
        h('button', { class: 'btn', type: 'button', onclick: function () { Impresion.revision('Ya tienen sentencia en el SAE', d.sentenciaYa); } }, 'Imprimir'));
      d.sentenciaYa.forEach(function (x) {
        var chk = h('input', { type: 'checkbox', checked: true });
        chk.addEventListener('change', function () { if (chk.checked) marcados[x.e] = true; else delete marcados[x.e]; refrescarBtn(); });
        det2.appendChild(h('div', { class: 'item-rev' }, h('label', null, chk,
          h('span', null, h('b', { text: x.d }), h('div', { class: 'meta', text: 'Expte. ' + x.e + ' · ' + x.g + ' → SENTENCIA' + (x.sentencia ? ' (del ' + x.sentencia + ')' : '') })))));
      });
      btn.addEventListener('click', function () {
        var lista = Object.keys(marcados);
        if (!confirm('Se va a cambiar el ESTADO a SENTENCIA en el MAESTRO para ' + lista.length + ' juicio(s). ¿Confirmás?')) return;
        btn.disabled = true;
        apiPost({ a: 'aprobarSentencia', exptes: lista }).then(function (r) {
          aviso('ESTADO actualizado en ' + r.actualizados.length + ' juicio(s)');
          refrescar(true); cargarFirmar();
        }).catch(function (e) { btn.disabled = false; aviso('No se pudo: ' + traducirError(e)); });
      });
      refrescarBtn();
      det2.appendChild(h('div', { class: 'botones' }, btn));
      cont.appendChild(det2);
    }
  }

  // IVP de Gmail → comunicaciones de cancelación
  function seccionIvp(cont, d, lista) {
    var infoIvp = d.revisandoIvp ? 'Revisando los IVP de Gmail…'
                 : (d.ultimoIvp ? 'Última revisión: ' + new Date(d.ultimoIvp).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ' · todos los días'
                                : 'Todavía no se revisaron los IVP');
    var btnIvp = h('button', { class: 'btn', type: 'button', disabled: d.revisandoIvp }, d.revisandoIvp ? 'Revisando…' : 'Revisar IVP ahora');
    btnIvp.addEventListener('click', function () {
      btnIvp.disabled = true;
      api({ a: 'revisarIvp' }).then(function () { aviso('Revisando los IVP: tarda unos minutos'); setTimeout(cargarFirmar, 5000); })
        .catch(function (e) { btnIvp.disabled = false; aviso('No se pudo: ' + traducirError(e)); });
    });
    cont.appendChild(h('div', { class: 'panel' }, h('div', { class: 'fila-panel' },
      h('div', null, h('h2', { text: 'Cancelaciones (IVP)' }), h('div', { class: 'ayuda chica', text: infoIvp })), btnIvp)));
    escritosPorAnio(cont, lista, 'Cuando llegue un IVP a Gmail, la comunicación aparece acá.');
  }

  function seccionOtrosFirmar(cont, d, lista) {
    cont.appendChild(h('div', { class: 'panel' }, h('h2', { text: 'Honorarios y otros' }),
      h('div', { class: 'ayuda chica', text: 'Escritos generados desde la pestaña Honorarios.' })));
    escritosPorAnio(cont, lista, 'No hay escritos de este tipo.');
  }

  /**
   * Google Doc de cada escrito generado (pedido de Carlos, 18/11/2026): editarlo en Google Docs, bajarlo en Word
   * y "Rehacer el PDF" con los cambios (se le vuelve a unir lo que lleva detrás: ARCA, IVP, adjuntos).
   */
  function urlDoc(doc) { return 'https://docs.google.com/document/d/' + encodeURIComponent(doc) + '/edit'; }
  function urlWord(doc) { return 'https://docs.google.com/document/d/' + encodeURIComponent(doc) + '/export?format=docx'; }
  function botonesEditar(x, alRehacer) {
    if (!x || !x.doc) return null;
    var txt = 'Rehacer el PDF con los cambios';
    var rehacer = x.id ? h('button', { class: 'btn', type: 'button' }, txt) : null;
    if (rehacer) rehacer.addEventListener('click', function () {
      if (!confirm('¿Rehacer el PDF de ' + x.d + ' (' + x.e + ') con lo que cambiaste en Google Docs?\n\nEl PDF anterior va a la papelera de Drive y al nuevo se le vuelve a unir lo que llevaba detrás (ARCA, IVP, adjuntos).')) return;
      rehacer.disabled = true; rehacer.textContent = 'Rehaciendo…';
      apiPost({ a: 'rehacerPdf', id: x.id }).then(function (r) {
        rehacer.disabled = false; rehacer.textContent = txt;
        x.url = r.url;
        aviso('PDF rehecho con tus cambios' + (r.uniendo ? (r.arca ? ': en menos de un minuto se le une lo que lleva detrás' : ': falta la constancia de ARCA del mes para unirla') : ''));
        if (alRehacer) alRehacer(r);
      }).catch(function (e) { rehacer.disabled = false; rehacer.textContent = txt; aviso('No se pudo: ' + traducirError(e)); });
    });
    return h('div', { class: 'editar-escrito' },
      h('div', { class: 'botones' },
        h('a', { class: 'btn', href: urlDoc(x.doc), target: '_blank', rel: 'noopener' }, 'Editar en Google Docs'),
        h('a', { class: 'btn', href: urlWord(x.doc), target: '_blank', rel: 'noopener' }, 'Bajar en Word'),
        rehacer),
      h('div', { class: 'ayuda chica', text: 'En Google Docs los cambios se guardan solos; después tocá "Rehacer el PDF" y queda el PDF nuevo para firmar. ' +
                                            'El Word es para cambiarlo en la PC: ese lo imprimís o lo guardás como PDF vos (no se le une la constancia).' }));
  }

  function tarjetaEscrito(x) {
    var chk = h('input', { type: 'checkbox', checked: !!firmar.sel[x.id], 'aria-label': 'Seleccionar ' + x.d });
    var card = h('div', { class: 'escrito' + (firmar.sel[x.id] ? ' marcado' : '') },
      chk,
      h('div', { class: 'deudor', text: x.d }),
      h('div', { class: 'meta' },
        h('span', { class: 'expte', text: 'Expte. ' + x.e }),
        h('span', { class: 'chip-tipo' + (/REITERO/.test(x.tipo) ? ' reitero' : /^COMUNICO/.test(x.tipo) ? ' cancela' : ''),
                    text: /REITERO/.test(x.tipo) ? 'REITERO' : /^COMUNICO/.test(x.tipo) ? x.tipo.replace(/ DE LA DEUDA/, '') : /^PEDIDO DE SENTENCIA$/.test(x.tipo) ? 'PIDO SENTENCIA' : x.tipo }),
        h('span', { class: 'chip-arca' + (x.arca ? '' : ' falta'), text: chipAnexo(x) }),
        x.nuevoEstado ? h('span', { class: 'ayuda chica', text: 'Al presentar: ESTADO → ' + x.nuevoEstado }) : null,
        h('span', { text: x.motivo })),
      x.aviso ? h('div', { class: 'alerta', text: '⚠ ' + x.aviso }) : null,
      h('div', { class: 'botones' },
        h('a', { class: 'btn primario', href: x.url, target: '_blank', rel: 'noopener' }, 'Abrir PDF'),
        x.doc ? h('button', { class: 'btn', type: 'button', 'aria-expanded': 'false', onclick: function (ev) {
          var abierto = !card.querySelector('.editar-escrito');
          ev.currentTarget.setAttribute('aria-expanded', String(abierto));
          if (abierto) card.appendChild(botonesEditar(x, function () { setTimeout(cargarFirmar, 1500); setTimeout(cargarFirmar, 45000); }));
          else card.removeChild(card.querySelector('.editar-escrito'));
        } }, 'Editar') : null,
        h('button', { class: 'btn', type: 'button', onclick: function () { verJuicio(x.e); } }, 'Ver juicio'),
        h('button', { class: 'btn', type: 'button', onclick: function () { descartar(x); } }, 'Descartar')));
    chk.addEventListener('change', function () {
      if (chk.checked) firmar.sel[x.id] = true; else delete firmar.sel[x.id];
      card.classList.toggle('marcado', chk.checked);
      actualizarBarraAcciones();
    });
    return card;
  }

  function actualizarBarraAcciones() {
    var n = Object.keys(firmar.sel).length;
    $('barra-acciones').hidden = !(estado.vista === 'firmar' && n);
    $('acciones-texto').textContent = n + (n === 1 ? ' seleccionado' : ' seleccionados');
  }

  function marcarPresentados() {
    var ids = Object.keys(firmar.sel);
    if (!ids.length) return;
    var conEstado = (firmar.datos && firmar.datos.porFirmar || []).filter(function (x) { return firmar.sel[x.id] && x.nuevoEstado; }).length;
    if (!confirm('¿Ya firmaste y subiste al SAE ' + (ids.length === 1 ? 'este escrito' : 'estos ' + ids.length + ' escritos') +
                 '?\n\nSe va a anotar en el seguimiento del MAESTRO, con la fecha de hoy, lo que corresponde a cada uno (PIDO SENTENCIA, COMUNICO CANCELACIÓN…).' +
                 (conEstado ? '\nEn ' + conEstado + ' también se actualiza el ESTADO (CANCELADO TOTAL / PARCIAL).' : ''))) return;
    $('btn-presentados').disabled = true;
    mandar({ a: 'presentado', ids: ids, fecha: hoyInput() }, 'Presentado: ' + ids.length + (ids.length === 1 ? ' escrito' : ' escritos')).then(function (r) {
      $('btn-presentados').disabled = false;
      firmar.sel = {};
      if (!r) { sacarDeFirmar(ids); aviso('Sin conexión: se anota en el MAESTRO al volver la señal'); return; }
      aviso('Anotado en el MAESTRO: ' + r.presentados.length + ' juicio(s)' + (r.noEncontrados.length ? ' · no encontrados: ' + r.noEncontrados.join(', ') : ''));
      refrescar(true); cargarFirmar();
    }).catch(function (e) { $('btn-presentados').disabled = false; aviso('No se pudo: ' + traducirError(e)); });
  }

  function descartar(x) {
    if (!confirm('¿Descartar el escrito de ' + x.d + ' (' + x.e + ')? El PDF va a la papelera de Drive.')) return;
    mandar({ a: 'descartar', ids: [x.id] }, 'Descartar: ' + x.d).then(function (r) {
      delete firmar.sel[x.id];
      if (!r) { sacarDeFirmar([x.id]); aviso('Sin conexión: se descarta al volver la señal'); return; }
      aviso('Escrito descartado');
      cargarFirmar();
    }).catch(function (e) { aviso('No se pudo: ' + traducirError(e)); });
  }

  /** Sin conexión: saca los escritos de la lista (y de la copia guardada) hasta que el servidor los procese. */
  function sacarDeFirmar(ids) {
    if (!firmar.datos) return;
    firmar.datos.porFirmar = firmar.datos.porFirmar.filter(function (x) { return ids.indexOf(x.id) < 0; });
    var copia = leer(LS.firmar);
    if (copia && copia.porFirmar) { copia.porFirmar = copia.porFirmar.filter(function (x) { return ids.indexOf(x.id) < 0; }); guardar(LS.firmar, copia); }
    pintarFirmar();
  }

  // ───────── Honorarios: tablero de cobro (la planilla HONORARIOS es el archivo principal; la app solo la lee) ─────────
  // PIN: lo verifica el servidor; acá vive solo en memoria (no se guarda en el teléfono) y se borra al bloquear.
  var hon = { datos: null, cargando: false, periodo: 'semana', soloColor: '', pin: null, pinEstado: null, msgPin: '', ultimoUso: 0, oculto: 0,
              pausado: false,    // PIN en pausa (Carlos, 16/12/2026): se entra sin PIN; hon.pin queda en SIN_PIN (el servidor no lo mira)
              grupo: null,       // tarjeta abierta (null = las tarjetas); se recuerda mientras la app está abierta
              generados: [] };   // escritos generados desde esta pestaña (los formularios RH vienen del servidor: hon.datos.formularios)
  var HON_INACTIVO_MS = 10 * 60 * 1000, HON_FUERA_MS = 2 * 60 * 1000;

  function bloquearHon(msg) {
    hon.pin = null; hon.datos = null; hon.msgPin = msg || ''; hon.buscar = ''; hon.indice = null; hon.elegido = null;
    if (typeof actualizarAlertasSeg === 'function' && seg) actualizarAlertasSeg();
    // Los estudios de Claude que usaron HONORARIOS también se cierran (se vuelven a ver con el PIN)
    function conHon(est) { return !!(est && est.opciones && est.opciones.honorarios); }
    if (estudioEnCurso) { estudioEnCurso.pin = null; if (conHon(estudioEnCurso.est)) estudioEnCurso = null; }
    var ve = estado.verEstudio;
    if (ve) { ve.honorarios = false; if (conHon(ve.previo)) { ve.previoBloqueado = { fecha: ve.previo.fecha || '', titulo: ve.previo.titulo || '' }; ve.previo = null; } }
    if (ve && estado.vista === 'buscar') render();
    actualizarBtnHon();
    if (estado.vista === 'honorarios') pintarPin();
  }

  // Botón $ del encabezado: la dirección de HONORARIOS llega recién con el PIN; bloqueado, lleva a la pantalla del PIN.
  function actualizarBtnHon() {
    var b = $('btn-honorarios'), u = hon.pin && hon.datos && hon.datos.planilla && hon.datos.planilla.url;
    b.hidden = !estado.cfg;
    if (u) b.href = u; else b.removeAttribute('href');
  }
  function usoHon() { hon.ultimoUso = Date.now(); }
  setInterval(function () { if (hon.pin && !hon.pausado && Date.now() - hon.ultimoUso > HON_INACTIVO_MS) bloquearHon('Se bloqueó por 10 minutos sin uso.'); }, 30000);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) hon.oculto = Date.now();
    else if (hon.pin && !hon.pausado && hon.oculto && Date.now() - hon.oculto > HON_FUERA_MS) bloquearHon('Se bloqueó porque saliste de la app.');
  });

  function pintarPin() {
    if (!hayRed()) return honSinRed();
    var cont = $('honorarios');
    cont.textContent = '';
    if (hon.pinEstado === null) {
      cont.appendChild(h('div', { class: 'cargando-txt', text: 'Un momento…' }));
      apiPost({ a: 'honPinEstado' }).then(function (r) { hon.pinEstado = r.configurado; if (r.pausado) { entrarSinPin(); return; } pintarPin(); })
        .catch(function (e) { cont.textContent = ''; cont.appendChild(h('p', { class: 'error', text: 'No se pudo: ' + traducirError(e) })); });
      return;
    }
    var crear = !hon.pinEstado;
    var p1 = h('input', { class: 'campo-form campo-pin', type: 'password', inputmode: 'numeric', autocomplete: crear ? 'new-password' : 'current-password', maxlength: '8', placeholder: crear ? 'PIN nuevo (4 a 8 números)' : 'PIN', 'aria-label': 'PIN' });
    var p2 = crear ? h('input', { class: 'campo-form campo-pin', type: 'password', inputmode: 'numeric', autocomplete: 'new-password', maxlength: '8', placeholder: 'Repetilo', 'aria-label': 'Repetir PIN' }) : null;
    var msg = h('p', { class: 'ayuda chica pin-msg', text: hon.msgPin });
    var btn = h('button', { class: 'btn primario', type: 'submit' }, crear ? 'Crear PIN y entrar' : 'Entrar');
    var form = h('form', { class: 'panel caja-pin' },
      h('div', { class: 'candado', text: '🔒' }),
      h('h2', { text: crear ? 'Creá un PIN para Honorarios' : 'Honorarios' }),
      h('p', { class: 'ayuda chica', text: crear ? 'Protege tus honorarios aunque alguien use la app en tu teléfono o en la computadora del trabajo. No se guarda en el dispositivo: se pide cada vez que entrás.'
                                             : 'Ingresá tu PIN. Se vuelve a pedir después de 10 minutos sin uso o si salís de la app.' }),
      p1, p2, msg, btn);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var a = p1.value.trim();
      if (!/^\d{4,8}$/.test(a)) { msg.textContent = 'El PIN tiene que tener entre 4 y 8 números.'; return; }
      if (crear && a !== p2.value.trim()) { msg.textContent = 'Los dos PIN no coinciden.'; return; }
      btn.disabled = true;
      (crear ? apiPost({ a: 'honPin', nuevo: a }) : Promise.resolve()).then(function () {
        hon.pinEstado = true; hon.pin = a; hon.msgPin = ''; usoHon();
        cargarHonorarios();
      }).catch(function (e) { btn.disabled = false; msg.textContent = traducirError(e); });
    });
    cont.appendChild(form);
    setTimeout(function () { p1.focus(); }, 50);
  }

  /** PIN en pausa: entra sin pedirlo (el servidor tampoco lo pide). */
  function entrarSinPin() {
    hon.pausado = true; hon.pinEstado = true; hon.pin = 'SIN_PIN'; hon.msgPin = ''; usoHon();
    actualizarBtnHon();
    if (estado.vista === 'honorarios') cargarHonorarios(); else cargarHonorarios(true);
  }

  function pausarPin() {
    if (!confirm('¿Desactivar el PIN de Honorarios?\n\nMientras esté desactivado, cualquiera que use la app en tu teléfono, en la Mac o en la PC del trabajo va a poder ver los honorarios (montos, cobros, contactos) y usar las acciones de Honorarios, sin que se pida el PIN ni se bloquee sola.\n\nEl PIN no se borra: lo volvés a activar con un botón cuando quieras.')) return;
    var pin = prompt('Para desactivarlo, poné tu PIN actual:');
    if (pin === null) return;
    apiPost({ a: 'honPinPausa', pausar: true, pin: pin.trim() }).then(function () { aviso('PIN desactivado: Honorarios se abre sin PIN'); entrarSinPin(); })
      .catch(function (e) { aviso(traducirError(e)); });
  }

  function reactivarPin() {
    if (!confirm('¿Volver a activar el PIN de Honorarios? Es el mismo PIN de antes; se pide al entrar y se bloquea solo.')) return;
    apiPost({ a: 'honPinPausa', pausar: false }).then(function () {
      hon.pausado = false; aviso('PIN activado'); bloquearHon('PIN activado: ingresalo para entrar.');
    }).catch(function (e) { aviso(traducirError(e)); });
  }

  function cambiarPin() {
    var actual = prompt('PIN actual:');
    if (actual === null) return;
    var nuevo = prompt('PIN nuevo (4 a 8 números):');
    if (nuevo === null) return;
    if (!/^\d{4,8}$/.test(nuevo.trim())) { aviso('El PIN tiene que tener entre 4 y 8 números'); return; }
    if (prompt('Repetí el PIN nuevo:') !== nuevo) { aviso('Los PIN no coinciden'); return; }
    apiPost({ a: 'honPin', actual: actual.trim(), nuevo: nuevo.trim() }).then(function () { hon.pin = nuevo.trim(); aviso('PIN cambiado'); })
      .catch(function (e) { aviso(traducirError(e)); });
  }
  var TIPOS_CRUCE = {
    DUPLICADO: 'Posibles filas repetidas (inflan el total por cobrar)',
    AMARILLO_SIN_FECHA: 'En amarillo (cobrado) pero sin FECHA DE PAGO',
    PAGO_EN_FUCSIA: 'Con FECHA DE PAGO pero todavía en fucsia',
    COBRO_SIN_FECHA: 'Dice que se cobró, pero falta la FECHA DE PAGO',
    COBRADO_MAESTRO: 'Ya cobrados: falta cambiar el ESTADO en el MAESTRO',
    SAE_NUEVO: 'Movimientos del SAE que no están en HONORARIOS',
    MAESTRO_NUEVO: 'Movimientos del MAESTRO que no están en HONORARIOS',
    FALTA_EN_HONORARIOS: 'En HONORARIOS PENDIENTES (MAESTRO) pero no en la planilla HONORARIOS',
    POSIBLE_FALTA: 'Con sentencia y deuda cancelada: ¿falta cargarlos en HONORARIOS?'
  };

  function fechaIso(i) { return i ? i.slice(8, 10) + '/' + i.slice(5, 7) + '/' + i.slice(0, 4) : ''; }
  function fechaIsoCorta(i) { return i ? i.slice(8, 10) + '/' + i.slice(5, 7) : ''; }
  function diasDesdeIso(i) { return i ? Math.round((Date.now() - Date.parse(i + 'T12:00:00')) / 86400000) : null; }

  /** Enlace a la planilla HONORARIOS posicionado en la fila. */
  function urlFilaHon(r) {
    var p = hon.datos && hon.datos.planilla;
    return p && p.url ? p.url.replace(/[?#].*$/, '') + '#gid=' + p.gid + '&range=A' + r : '';
  }

  /** Hay un formulario abierto en Honorarios (Anotar, Escrito, Formulario RH…): una recarga automática no lo borra. */
  function honEditando() { return !!$('honorarios').querySelector('.area-accion form, .area-accion .form-hon'); }

  function honSinRed() {
    var c = $('honorarios');
    c.textContent = '';
    c.appendChild(h('div', { class: 'vacio' }, h('h2', { text: 'Honorarios necesita conexión' }),
      h('p', { text: 'El PIN lo controla el servidor y los datos de honorarios no se guardan en el teléfono. Volvé a entrar cuando tengas señal.' })));
  }

  function cargarHonorarios(silencioso) {
    if (!estado.cfg || hon.cargando) return;
    if (!hayRed() && !hon.datos) { honSinRed(); return; }
    if (!hon.pin) { pintarPin(); return; }
    hon.cargando = true;
    if (!hon.datos) pintarHonorarios();
    apiPost({ a: 'honorarios', pin: hon.pin }).then(function (d) {
      hon.cargando = false;
      if (!hon.pin) return;                                    // se bloqueó mientras cargaba
      // Un formulario recién pedido puede no estar todavía en lo que llegó: no se pierde.
      d.formularios = d.formularios || [];
      ((hon.datos && hon.datos.formularios) || []).forEach(function (x) { if (!d.formularios.some(function (y) { return y.job === x.job; })) d.formularios.push(x); });
      hon.datos = d;
      actualizarAlertasSeg();   // la lista de honorarios de Seguimientos se mira contra HONORARIOS
      actualizarBtnHon();
      var volvio = estado.vista === 'honorarios' && volverDeHonorarios();   // vino del estudio de Claude: vuelve ahí
      if (!volvio && estado.vista === 'honorarios' && !(silencioso && honEditando())) pintarHonorarios();
      else refrescarGenerados();
      seguirFormRH();
      if (d.sae && d.sae.enCurso) setTimeout(function () { if (estado.vista === 'honorarios' && hon.pin) cargarHonorarios(true); }, 30000);
    }).catch(function (e) {
      hon.cargando = false;
      var m = String(e.message || e);
      if (/^SIN_PIN/.test(m)) { hon.pinEstado = false; return bloquearHon(''); }
      if (/^PIN_(INCORRECTO|BLOQUEADO)/.test(m)) return bloquearHon(m.replace(/^PIN_INCORRECTO: /, 'PIN incorrecto: ').replace(/^PIN_BLOQUEADO: /, 'Bloqueado: '));
      $('honorarios').textContent = '';
      $('honorarios').appendChild(h('p', { class: 'error', text: 'No se pudo cargar: ' + traducirError(e) }));
    });
  }

  function linkHon(r, texto) {
    var u = urlFilaHon(r);
    return u ? h('a', { class: 'btn', href: u, target: '_blank', rel: 'noopener', onclick: function (ev) { ev.stopPropagation(); } }, texto || 'Abrir en HONORARIOS ↗') : null;
  }

  function enMaestro(e) { return estado.filas.some(function (f) { return Buscador.exptesDe(f.e)[0] && Buscador.exptesDe(f.e)[0] === Buscador.exptesDe(e)[0]; }); }

  function pintarHonorarios() {
    var cont = $('honorarios'), d = hon.datos;
    if (!hon.pin) return pintarPin();
    cont.textContent = '';
    if (!d) { cont.appendChild(h('div', { class: 'cargando-txt', text: 'Leyendo la planilla HONORARIOS…' })); return; }

    if (d.errores && d.errores.length) {
      var pe = h('div', { class: 'panel caja-peligro' }, h('b', { text: '⚠ Hubo un error en el tablero de honorarios' }));
      d.errores.forEach(function (x) { pe.appendChild(h('div', { class: 'ayuda chica', style: 'color:inherit', text: x.fecha + ' · ' + x.origen + ': ' + x.error })); });
      cont.appendChild(pe);
    }

    // Tarjetas: una por sección (como en Para firmar y Agenda). Al abrir una, se ve solo esa sección.
    var L = d.listado, m = d.mes, F = m.facturas, per = hon.periodo === 'esta' ? (d.estaSemana || d.semana) : hon.periodo === 'elegir' ? (hon.elegido || { desde: '', hasta: '', lista: [] }) : d.semana;
    var nombres = { semana: 'Listado de la semana', escritos: 'Escritos y Formulario RH', cobrado: 'Cobrado en ' + m.nombre.toLowerCase(), tramitados: 'Tramitados', revisar: 'Para revisar', alta: 'Agregar un juicio', registro: 'Registro de Honorarios (Fiscalía)', comprobantes: 'Carta de pago, recibo y factura' };
    if (hon.grupo && nombres[hon.grupo]) {
      cont.appendChild(cabeceraGrupo(nombres[hon.grupo], function () { abrirGrupoHon(null); }));
      if (hon.grupo === 'semana') pintarListadoSemanal(cont, d);
      else if (hon.grupo === 'escritos') { cont.appendChild(panelEscritoHon()); cont.appendChild(h('div', { id: 'hon-generados' })); refrescarGenerados(); }
      else if (hon.grupo === 'cobrado') pintarCobradoMes(cont, m);
      else if (hon.grupo === 'tramitados') pintarTramitados(cont, d, per);
      else if (hon.grupo === 'revisar') pintarParaRevisar(cont, d);
      else if (hon.grupo === 'alta') pintarAltaHon(cont, d);
      else if (hon.grupo === 'registro') pintarRegistroFiscalia(cont, d);
      else if (hon.grupo === 'comprobantes') pintarComprobantesHon(cont, d);
      cont.appendChild(pieGrupo(function () { abrirGrupoHon(null); }));
      return;
    }

    var buscador = buscadorHon(d);   // arriba de todo: se ve sin desplazar
    cont.appendChild(buscador.caja);

    // Resumen + SAE
    var p = d.pendientes;
    var infoSae = d.sae.enCurso ? 'Consultando el SAE…' + (d.sae.quedan ? ' quedan ' + d.sae.quedan : '')
                : d.sae.ultima ? 'SAE consultado el ' + new Date(d.sae.ultima).toLocaleDateString('es-AR') + ' · se repite cada 7 días'
                : 'Todavía no se consultó el SAE';
    var btnSae = h('button', { class: 'btn', type: 'button', disabled: d.sae.enCurso }, d.sae.enCurso ? 'Consultando…' : 'Consultar SAE ahora');
    btnSae.addEventListener('click', function () {
      btnSae.disabled = true;
      apiPost({ a: 'honSae', pin: hon.pin }).then(function () { aviso('Consultando el SAE: tarda unos minutos'); setTimeout(cargarHonorarios, 30000); })
        .catch(function (e) { btnSae.disabled = false; aviso('No se pudo: ' + traducirError(e)); });
    });
    cont.appendChild(h('div', { class: 'panel' },
      h('div', { class: 'fila-panel' },
        h('div', null, h('h2', { text: 'Honorarios por cobrar' }), h('div', { class: 'monto-grande', text: importe(p.total) }),
          h('div', { class: 'ayuda chica', text: (p.activos.length + p.dormidos.length) + ' pendientes · ' + p.activos.length + ' con movimiento desde el ' + fechaIso(p.desde) + ' (' + importe(p.totalActivos) + ')' })),
        h('a', { class: 'btn', href: d.planilla.url, target: '_blank', rel: 'noopener' }, 'Abrir HONORARIOS ↗')),
      h('div', { class: 'fila-panel', style: 'margin-top:8px' }, h('div', { class: 'ayuda chica', text: infoSae }), btnSae),
      h('div', { class: 'botones-hon' },
        hon.pausado ? h('button', { class: 'btn', type: 'button', onclick: reactivarPin }, '🔓 PIN desactivado · Volver a activarlo') : null,
        hon.pausado ? null : h('button', { class: 'btn', type: 'button', onclick: function () { bloquearHon('Bloqueado.'); } }, '🔒 Bloquear'),
        hon.pausado ? null : h('button', { class: 'btn', type: 'button', onclick: cambiarPin }, 'Cambiar PIN'),
        hon.pausado ? null : h('button', { class: 'btn', type: 'button', onclick: pausarPin }, 'Desactivar el PIN'),
        h('button', { class: 'btn', type: 'button', onclick: function () { hon.verDatosPago = !hon.verDatosPago; pintarHonorarios(); } }, 'Datos para transferencia')),
      hon.verDatosPago ? formDatosPago(d.datosPago || {}) : null));

    var problemasFact = F && !F.error && (F.sinFactura.length || F.sinCobro.length || F.diferencias.length);
    var forms = d.formularios || [], armando = forms.filter(function (x) { return x.estado === 'EN_COLA'; }).length;
    var sinAnotar = forms.filter(function (x) { return x.estado === 'LISTO' && !anotadoTodo(x); }).length + hon.generados.filter(function (x) { return !anotadoTodo(x); }).length;
    var faltan = crucesFaltan(d);
    var datosTarjeta = {
      semana: { numero: L ? L.cantidad : 0, unidad: 'pendientes', info: L ? [importe(L.total), 'Tramitados: ' + L.tramitados + ' de ' + L.cantidad] : ['Se arma el domingo a la noche'] },
      escritos: { info: ['Orden de pago, embargo, planilla y regulación', 'Formulario del Registro (Res. 546)', forms.length ? 'Formularios de la semana: ' + forms.length : ''],
                  alerta: armando ? 'Armando ' + (armando === 1 ? '1 formulario…' : armando + ' formularios…') : sinAnotar ? sinAnotar + ' para anotar en las planillas' : '' },
      cobrado: { numero: importe(m.total), unidad: '', info: [m.registrados.length + (m.registrados.length === 1 ? ' cobro' : ' cobros')],
                 alerta: problemasFact || m.enTexto.length ? '⚠ Hay algo para verificar' : '' },
      tramitados: { numero: d.semana.lista.length, unidad: 'la semana pasada', info: ['Esta semana: ' + (d.estaSemana ? d.estaSemana.lista.length : 0)] },
      revisar: { numero: d.cruces.length, unidad: 'diferencias', info: ['HONORARIOS, MAESTRO y SAE'] },
      registro: datosTarjetaRegistro(d.registro),
      comprobantes: { info: ['Carta de pago y recibo en PDF, con firma y sello', 'Texto de la factura para ARCA'] },
      alta: { info: ['Un juicio del MAESTRO que no está en la planilla', 'Fila nueva en orden alfabético'],
              alerta: faltan.length ? (faltan.length === 1 ? '1 juicio' : faltan.length + ' juicios') + ' para revisar si falta' : '' }
    };
    var tarjetas = h('div', { class: 'tarjetas-grupo cuatro' });
    Object.keys(nombres).forEach(function (id) {
      tarjetas.appendChild(tarjetaGrupo(Object.assign({ nombre: nombres[id], abierta: false, entrar: true, onclick: function () { abrirGrupoHon(id); } }, datosTarjeta[id])));
    });
    cont.appendChild(tarjetas);
    buscador.tapar(tarjetas);
  }

  // ───────── Registro de Honorarios: los mails de Fiscalía de Estado (FiscaliaSrv.gs, pedido de Carlos del 06/11/2026) ─────────
  var ESTADO_REGISTRO = { VERIFICADO: 'caja-ok', PRESENTADO: '', OBSERVADO: 'caja-aviso', RECHAZADO: 'caja-peligro' };

  function datosTarjetaRegistro(R) {
    if (!R || R.error) return { info: [R && R.error ? 'Error: ' + R.error : 'Falta pegar el código nuevo en Apps Script'] };
    var vivos = R.casos.filter(function (c) { return !c.descartado; });
    var ver = vivos.filter(function (c) { return c.estado === 'VERIFICADO'; }).length, sinJuicio = vivos.filter(function (c) { return !c.e; }).length;
    return { numero: vivos.length - ver, unidad: 'sin verificar', info: ['Verificados: ' + ver, R.revisado ? 'Gmail revisado el ' + new Date(R.revisado).toLocaleDateString('es-AR') : 'Gmail todavía sin revisar'],
             alerta: !R.etiqueta ? 'Falta la etiqueta de Gmail' : sinJuicio ? sinJuicio + (sinJuicio === 1 ? ' caso' : ' casos') + ' sin juicio' : '' };
  }

  function pintarRegistroFiscalia(cont, d) {
    var R = d.registro;
    var btn = h('button', { class: 'btn primario', type: 'button' }, 'Revisar Gmail ahora');
    btn.addEventListener('click', function () {
      btn.disabled = true; btn.textContent = 'Revisando los mails de Fiscalía…';
      apiPost({ a: 'honRegRevisar', pin: hon.pin }).then(function (r) {
        aviso(r.leidos ? r.leidos + ' mails leídos · ' + r.nuevos + ' casos nuevos · ' + r.anotados + ' anotados en HONORARIOS' : 'No había mails nuevos');
        cargarHonorarios();
      }).catch(function (e) { btn.disabled = false; btn.textContent = 'Revisar Gmail ahora'; aviso('No se pudo: ' + traducirError(e)); });
    });
    cont.appendChild(h('div', { class: 'panel' },
      h('p', { class: 'ayuda chica', text: 'Los lunes el sistema lee la etiqueta "REGISTRO HONORARIOS" de Gmail: anota en HONORARIOS el Nº de expediente del Registro y la fecha de presentación (solo si la celda está vacía) y pinta de verde el Nº cuando Fiscalía lo VERIFICA.' }),
      R && !R.error && !R.etiqueta ? h('div', { class: 'alerta', text: 'Todavía no existe la etiqueta "REGISTRO HONORARIOS" en Gmail: mientras tanto se buscan los mails de fiscaliatucuman.gob.ar igual. Cómo crearla: tocá "?" y buscá "etiqueta".' }) : null,
      h('div', { class: 'botones' }, btn)));
    if (!R || R.error) { cont.appendChild(h('p', { class: 'error', text: R && R.error ? R.error : 'El servidor todavía no tiene esta función: falta pegar el código nuevo en Apps Script.' })); return; }
    var casos = R.casos.filter(function (c) { return !c.descartado; });
    if (!casos.length) { cont.appendChild(h('p', { class: 'ayuda', text: 'No hay casos todavía. Tocá "Revisar Gmail ahora".' })); return; }
    casos.forEach(function (c) { cont.appendChild(tarjetaRegistro(c, d)); });
  }

  function tarjetaRegistro(c, d) {
    var area = h('div', { class: 'area-accion' });
    var card = h('div', { class: 'panel ' + (ESTADO_REGISTRO[c.estado] != null ? ESTADO_REGISTRO[c.estado] : 'caja-aviso') },
      h('div', { class: 'fila-panel' }, h('b', { text: 'Registro ' + c.nro }), h('span', { class: 'chip-tipo' + (c.estado === 'VERIFICADO' ? '' : ' cancela'), text: c.estado === 'VERIFICADO' ? '✓ VERIFICADO' : c.estado })),
      h('div', { class: 'ayuda chica', style: 'color:inherit', text: 'Presentado el ' + (c.presentado ? fechaIso(c.presentado) : '—') + (c.estado !== 'PRESENTADO' && c.fechaEstado ? ' · ' + c.estado.toLowerCase() + ' (trámite del ' + fechaIso(c.fechaEstado) + ')' : '') + (c.obs ? ' · ' + c.obs : '') }),
      c.e ? h('div', { style: 'margin-top:4px' }, h('b', { text: c.d }), ' · Expte. ' + c.e) : h('div', { style: 'margin-top:4px', text: '¿De qué juicio es? Fiscalía no lo dice en el mail.' }),
      c.anotado ? h('div', { class: 'ayuda chica', style: 'color:inherit', text: 'Anotado en HONORARIOS el ' + fechaIso(c.anotado) + (c.identificado ? ' · juicio por ' + c.identificado.toLowerCase() : '') }) : null,
      c.aviso ? h('div', { class: 'ayuda chica', style: 'color:inherit', text: '⚠️ ' + c.aviso }) : null,
      h('div', { class: 'botones-hon' },
        c.pdf ? h('a', { class: 'btn', href: c.pdf, target: '_blank', rel: 'noopener' }, 'Nota de Fiscalía ↗') : null,
        c.e && filasEnHon(d, c.e).length ? linkHon(filasEnHon(d, c.e)[0]) : null,
        h('button', { class: 'btn', type: 'button', onclick: function () { elegirJuicioRegistro(area, c, d); } }, c.e ? 'Cambiar juicio' : 'Elegir el juicio'),
        c.e ? null : h('button', { class: 'btn', type: 'button', onclick: function () {
          if (!confirm('¿Sacar el caso ' + c.nro + ' de la lista? (por ejemplo, si no es de honorarios)')) return;
          apiPost({ a: 'honRegAsignar', pin: hon.pin, nro: c.nro, descartar: true }).then(function () { c.descartado = true; pintarHonorarios(); aviso('Caso sacado de la lista'); })
            .catch(function (e) { aviso('No se pudo: ' + traducirError(e)); });
        } }, 'No es de honorarios')),
      area);
    return card;
  }

  /** Buscar el juicio en HONORARIOS (mismo buscador) y asignarlo: completa la fila. */
  function elegirJuicioRegistro(area, c, d) {
    area.textContent = '';
    var inp = h('input', { class: 'campo-form', type: 'search', autocomplete: 'off', placeholder: 'Expediente o deudor (de HONORARIOS)', 'aria-label': 'Juicio del caso ' + c.nro });
    var lista = h('div');
    inp.addEventListener('input', function () {
      lista.textContent = '';
      var t = inp.value.trim();
      if (!t) return;
      buscarHon(d, t).slice(0, 6).forEach(function (x) {
        lista.appendChild(h('button', { class: 'btn', type: 'button', style: 'display:block;margin:4px 0;text-align:left', onclick: function () {
          if (!confirm('¿El Registro ' + c.nro + ' es de ' + x.d + ' (' + x.e + ')? Se anota en HONORARIOS si la celda está vacía.')) return;
          apiPost({ a: 'honRegAsignar', pin: hon.pin, nro: c.nro, e: x.e }).then(function (r) {
            Object.assign(c, r.caso); aviso('Listo: ' + x.d); pintarHonorarios();
          }).catch(function (e) { aviso('No se pudo: ' + traducirError(e)); });
        } }, (x.d || '—') + ' · ' + x.e));
      });
    });
    area.appendChild(h('div', { class: 'panel' }, inp, lista));
    inp.focus();
  }

  // ───────── Buscador de HONORARIOS (pedido de Carlos, 06/11/2026): el mismo de la pestaña Buscar, sobre las filas de la planilla ─────────
  /** Todas las filas conocidas: pendientes, cobradas (semana y mes) y, del resto de la planilla, solo el Nº de fila (el nombre sale del MAESTRO). */
  function filasHon(d) {
    if (hon.indice && hon.indice.datos === d) return hon.indice;
    var porFila = {}, items = [];
    var sumar = function (x) { if (x && x.r && !porFila[x.r]) { porFila[x.r] = x; items.push(x); } };
    var G = (d.listado && d.listado.grupos) || {};
    [].concat(G.CUOTA || [], G.PRIORIDAD || [], G.RESTO || []).forEach(sumar);   // primero los del listado: traen saldo y plan de cuotas
    (d.pendientes.activos || []).concat(d.pendientes.dormidos || []).forEach(sumar);
    ((d.listado && d.listado.cobrados) || []).concat((d.mes && d.mes.registrados) || []).forEach(sumar);
    var porClave = {};
    estado.filas.forEach(function (f) { var k = Buscador.exptesDe(f.e)[0]; if (k && !porClave[k]) porClave[k] = f; });
    Object.keys(d.enPlanilla || {}).forEach(function (k) {
      var fm = porClave[k];
      d.enPlanilla[k].forEach(function (r) { sumar({ r: r, e: fm ? fm.e : k, d: fm ? fm.d : '', soloFila: true }); });
    });
    var cuits = function (x) { var fm = porClave[Buscador.exptesDe(x.e)[0]]; return fm ? fm.c : ''; };
    hon.indice = { datos: d, items: items, indice: Buscador.indexar(items.map(function (x) { return { d: x.d, e: x.e, c: cuits(x) }; })) };
    return hon.indice;
  }

  function buscarHon(d, texto) {
    var ix = filasHon(d);
    return Buscador.buscar(ix.indice, texto, 30).map(function (r) { return ix.items[r.i]; });
  }

  /** Casilla de búsqueda arriba de las tarjetas: mientras hay texto, se ven los resultados en lugar de las tarjetas. */
  function buscadorHon(d) {
    var inp = h('input', { class: 'campo-form', type: 'search', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'search',
                           value: hon.buscar || '', placeholder: 'Buscar en HONORARIOS: expediente, deudor o CUIT', 'aria-label': 'Buscar en HONORARIOS' });
    var res = h('div', { 'aria-live': 'polite' }), tapadas = null;
    var pintar = function () {
      var t = inp.value.trim();
      hon.buscar = t;
      res.textContent = '';
      if (tapadas) tapadas.hidden = !!t;
      if (!t) return;
      var lista = buscarHon(d, t);
      res.appendChild(h('p', { class: 'resumen', text: lista.length ? (lista.length === 1 ? '1 fila en HONORARIOS' : lista.length + (lista.length === 30 ? '+' : '') + ' filas en HONORARIOS') : 'No está en HONORARIOS' }));
      if (!lista.length) {
        var fm = estado.filas.filter(function (f) { return Buscador.exptesDe(t)[0] && Buscador.exptesDe(f.e)[0] === Buscador.exptesDe(t)[0]; })[0];
        res.appendChild(h('div', { class: 'botones-hon' },
          fm ? h('button', { class: 'btn', type: 'button', onclick: function () { verJuicio(fm.e); } }, 'Ver juicio') : null,
          h('button', { class: 'btn', type: 'button', onclick: function () { hon.buscar = ''; abrirGrupoHon('alta'); } }, 'Agregar un juicio a HONORARIOS')));
      }
      lista.forEach(function (x) { res.appendChild(tarjetaBuscada(x, d)); });
    };
    inp.addEventListener('input', function () { usoHon(); pintar(); });
    return {
      caja: h('div', { class: 'panel' }, inp, res),
      tapar: function (el) { tapadas = el; pintar(); }
    };
  }

  /** Resultado del buscador: los pendientes con todos sus botones (como en el listado); los cobrados, con Comprobante. */
  function tarjetaBuscada(x, d) {
    var cobrado = x.soloFila || x.pago || x.color === '#ffff00';
    return conVerJuicio(cobrado ? conComprobante(x.soloFila ? tarjetaSoloFila(x) : tarjetaHon(x), x, d) : tarjetaSemana(x, d), x);
  }

  function conComprobante(card, x, d) {
    var area = h('div', { class: 'area-accion' });
    card.querySelector('.botones-hon').insertBefore(h('button', { class: 'btn', type: 'button', onclick: function () { accion(area, 'comprobante', x, d); } }, 'Comprobante'),
                                                    card.querySelector('.botones-hon').firstChild);
    card.appendChild(area);
    return card;
  }

  // Los juicios viejos de HONORARIOS que no están en el MAESTRO no tienen ficha: se avisa en lugar de esconder el botón.
  function conVerJuicio(card, x) {
    card.querySelector('.botones-hon').appendChild(enMaestro(x.e)
      ? h('button', { class: 'btn', type: 'button', onclick: function () { verJuicio(x.e); } }, 'Ver juicio')
      : h('span', { class: 'ayuda chica', text: 'Sin ficha: el expediente no está en el MAESTRO' }));
    return card;
  }

  /** Fila de la planilla sin saldo pendiente (cobrada antes o sin monto): solo el enlace a la fila. */
  function tarjetaSoloFila(x) {
    return h('div', { class: 'item-rev' }, h('b', { text: x.d || 'Expte. ' + x.e }),
      h('div', { class: 'meta', text: 'Expte. ' + x.e + ' · fila ' + x.r + ' de HONORARIOS' }),
      h('div', { class: 'motivo tranquilo', text: 'Sin saldo pendiente en la planilla (cobrado o sin monto cargado).' }),
      h('div', { class: 'botones-hon' }, linkHon(x.r)));
  }

  /** Tarjeta "Carta de pago, recibo y factura": elegir el juicio de HONORARIOS y armar el comprobante. */
  function pintarComprobantesHon(cont, d) {
    var inp = h('input', { class: 'campo-form', type: 'search', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: 'Expediente, deudor o CUIT (de HONORARIOS)', 'aria-label': 'Juicio del comprobante' });
    var lista = h('div', { class: 'man-lista' }), caja = h('div');
    inp.addEventListener('input', function () {
      lista.textContent = ''; caja.textContent = '';
      var t = inp.value.trim();
      if (!t) return;
      buscarHon(d, t).slice(0, 8).forEach(function (x) {
        lista.appendChild(h('button', { class: 'man-item', type: 'button', onclick: function () {
          inp.value = x.e; lista.textContent = ''; caja.textContent = '';
          var area = h('div', { class: 'area-accion' });
          caja.appendChild(h('div', { class: 'item-rev' }, h('b', { text: x.d || 'Expte. ' + x.e }),
            h('div', { class: 'meta', text: 'Expte. ' + x.e + (x.n ? ' · ' + x.n : '') + ' · fila ' + x.r + ' de HONORARIOS' }), area));
          accion(area, 'comprobante', x, d);
        } }, h('b', { text: x.d || 'Expte. ' + x.e }), h('span', { text: 'Expte. ' + x.e + (x.pago ? ' · cobrado ' + fechaIsoCorta(x.pago) : '') })));
      });
    });
    cont.appendChild(h('div', { class: 'panel' },
      h('p', { class: 'ayuda chica', text: 'Buscá el juicio en HONORARIOS (cobrado o pendiente) por expediente, deudor o CUIT.' }),
      inp, lista, caja));
    inp.focus();
  }

  /** Desde la pestaña Buscar: abre Honorarios con la búsqueda hecha (si está bloqueada, primero pide el PIN). */
  function abrirEnHonorarios(texto) {
    hon.buscar = texto; hon.grupo = null;
    cambiarVista('honorarios');
  }

  function abrirGrupoHon(id) { hon.grupo = id; pintarHonorarios(); window.scrollTo(0, 0); }

  // Cobrado el mes anterior (reporte mensual) y facturas del mes
  function pintarCobradoMes(cont, m) {
    var pm = h('div', { class: 'panel caja-ok' },
      h('div', { class: 'fila-panel' }, h('h2', { text: 'Cobrado en ' + m.nombre.toLowerCase() + ' ' + m.anio }), h('b', { class: 'monto-grande', text: importe(m.total) })),
      h('div', { class: 'ayuda chica', style: 'color:inherit', text: m.registrados.length ? m.registrados.length + (m.registrados.length === 1 ? ' cobro' : ' cobros') + ' con FECHA DE PAGO en la planilla' : 'No hay cobros con FECHA DE PAGO en ese mes' }));
    m.registrados.forEach(function (x) {
      var area = h('div', { class: 'area-accion' });
      pm.appendChild(h('div', { class: 'linea-cobro' }, h('span', { text: fechaIsoCorta(x.pago) }), h('span', { text: x.d + ' · ' + x.e }), h('b', { text: importe(x.monto) })));
      pm.appendChild(h('div', { class: 'comprobantes-cobro' }, enlacesComprobantes(x),
        h('button', { class: 'btn chico', type: 'button', onclick: function () { accion(area, 'comprobante', x, hon.datos); } }, (x.comprobantes || []).length ? '+ Comprobante' : '📎 Adjuntar comprobante')));
      pm.appendChild(area);
    });
    pm.appendChild(h('div', { class: 'ayuda chica', style: 'color:inherit;margin-top:8px;display:flex;gap:14px;flex-wrap:wrap' },
      m.pdf ? h('a', { href: m.pdf.url, target: '_blank', rel: 'noopener', text: 'Reporte en PDF ↗' }) : h('span', { text: 'El PDF se genera solo el primer día hábil del mes.' }),
      h('a', { href: '#', onclick: function (ev) { ev.preventDefault(); Impresion.cobrosMes(m); }, text: 'Imprimir' })));
    cont.appendChild(pm);
    // Facturas emitidas del mes (carpeta FACTURAS <año> del Drive) contra los cobros
    var F = m.facturas;
    if (F && !F.error) {
      var hayProblemas = F.sinFactura.length || F.sinCobro.length || F.diferencias.length;
      var pf = h('div', { class: 'panel ' + (hayProblemas ? 'caja-aviso' : 'caja-ok') },
        h('div', { class: 'fila-panel' }, h('b', { text: '🧾 Facturas de ' + m.nombre.toLowerCase() + ': ' + F.cantidad }),
          F.carpeta ? h('a', { href: F.carpeta, target: '_blank', rel: 'noopener', text: 'Carpeta de facturas ↗' }) : null),
        h('div', { class: 'ayuda chica', style: 'color:inherit', text: 'Neto ' + importe(F.neto) + ' · IVA ' + importe(F.iva) + ' · total ' + importe(F.total) + ' · ' + F.conFactura + ' cobros con su factura' + (F.cartaPago.length ? ' · ' + F.cartaPago.length + ' con carta de pago' : '') }));
      var lista = function (titulo, items, txt) {
        if (!items.length) return;
        pf.appendChild(h('div', { class: 'ayuda chica', style: 'color:inherit;margin-top:6px;font-weight:700', text: titulo + ' (' + items.length + ')' }));
        items.forEach(function (x) { pf.appendChild(h('div', { class: 'ayuda chica', style: 'color:inherit', text: '· ' + txt(x) })); });
      };
      lista('Cobros sin factura en la carpeta', F.sinFactura, function (x) { return fechaIsoCorta(x.pago) + ' · ' + x.d + ' (' + x.e + ') · ' + importe(x.monto) + (x.factura ? ' · cargada: ' + x.factura : ''); });
      lista('Facturas sin cobro registrado en HONORARIOS', F.sinCobro, function (f) { return fechaIsoCorta(f.fecha) + ' · ' + f.numero + ' · ' + f.receptor + ' · neto ' + importe(f.neto); });
      lista('Montos que no coinciden', F.diferencias, function (x) { return x.cobro.d + ' (' + x.cobro.e + '): HONORARIOS ' + importe(x.cobro.monto) + ' / factura neto ' + importe(x.factura.neto); });
      if (F.ilegibles && F.ilegibles.length) lista('Facturas que no se pudieron leer', F.ilegibles, function (n) { return n; });
      cont.appendChild(pf);
    }
    if (m.enTexto.length) {
      var pt = h('div', { class: 'panel caja-aviso' }, h('b', { text: 'Para verificar: el seguimiento menciona ' + (m.enTexto.length === 1 ? 'un cobro' : m.enTexto.length + ' cobros') + ' de ' + m.nombre.toLowerCase() + ' sin FECHA DE PAGO en ese mes' }));
      m.enTexto.forEach(function (x) { pt.appendChild(h('div', { class: 'ayuda chica', style: 'color:inherit' }, fechaIsoCorta(x.fecha) + ' · ' + x.d + ' (' + x.e + '): ' + x.texto + ' ', linkHon(x.r, 'Abrir fila ↗'))); });
      cont.appendChild(pt);
    }
  }

  // Tramitados (pedido 2, 15/12/2026): esta semana, semana pasada o las fechas que elijas. Incluye lo hecho en la app
  // (escritos generados y facturas) aunque no esté escrito en el TRAMITE PENDIENTE; esas líneas van marcadas "📱 app".
  function pintarTramitados(cont, d, per) {
    function boton(id, texto) {
      return h('button', { type: 'button', class: hon.periodo === id ? 'activo' : '', onclick: function () { hon.periodo = id; pintarHonorarios(); } }, texto);
    }
    var est = d.estaSemana;
    var seg = h('div', { class: 'seg' },
      est ? boton('esta', 'Esta semana (' + fechaIsoCorta(est.desde) + ' – hoy)') : null,
      boton('semana', 'Semana pasada (' + fechaIsoCorta(d.semana.desde) + ' – ' + fechaIsoCorta(d.semana.hasta) + ')'),
      boton('elegir', '📅 Elegir fechas'));
    var etiquetas = { esta: 'Esta semana', semana: 'Semana anterior', elegir: 'Período elegido' };
    cont.appendChild(h('div', { class: 'anio' }, 'Honorarios tramitados', h('small', { text: per.lista.length + ' juicios pendientes · los cobrados salen de la lista' })));
    if (per.lista.length) seg.appendChild(h('button', { type: 'button', onclick: function () { Impresion.tramitados(per, etiquetas[hon.periodo] || 'Semana anterior'); } }, '🖨 Imprimir'));
    cont.appendChild(seg);
    if (hon.periodo === 'elegir') {
      var hoyI = hoyInput();
      var desde = h('input', { class: 'campo-form', type: 'date', max: hoyI, value: per.desde || hoyI.slice(0, 8) + '01', 'aria-label': 'Desde' });
      var hasta = h('input', { class: 'campo-form', type: 'date', max: hoyI, value: per.hasta || hoyI, 'aria-label': 'Hasta' });
      var ver = h('button', { class: 'btn primario', type: 'submit' }, 'Ver tramitados');
      var form = h('form', { class: 'fechas-tram' }, h('label', null, 'Desde ', desde), h('label', null, 'Hasta ', hasta), ver);
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        if (!desde.value || !hasta.value || desde.value > hasta.value) { aviso('Elegí la fecha desde y la fecha hasta (desde antes que hasta)'); return; }
        ver.disabled = true; ver.textContent = 'Buscando…';
        apiPost({ a: 'honTramitados', pin: hon.pin, desde: desde.value, hasta: hasta.value }).then(function (r) {
          hon.elegido = r; pintarHonorarios();
        }).catch(function (e) { ver.disabled = false; ver.textContent = 'Ver tramitados'; aviso('No se pudo: ' + traducirError(e)); });
      });
      cont.appendChild(form);
      if (!hon.elegido) { cont.appendChild(h('p', { class: 'ayuda', text: 'Elegí las fechas y tocá "Ver tramitados".' })); return; }
    }
    cont.appendChild(h('p', { class: 'ayuda chica', text: 'Cuenta lo anotado en el TRAMITE PENDIENTE y también lo hecho en la app (escritos generados, facturas), marcado 📱.' }));
    if (!per.lista.length) cont.appendChild(h('p', { class: 'ayuda', text: 'No hay juicios pendientes con movimientos en ese período.' }));
    per.lista.forEach(function (x) { cont.appendChild(tarjetaHon(x, x.movs)); });
  }

  // Para revisar: cruce HONORARIOS × MAESTRO × SAE
  function pintarParaRevisar(cont, d) {
    var dr = h('div', null,
      h('p', { class: 'ayuda chica', text: 'Diferencias entre HONORARIOS, el MAESTRO y el SAE. Corregí la planilla y el aviso desaparece solo; si no corresponde, tocá "No corresponde".' }),
      d.cruces.length ? h('button', { class: 'btn', type: 'button', onclick: function () { Impresion.paraRevisar(d.cruces, TIPOS_CRUCE); } }, '🖨 Imprimir') : h('p', { class: 'ayuda', text: 'No hay diferencias para revisar.' }));
    var grupos = {};
    d.cruces.forEach(function (x) { (grupos[x.tipo] = grupos[x.tipo] || []).push(x); });
    Object.keys(TIPOS_CRUCE).forEach(function (t) {
      if (!grupos[t]) return;
      dr.appendChild(h('div', { class: 'anio' }, TIPOS_CRUCE[t], h('small', { text: String(grupos[t].length) })));
      grupos[t].forEach(function (x) {
        var item = h('div', { class: 'item-rev' }, h('b', { text: x.d }), h('div', { class: 'meta', text: 'Expte. ' + x.e }),
          h('div', { class: 'motivo', text: x.texto }));
        var area = h('div', { class: 'area-accion' }), fm = filaMaestro(x);
        var botones = h('div', { class: 'botones-hon' },
          x.r ? linkHon(x.r) : null,
          fm && !x.r ? h('button', { class: 'btn primario', type: 'button', onclick: function () { formAltaHon(area, fm, d); } }, 'Agregar a HONORARIOS') : null,
          enMaestro(x.e) ? h('button', { class: 'btn', type: 'button', onclick: function () { verJuicio(x.e); } }, 'Ver juicio') : null,
          h('button', { class: 'btn', type: 'button', onclick: function () {
            if (!confirm('¿Sacar este aviso de la lista? (' + x.d + ')')) return;
            apiPost({ a: 'honIgnorar', id: x.id, pin: hon.pin }).then(function () {
              hon.datos.cruces = hon.datos.cruces.filter(function (y) { return y.id !== x.id; });
              pintarHonorarios(); aviso('Aviso descartado');
            }).catch(function (e) { aviso('No se pudo: ' + traducirError(e)); });
          } }, 'No corresponde'));
        item.appendChild(botones);
        item.appendChild(area);
        dr.appendChild(item);
      });
    });
    cont.appendChild(dr);
  }

  // ───────── Agregar a HONORARIOS un juicio del MAESTRO que no está (pedido de Carlos, 04/11/2026) ─────────
  function crucesFaltan(d) { return (d.cruces || []).filter(function (x) { return x.tipo === 'FALTA_EN_HONORARIOS' || x.tipo === 'POSIBLE_FALTA'; }); }

  /** La fila del MAESTRO de un aviso (por número de fila; si cambió, por expediente). */
  function filaMaestro(x) {
    var clave = Buscador.exptesDe(x.e)[0];
    return estado.filas.filter(function (f) { return f.r === x.m && Buscador.exptesDe(f.e)[0] === clave; })[0] ||
           estado.filas.filter(function (f) { return clave && Buscador.exptesDe(f.e)[0] === clave; })[0] || null;
  }

  function filasEnHon(d, e) { var k = Buscador.exptesDe(e)[0]; return (k && d.enPlanilla && d.enPlanilla[k]) || []; }

  function pintarAltaHon(cont, d) {
    var caja = h('div'), lista = h('div', { class: 'man-lista' });
    var inp = h('input', { class: 'campo-form', type: 'search', autocomplete: 'off', placeholder: 'Expediente o deudor', 'aria-label': 'Expediente o deudor' });
    var elegir = function (f) {
      inp.value = f.e; lista.textContent = ''; caja.textContent = '';
      var area = h('div', { class: 'area-accion' });
      caja.appendChild(area);
      formAltaHon(area, f, d);
    };
    inp.addEventListener('input', function () {
      lista.textContent = ''; caja.textContent = '';
      var t = inp.value.trim();
      if (!t) return;
      Buscador.buscar(estado.indice, t, 6).forEach(function (r) {
        var f = estado.filas[r.i], ya = filasEnHon(d, f.e);
        lista.appendChild(h('button', { class: 'man-item', type: 'button', onclick: function () { elegir(f); } },
          h('b', { text: f.d }), h('span', { text: 'Expte. ' + f.e + ' · ' + (f.g || '') + (ya.length ? ' · ya está en HONORARIOS (fila ' + ya.join(', ') + ')' : '') })));
      });
    });
    cont.appendChild(h('div', { class: 'panel' },
      h('p', { class: 'ayuda chica', text: 'Buscá el juicio en el MAESTRO por expediente o deudor. Se agrega una fila nueva en HONORARIOS, en orden alfabético, con el deudor, la nominación, el expediente, el monto del juicio y el CUIT. Vos cargás el monto de honorarios (si ya lo sabés) y la primera línea del TRAMITE PENDIENTE.' }),
      inp, lista, caja));
    var faltan = crucesFaltan(d);
    if (!faltan.length) return;
    cont.appendChild(h('div', { class: 'anio' }, 'Sugeridos: en el MAESTRO y no en HONORARIOS', h('small', { text: String(faltan.length) })));
    faltan.forEach(function (x) {
      var area = h('div', { class: 'area-accion' }), fm = filaMaestro(x);
      cont.appendChild(h('div', { class: 'item-rev' }, h('b', { text: x.d }), h('div', { class: 'meta', text: 'Expte. ' + x.e }), h('div', { class: 'motivo', text: x.texto }),
        h('div', { class: 'botones-hon' },
          fm ? h('button', { class: 'btn primario', type: 'button', onclick: function () { formAltaHon(area, fm, d); } }, 'Agregar a HONORARIOS') : null,
          fm ? h('button', { class: 'btn', type: 'button', onclick: function () { verJuicio(x.e); } }, 'Ver juicio') : null),
        area));
    });
  }

  /** Datos del MAESTRO para revisar + monto de honorarios y primera línea del trámite; escribe con confirmación y PIN. */
  function formAltaHon(area, f, d) {
    if (area.dataset.tipo === 'alta') { area.textContent = ''; area.dataset.tipo = ''; return; }
    area.textContent = ''; area.dataset.tipo = 'alta';
    var ya = filasEnHon(d, f.e);
    var ult = Buscador.seguimiento(f.f).filter(function (x) { return x.fecha; })[0];
    var monto = h('input', { class: 'campo-form', inputmode: 'decimal', placeholder: 'Monto de honorarios (opcional)', 'aria-label': 'Monto de honorarios' });
    var texto = h('textarea', { class: 'campo-form', rows: '3', 'aria-label': 'Primera línea del TRAMITE PENDIENTE' });
    texto.value = 'SE CARGA EN HONORARIOS.' + (ult ? ' ÚLTIMO MOVIMIENTO (' + ult.fecha + '): ' + ult.texto.slice(0, 200) : '');
    var repetir = h('input', { type: 'checkbox' });
    var dato = function (k, v) { return h('div', { class: 'meta' }, h('b', { text: k + ': ' }), String(v || '—')); };
    var fo = h('form', { class: 'form-hon' },
      h('div', { class: 'ayuda chica', text: 'Datos del MAESTRO (fila ' + f.r + '):' }),
      dato('Demandado', f.d), dato('Nominación', Buscador.nominacion(f.n).texto), dato('Expediente', f.e), dato('Monto del juicio', importe(f.i)), dato('CUIT', cuit(f.c)), dato('Estado', f.g),
      ya.length ? h('div', { class: 'alerta' }, 'Este expediente ya está en HONORARIOS (fila ' + ya.join(', ') + '). ',
        h('label', null, repetir, ' Es otra regulación: agregar otra fila')) : null,
      h('label', { class: 'etiqueta', text: 'Monto de honorarios' }), monto,
      h('label', { class: 'etiqueta', text: 'TRAMITE PENDIENTE (se anota con la fecha de hoy)' }), texto,
      h('button', { class: 'btn primario', type: 'submit' }, 'Agregar a HONORARIOS'));
    fo.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (ya.length && !repetir.checked) { aviso('Ya está en HONORARIOS: si es otra regulación, marcá "agregar otra fila"'); return; }
      var t = texto.value.trim(), mh = monto.value.trim(), n = mh ? numeroAr(mh) : null;
      if (t.length < 3) { aviso('Escribí la primera línea del TRAMITE PENDIENTE'); return; }
      if (mh && !n) { aviso('El monto de honorarios no es válido'); return; }
      escribirHon({ a: 'honAlta', e: f.e, m: f.r, monto: n ? n.toFixed(2) : '', texto: t, repetir: repetir.checked },
        'Se agrega una fila nueva en HONORARIOS, en orden alfabético:\n\n' + f.d + '\nExpte. ' + f.e + ' · ' + Buscador.nominacion(f.n).texto +
        '\nMonto del juicio: ' + importe(f.i) + '\nHonorarios: ' + (n ? importe(n) : '(sin cargar)') + '\nCUIT: ' + cuit(f.c) +
        '\n\nTRAMITE PENDIENTE:\n- ' + isoADmy(hoyInput()) + ': ' + t.toUpperCase() + '\n\n¿Confirmás?', 'Agregado en HONORARIOS')
        .then(function (ok) { if (ok) { area.textContent = ''; area.dataset.tipo = ''; } });
    });
    area.appendChild(fo);
    monto.focus();
  }

  function formDatosPago(dp) {
    var campos = [['titular', 'Titular'], ['cuit', 'CUIT'], ['banco', 'Banco'], ['cuenta', 'Cuenta (Ej.: Cte. Cte. en $ N° …)'], ['cbu', 'CBU / CVU (22 números)'], ['alias', 'Alias']];
    var inputs = {};
    var f = h('form', { class: 'form-hon' }, h('div', { class: 'ayuda chica', text: 'Van en los mensajes de reclamo y en los pedidos de orden de pago. Se guardan en tu Google (protegidos por el PIN).' }),
      campos.map(function (c) { inputs[c[0]] = h('input', { class: 'campo-form', value: dp[c[0]] || '', placeholder: c[1], 'aria-label': c[1] }); return inputs[c[0]]; }),
      h('button', { class: 'btn primario', type: 'submit' }, 'Guardar datos'));
    f.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var b = { a: 'honDatosPago', pin: hon.pin };
      Object.keys(inputs).forEach(function (k) { b[k] = inputs[k].value; });
      apiPost(b).then(function () { hon.verDatosPago = false; aviso('Datos guardados'); cargarHonorarios(); }).catch(function (e) { aviso(traducirError(e)); });
    });
    return f;
  }

  var GRUPOS_SEMANA = [['CUOTA', 'Cuotas que vencen', true], ['PRIORIDAD', 'Prioridad: fondos embargados, orden de pago, fechas anotadas', true], ['RESTO', 'Resto de los pendientes (por monto)', false]];

  function pintarListadoSemanal(cont, d) {
    var L = d.listado;
    if (!L) return;
    var ant = L.anteriores || [];
    var inicio = ant.filter(function (a) { return a.lunes === L.lunes; })[0];
    var previa = ant.filter(function (a) { return a.lunes < L.lunes; })[0];
    var montoCobrado = L.cobrados.reduce(function (t, x) { return t + (x.cuota ? x.cuota.monto : (x.monto || 0)); }, 0);
    var pct = L.cantidad ? Math.round(L.tramitados / L.cantidad * 100) : 0;
    var cab = h('div', { class: 'panel panel-semana' },
      h('div', { class: 'fila-panel' }, h('h2', { text: 'Semana del ' + fechaIsoCorta(L.lunes) + ' al ' + fechaIsoCorta(L.domingo) }), h('b', { class: 'monto-grande', text: importe(L.total) })),
      h('div', { class: 'ayuda chica', text: L.cantidad + ' honorarios pendientes · salen de la lista solo cuando se cobran' }),
      h('div', { class: 'progreso', title: pct + '%' }, h('span', { style: 'width:' + pct + '%' })),
      h('div', { class: 'ayuda chica', text: 'Tramitados esta semana: ' + L.tramitados + ' de ' + L.cantidad + ' · Cobrados: ' + L.cobrados.length + (L.cobrados.length ? ' (' + importe(montoCobrado) + ')' : '') }),
      inicio || previa ? h('div', { class: 'ayuda chica', text: (inicio ? 'Al empezar la semana: ' + inicio.pendientes + ' (' + importe(inicio.saldo) + '). ' : '') +
        (previa ? 'Semana anterior: ' + previa.pendientes + ' pendientes' + (inicio ? (inicio.pendientes < previa.pendientes ? ' → la lista se achicó en ' + (previa.pendientes - inicio.pendientes) + '.' : ' → la lista NO se achicó.') : '.') : '') }) : null,
      h('div', { class: 'botones-hon' },
        h('button', { class: 'btn', type: 'button', onclick: function () { Impresion.semanal(L, filtro); } }, iconoImpresora(), 'Imprimir listado'),
        ant[0] && ant[0].pdf ? h('a', { class: 'btn', href: ant[0].pdf, target: '_blank', rel: 'noopener' }, 'PDF del domingo ↗') : null));
    cont.appendChild(cab);

    // Filtro por color de la planilla (fucsia = trámite reciente)
    var todos = [].concat(L.grupos.CUOTA, L.grupos.PRIORIDAD, L.grupos.RESTO), colores = {};
    todos.forEach(function (x) { if (x.color) colores[x.color] = (colores[x.color] || 0) + 1; });
    var filtro = function (x) { return !hon.soloColor || x.color === hon.soloColor; };
    var lc = Object.keys(colores).sort(function (a, b) { return colores[b] - colores[a]; });
    if (lc.length) {
      var segC = h('div', { class: 'seg' }, h('button', { type: 'button', class: hon.soloColor ? '' : 'activo', onclick: function () { hon.soloColor = ''; pintarHonorarios(); } }, 'Todos (' + todos.length + ')'));
      lc.forEach(function (c) {
        var nom = (todos.filter(function (x) { return x.color === c; })[0] || {}).colorNombre || 'color';
        segC.appendChild(h('button', { type: 'button', class: hon.soloColor === c ? 'activo' : '', onclick: function () { hon.soloColor = c; pintarHonorarios(); } },
          h('span', { class: 'punto', style: 'background:' + c }), ' ' + nom + ' (' + colores[c] + ')'));
      });
      cont.appendChild(segC);
    }
    GRUPOS_SEMANA.forEach(function (g) {
      var lista = L.grupos[g[0]].filter(filtro);
      if (!lista.length) return;
      hon.abiertos = hon.abiertos || {};
      var abierto = g[0] in hon.abiertos ? hon.abiertos[g[0]] : g[2];
      var det = h('details', { class: 'grupo', open: abierto }, h('summary', { text: g[1] + ' (' + lista.length + ' · ' + importe(lista.reduce(function (t, x) { return t + (x.saldo || 0); }, 0)) + ')' }));
      det.addEventListener('toggle', function () { hon.abiertos[g[0]] = det.open; });
      lista.forEach(function (x) { det.appendChild(tarjetaSemana(x, d)); });
      cont.appendChild(det);
    });
    if (L.cobrados.length) {
      var dc = h('details', { class: 'grupo' }, h('summary', { text: 'Cobrados esta semana (' + L.cobrados.length + ')' }));
      L.cobrados.forEach(function (x) {
        dc.appendChild(h('div', { class: 'item-rev cobrado-sem' }, h('b', { text: '✓ ' + x.d }),
          h('div', { class: 'meta', text: 'Expte. ' + x.e + ' · ' + (x.cuota ? 'cuota ' + x.cuota.n + '/' + x.cuota.de + ' · ' + importe(x.cuota.monto) : importe(x.monto)) })));
      });
      cont.appendChild(dc);
    }
  }

  function tarjetaSemana(x, d) {
    var area = h('div', { class: 'area-accion' });
    var card = h('div', { class: 'item-rev' + (x.tramitado ? ' tramitado' : ''), style: x.color ? 'border-left:6px solid ' + x.color : null },
      h('div', { class: 'fila-panel' }, h('b', { text: x.d }), h('span', { class: 'monto', text: importe(x.saldo != null ? x.saldo : x.monto) })),
      h('div', { class: 'meta' }, 'Expte. ' + x.e + (x.n ? ' · ' + x.n : '') + ' ', x.tramitado ? h('span', { class: 'chip-tipo', text: 'TRAMITADO ESTA SEMANA' }) : null),
      x.motivo ? h('div', { class: 'motivo', text: x.motivo }) : null,
      x.plan ? h('div', { class: 'meta', text: 'Plan: ' + x.plan.cantidad + ' cuotas de ' + importe(x.plan.monto) + ' · pagadas ' + x.plan.pagadas + (x.plan.proximo ? ' · próxima ' + fechaIso(x.plan.proximo) : '') }) : null,
      h('div', { class: 'motivo tranquilo', text: x.ult ? 'Último: ' + fechaIso(x.ult.fecha) + ' (' + diasTexto(diasDesdeIso(x.ult.fecha)) + ') · ' + x.ult.texto : 'Sin movimientos con fecha' }),
      x.paso ? h('div', { class: 'paso', text: '→ Tu próximo paso: ' + x.paso.texto }) : null,
      (x.comprobantes || []).length ? h('div', { class: 'comprobantes-cobro' }, enlacesComprobantes(x)) : null,
      h('div', { class: 'botones-hon' },
        h('button', { class: 'btn', type: 'button', onclick: function () { accion(area, 'anotar', x, d); } }, 'Anotar'),
        h('button', { class: 'btn', type: 'button', onclick: function () { accion(area, 'reclamar', x, d); } }, 'Reclamar'),
        h('button', { class: 'btn', type: 'button', onclick: function () { accion(area, x.plan ? 'cuota' : 'cobro', x, d); } }, x.plan ? 'Cobrar cuota' : 'Cobro'),
        x.plan ? null : h('button', { class: 'btn', type: 'button', onclick: function () { accion(area, 'plan', x, d); } }, 'Cuotas'),
        h('button', { class: 'btn', type: 'button', onclick: function () { accion(area, 'comprobante', x, d); } }, 'Comprobante'),
        h('button', { class: 'btn', type: 'button', onclick: function () { accion(area, 'formulario', x, d); } }, 'Formulario RH'),
        h('button', { class: 'btn', type: 'button', onclick: function () { accion(area, 'escrito', x, d); } }, 'Escrito'),
        linkHon(x.r, 'Fila ↗')),
      area);
    return card;
  }

  function hoyInput() { var t = new Date(); return t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2); }
  function isoADmy(i) { return i ? i.slice(8, 10) + '/' + i.slice(5, 7) + '/' + i.slice(0, 4) : ''; }

  /** Escribe en HONORARIOS (con confirmación) y recarga la pestaña. */
  function escribirHon(cuerpo, pregunta, ok) {
    if (!confirm(pregunta)) return Promise.resolve(false);
    cuerpo.pin = hon.pin;
    return apiPost(cuerpo).then(function (r) { aviso(ok + (r.linea ? ': ' + r.linea : '')); cargarHonorarios(); return true; })
      .catch(function (e) { aviso('No se pudo: ' + traducirError(e)); return false; });
  }

  function mensajeReclamo(x, dp) {
    var l = ['Estimados: me comunico por los honorarios regulados en el juicio "PROVINCIA DE TUCUMÁN –D.G.R.– c/ ' + x.d + ' s/ Ejecución Fiscal", Expte. N° ' + x.e + (x.n ? ' (' + x.n + ')' : '') + '.',
             'El importe a abonar es de ' + importe(x.plan ? x.plan.monto : (x.saldo != null ? x.saldo : x.monto)) + (x.plan ? ' (cuota ' + (x.plan.pagadas + 1) + ' de ' + x.plan.cantidad + ')' : '') + '.'];
    if (dp.cbu || dp.alias) {
      l.push('', 'Datos para la transferencia:');
      if (dp.titular) l.push('Titular: ' + dp.titular);
      if (dp.cuit) l.push('CUIT: ' + dp.cuit);
      if (dp.banco) l.push('Banco: ' + dp.banco);
      if (dp.cbu) l.push('CBU/CVU: ' + dp.cbu);
      if (dp.alias) l.push('Alias: ' + dp.alias);
    }
    l.push('', 'Una vez realizado el pago, les pido que me envíen el comprobante para emitir la factura. Quedo a disposición.', '', 'Dr. Carlos E. Arias', 'Apoderado Fiscal – DGR Tucumán – Mat. 4831');
    return l.join('\n');
  }

  function accion(area, tipo, x, d) {
    if (area.dataset.tipo === tipo) { area.textContent = ''; area.dataset.tipo = ''; return; }
    area.textContent = ''; area.dataset.tipo = tipo;
    var base = { r: x.r, e: x.e };
    function form(hijos, alEnviar) {
      var f = h('form', { class: 'form-hon' }, hijos);
      f.addEventListener('submit', function (ev) { ev.preventDefault(); alEnviar(); });
      area.appendChild(f);
      var primero = f.querySelector('input,textarea,select'); if (primero) setTimeout(function () { primero.focus(); }, 50);
    }
    if (tipo === 'anotar') {
      var ta = h('textarea', { class: 'campo-form', rows: '2', placeholder: 'Qué hiciste hoy (se anota con la fecha de hoy)' });
      var rapidos = ['LE MANDÉ MSJ RECLAMANDO HONORARIOS', 'PIDO ORDEN DE PAGO', 'ACTUALIZO PLANILLA POR HONORARIOS', 'PRESENTO EN EL REGISTRO DE HONORARIOS', 'PIDO EMBARGO POR HONORARIOS'];
      form([ta, h('div', { class: 'seg' }, rapidos.map(function (t) { return h('button', { type: 'button', onclick: function () { ta.value = t; } }, t); })),
            h('button', { class: 'btn primario', type: 'submit' }, 'Anotar en HONORARIOS')], function () {
        escribirHon(Object.assign({ a: 'honAnotar', texto: ta.value }, base), 'Se agrega en HONORARIOS (fila ' + x.r + '):\n\n- ' + isoADmy(hoyInput()) + ': ' + ta.value.toUpperCase(), 'Anotado');
      });
    } else if (tipo === 'reclamar') {
      var dp = d.datosPago || {}, msg = mensajeReclamo(x, dp);
      var mail = (String(x.contacto || '').match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/) || [])[0];
      var wa = 'https://wa.me/' + (x.telefono ? '549' + x.telefono : '') + '?text=' + encodeURIComponent(msg);
      var anotarTras = function (t) {
        area.appendChild(h('div', { class: 'form-hon' }, h('div', { class: 'ayuda chica', text: '¿Lo mandaste? Anotalo en HONORARIOS:' }),
          h('button', { class: 'btn primario', type: 'button', onclick: function () { escribirHon(Object.assign({ a: 'honAnotar', texto: t }, base), 'Se agrega en HONORARIOS:\n\n- ' + isoADmy(hoyInput()) + ': ' + t, 'Anotado'); } }, 'Anotar: ' + t)));
      };
      area.appendChild(h('div', { class: 'form-hon' },
        !dp.cbu && !dp.alias ? h('div', { class: 'alerta', text: 'Todavía no cargaste tus datos para transferencia (botón "Datos para transferencia", arriba).' }) : null,
        h('pre', { class: 'msg-reclamo', text: msg }),
        h('div', { class: 'botones-hon' },
          h('a', { class: 'btn primario', href: wa, target: '_blank', rel: 'noopener', onclick: function () { anotarTras('LE MANDÉ WHATSAPP' + (x.telefono ? ' AL ' + x.telefono : '') + ' RECLAMANDO HONORARIOS: ' + importe(x.saldo != null ? x.saldo : x.monto)); } }, 'WhatsApp' + (x.telefono ? '' : ' (elegís el contacto)')),
          h('a', { class: 'btn', href: 'mailto:' + (mail || '') + '?subject=' + encodeURIComponent('Honorarios – Expte. ' + x.e + ' – ' + x.d) + '&body=' + encodeURIComponent(msg),
                   onclick: function () { anotarTras('LE MANDÉ MAIL' + (mail ? ' A ' + mail : '') + ' RECLAMANDO HONORARIOS: ' + importe(x.saldo != null ? x.saldo : x.monto)); } }, 'Mail' + (mail ? ' a ' + mail : '')),
          h('button', { class: 'btn', type: 'button', onclick: function () { copiar(msg, 'Mensaje copiado'); } }, 'Copiar'))));
    } else if (tipo === 'cobro' || tipo === 'cuota') {
      var fe = h('input', { class: 'campo-form', type: 'date', value: hoyInput(), 'aria-label': 'Fecha de pago' });
      var mo = h('select', { class: 'campo-form', 'aria-label': 'Modo de pago' }, h('option', { value: '', text: 'Modo de pago…' }), (d.modosPago || []).map(function (m) { return h('option', { value: m, text: m }); }));
      var fa = h('input', { class: 'campo-form', placeholder: 'Factura / recibo (opcional)', 'aria-label': 'Factura' });
      var comp = camposComprobante();
      var cuotaTxt = x.plan ? 'cuota ' + (x.plan.pagadas + 1) + ' de ' + x.plan.cantidad + ' (' + importe(x.plan.monto) + ')' : '';
      form([h('div', { class: 'ayuda chica', text: tipo === 'cuota' ? 'Cobro de la ' + cuotaTxt + '.' + (x.plan.pagadas + 1 === x.plan.cantidad ? ' Es la última: la fila queda cobrada (amarilla).' : ' Sale de la lista hasta la semana del próximo vencimiento.')
                                                      : 'Se completa FECHA DE PAGO, MODO y FACTURA, y la fila se pinta de amarillo.' }), fe, mo, fa, comp.nodo,
            h('button', { class: 'btn primario', type: 'submit' }, tipo === 'cuota' ? 'Registrar cobro de la cuota' : 'Registrar cobro')], function () {
        if (!mo.value) { aviso('Elegí el modo de pago'); return; }
        var arch = comp.archivo.files[0];
        escribirHon(Object.assign({ a: tipo === 'cuota' ? 'honCuota' : 'honCobro', fecha: isoADmy(fe.value), modo: mo.value, factura: fa.value }, base),
          (tipo === 'cuota' ? '¿Registrar el cobro de la ' + cuotaTxt : '¿Registrar el cobro de ' + importe(x.saldo != null ? x.saldo : x.monto)) + ' de ' + x.d + ' (' + x.e + ')?\n\nFecha: ' + isoADmy(fe.value) + ' · ' + mo.value + (fa.value ? ' · Factura ' + fa.value : '') +
          (arch ? '\n\nY se guarda el comprobante (' + comp.tipo.options[comp.tipo.selectedIndex].text.toLowerCase() + ') en la columna AGREGAR FACTURA/CARTA DE PAGO.' : ''), 'Cobro registrado')
          .then(function (ok) { if (ok && arch) subirComprobante(x, comp.tipo.value, fa.value, arch); });
      });
    } else if (tipo === 'plan') {
      var n = h('input', { class: 'campo-form', type: 'number', min: '2', max: '36', value: '3', 'aria-label': 'Cantidad de cuotas' });
      var mc = h('input', { class: 'campo-form', type: 'number', step: '0.01', 'aria-label': 'Monto de cada cuota' });
      var pr = h('input', { class: 'campo-form', type: 'date', value: hoyInput(), 'aria-label': 'Vencimiento de la primera cuota' });
      var calc = function () { if (x.saldo) mc.value = (Math.round(x.saldo / Math.max(2, Number(n.value) || 2) * 100) / 100).toFixed(2); };
      n.addEventListener('input', calc); calc();
      form([h('div', { class: 'ayuda chica', text: 'Plan de pago de los honorarios: cantidad de cuotas, monto de cada una y vencimiento de la primera (las demás, el mismo día de cada mes).' }),
            h('label', { class: 'etiqueta', text: 'Cuotas' }), n, h('label', { class: 'etiqueta', text: 'Monto de cada cuota' }), mc, h('label', { class: 'etiqueta', text: '1ª cuota vence' }), pr,
            h('button', { class: 'btn primario', type: 'submit' }, 'Guardar plan de cuotas')], function () {
        escribirHon(Object.assign({ a: 'honPlanCuotas', cantidad: n.value, monto: mc.value, primera: isoADmy(pr.value) }, base),
          'Plan de ' + n.value + ' cuotas de ' + importe(Number(mc.value)) + ', 1ª el ' + isoADmy(pr.value) + ', para ' + x.d + ' (' + x.e + '). ¿Confirmás?', 'Plan guardado');
      });
    } else if (tipo === 'comprobante') {
      pintarComprobante(area, x, d, form);
    } else if (tipo === 'subir') {
      var cc = camposComprobante(true);
      form([h('div', { class: 'ayuda chica', text: 'Factura, recibo o carta de pago (PDF o foto). Se guarda en el Drive y queda como enlace en la columna AGREGAR FACTURA/CARTA DE PAGO de HONORARIOS: tocándolo se abre.' }),
            cc.nodo, h('button', { class: 'btn primario', type: 'submit' }, 'Guardar comprobante')], function () {
        var a = cc.archivo.files[0];
        if (!a) { aviso('Elegí el archivo'); return; }
        var deJuicios = [x.e].concat((x.otros || []).map(function (o) { return o.e; })).join(', ');
        if (!confirm('¿Guardar ' + cc.tipo.options[cc.tipo.selectedIndex].text.toLowerCase() + (cc.numero.value ? ' ' + cc.numero.value : '') + ' de ' + x.d + ' (' + deJuicios + ')?\n\nArchivo: ' + a.name +
                     ((x.otros || []).length ? '\n\nQueda enlazado en la fila de HONORARIOS de cada uno de esos juicios.' : ''))) return;
        area.textContent = ''; area.dataset.tipo = '';
        subirComprobante(x, cc.tipo.value, cc.numero.value, a);
      });
    } else if (tipo === 'formulario') {
      formularioRH(area, x);
    } else if (tipo === 'escrito') {
      area.appendChild(formEscritoHon({ e: x.e, d: x.d, r: x.r, saldo: x.saldo != null ? x.saldo : x.monto }));
    }
  }

  // ───────── Comprobantes de pago: columna AGREGAR FACTURA/CARTA DE PAGO de HONORARIOS ─────────
  // Generar carta de pago o recibo, o emitir la factura en ARCA (pedido de Carlos, 04/11/2026, punto 3; textos en comprobantes.js).
  var MODOS_COMPROBANTE = [['CARTA', 'Carta de pago'], ['RECIBO', 'Recibo'], ['FACTURA', 'Factura (ARCA)'], ['SUBIR', 'Subir un archivo']];

  function pintarComprobante(area, x, d, form) {
    var caja = h('div'), botones = {};
    var elegir = function (modo) {
      Object.keys(botones).forEach(function (k) { botones[k].className = k === modo ? 'activo' : ''; });
      caja.textContent = '';
      if (modo === 'SUBIR') { var tmp = h('div'); accion(tmp, 'subir', x, d); caja.appendChild(tmp); }
      else if (modo === 'FACTURA') caja.appendChild(panelFactura(x));
      else caja.appendChild(formComprobante(modo, x));
    };
    area.appendChild(h('div', { class: 'form-hon' },
      h('div', { class: 'ayuda chica', text: 'La carta de pago y el recibo se generan en PDF (con tu firma y sello) y quedan enlazados en la columna AGREGAR FACTURA/CARTA DE PAGO. La factura la emitís en ARCA y después la subís.' }),
      h('div', { class: 'seg' }, MODOS_COMPROBANTE.map(function (m) { return (botones[m[0]] = h('button', { type: 'button', onclick: function () { elegir(m[0]); } }, m[1])); }))));
    area.appendChild(caja);
  }

  /** Datos del comprobante que salen del juicio: CUIT del MAESTRO, saldo o cuota, nominación. */
  function datosBaseComprobante(x) {
    var k = Buscador.exptesDe(x.e)[0], fm = estado.filas.filter(function (f) { return Buscador.exptesDe(f.e)[0] === k; })[0];
    return { demandado: x.d, exptes: x.e, nom: x.n || (fm && fm.n) || '', documento: fm && fm.c ? String(fm.c).replace(/\D/g, '') : '',
             honorarios: x.plan ? x.plan.monto : (x.saldo != null ? x.saldo : x.monto) };
  }

  function formComprobante(tipo, x) {
    var b = datosBaseComprobante(x), editado = null;
    var campo = function (etq, attrs) { var i = h('input', Object.assign({ class: 'campo-form', 'aria-label': etq }, attrs || {})); return { i: i, nodo: h('div', { class: 'campo-rh' }, h('label', { class: 'etiqueta', text: etq }), i) }; };
    var pagador = campo('Quién paga (vacío = el demandado)', { placeholder: x.d });
    var trato = h('select', { class: 'campo-form', 'aria-label': 'Trato' }, [['SR', 'el Sr.'], ['SRA', 'la Sra.'], ['EMPRESA', 'empresa (sin Sr./Sra.)']].map(function (t) { return h('option', { value: t[0], text: t[1] }); }));
    var docu = campo(tipo === 'CARTA' ? 'CUIT (optativo)' : 'CUIT o DNI (optativo)', { inputmode: 'numeric', value: b.documento });
    var exptes = campo('Expediente (si son varios del mismo deudor: 19633/24; 7133/25)', { value: b.exptes });
    var jz = Comprobantes.juzgado(b.nom), juz = campo('Juzgado: Cobros y Apremios de la…', { value: jz, placeholder: 'I° Nominación' });
    var honor = campo(tipo === 'RECIBO' ? 'Honorarios cobrados ($)' : 'Honorarios ($)', { inputmode: 'decimal', value: b.honorarios ? String(b.honorarios).replace('.', ',') : '' });
    var apo = campo('Aportes previsionales ($, optativo)', { inputmode: 'decimal' });
    var conMontos = h('input', { type: 'checkbox' });
    var concepto = h('select', { class: 'campo-form', 'aria-label': 'Concepto' }, [['TOTAL', 'Pago total'], ['CUENTA', 'Pago a cuenta'], ['CUOTA', 'Pago de una cuota']].map(function (t) { return h('option', { value: t[0], text: t[1] }); }));
    var cuotaN = campo('Cuota N°', { type: 'number', min: '1', value: x.plan ? String(x.plan.pagadas + 1) : '' }), cuotaDe = campo('de', { type: 'number', min: '1', value: x.plan ? String(x.plan.cantidad) : '' });
    var fecha = campo('Fecha del recibo', { type: 'date', value: hoyInput() });
    var firma = h('input', { type: 'checkbox', checked: true });
    if (x.plan) concepto.value = 'CUOTA';
    // El trato sigue al nombre (empresa: sin "Sr.") hasta que Carlos lo cambie a mano.
    var tratoManual = false;
    trato.value = Comprobantes.tratoPorNombre(x.d);
    trato.addEventListener('change', function () { tratoManual = true; });
    pagador.i.addEventListener('input', function () { if (!tratoManual) trato.value = Comprobantes.tratoPorNombre(pagador.i.value || x.d); });
    var vista = h('div', { class: 'vista-modelo', 'aria-live': 'polite' });
    var datos = function () {
      return { demandado: x.d, pagador: pagador.i.value, trato: trato.value, documento: docu.i.value.trim(), exptes: exptes.i.value, juzgado: juz.i.value.trim(),
               honorarios: honor.i.value, aportes: apo.i.value, conMontos: conMontos.checked, concepto: concepto.value,
               cuota: { n: cuotaN.i.value, de: cuotaDe.i.value }, fecha: fecha.i.value };
    };
    var armado = function () { return Comprobantes.armar(tipo, datos()); };
    var pintarVista = function () {
      vista.textContent = '';
      cuotaN.nodo.hidden = cuotaDe.nodo.hidden = concepto.value !== 'CUOTA';
      if (editado) {
        var ta = h('textarea', { class: 'campo-form', rows: '10', 'aria-label': 'Texto del comprobante' });
        ta.value = editado.join('\n\n');
        ta.addEventListener('input', function () { editado = ta.value.split(/\n\s*\n/).map(function (p) { return p.trim(); }).filter(String); });
        vista.appendChild(h('div', { class: 'ayuda chica', text: 'Texto editado (solo para este comprobante). Un renglón en blanco separa los párrafos.' }));
        vista.appendChild(ta);
        vista.appendChild(h('button', { class: 'btn chico', type: 'button', onclick: function () { editado = null; pintarVista(); } }, 'Volver al texto del modelo'));
        return;
      }
      var r = armado();
      if (!r.ok) { vista.appendChild(h('div', { class: 'error', text: r.error })); return; }
      vista.appendChild(h('div', { class: 'ayuda chica', text: 'Así queda:' }));
      if (r.titulo) vista.appendChild(h('b', { text: r.titulo }));
      r.parrafos.forEach(function (p, i) {
        // Las negritas como en el PDF (solo en el primer párrafo).
        var partes = [], desde = 0;
        (i === 0 ? Comprobantes.tramosNegrita(p, r.negritas) : []).forEach(function (t) { partes.push(p.slice(desde, t[0]), h('b', { text: p.slice(t[0], t[1]) })); desde = t[1]; });
        partes.push(p.slice(desde));
        vista.appendChild(h('p', null, partes));
      });
      vista.appendChild(h('button', { class: 'btn chico', type: 'button', onclick: function () { editado = armado().parrafos.slice(); pintarVista(); } }, 'Editar el texto'));
    };
    var f = h('form', { class: 'form-hon' },
      pagador.nodo, h('div', { class: 'campo-rh' }, h('label', { class: 'etiqueta', text: 'Trato' }), trato), docu.nodo, exptes.nodo, juz.nodo,
      tipo === 'CARTA' ? h('label', { class: 'casilla' }, conMontos, ' Con montos ("cancelación total y definitiva… por un monto de…")') : null,
      tipo === 'RECIBO' ? h('div', { class: 'campo-rh' }, h('label', { class: 'etiqueta', text: 'Concepto' }), concepto) : null,
      tipo === 'RECIBO' ? h('div', { style: 'display:flex;gap:8px' }, cuotaN.nodo, cuotaDe.nodo) : null,
      honor.nodo, apo.nodo, tipo === 'RECIBO' ? fecha.nodo : null,
      h('label', { class: 'casilla' }, firma, ' Con mi firma y sello escaneados'),
      vista, h('button', { class: 'btn primario', type: 'submit' }, tipo === 'CARTA' ? 'Generar carta de pago' : 'Generar recibo'));
    f.addEventListener('input', function (ev) { if (!vista.contains(ev.target)) pintarVista(); });
    f.addEventListener('change', function (ev) { if (!vista.contains(ev.target)) pintarVista(); });
    f.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var r = armado();
      if (!r.ok) { aviso(r.error); return; }
      var nombre = tipo === 'CARTA' ? 'la carta de pago' : 'el recibo';
      if (!confirm('¿Generar ' + nombre + ' de ' + x.d + ' (' + x.e + ')?\n\nSe guarda en el Drive (COMPROBANTES DE PAGO) y queda enlazado en la columna AGREGAR FACTURA/CARTA DE PAGO de HONORARIOS (fila ' + x.r + ').')) return;
      var btn = f.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Generando…';
      apiPost({ a: 'honGenComprobante', pin: hon.pin, r: x.r, e: x.e, tipo: tipo, datos: datos(), parrafos: editado, firma: firma.checked }).then(function (res) {
        if (!res.ok) throw new Error(res.error || (res.faltan ? 'Falta completar: ' + res.faltan.join(', ') : 'No se pudo'));
        f.replaceWith(h('div', { class: 'panel caja-ok' }, h('b', { text: 'Listo: ' + res.nombre }),
          h('div', { class: 'ayuda chica', style: 'color:inherit', text: 'En HONORARIOS: ' + res.celda }),
          h('div', { class: 'botones-hon' }, h('a', { class: 'btn primario', href: res.url, target: '_blank', rel: 'noopener' }, 'Abrir el PDF ↗'))));
        cargarHonorarios(true);
      }).catch(function (e) { btn.disabled = false; btn.textContent = 'Generar de nuevo'; aviso('No se pudo: ' + traducirError(e)); });
    });
    pintarVista();
    return f;
  }

  /** Nombre sin tildes, puntos ni espacios: para reconocer al mismo deudor en otras filas de HONORARIOS. */
  function claveDeudor(n) { return String(n || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]/g, ''); }
  function cuitDe(e) { var k = Buscador.exptesDe(e)[0], fm = estado.filas.filter(function (f) { return k && Buscador.exptesDe(f.e)[0] === k; })[0]; return fm && fm.c ? String(fm.c).replace(/\D/g, '') : ''; }

  /** Las otras filas de HONORARIOS del mismo deudor (mismo nombre o mismo CUIT), para facturar varios juicios juntos. */
  function otrosJuiciosDeudor(x) {
    var nombre = claveDeudor(x.d), cuit = cuitDe(x.e), vistos = {};
    vistos[Buscador.exptesDe(x.e)[0]] = true;
    return filasHon(hon.datos).items.filter(function (j) {
      var k = Buscador.exptesDe(j.e)[0];
      if (!k || vistos[k] || j.r === x.r) return false;
      var igual = (nombre && claveDeudor(j.d) === nombre) || (cuit && cuitDe(j.e) === cuit);
      if (igual) vistos[k] = true;
      return igual;
    });
  }

  /**
   * Factura C en ARCA: la emite Carlos; acá están los datos para copiar y después se sube el PDF.
   * Una factura puede cubrir varios juicios del mismo deudor (pedido de Carlos, 12/11/2026): se marcan abajo, el importe se suma solo,
   * cada juicio lleva su nominación en el texto y el PDF queda enlazado en la fila de cada uno.
   */
  function panelFactura(x) {
    var b = datosBaseComprobante(x), fd = Comprobantes.datosFactura(b);
    var fila = function (etq, valor) {
      return h('div', { class: 'dato-factura' }, h('span', { class: 'etiqueta', text: etq }), h('b', { text: valor || '—' }),
        valor ? h('button', { class: 'btn chico', type: 'button', onclick: function () { copiar(valor, etq + ' copiado'); } }, 'Copiar') : h('span'));
    };
    var area = h('div'), texto = h('div', { class: 'texto-factura', 'aria-live': 'polite' }), cajaImporte = h('div');
    var vd = (function () { var i = h('input', { class: 'campo-form', 'aria-label': 'Demandado', value: fd.variables.demandado || '', placeholder: '[***]' }); return { i: i, nodo: h('div', { class: 'campo-rh' }, h('label', { class: 'etiqueta', text: 'Demandado' }), i) }; })();
    var juicios = [];   // { j, marcado, nom, cen, ex, imp }

    // Un renglón por juicio: expediente, nominación, centro e importe (se corrigen acá; cada factura arranca de nuevo de la planilla).
    var renglon = function (j, fijo) {
      var bj = datosBaseComprobante(j), pn = Comprobantes.partesNominacion(bj.nom);
      var r = { j: j, marcado: h('input', { type: 'checkbox', 'aria-label': 'Incluir ' + j.e }) };
      r.marcado.checked = !!fijo; r.marcado.disabled = !!fijo;
      r.ex = h('input', { class: 'campo-form', 'aria-label': 'Expediente', value: Comprobantes.listaExptes(j.e).join('; ') || j.e, placeholder: '[***]' });
      r.nom = h('select', { class: 'campo-form', 'aria-label': 'Nominación' }, [['I°', 'I°'], ['II°', 'II°'], ['', '[***]']].map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
      r.cen = h('select', { class: 'campo-form', 'aria-label': 'Centro judicial' }, ['CAPITAL', 'CONCEPCION'].map(function (o) { return h('option', { value: o, text: o }); }));
      r.nom.value = pn.nominacion; r.cen.value = pn.centro;
      r.imp = h('input', { class: 'campo-form', 'aria-label': 'Importe de ' + j.e, inputmode: 'decimal', placeholder: '$', value: Comprobantes.monto(bj.honorarios) ? Comprobantes.pesos(Comprobantes.monto(bj.honorarios)).replace('$', '') : '' });
      [r.marcado, r.ex, r.nom, r.cen, r.imp].forEach(function (el) { el.addEventListener('input', pintar); el.addEventListener('change', pintar); });
      r.nodo = h('div', { class: 'juicio-factura' + (fijo ? ' fijo' : '') },
        h('label', { class: 'juicio-factura-cab' }, r.marcado, h('b', { text: j.e }), h('span', { class: 'ayuda chica', text: (j.d || '') + (j.r ? ' · fila ' + j.r : '') })),
        h('div', { class: 'juicio-factura-campos' },
          h('div', { class: 'campo-rh' }, h('label', { class: 'etiqueta', text: 'Expediente' }), r.ex),
          h('div', { class: 'campo-rh' }, h('label', { class: 'etiqueta', text: 'Nominación' }), r.nom),
          h('div', { class: 'campo-rh' }, h('label', { class: 'etiqueta', text: 'Centro' }), r.cen),
          h('div', { class: 'campo-rh' }, h('label', { class: 'etiqueta', text: 'Importe ($)' }), r.imp)));
      juicios.push(r);
      return r.nodo;
    };
    var marcados = function () { return juicios.filter(function (r) { return r.marcado.checked; }); };
    var armarTexto = function () {
      return Comprobantes.textoFactura({ demandado: vd.i.value, juicios: marcados().map(function (r) { return { nominacion: r.nom.value, centro: r.cen.value, exptes: r.ex.value }; }) });
    };
    var total = function () { return Comprobantes.sumaFactura(marcados().map(function (r) { return { importe: r.imp.value }; })); };
    function pintar() {
      texto.textContent = armarTexto();
      var t = total(), n = marcados().length;
      cajaImporte.textContent = '';
      cajaImporte.appendChild(fila('Importe' + (n > 1 ? ' (suma de los ' + n + ' juicios)' : ''), t ? Comprobantes.pesos(t).replace('$', '') : ''));
      if (!t) cajaImporte.appendChild(h('div', { class: 'ayuda chica', text: 'Falta el importe de algún juicio marcado.' }));
    }

    var lista = h('div', { class: 'juicios-factura' }, renglon(x, true));
    var otros = otrosJuiciosDeudor(x);
    otros.forEach(function (j) { lista.appendChild(renglon(j, false)); });
    // Otro juicio que no apareció solo (nombre escrito distinto en la planilla): se busca en HONORARIOS.
    var busca = h('input', { class: 'campo-form', type: 'search', autocomplete: 'off', placeholder: 'Agregar otro juicio: expediente, deudor o CUIT', 'aria-label': 'Agregar otro juicio a la factura' });
    var res = h('div');
    busca.addEventListener('input', function () {
      res.textContent = '';
      var t = busca.value.trim();
      if (t.length < 3) return;
      var ya = juicios.map(function (r) { return r.j.r; });
      buscarHon(hon.datos, t).filter(function (j) { return ya.indexOf(j.r) < 0; }).slice(0, 6).forEach(function (j) {
        res.appendChild(h('button', { class: 'man-item', type: 'button', onclick: function () {
          lista.appendChild(renglon(j, false)); juicios[juicios.length - 1].marcado.checked = true;
          busca.value = ''; res.textContent = ''; pintar();
        } }, h('b', { text: j.e }), ' ' + (j.d || '')));
      });
    });
    vd.i.addEventListener('input', pintar);
    pintar();

    var subir = function () {
      var m = marcados(), faltan = m.filter(function (r) { return !r.j.r; });
      if (faltan.length) { aviso('Sin fila en HONORARIOS: ' + faltan.map(function (r) { return r.j.e; }).join(', ')); return; }
      area.textContent = '';
      var t = h('div');
      accion(t, 'subir', Object.assign({}, x, { otros: m.filter(function (r) { return r.j.r !== x.r; }).map(function (r) { return { r: r.j.r, e: r.j.e }; }) }), hon.datos);
      area.appendChild(t);
      var sel = t.querySelector('select'); if (sel) sel.value = 'FACTURA';
    };
    var bloqueTexto = h('div', { class: 'campo-rh' },
      h('label', { class: 'etiqueta', text: 'Texto para la descripción de la factura' }), vd.nodo,
      h('label', { class: 'etiqueta', text: 'Juicios de esta factura' }),
      h('div', { class: 'ayuda chica', text: otros.length ? 'Marcá los otros juicios del mismo deudor que cubre esta factura.' : 'No hay otros juicios de este deudor en HONORARIOS. Si cubre otro, buscalo abajo.' }),
      lista, busca, res, texto,
      h('div', { class: 'botones-hon' }, h('button', { class: 'btn primario', type: 'button', onclick: function () {
        var t = armarTexto();
        if (/\[\*\*\*\]/.test(t) && !confirm('Al texto le falta completar [***]. ¿Copiarlo igual?')) return;
        copiar(t, 'Texto de la factura copiado');
      } }, 'Copiar el texto')));
    return h('div', { class: 'form-hon' },
      h('div', { class: 'ayuda chica', text: '1) Entrá a ARCA con tu clave fiscal → "Comprobantes en línea" → Factura C (Concepto: Servicios). 2) Copiá estos datos. 3) Bajá el PDF y subilo acá: queda en FACTURAS ' + new Date().getFullYear() + ' y enlazado en HONORARIOS (en la fila de cada juicio marcado).' }),
      fila('Receptor', fd.receptor), fila('CUIT / DNI', fd.documento), bloqueTexto, cajaImporte,
      h('div', { class: 'botones-hon' },
        h('a', { class: 'btn primario', href: Comprobantes.ARCA, target: '_blank', rel: 'noopener' }, 'Abrir ARCA ↗'),
        h('button', { class: 'btn', type: 'button', onclick: subir }, 'Ya la emití: subir el PDF')),
      area);
  }

  var TIPOS_COMPROBANTE = [['FACTURA', 'Factura'], ['RECIBO', 'Recibo'], ['CARTA', 'Carta de pago']];
  var MAX_COMPROBANTE = 15 * 1024 * 1024;

  function enlacesComprobantes(x) {
    return (x.comprobantes || []).map(function (c) { return h('a', { class: 'enlace-comprobante', href: c.url, target: '_blank', rel: 'noopener', text: '📎 ' + (c.texto || 'Comprobante') }); });
  }

  /** Tipo, número y archivo. conNumero: pide también el número (al registrar un cobro ya se carga en "Factura / recibo"). */
  function camposComprobante(conNumero) {
    var tipo = h('select', { class: 'campo-form', 'aria-label': 'Tipo de comprobante' }, TIPOS_COMPROBANTE.map(function (t) { return h('option', { value: t[0], text: t[1] }); }));
    var numero = h('input', { class: 'campo-form', placeholder: 'Número (opcional)', 'aria-label': 'Número del comprobante', maxlength: '30' });
    var archivo = h('input', { class: 'campo-form', type: 'file', accept: 'application/pdf,image/*', 'aria-label': 'Archivo del comprobante' });
    return { tipo: tipo, numero: numero, archivo: archivo,
             nodo: h('div', { class: 'campo-rh' }, h('label', { class: 'etiqueta', text: conNumero ? 'Comprobante' : 'Comprobante (opcional): factura, recibo o carta de pago' }), tipo, conNumero ? numero : null, archivo) };
  }

  /** PDF tal cual; las fotos grandes se achican (el teléfono saca fotos de varios MB). */
  function prepararArchivo(f) {
    var mime = f.type || (/\.pdf$/i.test(f.name) ? 'application/pdf' : '');
    var leerB64 = function (blob) {
      return new Promise(function (ok, mal) {
        var fr = new FileReader();
        fr.onload = function () { ok(String(fr.result).split(',')[1] || ''); };
        fr.onerror = function () { mal(new Error('No se pudo leer el archivo')); };
        fr.readAsDataURL(blob);
      });
    };
    if (!/^image\//.test(mime) || /^image\/(jpeg|png)$/.test(mime) && f.size < 1500000) {   // HEIC y fotos grandes: a JPG
      if (f.size > MAX_COMPROBANTE) return Promise.reject(new Error('El archivo pesa más de 15 MB'));
      return leerB64(f).then(function (d) { return { mime: mime, datos: d }; });
    }
    return new Promise(function (ok) {
      var img = new Image(), u = URL.createObjectURL(f);
      img.onload = function () {
        var k = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(u);
        ok({ mime: 'image/jpeg', datos: c.toDataURL('image/jpeg', 0.85).split(',')[1] });
      };
      img.onerror = function () { URL.revokeObjectURL(u); ok(leerB64(f).then(function (d) { return { mime: mime, datos: d }; })); };
      img.src = u;
    });
  }

  function subirComprobante(x, tipo, numero, archivo) {
    aviso('Subiendo el comprobante…');
    return prepararArchivo(archivo).then(function (a) {
      return apiPost({ a: 'honComprobante', pin: hon.pin, r: x.r, e: x.e, otros: x.otros || [], tipo: tipo, numero: numero || '', mime: a.mime, datos: a.datos });
    }).then(function (r) { aviso('Comprobante guardado' + (r.filas > 1 ? ' y enlazado en ' + r.filas + ' juicios' : '') + ': ' + r.celda); cargarHonorarios(true); })
      .catch(function (e) { aviso('No se pudo guardar el comprobante: ' + traducirError(e)); });
  }

  // ───────── Escritos para cobrar honorarios (modelos sellados el 30/10/2026; EscritosHon.js) ─────────
  var TIPOS_ESCRITO_HON = [['ORDEN_PAGO', 'Solicito orden de pago'], ['EMBARGO', 'Pido embargo ejecutorio por honorarios'],
                           ['PLANILLA', 'Actualizo planilla por honorarios'], ['REGULACION', 'Solicito regulación de honorarios']];
  function numeroAr(v) {
    var t = String(v || '').replace(/[$\s]/g, '');
    if (/,/.test(t)) t = t.replace(/\./g, '').replace(',', '.'); else t = t.replace(/\./g, '');
    var n = Number(t);
    return t && n > 0 ? n : null;
  }
  function campoHon(etiqueta, atributos) {
    var i = h('input', Object.assign({ class: 'campo-form', 'aria-label': etiqueta }, atributos || {}));
    return { input: i, nodo: h('div', { class: 'campo-rh' }, h('label', { class: 'etiqueta', text: etiqueta }), i) };
  }

  /** @param j {e, d, r, saldo} el juicio (r: su fila en HONORARIOS, si se conoce) */
  function formEscritoHon(j) {
    var f = h('form', { class: 'form-hon' });
    var sel = h('select', { class: 'campo-form', 'aria-label': 'Tipo de escrito' }, TIPOS_ESCRITO_HON.map(function (t) { return h('option', { value: t[0], text: t[1] }); }));
    var campos = h('div', { class: 'form-hon-campos' }), resumen = h('div', { class: 'ayuda chica' }), resultado = h('div');
    var boton = h('button', { class: 'btn primario', type: 'submit' }, 'Generar escrito');
    var leer = function () { return {}; };
    var clave = Buscador.exptesDe(j.e)[0], fila = estado.filas.filter(function (x) { return clave && Buscador.exptesDe(x.e)[0] === clave; })[0];
    var dinero = function (e, valor) { return campoHon(e, { inputmode: 'decimal', value: valor ? montoATexto(valor) : '', placeholder: 'Ej.: 350.000 o 60.174,14' }); };
    var fecha = function (e, valor) { return campoHon(e, { type: 'date', value: valor || '' }); };
    function dibujar() {
      campos.textContent = ''; resumen.textContent = ''; resultado.textContent = '';
      var t = sel.value;
      if (t === 'ORDEN_PAGO' || t === 'EMBARGO') {
        var hon_ = dinero('Honorarios', j.saldo);
        var cuentas = function () {
          var n = numeroAr(hon_.input.value);
          if (!n) { resumen.textContent = ''; return; }
          var ap = Math.round(n * 10) / 100;   // sin IVA: Monotributista desde el 03/11/2026
          resumen.textContent = 'Aportes 10 %: $ ' + montoATexto(ap) + ' · Total: $ ' + montoATexto(n + ap);
        };
        hon_.input.addEventListener('input', cuentas);
        campos.appendChild(hon_.nodo);
        if (t === 'ORDEN_PAGO') {
          var emb = dinero('Embargado a la orden del Juzgado');
          campos.appendChild(emb.nodo);
          campos.appendChild(h('div', { class: 'ayuda chica', text: 'La cuenta sale de "Datos para transferencia".' }));
          leer = function () { return { honorarios: hon_.input.value, embargado: emb.input.value }; };
        } else {
          var base = h('select', { class: 'campo-form', 'aria-label': 'Qué se ejecuta' }, h('option', { value: 'REGULACION', text: 'Firme la regulación de honorarios' }), h('option', { value: 'PLANILLA', text: 'Firme la planilla de actualización' }));
          var cuit = campoHon('CUIT del demandado', { inputmode: 'numeric', value: fila && fila.c ? String(fila.c).replace(/\D/g, '') : '' });
          var banco = campoHon('Banco', { placeholder: 'Ej.: BANCO DE GALICIA Y BUENOS AIRES SAU' });
          campos.appendChild(base); campos.appendChild(cuit.nodo); campos.appendChild(banco.nodo);
          leer = function () { return { honorarios: hon_.input.value, base: base.value, cuit: cuit.input.value, banco: banco.input.value }; };
        }
        cuentas();
      } else if (t === 'PLANILLA') {
        var fo = fecha('Fecha del oficio de la orden de pago'), pa = dinero('Monto pagado'), fr = fecha('Fecha de la sentencia de regulación'),
            ha = fecha('Actualizado hasta', hoyInput()), ba = dinero('Base de la actualización'), ac = dinero('Monto actualizado (de la planilla)');
        var cu = h('input', { type: 'checkbox', 'aria-label': 'Fue un pago a cuenta' });
        var calc = function () {
          var a = numeroAr(ac.input.value), p = numeroAr(pa.input.value);
          resumen.textContent = a && p ? (a > p ? 'Saldo adeudado: $ ' + montoATexto(a - p) : 'El monto actualizado tiene que ser mayor que lo pagado') : '';
        };
        ac.input.addEventListener('input', calc); pa.input.addEventListener('input', calc);
        [fo, pa, h('label', { class: 'check-hon' }, cu, ' Fue un pago a cuenta'), fr, ha, ba, ac].forEach(function (c) { campos.appendChild(c.nodo || c); });
        campos.appendChild(h('div', { class: 'ayuda chica', text: 'La planilla la sacás de la calculadora de tasa activa; acá cargás el resultado y después agregás el PDF.' }));
        leer = function () { return { fechaOficio: isoADmy(fo.input.value), pagado: pa.input.value, aCuenta: cu.checked, fechaRegulacion: isoADmy(fr.input.value), hasta: isoADmy(ha.input.value), base: ba.input.value, actualizado: ac.input.value }; };
      } else {
        var va = h('select', { class: 'campo-form', 'aria-label': 'Variante' }, h('option', { value: 'SIN_CONTADORES', text: 'Sin intervención del Cuerpo de Contadores' }),
          h('option', { value: 'CON_CONTADORES', text: 'Pido que se remita al Cuerpo de Contadores' }), h('option', { value: 'POST_CONTADORES', text: 'Después de la planilla del Cuerpo de Contadores' }));
        campos.appendChild(va);
        leer = function () { return { variante: va.value }; };
      }
    }
    sel.addEventListener('change', dibujar);
    function enviar(forzar) {
      boton.disabled = true;
      resultado.textContent = '';
      resultado.appendChild(h('div', { class: 'ayuda chica', text: 'Generando el escrito…' }));
      apiPost({ a: 'honEscrito', pin: hon.pin, tipo: sel.value, e: j.e, datos: leer(), forzar: !!forzar }).then(function (r) {
        boton.disabled = false; resultado.textContent = '';
        aviso('Escrito generado');
        var g = { tipo: 'escrito', titulo: sel.options[sel.selectedIndex].text, e: r.escrito.e, d: r.escrito.d, r: j.r, url: r.escrito.url, pdfId: r.escrito.pdfId,
                  id: r.escrito.id || '', doc: r.escrito.doc || '',
                  texto: r.seguimiento || '', creado: Date.now(), anotado: null };
        hon.generados.unshift(g);
        refrescarGenerados();
        resultado.appendChild(h('div', { class: 'form-hon' }, h('b', { text: '✓ Escrito generado: quedó en Para firmar' }),
          r.arca ? h('div', { class: 'ayuda chica', text: 'En menos de un minuto se le une la constancia de ARCA.' }) : null,
          r.aviso ? h('div', { class: 'alerta', text: r.aviso }) : null,
          h('div', { class: 'botones-hon' }, h('a', { class: 'btn primario', href: r.escrito.url, target: '_blank', rel: 'noopener' }, 'Abrir PDF'),
            h('button', { class: 'btn', type: 'button', onclick: function () { cambiarVista('firmar'); } }, 'Ir a Para firmar')),
          botonesEditar(g),
          panelActualizar(g)));
      }).catch(function (e) {
        boton.disabled = false; resultado.textContent = '';
        resultado.appendChild(h('div', { class: 'alerta', text: traducirError(e) }));
        if (/escrito igual/.test(String(e.message)) && confirm(String(e.message) + '\n\n¿Generar otro igual?')) enviar(true);
      });
    }
    f.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (!confirm('¿Generar "' + sel.options[sel.selectedIndex].text + '" para ' + j.d + ' (' + j.e + ')?\n\nQueda en Para firmar; lo firmás y lo presentás vos.')) return;
      enviar(false);
    });
    f.appendChild(sel); f.appendChild(campos); f.appendChild(resumen); f.appendChild(boton); f.appendChild(resultado);
    dibujar();
    return f;
  }

  /** Escritos de honorarios y Formulario RH para cualquier juicio del MAESTRO (también están en cada juicio del listado semanal). */
  function panelEscritoHon() {
    var caja = h('div'), lista = h('div', { class: 'man-lista' });
    var inp = h('input', { class: 'campo-form', type: 'search', autocomplete: 'off', placeholder: 'Expediente o deudor', 'aria-label': 'Expediente o deudor' });
    var elegir = function (x) {
      inp.value = x.e; lista.textContent = ''; caja.textContent = '';
      var area = h('div', { class: 'area-accion' });
      var saldo = hon.datos && hon.datos.listado && [].concat(hon.datos.listado.grupos.CUOTA, hon.datos.listado.grupos.PRIORIDAD, hon.datos.listado.grupos.RESTO)
        .filter(function (y) { return y.e === x.e; })[0];
      var j = { e: x.e, d: x.d, r: saldo ? saldo.r : null, saldo: saldo ? (saldo.saldo != null ? saldo.saldo : saldo.monto) : null };
      caja.appendChild(h('div', { class: 'item-rev' }, h('b', { text: x.d }), h('div', { class: 'meta', text: 'Expte. ' + x.e + (x.g ? ' · ' + x.g : '') }),
        h('div', { class: 'botones-hon' },
          h('button', { class: 'btn primario', type: 'button', onclick: function () { accion(area, 'escrito', j, hon.datos); } }, 'Escrito'),
          h('button', { class: 'btn primario', type: 'button', onclick: function () { accion(area, 'formulario', j, hon.datos); } }, 'Formulario RH')),
        area));
    };
    inp.addEventListener('input', function () {
      lista.textContent = ''; caja.textContent = '';
      var t = inp.value.trim();
      if (!t) return;
      Buscador.buscar(estado.indice, t, 5).forEach(function (r) {
        var x = estado.filas[r.i];
        lista.appendChild(h('button', { class: 'man-item', type: 'button', onclick: function () { elegir(x); } },
          h('b', { text: x.d }), h('span', { text: 'Expte. ' + x.e + ' · ' + (x.g || '') })));
      });
    });
    return h('div', { class: 'panel' },
      h('p', { class: 'ayuda chica', text: 'Buscá el juicio y elegí: "Escrito" (orden de pago, embargo, planilla o regulación) o "Formulario RH" (Registro de Honorarios, Res. 546). Los escritos quedan en Para firmar → Honorarios y otros; lo generado queda abajo, en "Generados esta semana". También están en cada juicio del listado de la semana.' }),
      inp, lista, caja);
  }

  // ───────── Formulario del Registro de Honorarios (Res. 546): revisar todo, cargar el monto y generar ─────────
  var CAMPOS_RH = [['juicio', 'Juicio', 2], ['expediente', 'Expediente', 1], ['juzgado', 'Juzgado o tribunal', 2],
                   ['regulacion', 'Sentencia de regulación de honorarios', 7], ['documentos', 'Documentos que acreditan la satisfacción', 3],
                   ['fondo', 'Sentencia de fondo', 8], ['observaciones', 'Observaciones', 7]];
  var formRH = { timer: null, vistas: {} };   // vistas[job]: dónde se pidió el formulario (para mostrar ahí el resultado si sigue en pantalla)

  function formularioRH(area, x) {
    area.appendChild(h('div', { class: 'form-hon' }, h('div', { class: 'ayuda chica', text: 'Buscando las sentencias en el SAE y el IVP en tu Gmail: puede tardar hasta un minuto…' })));
    apiPost({ a: 'honFormDatos', pin: hon.pin, e: x.e, d: x.d }).then(function (r) {
      if (area.dataset.tipo !== 'formulario') return;
      area.textContent = '';
      r.r = x.r;
      pintarFormularioRH(area, r);
    }).catch(function (e) {
      if (area.dataset.tipo !== 'formulario') return;
      area.textContent = '';
      area.appendChild(h('div', { class: 'form-hon' }, h('div', { class: 'alerta', text: 'No se pudo: ' + traducirError(e) })));
    });
  }

  function montoATexto(n) {
    var v = Math.round(n * 100) / 100, ent = Math.floor(v), dec = Math.round((v - ent) * 100);
    return String(ent).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (dec ? ',' + ('0' + dec).slice(-2) : '');
  }

  function pintarFormularioRH(area, r) {
    var cajas = {};
    var monto = h('input', { class: 'campo-form', inputmode: 'decimal', placeholder: 'Ej.: 819.272 o 2.444.283,30', 'aria-label': 'Monto a percibir' });
    var valorMonto = function () {
      var t = monto.value.trim().replace(/[$\s]/g, '');
      if (/,/.test(t)) t = t.replace(/\./g, '').replace(',', '.'); else t = t.replace(/\./g, '');
      var n = Number(t);
      return t && n > 0 ? n : null;
    };
    var campos = CAMPOS_RH.map(function (c) {
      var caja = cajas[c[0]] = h(c[2] > 1 ? 'textarea' : 'input', { class: 'campo-form', 'aria-label': c[1] });
      if (c[2] > 1) caja.rows = c[2];
      caja.value = r.campos[c[0]] || '';
      return h('div', { class: 'campo-rh' }, h('label', { class: 'etiqueta', text: c[1] }), caja);
    });
    monto.addEventListener('input', function () {
      var n = valorMonto();
      cajas.observaciones.value = cajas.observaciones.value.replace(/(asciende a \$ )(\[MONTO\]|[\d.,]*)/, '$1' + (n ? montoATexto(n) : '[MONTO]'));
    });
    var resultado = h('div');
    var boton = h('button', { class: 'btn primario', type: 'submit' }, 'Generar formulario con firma y sello');
    var f = h('form', { class: 'form-hon' },
      r.avisos.map(function (t) { return h('div', { class: 'alerta', text: t }); }),
      (r.existentes || []).length ? h('div', { class: 'alerta' }, 'Este expediente ya tiene formulario: ',
        r.existentes.map(function (y) { return h('a', { href: y.url, target: '_blank', rel: 'noopener', text: y.nombre + ' ' }); })) : null,
      h('div', { class: 'alerta', text: 'Compará los textos con la sentencia: el SAE a veces pierde palabras al cambiar de página. El formulario es una declaración jurada y sale con tu firma.' }),
      h('label', { class: 'etiqueta', text: 'Monto a percibir (lo cargás siempre vos)' }), monto,
      r.montoRegulado != null ? h('div', { class: 'ayuda chica', text: 'Regulado en la sentencia: ' + importe(r.montoRegulado) + ' (solo como referencia)' }) : null,
      r.ivp.url ? h('div', { class: 'ayuda chica' }, 'IVP N° I ' + r.ivp.nro + ' del ' + r.ivp.fecha + ' · ', h('a', { href: r.ivp.url, target: '_blank', rel: 'noopener', text: 'Ver IVP ↗' })) : null,
      campos, boton, resultado);
    f.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var n = valorMonto();
      if (!n) { aviso('Cargá el monto a percibir'); monto.focus(); return; }
      var datos = {};
      CAMPOS_RH.forEach(function (c) { datos[c[0]] = cajas[c[0]].value.trim(); });
      if (/\[(MONTO|NRO DE IVP|FECHA|ESTADO)\]/.test(datos.observaciones + datos.documentos)) { aviso('Completá lo que está entre corchetes en Observaciones y Documentos'); return; }
      var vacio = CAMPOS_RH.filter(function (c) { return !datos[c[0]]; })[0];
      if (vacio) { aviso('Falta completar: ' + vacio[1]); cajas[vacio[0]].focus(); return; }
      if (!confirm('¿Generar el formulario de ' + r.d + ' (' + r.e + ') con tu firma y sello?\n\nMonto a percibir: $ ' + montoATexto(n) + '\n\nQueda guardado en el Drive; lo presentás vos.')) return;
      boton.disabled = true;
      resultado.textContent = '';
      resultado.appendChild(h('div', { class: 'ayuda chica', text: 'Armando el PDF: 1 o 2 minutos. Podés seguir usando la app: cuando esté listo lo vas a encontrar en Honorarios → Escritos y Formulario RH → "Generados esta semana".' }));
      apiPost({ a: 'honFormPedir', pin: hon.pin, e: r.e, d: r.d, r: r.r || '', campos: datos, ivpPdf: r.ivp.pdf, sae: r.sae || null }).then(function (p) {
        if (hon.datos) (hon.datos.formularios = hon.datos.formularios || []).unshift({ job: p.job, e: r.e, d: r.d, r: r.r || '', creado: Date.now(), estado: 'EN_COLA', anotado: null });
        formRH.vistas[p.job] = { resultado: resultado, boton: boton };
        refrescarGenerados();
        seguirFormRH();
      }).catch(function (e) { boton.disabled = false; resultado.textContent = ''; resultado.appendChild(h('div', { class: 'alerta', text: 'No se pudo: ' + traducirError(e) })); });
    });
    area.appendChild(f);
    // Que los textos largos se lean enteros, sin barra de desplazamiento.
    var ajustar = function (t) { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; };
    Object.keys(cajas).forEach(function (k) {
      if (cajas[k].tagName !== 'TEXTAREA') return;
      ajustar(cajas[k]);
      cajas[k].addEventListener('input', function () { ajustar(cajas[k]); });
    });
  }

  /** Pregunta cada 5 segundos por los formularios que se están armando (aunque se haya cambiado de pestaña). */
  function seguirFormRH(ya) {
    clearTimeout(formRH.timer);
    var pend = ((hon.datos && hon.datos.formularios) || []).filter(function (x) { return x.estado === 'EN_COLA'; });
    if (!hon.pin || !pend.length) return;
    formRH.timer = setTimeout(function () {
      Promise.all(pend.map(function (x) {
        return apiPost({ a: 'honFormEstado', pin: hon.pin, j: x.job }).then(function (r) {
          if (r.estado === 'EN_COLA') return;
          Object.assign(x, { estado: r.estado, url: r.url, carpeta: r.carpeta, nombre: r.nombre, ivpCopiado: r.ivpCopiado, sentencias: r.sentencias, error: r.error });
          aviso(r.estado === 'LISTO' ? 'Formulario listo: ' + x.d : 'No se pudo armar el formulario de ' + x.d);
          var v = formRH.vistas[x.job];
          delete formRH.vistas[x.job];
          if (v && document.body.contains(v.resultado)) { v.boton.disabled = false; v.resultado.textContent = ''; v.resultado.appendChild(resultadoFormRH(x)); }
        }).catch(function (e) {
          if (/no encontrado/i.test(String(e.message))) { x.estado = 'ERROR'; x.error = 'El pedido ya no está en el servidor: generalo de nuevo.'; }
        });
      })).then(function () { refrescarGenerados(); seguirFormRH(); });
    }, ya ? 0 : 5000);
  }

  function resultadoFormRH(x) {
    if (x.estado === 'EN_COLA') return h('div', { class: 'ayuda chica', text: 'Armando el PDF… (1 o 2 minutos)' });
    if (x.estado === 'ERROR') return h('div', { class: 'alerta', text: x.error || 'No se pudo armar el formulario.' });
    if (!x.texto) x.texto = 'PRESENTO EN EL REGISTRO DE HONORARIOS.';
    return h('div', { class: 'form-hon' },
      h('b', { text: '✓ ' + x.nombre }),
      h('div', { class: 'botones-hon' },
        h('a', { class: 'btn primario', href: x.url, target: '_blank', rel: 'noopener' }, 'Abrir formulario'),
        h('a', { class: 'btn', href: x.carpeta, target: '_blank', rel: 'noopener' }, 'Abrir carpeta')),
      h('div', { class: 'ayuda chica', text: (x.ivpCopiado ? 'El IVP ya está en la carpeta. ' : 'Agregá el PDF del IVP a la carpeta. ') + textoSentencias(x.sentencias) }),
      panelActualizar(x));
  }

  function textoSentencias(s) {
    var minus = function (l) { return l.map(function (t) { return t.toLowerCase(); }).join(' y la '); };
    if (!s) return 'Falta el PDF de la sentencia: bajalo del portal del SAE y guardalo en la carpeta.';
    return (s.copiadas.length ? 'También quedó la ' + minus(s.copiadas) + ', bajada del SAE. ' : '') +
           (s.faltan.length ? 'No pude bajar del SAE la ' + minus(s.faltan) + (s.motivo ? ' (' + s.motivo + ')' : '') + ': bajala del portal y guardala en la carpeta.' : '');
  }

  // ───────── Generados esta semana: escritos (de esta sesión) y formularios RH (del servidor, 7 días) ─────────
  function anotadoTodo(x) { return !!(x.anotado && x.anotado.maestro && x.anotado.honorarios); }

  function refrescarGenerados() {
    var cont = $('hon-generados');
    if (!cont) return;
    cont.textContent = '';
    var forms = ((hon.datos && hon.datos.formularios) || []).map(function (x) { return { tipo: 'formulario', x: x, creado: x.creado }; });
    var lista = hon.generados.map(function (x) { return { tipo: 'escrito', x: x, creado: x.creado }; }).concat(forms)
      .sort(function (a, b) { return b.creado - a.creado; });
    if (!lista.length) return;
    cont.appendChild(h('div', { class: 'anio' }, 'Generados esta semana', h('small', { text: String(lista.length) })));
    lista.forEach(function (g) {
      var x = g.x, cuando = new Date(x.creado).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      var item = h('div', { class: 'item-rev' + (anotadoTodo(x) ? ' tramitado' : '') },
        h('div', { class: 'fila-panel' }, h('b', { text: x.d }), h('span', { class: 'chip-tipo' + (g.tipo === 'formulario' ? ' cancela' : ''), text: g.tipo === 'formulario' ? 'FORMULARIO RH' : x.titulo.toUpperCase() })),
        h('div', { class: 'meta', text: 'Expte. ' + x.e + ' · ' + cuando }),
        g.tipo === 'formulario' ? resultadoFormRH(x)
          : h('div', null, h('div', { class: 'botones-hon' }, h('a', { class: 'btn', href: x.url, target: '_blank', rel: 'noopener' }, 'Abrir PDF'),
              h('button', { class: 'btn', type: 'button', onclick: function () { cambiarVista('firmar'); } }, 'Ir a Para firmar')), botonesEditar(x), panelActualizar(x)));
      cont.appendChild(item);
    });
  }

  /** "¿Actualizar el MAESTRO y HONORARIOS?": una línea con la fecha de hoy en el SEGUIMIENTO y en el TRAMITE PENDIENTE (con confirmación). */
  function panelActualizar(x) {
    var a = x.anotado || {};
    var hecho = function () {
      var l = [];
      if (a.maestro) l.push(h('div', { class: 'ayuda chica', text: '✓ MAESTRO: ' + a.maestro }));
      if (a.honorarios) l.push(h('div', { class: 'ayuda chica', text: '✓ HONORARIOS: ' + a.honorarios }));
      return l;
    };
    if (a.maestro && a.honorarios) return h('div', { class: 'actualizar-hon hecho' }, hecho());
    var ta = h('textarea', { class: 'campo-form', rows: '2', 'aria-label': 'Texto para las planillas' });
    ta.value = x.texto || '';
    var cm = h('input', { type: 'checkbox', checked: !a.maestro, disabled: !!a.maestro, 'aria-label': 'MAESTRO' });
    var ch = h('input', { type: 'checkbox', checked: !a.honorarios, disabled: !!a.honorarios, 'aria-label': 'HONORARIOS' });
    var msg = h('div');
    var boton = h('button', { class: 'btn primario', type: 'button' }, 'Actualizar planillas');
    var caja = h('div', { class: 'actualizar-hon' },
      h('b', { text: '¿Actualizar el MAESTRO y HONORARIOS?' }),
      h('div', { class: 'ayuda chica', text: 'Se agrega una línea con la fecha de hoy. Corregí el texto si hace falta.' + (x.pdfId ? ' Si lo anotás ahora, al marcarlo "Presentado" en Para firmar no se repite en el MAESTRO.' : '') }),
      hecho(), ta,
      h('label', { class: 'check-hon' }, cm, ' MAESTRO (SEGUIMIENTO)' + (a.maestro ? ' · ya anotado' : '')),
      h('label', { class: 'check-hon' }, ch, ' HONORARIOS (TRAMITE PENDIENTE)' + (a.honorarios ? ' · ya anotado' : '')),
      boton, msg);
    boton.addEventListener('click', function () {
      var texto = ta.value.replace(/\s+/g, ' ').trim().toUpperCase(), aM = cm.checked && !a.maestro, aH = ch.checked && !a.honorarios;
      if (texto.length < 3) { aviso('Escribí el texto'); ta.focus(); return; }
      if (!aM && !aH) { aviso('Elegí qué planilla actualizar'); return; }
      if (!confirm('Se agrega en ' + (aM && aH ? 'el MAESTRO y en HONORARIOS' : aM ? 'el MAESTRO' : 'HONORARIOS') + ' (' + x.d + ', ' + x.e + '):\n\n- ' + isoADmy(hoyInput()) + ': ' + texto)) return;
      boton.disabled = true; msg.textContent = '';
      apiPost({ a: 'honActualizar', pin: hon.pin, e: x.e, r: x.r || '', texto: texto, maestro: aM, honorarios: aH, pdfId: x.pdfId || '', job: x.job || '' }).then(function (r) {
        x.texto = texto;
        x.anotado = { maestro: a.maestro || r.maestro, honorarios: a.honorarios || r.honorarios };
        var nuevo = panelActualizar(x);
        caja.replaceWith(nuevo);
        (r.avisos || []).forEach(function (t) { nuevo.appendChild(h('div', { class: 'alerta', text: t })); });
        aviso(r.maestro && r.honorarios ? 'Anotado en el MAESTRO y en HONORARIOS' : r.maestro ? 'Anotado en el MAESTRO' : r.honorarios ? 'Anotado en HONORARIOS' : 'No se anotó');
        if (r.maestro) refrescar(true);
        if (r.honorarios) cargarHonorarios(true);
      }).catch(function (e) { boton.disabled = false; msg.appendChild(h('div', { class: 'alerta', text: 'No se pudo: ' + traducirError(e) })); });
    });
    return caja;
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) seguirFormRH(true); });

  function tarjetaHon(x, movs) {
    var dias = x.ult ? diasDesdeIso(x.ult.fecha) : null;
    var chip = x.pago ? h('span', { class: 'chip-tipo', text: 'COBRADO ' + fechaIsoCorta(x.pago) })
             : x.color === '#ffff00' ? h('span', { class: 'chip-tipo', text: 'COBRADO (sin fecha)' })
                      : h('span', { class: 'chip-tipo cancela', text: 'PENDIENTE' });
    var card = h('div', { class: 'item-rev', style: x.color ? 'border-left:6px solid ' + x.color : null, title: x.colorNombre ? 'Marcado en ' + x.colorNombre + ' en la planilla' : null },
      h('div', { class: 'fila-panel' }, h('b', { text: x.d }), h('span', { class: 'monto', text: importe(x.monto) })),
      h('div', { class: 'meta' }, 'Expte. ' + x.e + (x.n ? ' · ' + x.n : '') + ' ', chip));
    if (movs) {
      var ul = h('ul', { class: 'lista-seg' });
      movs.slice().reverse().forEach(function (l) { ul.appendChild(h('li', null, h('span', { class: 'f', text: fechaIso(l.fecha) }), h('span', { text: (l.app ? '📱 ' : '') + l.texto }))); });
      card.appendChild(ul);
    } else if (x.ult) {
      card.appendChild(h('div', { class: 'motivo' + (dias > 30 ? '' : ' tranquilo'), text: 'Último: ' + fechaIso(x.ult.fecha) + ' (' + diasTexto(dias) + ') · ' + x.ult.texto }));
    } else card.appendChild(h('div', { class: 'motivo', text: 'Sin movimientos con fecha en TRAMITE PENDIENTE' }));
    if (x.contacto) card.appendChild(h('div', { class: 'meta', text: 'Contacto: ' + x.contacto }));
    card.appendChild(h('div', { class: 'botones-hon' }, linkHon(x.r)));
    return card;
  }

  // ───────── Escritos a mano (elegir tipo + expediente → generar) ─────────
  // Los tipos (en orden alfabético) y el buscador por palabras están en modelos.js, igual que los textos sellados.
  // ed: el título, el cuerpo, los datos entre llaves y los archivos a unir del modelo tal como los dejó Carlos (null = todavía sin tocar)
  var manual = { tipo: null, buscarModelo: '', texto: '', fila: null, previa: null, error: '', resultado: null, generando: false, ed: null, cuaderno: '',
                 propio: null };   // modelo propio elegido (Guardar como modelo nuevo, 08/12/2026): se abre su base con su título y su texto
  function esModelo(tipo) { return !!Modelos.MODELOS[tipo]; }

  var LECTURA_MOTOR = {
    PEDIR: ['ok', 'El motor también pediría sentencia'],
    REITERAR: ['ok', 'Corresponde reiterar el pedido'],
    ESPERAR: ['aviso', 'El motor esperaría'],
    REVISION: ['aviso', 'El motor lo mandaría a revisión manual'],
    NO: ['aviso', 'Según el motor todavía no corresponde'],
    SENTENCIA_DICTADA: ['peligro', 'Ojo: el SAE ya tiene sentencia'],
    COMUNICAR: ['ok', 'Se puede comunicar'],
    YA_COMUNICADO: ['peligro', 'Ojo: ya figura comunicado en el SAE']
  };

  // Los errores técnicos del navegador vienen en inglés: se muestran en castellano.
  function traducirError(e) {
    var m = String((e && e.message) || e || '');
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'No hay conexión con el servidor. Revisá la señal e intentá de nuevo.';
    if (/Cannot read|undefined|is not a function|Unexpected token|JSON/i.test(m)) return 'El servidor respondió algo inesperado. Probablemente falte actualizar la versión en Apps Script (Implementar → Administrar implementaciones → Nueva versión).';
    if (/Acción desconocida/i.test(m)) return 'El servidor (Apps Script) todavía no tiene esta función: falta pegar el código nuevo y crear una "Nueva versión".';
    return m;
  }

  // ───────── Agenda de plazos (las reglas están en agenda.js) ─────────
  var agenda = { datos: null, form: null, lugar: 'TODOS', verHechos: false, error: '', grupo: null };   // grupo: tarjeta abierta (null = las tarjetas)

  // Una tarjeta por sección, igual que en Para firmar.
  var GRUPOS_AGENDA = [
    { id: 'vencimientos', nombre: 'Vencimientos', tipo: 'VENCIMIENTO', vacio: 'No hay vencimientos cargados.' },
    { id: 'audiencias', nombre: 'Audiencias y reuniones', tipo: 'AUDIENCIA', vacio: 'No hay audiencias cargadas.' },
    { id: 'tareas', nombre: 'Tareas', tipo: 'TAREA', vacio: 'No hay tareas pendientes.' },
    { id: 'recurrentes', nombre: 'Tareas que se repiten', tipo: 'RECURRENTE', vacio: 'Sirven para lo que hacés cada día, semana o mes. Al empezar el período vuelven solas a pendientes.' }
  ];
  function abrirGrupoAgenda(id) {
    agenda.grupo = id;
    pintarAgenda();
    window.scrollTo(0, 0);
  }

  function inhabilesAgenda() {
    var m = {};
    ((agenda.datos && agenda.datos.inhabiles) || []).forEach(function (k) { m[k] = true; });
    return m;
  }

  function actualizarAlertasAgenda() {
    var a = Agenda.alertas((agenda.datos && agenda.datos.items) || [], hoyInput());
    var c = $('cuenta-agenda'), b = $('aviso-agenda');
    c.textContent = String(a.total);
    c.hidden = !a.total;
    b.textContent = '⚠ Agenda: ' + Agenda.textoAlertas(a);
    b.classList.toggle('grave', !!(a.vencidos || a.hoy));
    b.hidden = !a.total || estado.vista === 'agenda';
    avisoSubirDrive();
  }

  // ───────── Recordatorio MENSUAL: subir al Drive lo del mes anterior guardado en la PC del trabajo (ahí no se puede sincronizar el Drive) ─────────
  // Era semanal; Carlos lo pasó a mensual el 14/12/2026: al empezar cada mes sube de una vez todo lo del mes vencido.
  // Es una tarea de la Agenda que se repite: "Ya lo subí" la marca cumplida y queda igual en la PC y en el teléfono.
  var SUBIR_DRIVE = { id: 'subir-drive',
    item: { tipo: 'RECURRENTE', frecuencia: 'MENSUAL', titulo: 'Subir al Drive los archivos del mes anterior (PC del trabajo)',
            notas: 'Al empezar cada mes: facturas, escritos en Word y PDF firmados del mes anterior. Usá "Subir solo lo que falta".' } };

  function itemSubirDrive() {
    return ((agenda.datos && agenda.datos.items) || []).filter(function (x) { return x.id === SUBIR_DRIVE.id && x.estado !== 'BORRADO'; })[0] || null;
  }

  /** Lo agrega a la Agenda la primera vez (si Carlos lo borra, no vuelve). Si todavía es el semanal de antes, lo pasa a mensual. */
  function asegurarSubirDrive() {
    var it = itemSubirDrive();
    if (it && it.frecuencia !== SUBIR_DRIVE.item.frecuencia && !subirDriveMigrado) {
      subirDriveMigrado = true;
      var nuevoIt = Object.assign({}, it, SUBIR_DRIVE.item);
      mandar({ a: 'agendaGuardar', item: nuevoIt, nuevo: false, creado: hoyInput() }, 'Recordatorio del Drive: pasa a mensual')
        .then(function (d) {
          if (d) recibirAgenda(d);
          else agendaLocal(function (items) { return items.map(function (y) { return y.id === it.id ? Object.assign({}, y, SUBIR_DRIVE.item) : y; }); });
          avisoSubirDrive();
        }).catch(function () { subirDriveMigrado = false; });
      return;
    }
    if (it || leer(LS.drive)) return;
    guardar(LS.drive, hoyInput());
    mandar({ a: 'agendaGuardar', item: Object.assign({ id: SUBIR_DRIVE.id }, SUBIR_DRIVE.item), nuevo: true, creado: hoyInput() }, 'Recordatorio mensual del Drive')
      .then(function (d) {
        if (d) recibirAgenda(d);
        else agendaLocal(function (items) { return items.concat([Object.assign({ id: SUBIR_DRIVE.id, estado: 'PENDIENTE', creado: hoyInput(), ultHecho: '' }, SUBIR_DRIVE.item)]); });
        if (estado.vista === 'agenda' && !agenda.form) pintarAgenda();
      }).catch(function () { localStorage.removeItem(LS.drive); });
  }
  var subirDriveMigrado = false;

  /** Aparece desde el día 1 si este mes todavía no se marcó; si tampoco se marcó el mes pasado, dice que quedó pendiente. */
  function subirDrivePendiente(it, hoy) {
    if (!it) return null;
    var mes = hoy.slice(0, 7) + '-01', ult = it.ultHecho || '';
    if (ult >= mes) return null;
    var mesPasado = Agenda.sumarDias(mes, -1).slice(0, 7) + '-01';
    return { atrasado: !!ult && ult < mesPasado, mesAnterior: Subir.nombreMes(Agenda.sumarDias(mes, -1).slice(0, 7)) };
  }

  function avisoSubirDrive() {
    var b = $('aviso-drive');
    if (!b) return;
    var it = itemSubirDrive(), p = subirDrivePendiente(it, hoyInput());
    b.hidden = !p;
    b.textContent = '';
    if (!p) return;
    b.appendChild(h('div', { class: 'aviso-drive-texto' },
      h('b', { text: p.atrasado ? '📤 Quedó pendiente del mes pasado: ' : '📤 Recordatorio mensual: ' }),
      'subí al Drive todo lo de ' + p.mesAnterior + ' que quedó en la PC del trabajo: facturas, escritos en Word y PDF firmados.' + (it.ultHecho ? ' Última vez: ' + Agenda.dmy(it.ultHecho) + '.' : '')));
    b.appendChild(h('div', { class: 'aviso-drive-botones' },
      h('button', { class: 'btn chico primario', type: 'button', onclick: function () { abrirSubirDrive(); } }, '📤 Subir solo lo que falta'),
      h('button', { class: 'btn chico', type: 'button', onclick: function () { marcarAgenda(it, 'HECHO', 'Anotado: archivos subidos al Drive'); } }, 'Ya lo subí'),
      h('a', { class: 'btn chico', href: 'https://drive.google.com/drive/my-drive', target: '_blank', rel: 'noopener' }, 'Abrir Drive ↗')));
    var dest = h('div', { class: 'aviso-drive-destinos' });
    b.appendChild(dest);
    carpetasSubir().then(function (c) { pintarCarpetasSubir(dest, c); }).catch(function () { /* sin señal: queda "Abrir Drive" */ });
  }

  /** Enlace directo a cada carpeta del Drive donde va cada cosa (SubirDriveSrv.gs). Se pide una vez por día. */
  var carpetasSubirMem = null;
  function carpetasSubir() {
    var hoy = hoyInput(), g = carpetasSubirMem || leer('jdgr.subirCarpetas');
    if (g && g.dia === hoy) return Promise.resolve(g.c);
    return api({ a: 'carpetasSubir' }).then(function (c) {
      carpetasSubirMem = { dia: hoy, c: c };
      guardar('jdgr.subirCarpetas', carpetasSubirMem);
      return c;
    });
  }

  // ───────── Subir al Drive SOLO lo que falta (14/12/2026): se eligen todos los archivos del mes y se suben los que no están ─────────
  var subir = { items: [], existentes: {}, subiendo: false };

  function abrirSubirDrive() {
    var dlg = $('dlg-subir');
    if (!subir.subiendo) { subir.items = []; subir.existentes = {}; subir.error = ''; subir.resultado = null; }
    pintarSubir();
    if (!dlg.open) dlg.showModal();
  }

  function leerComo(file, como) {
    return new Promise(function (ok, mal) {
      var r = new FileReader();
      r.onload = function () { ok(r.result); };
      r.onerror = function () { mal(r.error || new Error('No se pudo leer ' + file.name)); };
      if (como === 'url') r.readAsDataURL(file); else r.readAsArrayBuffer(file);
    });
  }

  /** Arma la lista con los archivos elegidos: destino, mes y si el PDF tiene firma digital. */
  function elegirParaSubir(files) {
    var l = Array.prototype.slice.call(files || []);
    if (!l.length) return;
    subir.items = []; subir.error = ''; subir.resultado = null; subir.cargando = 'Revisando ' + l.length + ' archivos…';
    pintarSubir();
    Promise.all(l.map(function (f) {
      var it = { file: f, nombre: Subir.limpio(f.name), ruta: String(f.webkitRelativePath || '').split('/').slice(0, -1).join('/'), tam: f.size, mes: Subir.mesDe(f.lastModified || Date.now()) };
      var esPdf = /\.pdf$/i.test(f.name) && f.size <= Subir.MAX_BYTES;
      return (esPdf ? leerComo(f).then(function (buf) { it.firmado = Subir.pdfFirmado(new TextDecoder('latin1').decode(buf)); }).catch(function () { it.firmado = null; }) : Promise.resolve())
        .then(function () { it.clave = Subir.clasificar(it).clave; it.motivo = Subir.clasificar(it).motivo; return it; });
    })).then(function (items) {
      subir.items = items;
      return compararSubir();
    }).catch(function (e) { subir.error = traducirError(e); }).then(function () { subir.cargando = ''; pintarSubir(); });
  }

  /** Pregunta al servidor qué hay en cada carpeta de destino y marca cuáles faltan. */
  function compararSubir() {
    var faltan = {};
    subir.items.forEach(function (it) { if (it.clave) { var d = Subir.destino(it.clave, it.mes); if (!subir.existentes[d]) faltan[d] = true; } });
    var lista = Object.keys(faltan);
    var pedir = lista.length ? api({ a: 'subirLista', destinos: lista.join(',') }).then(function (r) {
      Object.keys(r.destinos).forEach(function (d) { subir.existentes[d] = r.destinos[d]; });
    }) : Promise.resolve();
    return pedir.then(function () {
      var arch = {};
      Object.keys(subir.existentes).forEach(function (d) { arch[d] = subir.existentes[d].archivos || []; });
      var res = Subir.comparar(subir.items, arch);
      subir.items = res.map(function (x, i) { x.file = subir.items[i].file; x.marcado = x.estado === 'falta'; return x; });
    });
  }

  function pintarSubir() {
    var c = $('subir-cuerpo');
    c.textContent = '';
    var inArch = h('input', { type: 'file', multiple: true, hidden: true, onchange: function () { elegirParaSubir(this.files); } });
    var inDir = h('input', { type: 'file', multiple: true, hidden: true, onchange: function () { elegirParaSubir(this.files); } });
    inDir.setAttribute('webkitdirectory', '');
    c.appendChild(h('p', { class: 'ayuda', text: 'Elegí TODOS los archivos del mes anterior (o la carpeta entera): la app se fija qué hay en el Drive y sube solo los que faltan, cada uno a su carpeta. Antes de subir te muestra la lista.' }));
    c.appendChild(h('div', { class: 'botones' }, inArch, inDir,
      h('button', { class: 'btn primario', type: 'button', disabled: subir.subiendo, onclick: function () { inArch.value = ''; inArch.click(); } }, '📄 Elegir archivos'),
      h('button', { class: 'btn', type: 'button', disabled: subir.subiendo, onclick: function () { inDir.value = ''; inDir.click(); } }, '📁 Elegir una carpeta entera')));
    if (subir.cargando) c.appendChild(h('p', { class: 'ayuda', text: subir.cargando }));
    if (subir.error) c.appendChild(h('div', { class: 'alerta', text: subir.error }));
    if (!subir.items.length) return;

    var faltan = subir.items.filter(function (x) { return x.estado === 'falta'; }).length;
    var ya = subir.items.filter(function (x) { return x.estado === 'ya' || x.estado === 'repetido'; }).length;
    var dist = subir.items.filter(function (x) { return x.estado === 'distinto'; }).length;
    var no = subir.items.filter(function (x) { return x.estado === 'no'; }).length;
    var marcados = subir.items.filter(function (x) { return x.marcado; });
    c.appendChild(h('p', { class: 'subir-resumen' },
      h('b', { text: faltan + ' para subir' }), ' · ' + ya + ' ya están en el Drive' + (dist ? ' · ' + dist + ' con el mismo nombre pero distinto tamaño' : '') + (no ? ' · ' + no + ' no se suben' : '')));

    function fila(x) {
      var d = subir.existentes[x.destino] || {};
      var sel = h('select', { class: 'subir-destino', 'aria-label': 'Carpeta para ' + x.nombre, disabled: subir.subiendo, onchange: function () {
        x.clave = this.value; x.marcado = false;
        compararSubir().catch(function (e) { subir.error = traducirError(e); }).then(pintarSubir);
      } });
      Object.keys(Subir.DESTINOS).forEach(function (k) { var o = h('option', { value: k, text: Subir.DESTINOS[k] }); if (k === x.clave) o.selected = true; sel.appendChild(o); });
      var estado = { falta: 'Falta', ya: 'Ya está', distinto: 'Ya hay uno con ese nombre (otro tamaño)', repetido: 'Elegido dos veces', no: x.motivo || 'No se sube' }[x.estado];
      if (x.res) estado = x.res;
      return h('li', { class: 'subir-fila ' + x.estado },
        h('label', { class: 'subir-check' },
          h('input', { type: 'checkbox', checked: !!x.marcado, disabled: subir.subiendo || x.estado === 'no' || x.estado === 'repetido', onchange: function () { x.marcado = this.checked; pintarSubir(); } }),
          h('span', { class: 'subir-nombre', text: x.nombre })),
        h('span', { class: 'subir-info' }, Subir.nombreMes(x.mes) + ' · ', x.estado === 'no' ? '' : sel, ' · ', h('b', { text: estado }),
          d.ruta ? h('span', { class: 'subir-ruta', text: ' → ' + d.ruta }) : (d.existe === false && x.estado !== 'no' ? h('span', { class: 'subir-ruta', text: ' → la carpeta todavía no existe: se crea al subir' }) : null),
          d.error ? h('span', { class: 'subir-ruta', text: ' · ' + d.error }) : null));
    }
    var porSubir = h('ul', { class: 'subir-lista' }), resto = h('ul', { class: 'subir-lista' });
    subir.items.forEach(function (x) { (x.estado === 'falta' || x.estado === 'distinto' || x.res ? porSubir : resto).appendChild(fila(x)); });
    if (porSubir.children.length) c.appendChild(porSubir);
    if (resto.children.length) c.appendChild(h('details', { class: 'subir-resto' }, h('summary', { text: 'Ver los que ya están o no se suben (' + resto.children.length + ')' }), resto));

    if (subir.resultado) c.appendChild(h('div', { class: 'alerta subir-ok', text: subir.resultado }));
    var it = itemSubirDrive();
    c.appendChild(h('div', { class: 'botones', style: 'margin-top:10px' },
      h('button', { class: 'btn primario', type: 'button', disabled: subir.subiendo || !marcados.length, onclick: subirMarcados },
        subir.subiendo ? 'Subiendo…' : '📤 Subir ' + marcados.length + (marcados.length === 1 ? ' archivo' : ' archivos')),
      subir.resultado && it ? h('button', { class: 'btn', type: 'button', onclick: function () { marcarAgenda(it, 'HECHO', 'Anotado: archivos subidos al Drive'); $('dlg-subir').close(); } }, 'Marcar el recordatorio como hecho') : null));
  }

  function subirMarcados() {
    var l = subir.items.filter(function (x) { return x.marcado; });
    if (!l.length || subir.subiendo) return;
    subir.subiendo = true; subir.resultado = null; subir.error = '';
    var ok = 0, yaEstaban = 0, errores = 0;
    pintarSubir();
    l.reduce(function (p, x, i) {
      return p.then(function () {
        x.res = 'Subiendo… (' + (i + 1) + ' de ' + l.length + ')'; pintarSubir();
        return leerComo(x.file, 'url').then(function (url) {
          return apiPost({ a: 'subirArchivo', destino: x.destino, nombre: x.nombre, tipo: x.file.type || '', b64: String(url).split(',')[1] || '' });
        }).then(function (r) {
          if (r.ya) { yaEstaban++; x.res = '✓ Ya estaba'; } else { ok++; x.res = '✓ Subido'; }
          x.marcado = false; x.estado = 'ya';
          var d = subir.existentes[x.destino]; if (d) { d.archivos = (d.archivos || []).concat([{ n: x.nombre, s: x.tam }]); d.existe = true; d.ruta = d.ruta || r.ruta; }
        }).catch(function (e) { errores++; x.res = '✗ ' + traducirError(e); });
      });
    }, Promise.resolve()).then(function () {
      subir.subiendo = false;
      subir.resultado = 'Listo: ' + ok + ' subidos' + (yaEstaban ? ', ' + yaEstaban + ' ya estaban' : '') + (errores ? ', ' + errores + ' con error (volvé a tocar Subir para reintentar)' : '') + '.';
      l.forEach(function (x) { if (/^✗/.test(x.res || '')) x.marcado = true; });
      pintarSubir();
    });
  }

  function pintarCarpetasSubir(caja, c) {
    caja.textContent = '';
    function enlace(x) {
      return h('li', null,
        h('a', { class: 'btn chico', href: x.url, target: '_blank', rel: 'noopener' }, x.titulo + ' ↗'),
        h('span', { class: 'aviso-drive-ruta', text: ' ' + x.que + (x.falta ? ' · no hay carpeta propia: se abre ' : ' → ') + x.ruta }));
    }
    caja.appendChild(h('div', { class: 'aviso-drive-sub', text: '📁 Dónde va cada cosa (abrí la carpeta y arrastrá los archivos):' }));
    var ul = h('ul', { class: 'aviso-drive-lista' });
    ul.appendChild(enlace(c.facturas));
    caja.appendChild(ul);
    (c.meses || []).forEach(function (m) {
      caja.appendChild(h('div', { class: 'aviso-drive-sub', text: m.mes + (m.faltaMes ? ' (todavía no existe la carpeta del mes):' : ':') }));
      var l = h('ul', { class: 'aviso-drive-lista' });
      m.carpetas.forEach(function (x) { l.appendChild(enlace(x)); });
      caja.appendChild(l);
    });
  }

  function recibirAgenda(d) {
    agenda.datos = d;
    agenda.error = '';
    guardar(LS.agenda, d);
    actualizarAlertasAgenda();
  }

  function cargarAgenda() {
    if (!estado.cfg) return Promise.resolve();
    return enviarCola().then(function () {
      // Con cambios todavía sin enviar, la copia del teléfono es la que está al día.
      if (cola.items.some(function (x) { return /^agenda/.test(x.cuerpo.a); })) { var e = new Error('Sin conexión'); e.red = true; throw e; }
      return api({ a: 'agenda' });
    }).then(function (d) {
      if (!d.items) throw new Error('El servidor (Apps Script) todavía no tiene la Agenda: falta pegar el código nuevo y crear una "Nueva versión".');
      recibirAgenda(d);
      asegurarSubirDrive();
    }).catch(function (e) { agenda.error = esDeRed(e) && agenda.datos ? 'Sin conexión: podés seguir usando la agenda; los cambios se envían solos al volver la señal.' : traducirError(e); }).then(function () {
      if (estado.vista === 'agenda' && !agenda.form) pintarAgenda();      // no le borra lo que está escribiendo
    });
  }

  function nuevoAgenda(datos) {
    agenda.form = Object.assign({ tipo: 'VENCIMIENTO', titulo: '', e: '', d: '', fecha: '', hora: '', fatal: false, lugar: 'DESPACHO', frecuencia: 'MENSUAL', notas: '' }, datos || {});
    if (estado.vista === 'agenda') pintarAgenda(); else cambiarVista('agenda');
  }

  function marcarAgenda(it, accion, texto) {
    mandar({ a: 'agendaMarcar', id: it.id, accion: accion, fecha: hoyInput() }, texto + ': ' + it.titulo).then(function (d) {
      if (d) recibirAgenda(d);
      else agendaLocal(function (items) {
        var x = items.filter(function (y) { return y.id === it.id; })[0];
        if (!x) return items;
        if (accion === 'BORRAR') return items.filter(function (y) { return y !== x; });
        if (accion === 'HECHO') { if (x.tipo !== 'RECURRENTE') x.estado = 'HECHO'; x.ultHecho = hoyInput(); }
        if (accion === 'REABRIR') { x.estado = 'PENDIENTE'; x.ultHecho = ''; }
        return items;
      });
      pintarAgenda();
      aviso(texto + (d ? '' : ' (sin conexión: se envía al volver la señal)'));
    }).catch(function (e) { aviso(traducirError(e)); });
  }

  /** Cambio hecho sin conexión: se aplica a la copia del teléfono (el servidor lo recibe después, desde la cola). */
  function agendaLocal(cambiar) {
    var d = agenda.datos || { ok: true, items: [], inhabiles: [] };
    d.items = cambiar(d.items.slice());
    recibirAgenda(d);
  }

  function tarjetaAgenda(it, hoy, inh) {
    var n = Agenda.nivel(it, hoy), hecho = n === 'hecho';
    return h('div', { class: 'item-agenda nivel-' + n },
      h('div', { class: 'agenda-chips' },
        it.fatal ? h('span', { class: 'chip-fatal', text: 'PLAZO FATAL' }) : null,
        it.lugar ? h('span', { class: 'chip-tipo', text: Agenda.LUGARES[it.lugar] }) : null),
      h('div', { class: 'agenda-titulo', text: it.titulo }),
      h('div', { class: 'agenda-cuando', text: Agenda.texto(it, hoy, inh) }),
      it.e ? h('button', { class: 'agenda-expte', type: 'button', onclick: function () { verJuicio(it.e); } }, 'Expte. ' + it.e + (it.d ? ' · ' + it.d : '') + ' ›') : null,
      it.notas ? h('div', { class: 'ayuda chica agenda-notas', text: it.notas }) : null,
      h('div', { class: 'botones-hon' },
        hecho ? h('button', { class: 'btn', type: 'button', onclick: function () { marcarAgenda(it, 'REABRIR', 'Volvió a quedar pendiente'); } }, 'Deshacer')
              : h('button', { class: 'btn primario', type: 'button', onclick: function () { marcarAgenda(it, 'HECHO', 'Marcado como cumplido'); } }, 'Cumplido'),
        h('button', { class: 'btn', type: 'button', onclick: function () { nuevoAgenda(it); window.scrollTo(0, 0); } }, 'Editar'),
        h('button', { class: 'btn', type: 'button', onclick: function () {
          if (confirm('¿Borrar "' + it.titulo + '" de la agenda?')) marcarAgenda(it, 'BORRAR', 'Borrado de la agenda');
        } }, 'Borrar')));
  }

  function formAgenda(inh) {
    var f = agenda.form, campos = h('div', { class: 'form-hon-campos' }), error = h('p', { class: 'error', hidden: true });
    var tipo = h('select', { class: 'campo-form', 'aria-label': 'Qué vas a cargar' }, Object.keys(Agenda.TIPOS).map(function (k) {
      return h('option', { value: k, text: Agenda.TIPOS[k], selected: k === f.tipo });
    }));
    tipo.addEventListener('change', function () { f.tipo = tipo.value; pintarAgenda(); });
    var campo = function (etiqueta, nodo) { return h('div', { class: 'campo-rh' }, h('label', { class: 'etiqueta', text: etiqueta }), nodo); };
    var enlazar = function (input, clave) { input.addEventListener('input', function () { f[clave] = input.value; }); return input; };

    campos.appendChild(campo('Qué', enlazar(h('input', { class: 'campo-form', value: f.titulo, maxlength: '300', placeholder: f.tipo === 'RECURRENTE' ? 'Ej.: Subir la constancia de ARCA' : 'Ej.: Contestar traslado' }), 'titulo')));

    if (f.tipo === 'VENCIMIENTO' || f.tipo === 'AUDIENCIA') {
      var fecha = enlazar(h('input', { class: 'campo-form', type: 'date', value: f.fecha }), 'fecha');
      campos.appendChild(campo('Fecha', fecha));
    }
    if (f.tipo === 'VENCIMIENTO') {
      var fatal = h('input', { type: 'checkbox', checked: f.fatal });
      fatal.addEventListener('change', function () { f.fatal = fatal.checked; });
      campos.appendChild(h('label', { class: 'check-hon' }, fatal, ' Plazo fatal (avisa todos los días desde 7 días antes)'));
      // Contar días hábiles con el calendario judicial de la planilla.
      var desde = h('input', { class: 'campo-form', type: 'date', value: hoyInput() }), cuantos = h('input', { class: 'campo-form', type: 'number', min: '1', max: '365', inputmode: 'numeric', placeholder: 'Ej.: 5' });
      var resultado = h('div', { class: 'ayuda chica' });
      campos.appendChild(h('details', { class: 'agenda-contar' }, h('summary', { text: 'Contar días hábiles' }),
        h('div', { class: 'form-hon-campos' }, campo('Desde (notificación)', desde), campo('Días hábiles', cuantos),
          h('button', { class: 'btn', type: 'button', onclick: function () {
            var n = parseInt(cuantos.value, 10);
            if (!Agenda.fechaValida(desde.value) || !(n >= 1 && n <= 365)) { resultado.textContent = 'Completá la fecha y los días.'; return; }
            f.fecha = Agenda.sumarHabiles(desde.value, n, inh);
            fecha.value = f.fecha;
            resultado.textContent = 'Se cumple el ' + Agenda.dmy(f.fecha) + '. Quedó cargado en Fecha.';
          } }, 'Calcular'), resultado,
          h('div', { class: 'ayuda chica', text: 'Cuenta desde el día siguiente y saltea fines de semana, feriados y ferias de la pestaña CALENDARIO. Controlá el resultado antes de guardar.' }))));
    }
    if (f.tipo === 'AUDIENCIA') campos.appendChild(campo('Hora', enlazar(h('input', { class: 'campo-form', type: 'time', value: f.hora }), 'hora')));
    if (f.tipo === 'TAREA') {
      campos.appendChild(campo('Dónde se hace', enlazar(h('select', { class: 'campo-form' }, Object.keys(Agenda.LUGARES).map(function (k) {
        return h('option', { value: k, text: Agenda.LUGARES[k], selected: k === f.lugar });
      })), 'lugar')));
    }
    if (f.tipo === 'RECURRENTE') {
      campos.appendChild(campo('Cada cuánto', enlazar(h('select', { class: 'campo-form' }, Object.keys(Agenda.FRECUENCIAS).map(function (k) {
        return h('option', { value: k, text: Agenda.FRECUENCIAS[k], selected: k === f.frecuencia });
      })), 'frecuencia')));
    }

    // Juicio relacionado (optativo)
    var cajaJuicio = h('div', { class: 'form-hon-campos' });
    var pintarJuicio = function () {
      cajaJuicio.textContent = '';
      if (f.e) {
        cajaJuicio.appendChild(h('div', { class: 'agenda-juicio' }, h('span', { text: 'Expte. ' + f.e + (f.d ? ' · ' + f.d : '') }),
          h('button', { class: 'btn', type: 'button', onclick: function () { f.e = ''; f.d = ''; pintarJuicio(); } }, 'Quitar')));
        return;
      }
      var lista = h('div', { class: 'man-lista' });
      var inp = h('input', { class: 'campo-form', type: 'search', autocomplete: 'off', placeholder: 'Expediente o deudor', 'aria-label': 'Juicio relacionado' });
      inp.addEventListener('input', function () {
        lista.textContent = '';
        var t = inp.value.trim();
        if (!t) return;
        Buscador.buscar(estado.indice, t, 5).forEach(function (r) {
          var x = estado.filas[r.i];
          lista.appendChild(h('button', { class: 'man-item', type: 'button', onclick: function () { f.e = x.e; f.d = x.d; pintarJuicio(); } },
            h('b', { text: x.d }), h('span', { text: 'Expte. ' + x.e })));
        });
      });
      cajaJuicio.appendChild(inp);
      cajaJuicio.appendChild(lista);
    };
    pintarJuicio();
    campos.appendChild(campo('Juicio (optativo)', cajaJuicio));
    campos.appendChild(campo('Notas (optativo)', enlazar(h('textarea', { class: 'campo-form', rows: '2', maxlength: '1000' }, f.notas), 'notas')));

    var guardarBtn = h('button', { class: 'btn primario', type: 'submit' }, f.id ? 'Guardar cambios' : 'Agregar a la agenda');
    var form = h('form', { class: 'panel form-hon form-agenda' }, h('h2', { text: f.id ? 'Editar' : 'Agregar' }), campo('Qué vas a cargar', tipo), campos, error,
      h('div', { class: 'botones-hon' }, guardarBtn, h('button', { class: 'btn', type: 'button', onclick: function () { agenda.form = null; pintarAgenda(); } }, 'Cancelar')));
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      error.hidden = true;
      var v = Agenda.validar(f, inh);
      if (!v.ok) { error.textContent = v.error; error.hidden = false; return; }
      guardarBtn.disabled = true;
      // El id de lo nuevo lo pone la app: así se puede editar o marcar aunque todavía no haya llegado al servidor.
      var nuevo = !f.id, item = Object.assign({}, f, { id: f.id || 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5) });
      mandar({ a: 'agendaGuardar', item: item, nuevo: nuevo, creado: hoyInput() }, (nuevo ? 'Agregar a la agenda: ' : 'Editar: ') + v.item.titulo).then(function (d) {
        agenda.form = null;
        agenda.grupo = GRUPOS_AGENDA.filter(function (g) { return g.tipo === f.tipo; })[0].id;   // abre la tarjeta de lo que se guardó
        if (d) recibirAgenda(d);
        else agendaLocal(function (items) {
          var previo = items.filter(function (y) { return y.id === item.id; })[0];
          var x = Object.assign({ estado: 'PENDIENTE', creado: hoyInput(), ultHecho: '' }, previo || {}, v.item, { id: item.id });
          return previo ? items.map(function (y) { return y === previo ? x : y; }) : items.concat([x]);
        });
        pintarAgenda();
        aviso(d ? d.aviso || 'Guardado en la agenda' : (v.aviso ? v.aviso + ' · ' : '') + 'Guardado en el teléfono: se envía al volver la señal');
      }).catch(function (e) {
        guardarBtn.disabled = false;
        error.textContent = traducirError(e);
        error.hidden = false;
      });
    });
    return form;
  }

  function seccionAgenda(titulo, items, hoy, inh, vacio, extra) {
    return h('section', { class: 'seccion-agenda' }, titulo ? h('h2', { text: titulo + (items.length ? ' (' + items.length + ')' : '') }) : null, extra || null,
      items.length ? items.map(function (it) { return tarjetaAgenda(it, hoy, inh); }) : h('p', { class: 'ayuda chica', text: vacio }));
  }

  // Lo que dice cada tarjeta de la Agenda.
  function resumenGrupoAgenda(g, items, hoy) {
    if (g.id === 'recurrentes') {
      var faltan = items.filter(function (x) { return !Agenda.recurrenteHecha(x, hoy); }).length;
      return { numero: faltan, unidad: faltan === 1 ? 'pendiente' : 'pendientes', info: [items.length ? items.length + ' en total' : 'Ninguna cargada'] };
    }
    var r = { numero: items.length, unidad: items.length === 1 ? 'pendiente' : 'pendientes', info: [] };
    if (g.id === 'tareas') { r.info.push(items.length ? 'Sin fecha fija' : 'Nada pendiente'); return r; }
    var al = Agenda.alertas(items, hoy);
    if (al.vencidos || al.hoy) { r.alerta = '⚠ ' + Agenda.textoAlertas(al); r.grave = true; }
    else if (al.total) r.info.push(Agenda.textoAlertas(al));
    else if (items.length) r.info.push((g.id === 'audiencias' ? 'Próxima: ' : 'Próximo: ') + Agenda.dmy(items[0].fecha).slice(0, 5));
    else r.info.push('Nada cargado');
    return r;
  }

  function pintarAgenda() {
    var cont = $('agenda');
    cont.textContent = '';
    if (!estado.cfg) { cont.appendChild(h('p', { class: 'ayuda', text: 'Configurá la app primero (engranaje).' })); return; }
    if (agenda.error) cont.appendChild(h('div', { class: 'alerta', text: agenda.error + (agenda.datos && !/^Sin conexión/.test(agenda.error) ? ' Lo que ves es la última copia guardada.' : '') }));
    if (!agenda.datos) { if (!agenda.error) cont.appendChild(h('p', { class: 'ayuda', text: 'Cargando la agenda…' })); return; }

    var hoy = hoyInput(), inh = inhabilesAgenda(), s = Agenda.secciones(agenda.datos.items, hoy);
    var abierto = GRUPOS_AGENDA.filter(function (g) { return g.id === agenda.grupo; })[0];
    var volver = function () { abrirGrupoAgenda(null); };
    if (abierto) cont.appendChild(cabeceraGrupo(abierto.nombre, volver));
    if (agenda.form) cont.appendChild(formAgenda(inh));
    else cont.appendChild(h('div', { class: 'botones', style: 'margin-bottom:12px' }, h('button', { class: 'btn primario', type: 'button', onclick: function () { nuevoAgenda(); } }, '+ Agregar'),
      h('button', { class: 'btn', type: 'button', onclick: function () { abrirSubirDrive(); } }, '📤 Subir al Drive (solo lo que falta)')));

    if (!abierto) {
      var tarjetas = h('div', { class: 'tarjetas-grupo cuatro' });
      GRUPOS_AGENDA.forEach(function (g) {
        tarjetas.appendChild(tarjetaGrupo(Object.assign({ nombre: g.nombre, entrar: true, onclick: function () { abrirGrupoAgenda(g.id); } }, resumenGrupoAgenda(g, s[g.id], hoy))));
      });
      cont.appendChild(tarjetas);
    } else if (abierto.id === 'tareas') {
      var lugares = {};
      s.tareas.forEach(function (t) { lugares[t.lugar] = true; });
      var filtro = Object.keys(lugares).length > 1 ? h('div', { class: 'seg agenda-filtro' }, ['TODOS'].concat(Object.keys(lugares)).map(function (k) {
        return h('button', { type: 'button', class: agenda.lugar === k ? 'activo' : '', onclick: function () { agenda.lugar = k; pintarAgenda(); } }, k === 'TODOS' ? 'Todas' : Agenda.LUGARES[k]);
      })) : null;
      var tareas = s.tareas.filter(function (t) { return !filtro || agenda.lugar === 'TODOS' || t.lugar === agenda.lugar; });
      cont.appendChild(seccionAgenda('', tareas, hoy, inh, abierto.vacio, filtro));
    } else cont.appendChild(seccionAgenda('', s[abierto.id], hoy, inh, abierto.vacio));
    if (abierto) { cont.appendChild(pieGrupo(volver)); return; }

    if (s.hechos.length) {
      cont.appendChild(h('button', { class: 'btn', type: 'button', onclick: function () { agenda.verHechos = !agenda.verHechos; pintarAgenda(); } }, (agenda.verHechos ? 'Ocultar' : 'Ver') + ' cumplidos (' + s.hechos.length + ')'));
      if (agenda.verHechos) cont.appendChild(seccionAgenda('Cumplidos', s.hechos, hoy, inh, ''));
    }
  }

  // ───────── Seguimientos especiales (las reglas están en seguimientos.js) ─────────
  // Listas propias de juicios para seguir de cerca: cada lista es una tarjeta. Funciona sin conexión igual que la Agenda.
  var seg = { datos: null, error: '', grupo: null, form: null, filas: null, mapa: {} };   // grupo: lista abierta (null = las tarjetas)

  function filaDeExpte(e) {   // (antes se llamaba filaMaestro y tapaba la de Honorarios)
    if (seg.filas !== estado.filas) { seg.filas = estado.filas; seg.mapa = {}; estado.filas.forEach(function (f) { seg.mapa[f.e] = f; }); }
    return seg.mapa[e] || null;
  }
  /** La fila de HONORARIOS de un expediente (solo con Honorarios desbloqueado). */
  function itemHon(e) {
    if (!hon.datos) return null;
    var k = Buscador.exptesDe(e)[0], ix = filasHon(hon.datos);
    var xs = ix.items.filter(function (x) { return Buscador.exptesDe(x.e)[0] === k; });
    return xs.filter(function (x) { return !x.soloFila; })[0] || xs[0] || null;   // primero la fila con datos completos
  }
  function esListaHon(id) { return Seguimientos.esDeHonorarios(Seguimientos.lista(datosSeg(), id)); }
  /**
   * Estado y último movimiento del MAESTRO (sin los datos del MAESTRO todavía cargados no se avisa nada).
   * En la lista de honorarios: de la planilla HONORARIOS (PENDIENTE/COBRADO y la última línea del TRAMITE PENDIENTE);
   * con Honorarios bloqueado no se avisa nada (los datos de honorarios solo se ven con el PIN).
   */
  function filaSeg(e, s) {
    if (s && esListaHon(s.lista)) {
      if (!hon.datos) return {};
      var x = itemHon(e);
      if (!x) return { noEsta: true, fuente: 'HONORARIOS' };
      return { fuente: 'HONORARIOS', g: x.soloFila ? '' : (x.pago || x.color === '#ffff00' ? 'COBRADO' : 'PENDIENTE'), ultMov: x.ult ? x.ult.fecha : '' };
    }
    if (!estado.filas.length) return {};
    var f = filaDeExpte(e);
    return f ? { g: f.g || '', ultMov: ultimoMovIso(f) } : null;
  }
  function datosSeg() { return seg.datos || { listas: [], seguidos: [] }; }

  function actualizarAlertasSeg() {
    var n = seg.datos ? Seguimientos.contarGraves(seg.datos, filaSeg, hoyInput()) : 0, c = $('cuenta-seg');
    c.textContent = String(n);
    c.hidden = !n;
  }

  function recibirSeg(d) {
    seg.datos = { listas: d.listas, seguidos: d.seguidos };
    seg.error = '';
    guardar(LS.seg, seg.datos);
    actualizarAlertasSeg();
  }

  function cargarSeg() {
    if (!estado.cfg) return Promise.resolve();
    return enviarCola().then(function () {
      // Con cambios todavía sin enviar, la copia del teléfono es la que está al día.
      if (cola.items.some(function (x) { return /^seg/.test(x.cuerpo.a); })) { var e = new Error('Sin conexión'); e.red = true; throw e; }
      return api({ a: 'seguimientos' });
    }).then(function (d) {
      if (!d.listas) throw new Error('El servidor (Apps Script) todavía no tiene los Seguimientos: falta pegar el código nuevo y crear una "Nueva versión".');
      recibirSeg(d);
    }).catch(function (e) { seg.error = esDeRed(e) && seg.datos ? 'Sin conexión: podés seguir usando los seguimientos; los cambios se envían solos al volver la señal.' : traducirError(e); }).then(function () {
      if (estado.vista === 'seguimientos' && !seg.form) pintarSeg();      // no le borra lo que está escribiendo
    });
  }

  /** Manda el cambio. Primero lo prueba en el teléfono con las mismas reglas del servidor: sin señal queda así y se envía después. */
  function cambiarSeg(cuerpo, desc) {
    var local = Seguimientos.aplicar(datosSeg(), cuerpo, hoyInput());
    if (!local.ok) { aviso(local.error); return Promise.resolve(false); }
    return mandar(cuerpo, desc).then(function (d) {
      recibirSeg(d || local.datos);
      seg.form = null;
      pintarSeg();
      aviso(d ? d.aviso || local.aviso : local.aviso + ' (sin conexión: se envía al volver la señal)');
      return true;
    }).catch(function (e) { aviso(traducirError(e)); return false; });
  }

  function idSeg() { return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }

  /** Desde la ficha del juicio ("Seguir") o desde la pestaña. */
  function nuevoSeguido(datos) {
    var ls = Seguimientos.activas(datosSeg());
    seg.form = Object.assign({ tipo: 'seguido', lista: seg.grupo || (ls[0] && ls[0].id) || '', e: '', d: '', nota: '', revisar: '' }, datos || {});
    if (estado.vista === 'seguimientos') { pintarSeg(); window.scrollTo(0, 0); } else cambiarVista('seguimientos');
  }

  function marcarSeg(s, accion) {
    var f = filaSeg(s.e, s) || {};
    return cambiarSeg({ a: 'segMarcar', id: s.id, accion: accion, fecha: hoyInput(), estadoRev: f.g || '', movRev: f.ultMov || '' },
                      (accion === 'QUITAR' ? 'Quitar del seguimiento: ' : 'Revisado: ') + (s.d || s.e));
  }

  function tarjetaSeguido(x, hoy) {
    if (esListaHon(x.s.lista)) return tarjetaSeguidoHon(x, hoy);
    var s = x.s, f = estado.filas.length ? filaDeExpte(s.e) : null, ult = f ? Buscador.ultimaLinea(f.f) : null;
    var toca = x.alertas.some(function (a) { return a.tipo === 'REVISAR'; });   // el atraso ya se lee en la línea de la revisión
    return h('div', { class: 'item-agenda nivel-' + (toca ? 'vencido' : x.alertas.length ? 'cerca' : 'normal') },
      h('div', { class: 'agenda-chips' },
        f && f.g ? h('span', { class: 'estado ' + (COLOR_ESTADO[f.g] || ''), text: f.g }) : null,
        x.alertas.filter(function (a) { return a.tipo !== 'REVISAR'; }).map(function (a) { return h('span', { class: 'chip-alerta' + (a.grave ? ' grave' : ''), text: a.texto }); })),
      h('div', { class: 'agenda-titulo', text: s.d || 'Expte. ' + s.e }),
      h('div', { class: 'agenda-cuando', text: Seguimientos.textoRevision(s, hoy) + (s.ultRevision ? ' · última: ' + Agenda.dmy(s.ultRevision) : '') }),
      h('button', { class: 'agenda-expte', type: 'button', onclick: function () { verJuicio(s.e); } }, 'Expte. ' + s.e + ' · ver el juicio ›'),
      ult && ult.texto ? h('div', { class: 'seg-ultimo', text: 'Último en el MAESTRO: ' + (ult.fecha ? ult.fecha + ' · ' : '') + ult.texto }) : null,
      s.nota ? h('div', { class: 'ayuda chica agenda-notas', text: s.nota }) : null,
      h('div', { class: 'botones-hon' },
        h('button', { class: 'btn primario', type: 'button', onclick: function () { marcarSeg(s, 'REVISADO'); } }, 'Revisado'),
        h('button', { class: 'btn', type: 'button', onclick: function () { nuevoSeguido(s); } }, 'Editar'),
        h('button', { class: 'btn', type: 'button', onclick: function () { if (confirm('¿Quitar ' + (s.d || s.e) + ' de esta lista?')) marcarSeg(s, 'QUITAR'); } }, 'Quitar')));
  }

  /** Tarjeta de la lista de honorarios: datos de la planilla HONORARIOS (con el PIN puesto). */
  function tarjetaSeguidoHon(x, hoy) {
    var s = x.s, it = itemHon(s.e), fh = filaSeg(s.e, s) || {};
    var toca = x.alertas.some(function (a) { return a.tipo === 'REVISAR'; });
    var infoHon = !hon.datos
      ? h('div', { class: 'seg-ultimo' }, '🔒 Para ver el último trámite de HONORARIOS, ', h('a', { href: '#', onclick: function (ev) { ev.preventDefault(); cambiarVista('honorarios'); }, text: 'poné el PIN de Honorarios' }), '.')
      : it && it.ult ? h('div', { class: 'seg-ultimo', text: 'Último en HONORARIOS: ' + fechaIsoCorta(it.ult.fecha) + ' · ' + it.ult.texto })
      : it ? h('div', { class: 'seg-ultimo', text: 'Sin líneas con fecha en el TRAMITE PENDIENTE' }) : null;
    return h('div', { class: 'item-agenda nivel-' + (toca ? 'vencido' : x.alertas.length ? 'cerca' : 'normal') },
      h('div', { class: 'agenda-chips' },
        fh.g ? h('span', { class: 'chip-tipo' + (fh.g === 'PENDIENTE' ? ' cancela' : ''), text: fh.g }) : null,
        it && it.monto ? h('span', { class: 'chip-tipo', text: importe(it.monto) }) : null,
        x.alertas.filter(function (a) { return a.tipo !== 'REVISAR'; }).map(function (a) { return h('span', { class: 'chip-alerta' + (a.grave ? ' grave' : ''), text: a.texto }); })),
      h('div', { class: 'agenda-titulo', text: s.d || (it && it.d) || 'Expte. ' + s.e }),
      h('div', { class: 'agenda-cuando', text: Seguimientos.textoRevision(s, hoy) + (s.ultRevision ? ' · última: ' + Agenda.dmy(s.ultRevision) : '') }),
      // Va directo a la fila del juicio en la planilla HONORARIOS (Carlos, 16/12/2026); sin los datos de Honorarios, a la pestaña.
      it && it.r && urlFilaHon(it.r)
        ? h('a', { class: 'agenda-expte', href: urlFilaHon(it.r), target: '_blank', rel: 'noopener' }, 'Expte. ' + s.e + ' · abrir su fila en HONORARIOS (fila ' + it.r + ') ↗')
        : h('button', { class: 'agenda-expte', type: 'button', onclick: function () { abrirEnHonorarios(s.e); } }, 'Expte. ' + s.e + ' · ver en Honorarios ›'),
      infoHon,
      s.nota ? h('div', { class: 'ayuda chica agenda-notas', text: s.nota }) : null,
      h('div', { class: 'botones-hon' },
        h('button', { class: 'btn primario', type: 'button', onclick: function () { marcarSeg(s, 'REVISADO'); } }, 'Revisado'),
        h('button', { class: 'btn', type: 'button', onclick: function () { nuevoSeguido(s); } }, 'Editar'),
        h('button', { class: 'btn', type: 'button', onclick: function () { if (confirm('¿Quitar ' + (s.d || s.e) + ' de esta lista?')) marcarSeg(s, 'QUITAR'); } }, 'Quitar')));
  }

  function formSeguido() {
    var f = seg.form, ls = Seguimientos.activas(datosSeg()), error = h('p', { class: 'error', hidden: true });
    var campo = function (etiqueta, nodo) { return h('div', { class: 'campo-rh' }, h('label', { class: 'etiqueta', text: etiqueta }), nodo); };
    var lista = h('select', { class: 'campo-form' }, ls.map(function (l) { return h('option', { value: l.id, text: l.nombre + ' (cada ' + l.dias + ' días)', selected: l.id === f.lista }); }));
    if (!f.lista && ls[0]) f.lista = ls[0].id;
    lista.addEventListener('change', function () { f.lista = lista.value; if (!f.id && !f.e) pintarJuicio(); });
    var revisar = h('input', { class: 'campo-form', type: 'date', value: f.revisar || '' });
    revisar.addEventListener('input', function () { f.revisar = revisar.value; });
    var nota = h('textarea', { class: 'campo-form', rows: '2', maxlength: '1000', placeholder: 'Ej.: esperar el informe del banco' }, f.nota || '');
    nota.addEventListener('input', function () { f.nota = nota.value; });

    // El juicio: se elige solo al agregar (para cambiarlo, se quita y se agrega otro).
    var cajaJuicio = h('div', { class: 'form-hon-campos' });
    var pintarJuicio = function () {
      cajaJuicio.textContent = '';
      if (f.e) {
        cajaJuicio.appendChild(h('div', { class: 'agenda-juicio' }, h('span', { text: 'Expte. ' + f.e + (f.d ? ' · ' + f.d : '') }),
          f.id ? null : h('button', { class: 'btn', type: 'button', onclick: function () { f.e = ''; f.d = ''; pintarJuicio(); } }, 'Cambiar')));
        return;
      }
      var res = h('div', { class: 'man-lista' }), enHon = esListaHon(f.lista);
      // En la lista de honorarios se busca en la planilla HONORARIOS (Carlos, 16/12/2026); sin el PIN, en el MAESTRO.
      var inp = h('input', { class: 'campo-form', type: 'search', autocomplete: 'off', placeholder: enHon && hon.datos ? 'Buscar en HONORARIOS: expediente, deudor o CUIT' : 'Expediente o deudor', 'aria-label': 'Juicio' });
      inp.addEventListener('input', function () {
        res.textContent = '';
        var t = inp.value.trim();
        if (!t) return;
        if (enHon && hon.datos) {
          var xs = buscarHon(hon.datos, t).slice(0, 6);
          if (!xs.length) res.appendChild(h('p', { class: 'ayuda chica', text: 'No está en la planilla HONORARIOS.' }));
          xs.forEach(function (x) {
            res.appendChild(h('button', { class: 'man-item', type: 'button', onclick: function () { f.e = x.e; f.d = x.d; pintarJuicio(); } },
              h('b', { text: x.d || 'Fila ' + x.r }), h('span', { text: 'Expte. ' + x.e + (x.monto ? ' · ' + importe(x.monto) : '') + (x.pago ? ' · COBRADO' : '') })));
          });
          return;
        }
        Buscador.buscar(estado.indice, t, 5).forEach(function (r) {
          var x = estado.filas[r.i];
          res.appendChild(h('button', { class: 'man-item', type: 'button', onclick: function () { f.e = x.e; f.d = x.d; pintarJuicio(); } },
            h('b', { text: x.d }), h('span', { text: 'Expte. ' + x.e })));
        });
      });
      cajaJuicio.appendChild(inp);
      if (enHon && !hon.datos) cajaJuicio.appendChild(h('p', { class: 'ayuda chica' }, '🔒 Para buscar en la planilla HONORARIOS, ',
        h('a', { href: '#', onclick: function (ev) { ev.preventDefault(); cambiarVista('honorarios'); }, text: 'poné el PIN de Honorarios' }), ' y volvé. Mientras tanto busca en el MAESTRO.'));
      cajaJuicio.appendChild(res);
    };
    pintarJuicio();

    var guardarBtn = h('button', { class: 'btn primario', type: 'submit' }, f.id ? 'Guardar cambios' : 'Agregar al seguimiento');
    var form = h('form', { class: 'panel form-hon form-agenda' }, h('h2', { text: f.id ? 'Editar seguimiento' : 'Agregar un juicio' }),
      campo('Juicio', cajaJuicio), campo('Lista', lista),
      campo('Próxima revisión (optativo: si no, cuenta los días de la lista)', revisar),
      campo('Nota (optativo)', nota), error,
      h('div', { class: 'botones-hon' }, guardarBtn, h('button', { class: 'btn', type: 'button', onclick: function () { seg.form = null; pintarSeg(); } }, 'Cancelar')));
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var v = Seguimientos.validarSeguido(f);
      if (!v.ok) { error.textContent = v.error; error.hidden = false; return; }
      var fm = filaSeg(f.e, { lista: f.lista }) || {}, item = Object.assign({}, v.item, { id: f.id || idSeg() });
      guardarBtn.disabled = true;
      cambiarSeg({ a: 'segGuardar', item: item, nuevo: !f.id, creado: hoyInput(), estadoRev: fm.g || '', movRev: fm.ultMov || '' },
                 (f.id ? 'Editar seguimiento: ' : 'Seguir: ') + (f.d || f.e)).then(function (ok) {
        if (ok) { seg.grupo = item.lista; pintarSeg(); } else guardarBtn.disabled = false;
      });
    });
    return form;
  }

  function formLista() {
    var f = seg.form, error = h('p', { class: 'error', hidden: true });
    var campo = function (etiqueta, nodo) { return h('div', { class: 'campo-rh' }, h('label', { class: 'etiqueta', text: etiqueta }), nodo); };
    var nombre = h('input', { class: 'campo-form', value: f.nombre || '', maxlength: '60', placeholder: 'Ej.: Embargos en curso' });
    nombre.addEventListener('input', function () { f.nombre = nombre.value; });
    var dias = h('input', { class: 'campo-form', type: 'number', min: '1', max: '365', inputmode: 'numeric', value: String(f.dias || '') });
    dias.addEventListener('input', function () { f.dias = Number(dias.value); });
    var cuantos = f.id ? Seguimientos.activos(datosSeg()).filter(function (s) { return s.lista === f.id; }).length : 0;
    var borrar = f.id ? h('button', { class: 'btn', type: 'button', onclick: function () {
      if (!confirm('¿Borrar la lista "' + f.nombre + '"?' + (cuantos ? '\n\nSalen del seguimiento sus ' + cuantos + ' juicios (en la planilla quedan anotados).' : ''))) return;
      cambiarSeg({ a: 'segListaBorrar', id: f.id }, 'Borrar lista: ' + f.nombre).then(function (ok) { if (ok) { seg.grupo = null; pintarSeg(); } });
    } }, 'Borrar lista') : null;
    var form = h('form', { class: 'panel form-hon form-agenda' }, h('h2', { text: f.id ? 'Editar lista' : 'Nueva lista' }),
      campo('Nombre', nombre), campo('Revisar cada cuántos días', dias), error,
      h('div', { class: 'botones-hon' }, h('button', { class: 'btn primario', type: 'submit' }, f.id ? 'Guardar' : 'Crear lista'),
        h('button', { class: 'btn', type: 'button', onclick: function () { seg.form = null; pintarSeg(); } }, 'Cancelar'), borrar));
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var v = Seguimientos.validarLista(f);
      if (!v.ok) { error.textContent = v.error; error.hidden = false; return; }
      var id = f.id || idSeg();
      cambiarSeg({ a: 'segLista', lista: Object.assign({ id: id }, v.lista), nuevo: !f.id, creado: hoyInput() }, (f.id ? 'Editar lista: ' : 'Nueva lista: ') + v.lista.nombre)
        .then(function (ok) { if (ok) { seg.grupo = id; pintarSeg(); } });
    });
    return form;
  }

  function abrirListaSeg(id) {
    seg.grupo = id;
    seg.form = null;
    pintarSeg();
    window.scrollTo(0, 0);
  }

  function pintarSeg() {
    var cont = $('seguimientos');
    cont.textContent = '';
    if (!estado.cfg) { cont.appendChild(h('p', { class: 'ayuda', text: 'Configurá la app primero (engranaje).' })); return; }
    if (seg.error) cont.appendChild(h('div', { class: 'alerta', text: seg.error + (seg.datos && !/^Sin conexión/.test(seg.error) ? ' Lo que ves es la última copia guardada.' : '') }));
    if (!seg.datos) { if (!seg.error) cont.appendChild(h('p', { class: 'ayuda', text: 'Cargando los seguimientos…' })); return; }

    var hoy = hoyInput(), d = seg.datos, ls = Seguimientos.activas(d);
    var abierta = seg.grupo ? Seguimientos.lista(d, seg.grupo) : null;
    if (!abierta) seg.grupo = null;
    var volver = function () { abrirListaSeg(null); };
    if (abierta) cont.appendChild(cabeceraGrupo(abierta.nombre, volver));
    if (seg.form) cont.appendChild(seg.form.tipo === 'lista' ? formLista() : formSeguido());
    else cont.appendChild(h('div', { class: 'botones', style: 'margin-bottom:12px' },
      ls.length ? h('button', { class: 'btn primario', type: 'button', onclick: function () { nuevoSeguido(); } }, '+ Agregar juicio') : null,
      abierta ? h('button', { class: 'btn', type: 'button', onclick: function () { seg.form = Object.assign({ tipo: 'lista' }, abierta); pintarSeg(); } }, 'Editar lista')
              : h('button', { class: 'btn', type: 'button', onclick: function () { seg.form = { tipo: 'lista', nombre: '', dias: 7 }; pintarSeg(); } }, '+ Nueva lista')));

    if (!abierta) {
      var tarjetas = h('div', { class: 'tarjetas-grupo cuatro' });
      ls.forEach(function (l) {
        var r = Seguimientos.resumenLista(d, l, filaSeg, hoy);
        tarjetas.appendChild(tarjetaGrupo(Object.assign({ nombre: l.nombre, entrar: true, grave: r.graves > 0, onclick: function () { abrirListaSeg(l.id); } }, r)));
      });
      cont.appendChild(tarjetas);
      cont.appendChild(h('p', { class: 'ayuda chica', text: ls.length
        ? 'Cada lista es una tarjeta. Avisa cuando toca revisar un juicio, cuando cambia su estado o cuando hay un movimiento nuevo en el MAESTRO desde la última revisión. Lo que toca revisar llega también por mail a la mañana. Para sumar un juicio también podés usar "Seguir" en su ficha.'
        : 'No hay listas: creá una con "+ Nueva lista".' }));
      return;
    }
    var xs = Seguimientos.deLista(d, abierta.id, filaSeg, hoy);
    cont.appendChild(h('section', { class: 'seccion-agenda' }, xs.length ? xs.map(function (x) { return tarjetaSeguido(x, hoy); })
      : h('p', { class: 'ayuda chica', text: 'Lista vacía. Agregá juicios con "+ Agregar juicio" o con el botón "Seguir" en la ficha de cada juicio.' })));
    cont.appendChild(pieGrupo(volver));
  }

  function pintarEscritos() {
    var cont = $('escritos');
    cont.textContent = '';
    if (!estado.cfg) { cont.appendChild(h('p', { class: 'ayuda', text: 'Configurá la app primero (engranaje).' })); return; }

    // Modelo: buscador por palabras clave + lista en orden alfabético.
    var buscarM = h('input', { id: 'man-modelo', class: 'campo-form', type: 'search', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false',
                               placeholder: 'Buscar por palabra: cédula, oficio, bono, planilla…', value: manual.buscarModelo });
    var listaM = h('div', { class: 'man-lista' });
    var elegirTipo = function (id) {
      var pr = /^PROPIO:/.test(id) ? (estado.modelosPropios || []).filter(function (x) { return 'PROPIO:' + x.id === id; })[0] : null;
      if (pr && !esModelo(pr.base)) { aviso('Este modelo propio se apoya en un modelo que la app ya no tiene'); return; }
      manual.propio = pr || null;
      manual.tipo = pr ? pr.base : id; manual.ed = null; manual.buscarModelo = ''; buscarM.value = '';
      pintarModelos();
      if (manual.fila) elegirJuicio(manual.fila);   // vuelve a consultar con el tipo nuevo
      else { pintarEleccion(); $('man-expte').focus(); }
    };
    var pintarModelos = function () {
      if (btnGenerico) { btnGenerico.classList.toggle('primario', manual.tipo === 'GENERICO'); btnGenerico.setAttribute('aria-pressed', String(manual.tipo === 'GENERICO')); }
      if (selCuaderno) { pintarCuaderno(); if (selCuaderno.disabled) manual.cuaderno = ''; }
      manual.buscarModelo = buscarM.value;
      listaM.textContent = '';
      var t = buscarM.value.trim();
      var elegido = manual.propio ? { id: 'PROPIO:' + manual.propio.id, nombre: '★ ' + manual.propio.nombre }
                  : manual.tipo === 'GENERICO' ? { id: 'GENERICO', nombre: Modelos.MODELOS.GENERICO.nombre }
                  : Modelos.lista().filter(function (x) { return x.id === manual.tipo; })[0];
      if (elegido && !t) {
        listaM.appendChild(h('div', { class: 'man-elegido' }, h('b', { text: '✓ ' + elegido.nombre }),
          h('button', { class: 'btn chico', type: 'button', onclick: function () { manual.tipo = null; manual.propio = null; manual.ed = null; manual.previa = null; pintarModelos(); pintarEleccion(); buscarM.focus(); } }, 'Cambiar')));
        return;
      }
      var propios = t ? Redactar.buscarPropios(estado.modelosPropios, t) : (estado.modelosPropios || []);   // los de Carlos, primero
      propios.forEach(function (x) {
        listaM.appendChild(h('button', { class: 'man-item man-propio', type: 'button', onclick: function () { elegirTipo('PROPIO:' + x.id); } },
          h('b', { text: '★ ' + x.nombre }), h('span', { class: 'ayuda chica', text: ' · modelo propio' })));
      });
      var res = t ? Modelos.buscar(t) : Modelos.lista();
      res.forEach(function (x) { listaM.appendChild(h('button', { class: 'man-item', type: 'button', onclick: function () { elegirTipo(x.id); } }, h('b', { text: x.nombre }))); });
      res = res.concat(propios);
      if (!res.length) listaM.appendChild(h('p', { class: 'ayuda chica', text: 'Ningún modelo tiene esas palabras.' }));
    };
    buscarM.addEventListener('input', pintarModelos);
    var inp = h('input', { id: 'man-expte', class: 'campo-form', type: 'search', inputmode: 'search', autocomplete: 'off', autocorrect: 'off',
                           spellcheck: 'false', placeholder: 'Ej. 10420/26 o parte del nombre', value: manual.texto });
    var lista = h('div', { id: 'man-juicios', class: 'man-lista' });
    var mostrarCoincidencias = function () {
      manual.texto = inp.value;
      lista.textContent = '';
      var t = inp.value.trim();
      if (!t || manual.fila && manual.fila.e === t) return;
      Buscador.buscar(estado.indice, t, 6).forEach(function (r) {
        var f = estado.filas[r.i];
        lista.appendChild(h('button', { class: 'man-item', type: 'button', onclick: function () { elegirJuicio(f); } },
          h('b', { text: f.d }), h('span', { text: 'Expte. ' + f.e + ' · ' + Buscador.nominacion(f.n).texto + ' · ' + (f.g || '') })));
      });
      if (!lista.firstChild) lista.appendChild(h('p', { class: 'ayuda chica', text: 'No hay coincidencias en la planilla.' }));
    };
    inp.addEventListener('input', function () { manual.fila = null; manual.previa = null; manual.resultado = null; manual.error = ''; manual.cuaderno = ''; selCuaderno.value = ''; pintarEleccion(); mostrarCoincidencias(); });

    // Cuaderno de prueba (pedido de Carlos, 18/11/2026): A1, A2… (A = actor) se agrega al Nº del expediente del escrito: "3624/26-A2".
    var selCuaderno = h('select', { id: 'man-cuaderno', class: 'campo-form' },
      h('option', { value: '' }, 'Expediente principal (sin cuaderno)'),
      Modelos.CUADERNOS.map(function (c) { return h('option', { value: c, selected: manual.cuaderno === c }, 'Cuaderno de prueba ' + c); }));
    var notaCuaderno = h('p', { class: 'ayuda chica' });
    var pintarCuaderno = function () {
      var fijo = manual.tipo && !esModelo(manual.tipo);   // pedido de sentencia e IVP: siempre al principal
      selCuaderno.disabled = !!fijo;
      if (fijo) selCuaderno.value = '';
      notaCuaderno.textContent = fijo ? 'El pedido de sentencia y el comunico de IVP van siempre al expediente principal.'
        : 'Si el escrito va a un cuaderno de prueba, elegilo: se agrega al Nº del expediente (…/26-A2), al nombre del archivo y al SEGUIMIENTO.';
    };
    selCuaderno.addEventListener('change', function () {
      manual.cuaderno = selCuaderno.value;
      if (manual.ed && manual.previa && manual.previa.modelo && manual.previa.modelo.prueba && manual.cuaderno) manual.ed.campos.CUADERNO = manual.cuaderno;
      pintarEleccion();
    });

    // Escrito genérico (pedido de Carlos, 18/11/2026): siempre a mano, arriba a la derecha, sin buscarlo en la lista.
    var btnGenerico = h('button', { class: 'btn' + (manual.tipo === 'GENERICO' ? ' primario' : ''), type: 'button', 'aria-pressed': String(manual.tipo === 'GENERICO'),
                                    title: 'Solo encabezado, carátula y "CARLOS E. ARIAS, apoderado en autos por la actora…": el título y el texto los escribís vos' },
                         '✎ Escrito genérico');
    btnGenerico.addEventListener('click', function () { elegirTipo('GENERICO'); });
    cont.appendChild(h('div', { class: 'panel' },
      h('div', { class: 'fila-panel' }, h('h2', { text: 'Nuevo escrito' }), btnGenerico),
      h('label', { class: 'etiqueta', for: 'man-modelo', text: 'Modelo de escrito (' + Modelos.lista().length + ', en orden alfabético)' }), buscarM, listaM,
      h('label', { class: 'etiqueta', for: 'man-expte', text: 'Expediente o deudor' }), inp, lista,
      h('label', { class: 'etiqueta', for: 'man-cuaderno', text: 'Cuaderno' }), selCuaderno, notaCuaderno,
      h('p', { class: 'ayuda chica', text: 'Más modelos se suman a medida que se sellen.' })));
    cont.appendChild(h('div', { id: 'man-eleccion' }));
    var cta = panelCuentaDgr();
    if (cta) cont.appendChild(cta);
    pintarModelos();
    if (!manual.fila) mostrarCoincidencias();
    pintarEleccion();
  }

  /**
   * Cuenta de la DGR para transferencias, lista para copiar y pegar (pedido de Carlos del 05/11/2026).
   * Los datos vienen del servidor con los del MAESTRO: el código público de la app no los tiene.
   */
  function panelCuentaDgr() {
    var c = estado.cuentaDgr;
    if (!c) return null;
    if (!c.vigente) {   // Carlos avisó que la cuenta cargada está mal (12/11/2026): no se ofrece copiarla
      return h('details', { class: 'panel cuenta-dgr' },
        h('summary', null, h('b', { text: 'Cuenta de la DGR para transferencias' })),
        h('div', { class: 'alerta', text: 'La cuenta de la DGR se está actualizando: no copies los datos viejos. Cuando se cargue la nueva, aparece acá.' }));
    }
    // Sin número de cuenta (pedido de Carlos, 18/11/2026: es muy largo y el juzgado lo confunde con el CBU).
    var bloque = ['Titular: ' + c.titular, 'CUIT: ' + c.cuit, 'Banco: ' + c.banco].concat(c.cuenta ? ['Cuenta: ' + c.cuenta] : [], ['CBU: ' + c.cbu], c.alias ? ['Alias: ' + c.alias] : []).join('\n');
    return h('details', { class: 'panel cuenta-dgr' },
      h('summary', null, h('b', { text: 'Cuenta de la DGR para transferencias' })),
      h('pre', { class: 'cuenta-dgr-datos', text: bloque }),
      h('div', { class: 'ayuda chica', text: 'Para el escrito: "…' + c.frase + '".' }),
      h('div', { class: 'botones' },
        h('button', { class: 'btn primario', type: 'button', onclick: function () { copiar(c.frase, 'Copiado: texto para el escrito'); } }, 'Copiar para escrito'),
        h('button', { class: 'btn', type: 'button', onclick: function () { copiar(bloque, 'Copiados los datos de la cuenta'); } }, 'Copiar datos (mail)'),
        h('button', { class: 'btn', type: 'button', onclick: function () { copiar(c.cbu, 'CBU copiado'); } }, 'Copiar CBU')));
  }

  function elegirJuicio(f) {
    if (manual.propio && manual.fila !== f) manual.ed = null;   // modelo propio: se vuelve a completar con el demandado del juicio nuevo
    manual.fila = f; manual.texto = f.e; manual.previa = null; manual.resultado = null; manual.error = '';
    var inp = $('man-expte'); if (inp) inp.value = f.e;
    var lista = $('man-juicios'); if (lista) lista.textContent = '';
    pintarEleccion();
    var tipo = manual.tipo;
    if (!tipo) return;   // falta elegir el modelo
    api({ a: 'previa', e: f.e, t: tipo }).then(function (p) {
      if (manual.fila !== f || manual.tipo !== tipo) return;
      if (p.ok && esModelo(tipo) && !p.modelo) {
        manual.error = 'El servidor (Apps Script) todavía no tiene este modelo. Falta pegar el código nuevo y crear una "Nueva versión" en Implementar → Administrar implementaciones.';
      // Si Apps Script no tiene todavía el modo manual, responde solo con su versión.
      } else if (p.ok && !p.motor && !p.modelo) {
        manual.error = 'El servidor (Apps Script) todavía no tiene el modo manual. Falta pegar el código nuevo y crear una "Nueva versión" en Implementar → Administrar implementaciones.';
      } else manual.previa = p;
      pintarEleccion();
    }).catch(function (e) { if (manual.fila === f) { manual.error = traducirError(e); pintarEleccion(); } });
  }

  /** Consulta cada 10 s hasta que el escrito tenga la constancia unida, y cambia el enlace al PDF final. */
  function esperarArca(r, intento) {
    if (manual.resultado !== r) return;
    if (intento > 12) { r.unido = false; r.arca = false; pintarEleccion(); return; }
    setTimeout(function () {
      api({ a: 'escritos' }).then(function (d) {
        var x = (d.porFirmar || []).filter(function (y) { return (r.escrito.id ? y.id === r.escrito.id : y.e === r.escrito.e) && y.arca; })
                                   .sort(function (a, b) { return a.generado < b.generado ? 1 : -1; })[0];
        if (x && manual.resultado === r) { r.unido = true; r.escrito.url = x.url; pintarEleccion(); }
        else esperarArca(r, intento + 1);
      }).catch(function () { esperarArca(r, intento + 1); });
    }, 10000);
  }

  function pintarEleccion() {
    var caja = $('man-eleccion');
    if (!caja) return;
    caja.textContent = '';
    var f = manual.fila;
    if (!f) return;
    var tarjeta = h('div', { class: 'panel' },
      h('div', { class: 'fila1' }, h('div', { class: 'deudor', text: f.d }), h('span', { class: 'estado ' + (COLOR_ESTADO[f.g] || ''), text: f.g || 'SIN ESTADO' })),
      h('div', { class: 'fila2' }, h('span', { class: 'expte', text: 'Expte. ' + f.e + (manual.cuaderno ? '-' + manual.cuaderno : '') }), h('span', { text: Buscador.nominacion(f.n).texto }),
        manual.cuaderno ? h('span', { class: 'chip-tipo', text: 'CUADERNO ' + manual.cuaderno }) : null));
    caja.appendChild(tarjeta);

    if (manual.resultado) {
      var r = manual.resultado;
      // Mientras se une la constancia de ARCA (≈20–60 s), el PDF todavía no es el definitivo: no se ofrece abrirlo.
      var esperando = r.arca && !r.unido;
      caja.appendChild(h('div', { class: 'panel caja-ok' },
        h('b', { text: '✓ Escrito generado' }),
        esperando ? h('div', { class: 'cargando-txt', text: 'Uniendo ' + (r.anexo || 'la constancia de ARCA') + '… (menos de un minuto)' })
                  : h('div', { text: r.sinArca ? 'Listo. También está en Para firmar.'
                                             : r.unido ? 'Listo: un solo PDF con el escrito y ' + (r.anexo || 'la constancia de ARCA') + '. También está en Para firmar.'
                                             : 'Falta la constancia de ARCA del mes: guardala en su carpeta y se une sola.' }),
        h('div', { class: 'botones', style: 'margin-top:8px' },
          esperando ? null : h('a', { class: 'btn primario', href: r.escrito.url, target: '_blank', rel: 'noopener' }, 'Abrir PDF'),
          h('button', { class: 'btn', type: 'button', onclick: function () { cambiarVista('firmar'); } }, 'Ir a Para firmar'),
          h('button', { class: 'btn', type: 'button', onclick: function () { manual.fila = null; manual.texto = ''; manual.resultado = null; manual.ed = null; manual.cuaderno = ''; pintarEscritos(); } }, 'Otro escrito')),
        r.faltaTexto ? h('div', { class: 'alerta', text: 'Falta escribir el título o el texto: tocá "Editar en Google Docs", escribilo y después "Rehacer el PDF con los cambios".' }) : null,
        botonesEditar(r.escrito, function (x) {
          r.faltaTexto = /Falta escribir/.test(x.aviso || '');
          if (x.uniendo) { r.unido = false; r.arca = x.arca; if (r.arca) esperarArca(r, 0); }
          firmar.datos = null; pintarEleccion();
        })));
      return;
    }
    if (manual.error) { caja.appendChild(h('p', { class: 'error', text: manual.error })); return; }
    if (!manual.tipo) { caja.appendChild(h('p', { class: 'ayuda', text: 'Elegí arriba el modelo de escrito.' })); return; }
    if (!manual.previa) {
      var buscando = manual.tipo === 'COMUNICO_IVP' ? 'Buscando el IVP en Gmail y consultando el SAE…'
                   : esModelo(manual.tipo) && Modelos.MODELOS[manual.tipo].prueba ? 'Consultando el SAE y buscando la prueba en la contestación de excepciones…'
                   : esModelo(manual.tipo) && Modelos.MODELOS[manual.tipo].edictos ? 'Consultando el SAE y buscando los edictos en el Boletín Oficial…'
                   : esModelo(manual.tipo) && Modelos.MODELOS[manual.tipo].ivp ? 'Consultando el SAE y leyendo el último IVP de Gmail…' : 'Consultando el SAE…';
      caja.appendChild(h('div', { class: 'cargando-txt', text: buscando })); return;
    }

    var p = manual.previa;
    if (!p.ok) { caja.appendChild(h('p', { class: 'error', text: p.error })); return; }
    if (p.modelo) { pintarModelo(caja, tarjeta, f, p); return; }
    var lect = LECTURA_MOTOR[p.motor.decision] || ['aviso', p.motor.decision];
    if (p.sae.caratula) tarjeta.appendChild(h('div', { class: 'ayuda chica', style: 'margin-top:6px', text: p.sae.caratula }));
    caja.appendChild(h('div', { class: 'panel caja-' + lect[0] },
      h('b', { text: lect[1] }),
      h('div', { text: p.motor.motivo + (p.motor.detalle ? ' — ' + p.motor.detalle : '') }),
      p.motor.verificar ? h('div', { class: 'ayuda chica', text: 'Verificá que la intimación haya sido positiva.' }) : null));
    if (p.ivp) {
      caja.appendChild(h('div', { class: 'panel' },
        h('b', { text: 'IVP I ' + p.ivp.nro + ' del ' + p.ivp.fecha }), h('span', { class: 'ayuda chica', text: ' · recibido el ' + p.ivp.recibido }),
        p.ivp.escrito ? h('div', { text: 'Escrito: ' + p.ivp.escrito + (p.ivp.estado ? ' · al presentar, ESTADO → ' + p.ivp.estado : '') }) : null,
        p.ivp.url ? h('div', null, h('a', { href: p.ivp.url, target: '_blank', rel: 'noopener', text: 'Ver el IVP ↗' })) : null));
    }
    if (p.pendiente) caja.appendChild(h('div', { class: 'alerta', text: 'Ya hay un escrito de este expediente esperando firma (pestaña Para firmar).' }));

    var btn = h('button', { class: 'btn primario', type: 'button', disabled: manual.generando }, manual.generando ? 'Generando…' : 'Generar escrito');
    btn.addEventListener('click', function () {
      if (manual.tipo === 'COMUNICO_IVP' && p.motor.decision === 'REVISION') { aviso('Este IVP no se puede comunicar automáticamente: ' + p.motor.motivo); return; }
      var riesgo = p.motor.decision === 'SENTENCIA_DICTADA' || p.motor.decision === 'NO' || p.motor.decision === 'YA_COMUNICADO';
      if ((riesgo || p.pendiente) && !confirm((p.pendiente ? 'Ya hay un escrito para firmar de este expediente. ' : '') +
          (riesgo ? 'El motor no lo recomienda (' + p.motor.motivo + '). ' : '') + '¿Generar igual?')) return;
      manual.generando = true; pintarEleccion();
      apiPost({ a: 'generar', tipo: manual.tipo, e: f.e, forzar: !!p.pendiente }).then(function (r) {
        manual.generando = false; manual.resultado = r; pintarEleccion();
        firmar.datos = null; contarFirmar(Number($('cuenta-firmar').textContent || 0) + 1);
        if (r.arca) esperarArca(r, 0);
      }).catch(function (e) { manual.generando = false; manual.error = traducirError(e); pintarEleccion(); });
    });
    caja.appendChild(h('div', { class: 'botones' }, btn));
  }

  // ───────── Dictar y editar con la voz o con Claude (pedido 6 (c), 08/12/2026; lógica en app/redactar.js, servidor en RedactarSrv.gs) ─────────
  // Se toca el título o un párrafo → Cambiar / Agregar abajo / Borrar. "Tal cual lo dicto" arregla puntuación y mayúsculas acá;
  // "Que lo redacte Claude" lo escribe en el servidor. Antes y después, Aceptar o Deshacer. Vale solo para este escrito.
  function panelRedactar(ed, f, p, m) {
    var R = ed.red || (ed.red = { sel: null, accion: '', texto: '', propuesta: null, cargando: false, error: '', completo: '', resCompleto: null });
    ed.historial = ed.historial || [];
    var lista = Redactar.partir(ed.cuerpo);
    function repintar() { if (manual.ed === ed) pintarEleccion(); }
    function limpiar() { R.sel = null; R.accion = ''; R.texto = ''; R.propuesta = null; R.error = ''; }
    function guardarHistorial() { ed.historial.push({ titulo: ed.titulo, cuerpo: ed.cuerpo }); if (ed.historial.length > 30) ed.historial.shift(); }
    function elegir(i, accion) { limpiar(); R.sel = i; R.accion = accion || ''; repintar(); }
    function juicio() { return { e: f.e, cuaderno: manual.cuaderno || '', caratula: (p.sae && p.sae.caratula) || '' }; }
    function indice() { return R.sel === 'F' ? lista.length - 1 : R.sel; }   // 'F' = después del último párrafo (-1 si no hay ninguno)

    function talCual() {
      var ps = Redactar.talCual(R.texto);
      if (!ps.length) { R.error = 'Escribí o dictá el texto primero.'; repintar(); return; }
      if (R.accion === 'titulo') ps = [ps.join(' ').replace(/\.$/, '').toUpperCase()];
      var c = Redactar.controlar(ps);
      if (!c.ok) { R.error = c.error; repintar(); return; }
      R.error = ''; R.propuesta = { accion: R.accion, indice: indice(), parrafos: ps, avisos: c.avisos, modo: 'Tal cual lo dictaste' };
      repintar();
    }
    function conClaude() {
      if (!R.texto.trim()) { R.error = 'Decile a Claude qué querés (escribilo o dictalo).'; repintar(); return; }
      R.cargando = true; R.error = ''; repintar();
      apiPost(Object.assign({ a: 'redactar', accion: R.accion, indice: indice(), titulo: ed.titulo, parrafos: lista, instruccion: R.texto,
                              nombreEscrito: m.nombre || manual.tipo }, juicio())).then(function (r) {
        R.cargando = false;
        if (!r.ok) throw new Error(r.error || 'Claude no pudo redactarlo');
        var ps = R.accion === 'titulo' ? [r.parrafos.join(' ').replace(/\.$/, '')] : r.parrafos;
        R.propuesta = { accion: R.accion, indice: indice(), parrafos: ps, avisos: r.avisos || [], modo: 'Redactado por Claude', usd: r.uso && r.uso.usd };
        repintar();
      }).catch(function (e) { R.cargando = false; R.error = traducirError(e); repintar(); });
    }
    function aceptar() {
      var x = R.propuesta;
      guardarHistorial();
      if (x.accion === 'titulo') ed.titulo = x.parrafos[0];
      else ed.cuerpo = Redactar.aplicar(lista, x).join('\n\n');
      limpiar(); repintar();
      aviso('Cambio hecho (solo en este escrito)');
    }
    function borrar(i) {
      guardarHistorial();
      ed.cuerpo = Redactar.aplicar(lista, { accion: 'borrar', indice: i }).join('\n\n');
      limpiar(); repintar();
      aviso('Párrafo borrado. "Deshacer el último cambio" lo vuelve a poner.');
    }
    function deshacerUltimo() {
      var u = ed.historial.pop();
      if (!u) return;
      ed.titulo = u.titulo; ed.cuerpo = u.cuerpo; limpiar(); repintar();
    }

    // Editor: qué decir (escrito o dictado) y las dos formas
    function editor() {
      if (R.propuesta) {
        var x = R.propuesta, antes = x.accion === 'titulo' ? [ed.titulo] : x.accion === 'cambiar' ? [lista[x.indice]] : [];
        return h('div', { class: 'red-propuesta' },
          h('div', { class: 'ayuda chica', text: x.modo + (x.usd ? ' · costo US$ ' + x.usd.toFixed(3).replace('.', ',') : '') + ':' }),
          antes.length ? h('div', { class: 'red-antes' }, h('b', { text: 'Antes' }), antes.map(function (t) { return h('p', { text: t }); })) : null,
          h('div', { class: 'red-despues' }, h('b', { text: x.accion === 'agregar' ? 'Párrafo nuevo' : 'Después' }), x.parrafos.map(function (t) { return h('p', { text: t }); })),
          (x.avisos || []).length ? h('div', { class: 'alerta' }, h('b', { text: 'Revisá: ' }), x.avisos.join(' · ')) : null,
          h('div', { class: 'botones' },
            h('button', { class: 'btn primario', type: 'button', onclick: aceptar }, '✓ Aceptar'),
            h('button', { class: 'btn', type: 'button', onclick: function () { R.propuesta = null; repintar(); } }, 'Deshacer (volver a decirlo)'),
            h('button', { class: 'btn', type: 'button', onclick: function () { limpiar(); repintar(); } }, 'Cancelar')));
      }
      var campo = h('textarea', { class: 'campo-form', rows: '4', maxlength: String(Redactar.MAX_INSTRUCCION),
        placeholder: R.accion === 'titulo' ? 'Ej.: que diga que pido se libre oficio al Registro Inmobiliario'
                   : R.accion === 'agregar' ? 'Dictá el párrafo tal cual, o la idea para que la redacte Claude. Ej.: agregá que se libre oficio al Banco Macro para que informe saldos'
                   : 'Dictá cómo tiene que quedar, o qué cambiar. Ej.: cambiá el monto por el de la planilla y agregá que es con más intereses' });
      campo.value = R.texto;
      campo.addEventListener('input', function () { R.texto = campo.value; });
      setTimeout(function () { campo.focus(); }, 30);
      return h('div', { class: 'red-editor' },
        h('div', { class: 'etiqueta', text: R.accion === 'titulo' ? 'Nuevo título' : R.accion === 'agregar' ? 'Párrafo nuevo' : 'Cómo tiene que quedar' }),
        campo,
        h('div', { class: 'botones', style: 'margin:6px 0' }, botonDictar(campo, function () { R.texto = campo.value; })),
        R.error ? h('p', { class: 'error', text: R.error }) : null,
        R.cargando ? h('p', { class: 'cargando-txt', text: 'Claude está redactando… (unos segundos)' }) : null,
        h('div', { class: 'botones' },
          h('button', { class: 'btn', type: 'button', disabled: R.cargando || null, onclick: talCual, title: 'Tus palabras, con la puntuación y las mayúsculas arregladas (sin Claude, sin costo). Dictá "coma", "punto", "punto y aparte"…' }, 'Tal cual lo dicto'),
          h('button', { class: 'btn primario', type: 'button', disabled: R.cargando || null, onclick: conClaude, title: 'Decís la idea y Claude la escribe como escrito judicial (Opus 5.5, centavos de dólar)' }, '✦ Que lo redacte Claude'),
          h('button', { class: 'btn', type: 'button', disabled: R.cargando || null, onclick: function () { limpiar(); repintar(); } }, 'Cancelar')));
    }

    // Escrito completo con Claude (solo en el genérico): sugiere un modelo si sirve; si no, redacta el genérico para revisar.
    function completo() {
      var campo = h('textarea', { class: 'campo-form', rows: '3', maxlength: String(Redactar.MAX_INSTRUCCION),
        placeholder: 'Ej.: pedí que se libre oficio a la Dirección de Catastro para que informe los inmuebles del demandado, porque no hay embargo trabado' });
      campo.value = R.completo;
      campo.addEventListener('input', function () { R.completo = campo.value; });
      var res = R.resCompleto;
      var propioSug = res && res.propioId ? (estado.modelosPropios || []).filter(function (x) { return x.id === res.propioId && esModelo(x.base); })[0] : null;
      var pedir = function () {
        if (!R.completo.trim()) { aviso('Decile a Claude qué escrito necesitás'); return; }
        R.cargandoCompleto = true; R.resCompleto = null; repintar();
        apiPost(Object.assign({ a: 'redactar', accion: 'escrito', instruccion: R.completo }, juicio())).then(function (r) {
          R.cargandoCompleto = false;
          if (!r.ok) throw new Error(r.error || 'Claude no pudo redactarlo');
          R.resCompleto = r; repintar();
        }).catch(function (e) { R.cargandoCompleto = false; aviso(traducirError(e)); repintar(); });
      };
      return h('div', { class: 'red-completo' },
        h('b', { text: 'Escrito completo con Claude' }),
        h('div', { class: 'ayuda chica', text: 'Decile qué escrito necesitás. Si un modelo de la app sirve, te lo sugiere; si no, redacta un escrito genérico para que lo revises.' }),
        campo,
        h('div', { class: 'botones', style: 'margin:6px 0' }, botonDictar(campo, function () { R.completo = campo.value; }),
          h('button', { class: 'btn primario', type: 'button', disabled: R.cargandoCompleto || null, onclick: pedir }, '✦ Que lo redacte Claude')),
        R.cargandoCompleto ? h('p', { class: 'cargando-txt', text: 'Claude está redactando el escrito… (puede tardar medio minuto)' }) : null,
        res && (res.modeloId || propioSug) ? h('div', { class: 'panel caja-ok' },
          h('b', { text: 'Claude sugiere el modelo: ' + (propioSug ? '★ ' + propioSug.nombre : Modelos.MODELOS[res.modeloId].nombre) }), h('div', { class: 'ayuda chica', text: res.porque }),
          h('button', { class: 'btn', type: 'button', onclick: function () {
            manual.propio = propioSug || null;
            manual.tipo = propioSug ? propioSug.base : res.modeloId; manual.ed = null; manual.previa = null; manual.buscarModelo = '';
            pintarEscritos(); elegirJuicio(f);
          } }, 'Usar ese modelo')) : null,
        res ? h('div', { class: 'red-propuesta' },
          h('div', { class: 'ayuda chica', text: 'Escrito genérico redactado por Claude' + (res.uso ? ' · costo US$ ' + res.uso.usd.toFixed(3).replace('.', ',') : '') + ':' }),
          h('div', { class: 'red-despues' }, h('b', { text: res.titulo }), res.parrafos.map(function (t) { return h('p', { text: t }); })),
          (res.avisos || []).length ? h('div', { class: 'alerta' }, h('b', { text: 'Revisá: ' }), res.avisos.join(' · ')) : null,
          h('div', { class: 'botones' },
            h('button', { class: 'btn primario', type: 'button', onclick: function () {
              guardarHistorial(); ed.titulo = res.titulo; ed.cuerpo = res.parrafos.join('\n\n'); R.resCompleto = null; limpiar(); repintar();
              aviso('Listo: revisalo párrafo por párrafo antes de generar');
            } }, '✓ Usar este texto'),
            h('button', { class: 'btn', type: 'button', onclick: function () { R.resCompleto = null; repintar(); } }, 'Descartar'))) : null);
    }

    var items = [];
    items.push(h('button', { class: 'red-parrafo red-titulo' + (R.sel === 'T' ? ' elegido' : ''), type: 'button', onclick: function () { elegir('T', 'titulo'); } },
      h('span', { class: 'red-num', text: 'Título' }), h('span', { text: ed.titulo || '(sin título)' })));
    if (R.sel === 'T') items.push(editor());
    lista.forEach(function (t, i) {
      items.push(h('button', { class: 'red-parrafo' + (R.sel === i ? ' elegido' : ''), type: 'button', onclick: function () { elegir(i, ''); } },
        h('span', { class: 'red-num', text: String(i + 1) }), h('span', { text: t })));
      if (R.sel === i && !R.accion) items.push(h('div', { class: 'botones red-acciones' },
        h('button', { class: 'btn chico', type: 'button', onclick: function () { elegir(i, 'cambiar'); } }, 'Cambiar este párrafo'),
        h('button', { class: 'btn chico', type: 'button', onclick: function () { elegir(i, 'agregar'); } }, 'Agregar un párrafo abajo'),
        h('button', { class: 'btn chico', type: 'button', onclick: function () { borrar(i); } }, 'Borrar este párrafo')));
      if (R.sel === i && R.accion) items.push(editor());
    });
    items.push(h('div', { class: 'botones', style: 'margin-top:6px' },
      h('button', { class: 'btn chico', type: 'button', onclick: function () { limpiar(); R.sel = 'F'; R.accion = 'agregar'; repintar(); } },
        lista.length ? '+ Agregar un párrafo al final' : '+ Escribir el primer párrafo'),
      ed.historial.length ? h('button', { class: 'btn chico', type: 'button', onclick: deshacerUltimo }, '↶ Deshacer el último cambio') : null));
    if (R.sel === 'F') items.push(editor());
    return h('details', { class: 'panel red-panel', open: R.sel !== null || m.generico || ed.historial.length ? 'open' : null },
      h('summary', null, h('b', { text: '✦ Dictar y editar (con tu voz o con Claude)' })),
      h('p', { class: 'ayuda chica', text: 'Tocá el título o un párrafo: podés cambiarlo, agregar uno abajo o borrarlo, dictando o escribiendo. ' +
        '"Tal cual lo dicto" pone tus palabras con la puntuación arreglada; "Que lo redacte Claude" escribe la idea en lenguaje de escrito. Los cambios valen solo para este escrito: el modelo no se toca.' }),
      m.generico ? completo() : null,
      items);
  }

  /** Modelo sellado: encabezado, carátula y Nº salen del juicio; título y cuerpo se editan acá antes de generar. */
  function pintarModelo(caja, tarjeta, f, p) {
    var m = p.modelo;
    var campos = m.campos || [];
    if (!manual.ed) {
      var auto = { demandado: f.d, cuit: f.c, importe: f.i, hoy: isoADmy(hoyInput()), cuentaDgr: estado.cuentaDgr }, iniciales = {};
      campos.forEach(function (c) { iniciales[c.id] = Modelos.valorAuto(c, auto); });
      if (m.prueba && manual.cuaderno) iniciales.CUADERNO = manual.cuaderno;   // el elegido junto al expediente
      manual.ed = { titulo: m.titulo, cuerpo: m.cuerpo.join('\n\n'), arca: !!m.arca, archivos: [], campos: iniciales, requisitos: [] };
      // Variante que corresponde al IVP (p. ej. regularización, sin pagos): la elige el servidor.
      var v0 = (m.variantes || [])[m.variante || 0];
      if (m.variante && v0) { manual.ed.variante = m.variante; manual.ed.cuerpo = v0.cuerpo.join('\n\n'); if (v0.titulo) manual.ed.titulo = v0.titulo; }
      var pr = manual.propio && manual.propio.base === manual.tipo ? manual.propio : null;   // modelo propio: su título y su texto
      if (pr) {
        var ids = campos.map(function (c) { return c.id; });
        manual.ed.titulo = Redactar.ponerDatosDelJuicio(pr.titulo, f, ids);
        manual.ed.cuerpo = Redactar.ponerDatosDelJuicio(pr.cuerpo, f, ids);
        manual.ed.arca = !!pr.arca; manual.ed.cierre = !!pr.cierre;
      }
      manual.ed.ivpPdf = p.ivp && p.ivp.encontrado ? p.ivp.pdf : '';
      manual.ed.unirIvp = !!manual.ed.ivpPdf;
      var g0 = p.edictos && p.edictos.grupos[p.edictos.elegido];
      manual.ed.grupoEdicto = g0 ? p.edictos.elegido : -1;
      manual.ed.edictos = g0 ? { primero: g0.primero.id, ultimo: g0.ultimo.id } : null;
    }
    var ed = manual.ed;
    var requisitos = m.requisitos || [];
    // Cómo queda con los datos completados (o qué falta), con las mismas reglas que usa el servidor.
    var armado = function (conArchivos) {
      return Modelos.armar(manual.tipo, { titulo: ed.titulo, cuerpo: ed.cuerpo, arca: ed.arca, campos: ed.campos, edictos: ed.edictos, cierre: ed.cierre, cuaderno: manual.cuaderno, ivpPdf: ed.unirIvp ? ed.ivpPdf : '',
                                          archivos: conArchivos ? ed.archivos : (m.adjunto ? [1] : []), auto: { demandado: f.d, cuit: f.c, importe: f.i, cuentaDgr: estado.cuentaDgr } });
    };
    var vista = h('div', { class: 'vista-modelo', 'aria-live': 'polite' });
    var actualizarVista = function () {
      if (!campos.length) return;
      vista.textContent = '';
      var r = armado(false);
      if (!r.ok) { vista.appendChild(h('div', { class: 'error', text: r.error })); return; }
      vista.appendChild(h('div', { class: 'ayuda chica', text: 'Así queda:' }));
      vista.appendChild(h('b', { text: r.titulo }));
      r.cuerpo.forEach(function (x) { vista.appendChild(h('p', { text: x })); });
    };
    tarjeta.appendChild(h('div', { class: 'ayuda chica', style: 'margin-top:6px', text: p.encabezado }));
    if (p.sae.caratula) tarjeta.appendChild(h('div', { class: 'ayuda chica', text: p.sae.caratula }));
    if (!p.sae.encontrado) caja.appendChild(h('div', { class: 'alerta', text: 'El expediente no se encontró en el SAE: el encabezado sale de la nominación del MAESTRO (OGA N° 1). Revisalo en el PDF.' }));
    if (p.pendiente) caja.appendChild(h('div', { class: 'alerta', text: 'Ya hay un escrito de este expediente esperando firma (pestaña Para firmar).' }));
    // OFREZCO PRUEBA: de dónde salió el texto (Drive o SAE), o aviso de que quedó el habitual.
    if (p.prueba) caja.appendChild(p.prueba.parrafos.length
      ? h('div', { class: 'panel caja-ok' }, h('b', { text: 'Prueba copiada de la contestación de excepciones' }),
          h('div', { class: 'ayuda chica' }, p.prueba.url ? h('a', { href: p.prueba.url, target: '_blank', rel: 'noopener', text: p.prueba.fuente + ' ↗' }) : p.prueba.fuente),
          h('div', { class: 'ayuda chica', text: 'Revisala antes de generar. "Texto habitual" vuelve al modelo.' }))
      : h('div', { class: 'alerta', text: 'No encontré la prueba ofrecida en la contestación de excepciones (ni en el Drive ni en el SAE)' +
          (p.prueba.error ? ' — ' + p.prueba.error : '') + '. Quedó el texto habitual: revisalo y completalo.' }));
    if (p.edictos) caja.appendChild(panelEdictos(p.edictos, ed));
    if (p.ivp) caja.appendChild(panelIvpModelo(p.ivp, ed, m));

    var titulo = h('textarea', { id: 'mod-titulo', class: 'campo-form', rows: '2' });   // en el teléfono el título largo no entra en un renglón
    titulo.value = ed.titulo;
    var cuerpo = h('textarea', { id: 'mod-cuerpo', class: 'campo-form', rows: '8' });
    cuerpo.value = ed.cuerpo;
    var arca = h('input', { type: 'checkbox', checked: ed.arca });
    titulo.addEventListener('input', function () { ed.titulo = titulo.value; actualizarVista(); });
    cuerpo.addEventListener('input', function () { ed.cuerpo = cuerpo.value; actualizarVista(); });
    var datos = [];   // etiqueta + casilla de cada dato (h() aplana un solo nivel)
    if (p.transferencia) caja.appendChild(panelTransferencia(p.transferencia, ed, f));
    campos.forEach(function (c, i) {
      if (c.tipo === 'sistema') {   // la cuenta de la DGR: la pone el sistema, no se escribe
        var val = Modelos.valorAuto(c, { cuentaDgr: estado.cuentaDgr });
        datos.push(h('div', { class: 'etiqueta', text: c.etiqueta + ' → {' + c.id + '}' }),
                   val ? h('div', { class: 'ayuda chica', text: '…' + val + '.' }) : h('div', { class: 'alerta', text: 'La cuenta de la DGR se está actualizando: este escrito no se puede generar hasta cargar la nueva.' }));
        return;
      }
      if (c.tipo === 'opciones') {   // desplegable (bancos del embargo); "Otro" abre una casilla para escribirlo
        var valor = ed.campos[c.id] || '', otro = valor && c.opciones.indexOf(valor) < 0;
        var sel = h('select', { id: 'mod-campo-' + i, class: 'campo-form' },
          h('option', { value: '' }, 'Elegí…'),
          c.opciones.map(function (o) { return h('option', { value: o, selected: o === valor }, o); }),
          h('option', { value: '*', selected: otro }, 'Otro (escribirlo)'));
        var libre = h('input', { class: 'campo-form', autocomplete: 'off', value: otro ? valor : '', placeholder: 'Nombre completo', 'aria-label': c.etiqueta + ': otro' });
        libre.style.display = otro ? '' : 'none';
        sel.addEventListener('change', function () {
          libre.style.display = sel.value === '*' ? '' : 'none';
          ed.campos[c.id] = sel.value === '*' ? libre.value : sel.value;
          if (sel.value === '*') libre.focus();
          actualizarVista();
        });
        libre.addEventListener('input', function () { ed.campos[c.id] = libre.value; actualizarVista(); });
        datos.push(h('label', { class: 'etiqueta', for: 'mod-campo-' + i, text: c.etiqueta + ' → {' + c.id + '}' }), sel, libre);
        return;
      }
      var inp = h('input', { id: 'mod-campo-' + i, class: 'campo-form', autocomplete: 'off', value: ed.campos[c.id] || '',
                             inputmode: c.tipo === 'monto' ? 'decimal' : c.tipo === 'cuit' || c.tipo === 'anio' ? 'numeric' : null,
                             placeholder: c.tipo === 'fecha' ? 'dd/mm/aaaa' : c.tipo === 'monto' ? 'Ej. 15.500 o 85.870,33' : c.tipo === 'anio' ? 'Ej. 2020'
                                        : c.tipo === 'boletas' ? 'Ej. BTE/3884/2025; BTE/3887/2025' : '' });
      inp.addEventListener('input', function () { ed.campos[c.id] = inp.value; actualizarVista(); });
      datos.push(h('label', { class: 'etiqueta', for: 'mod-campo-' + i, text: c.etiqueta + ' → {' + c.id + '}' + (c.opcional ? ' · optativo: si lo dejás vacío, se saca del texto' : '') }), inp);
    });
    arca.addEventListener('change', function () { ed.arca = arca.checked; });

    // Variantes del cuerpo (p. ej. estado de la deuda con pago parcial o sin pagos): elegir una reemplaza el cuerpo.
    var variantes = m.variantes || [], elegirVariante = null;
    if (variantes.length) {
      elegirVariante = h('select', { id: 'mod-variante', class: 'campo-form' },
        variantes.map(function (v, i) { return h('option', { value: String(i), selected: i === (ed.variante || 0) }, v.nombre); }));
      elegirVariante.addEventListener('change', function () {
        var i = Number(elegirVariante.value), antes = variantes[ed.variante || 0].cuerpo.join('\n\n');
        if (ed.cuerpo.trim() !== antes.trim() && !confirm('Cambiaste el cuerpo. ¿Reemplazarlo por la variante "' + variantes[i].nombre + '"?')) {
          elegirVariante.value = String(ed.variante || 0); return;
        }
        var tAntes = variantes[ed.variante || 0].titulo || m.titulo;   // el título cambia con la variante (cancelación / regularización) si no lo tocaste
        if (variantes[i].titulo && ed.titulo.trim() === tAntes) ed.titulo = variantes[i].titulo;
        ed.variante = i; ed.cuerpo = variantes[i].cuerpo.join('\n\n'); pintarEleccion();
      });
    }

    var agregados = Object.keys(m.agregados || {}).map(function (k) {
      var ag = m.agregados[k];
      return h('button', { class: 'btn', type: 'button', onclick: function () {
        if (ed.titulo.toUpperCase().indexOf(ag.titulo) < 0) ed.titulo = ed.titulo.trim().replace(/[.\s]+$/, '') + '. ' + ag.titulo;
        if (ed.cuerpo.indexOf(ag.cuerpo[0]) < 0) ed.cuerpo = ed.cuerpo.trim() + '\n\n' + ag.cuerpo.join('\n\n');
        if (ag.arca) ed.arca = true;
        pintarEleccion();
      } }, ag.nombre);
    });
    var volver = h('button', { class: 'btn', type: 'button', onclick: function () { var a = ed.archivos; manual.ed = null; pintarModelo.archivos = a; pintarEleccion(); } }, 'Volver al modelo');
    if (pintarModelo.archivos) { ed.archivos = pintarModelo.archivos; pintarModelo.archivos = null; }   // "Volver al modelo" no borra lo subido

    // Lo que se une detrás del escrito (cédula, informe del RI…): PDF o fotos, en el orden en que se eligen.
    var subir = null;
    if (m.adjunto) {
      var elegir = h('input', { id: 'mod-archivo', class: 'campo-form', type: 'file', multiple: true, accept: 'application/pdf,image/*' });
      elegir.addEventListener('change', function () {
        var nuevos = Array.prototype.slice.call(elegir.files);
        ed.archivos = ed.archivos.concat(nuevos);
        if (m.transferencia && nuevos.length) leerInformeBancario(nuevos[0], ed, f);   // los datos de la cuenta judicial salen del informe
        pintarEleccion();
      });
      var conIvp = ed.unirIvp && ed.ivpPdf && m.adjunto.conIvp;   // el IVP ya va solo: se sube lo demás (planilla, informe bancario)
      subir = h('div', { class: 'campo-rh' },
        h('label', { class: 'etiqueta', for: 'mod-archivo', text: conIvp ? m.adjunto.conIvp + ' (optativo: va detrás del IVP en el mismo PDF; PDF o fotos)'
                                                                          : m.adjunto.etiqueta + (m.adjunto.opcional ? ' (optativo: si lo subís, se une detrás del escrito en un solo PDF; PDF o fotos)' : ' (se une detrás del escrito: PDF o fotos)') }), elegir,
        ed.archivos.map(function (a, i) {
          return h('div', { class: 'meta' }, '📎 ' + a.name + ' · ' + (a.size / 1048576).toFixed(1) + ' MB ',
            h('button', { class: 'btn chico', type: 'button', 'aria-label': 'Quitar ' + a.name, onclick: function () { ed.archivos.splice(i, 1); pintarEleccion(); } }, 'Quitar'));
        }),
        ed.archivos.length || m.adjunto.opcional || conIvp ? null
          : ed.edictos ? h('div', { class: 'ayuda chica', text: 'No hace falta: van los edictos del Boletín Oficial (si subís archivos, van esos en su lugar).' })
          : h('div', { class: 'ayuda chica', text: 'Falta subir el archivo.' }));
    }

    // Lo que tiene que estar en el SAE antes de pedirlo (p. ej. la inhibición): Carlos lo tilda.
    var tildes = requisitos.map(function (t, i) {
      var c = h('input', { type: 'checkbox', checked: !!ed.requisitos[i] });
      c.addEventListener('change', function () { ed.requisitos[i] = c.checked; });
      return h('label', { class: 'check-hon' }, c, ' ' + t);
    });

    // Genérico: cómo cierra (los dos cierres de los escritos de Carlos).
    var elegirCierre = null;
    if (m.generico) {
      elegirCierre = h('select', { id: 'mod-cierre', class: 'campo-form' },
        h('option', { value: '0', selected: !ed.cierre }, 'Proveer de Conformidad / JUSTICIA.-'),
        h('option', { value: '1', selected: !!ed.cierre }, 'Proveer de Conformidad, que / SERA JUSTICIA.-'));
      elegirCierre.addEventListener('change', function () { ed.cierre = elegirCierre.value === '1'; });
      titulo.placeholder = 'Si lo dejás vacío, queda ' + Modelos.GENERICO_TITULO + ' para escribirlo en Google Docs';
      cuerpo.placeholder = 'Si lo dejás vacío, queda un renglón para escribirlo en Google Docs (un renglón en blanco separa los párrafos)';
    }
    caja.appendChild(h('div', { class: 'panel form-hon' },
      m.generico ? h('div', { class: 'ayuda chica', text: 'Escrito genérico: el sistema pone el encabezado, la carátula del juicio y "CARLOS E. ARIAS, apoderado en autos por la actora, a V.S. respetuosamente me presento y digo:". ' +
                                                         'El título y el texto los escribís acá o, después de generarlo, en Google Docs o Word.' }) : null,
      requisitos.length ? h('div', { class: 'ayuda chica', text: 'Antes de generar, confirmá:' }) : null, tildes,
      campos.length ? h('div', { class: 'ayuda chica', text: 'Datos del escrito: van donde el texto dice {…}.' }) : null, datos,
      h('label', { class: 'etiqueta', for: 'mod-titulo', text: 'Título (también va en el nombre del archivo y en el SEGUIMIENTO)' + (m.generico ? ' · optativo' : '') }), titulo,
      elegirVariante ? h('label', { class: 'etiqueta', for: 'mod-variante', text: 'Variante del texto' }) : null, elegirVariante,
      h('label', { class: 'etiqueta', for: 'mod-cuerpo', text: 'Cuerpo (un renglón en blanco separa los párrafos)' + (m.generico ? ' · optativo' : '') }), cuerpo,
      elegirCierre ? h('label', { class: 'etiqueta', for: 'mod-cierre', text: 'Cierre' }) : null, elegirCierre,
      vista,
      subir,
      h('label', { class: 'check-hon' }, arca, ' Unir la constancia de ARCA del mes'),
      m.generico ? null : h('div', { class: 'botones', style: 'margin-top:8px' }, agregados, volver),
      m.generico ? null : h('p', { class: 'ayuda chica', text: 'Encabezado, carátula, comparecencia y cierre los pone el sistema. Los cambios valen solo para este escrito: el modelo queda como está.' })));

    caja.appendChild(panelRedactar(ed, f, p, m));
    var guardarModelo = panelGuardarModelo(ed, f, m);
    if (guardarModelo.panel) caja.appendChild(guardarModelo.panel);
    var btn = h('button', { class: 'btn primario', type: 'button', disabled: manual.generando }, manual.generando ? 'Generando…' : 'Generar escrito');
    btn.addEventListener('click', function () {
      var parrafos = ed.cuerpo.split(/\n\s*\n/).map(function (x) { return x.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
      var control = armado(true);
      if (!control.ok) { aviso(control.error); return; }
      var falta = requisitos.filter(function (t, i) { return !ed.requisitos[i]; });
      if (falta.length) { aviso('Antes de generar, confirmá: ' + falta[0]); return; }
      if (p.pendiente && !confirm('Ya hay un escrito para firmar de este expediente. ¿Generar igual?')) return;
      manual.generando = true; pintarEleccion();
      Promise.all(ed.archivos.map(prepararArchivo)).then(function (archivos) {
        return apiPost({ a: 'generar', tipo: manual.tipo, e: f.e, forzar: !!p.pendiente, titulo: ed.titulo, cuerpo: parrafos, arca: ed.arca, campos: ed.campos, archivos: archivos,
                         edictos: archivos.length ? null : ed.edictos, cierre: m.generico ? !!ed.cierre : undefined, cuaderno: manual.cuaderno || '',
                         ivpPdf: ed.unirIvp ? ed.ivpPdf : '' });
      }).then(function (r) {
        manual.generando = false;
        r.sinArca = !ed.arca && !ed.archivos.length;
        r.faltaTexto = !!control.aviso;
        var conIvpPdf = ed.unirIvp && ed.ivpPdf;
        r.anexo = [conIvpPdf ? 'el IVP' : '', ed.archivos.length ? (conIvpPdf && m.adjunto.conIvp ? m.adjunto.conIvp : m.adjunto.etiqueta).toLowerCase() : r.edictos ? 'los edictos del Boletín Oficial' : '',
                   ed.arca ? 'la constancia de ARCA' : ''].filter(Boolean).join(' y ');
        manual.resultado = r; manual.ed = null; pintarEleccion();
        firmar.datos = null; contarFirmar(Number($('cuenta-firmar').textContent || 0) + 1);
        if (r.arca) esperarArca(r, 0);
      }).catch(function (e) { manual.generando = false; aviso(traducirError(e)); pintarEleccion(); });   // lo editado no se pierde
    });
    caja.appendChild(h('div', { class: 'botones' }, btn, guardarModelo.boton, guardarModelo.papelera));
    actualizarVista();
  }

  // ───────── Guardar como modelo nuevo (pedido de Carlos, 08/12/2026; servidor en ModelosPropiosSrv.gs, en el Drive) ─────────
  // Guarda el título y el texto como están (con los datos entre llaves); el demandado, el CUIT y el Nº de este juicio pasan a
  // {DEMANDADO}, {CUIT} y {EXPTE}. Se apoya en el modelo abierto (base). Los modelos sellados no se tocan.
  function panelGuardarModelo(ed, f, m) {
    var G = ed.guardar || (ed.guardar = { abierto: false, nombre: '', guardando: false, error: '' });
    var pr = manual.propio && manual.propio.base === manual.tipo ? manual.propio : null;
    function repintar() { if (manual.ed === ed) pintarEleccion(); }
    var boton = h('button', { class: 'btn', type: 'button', onclick: function () {
      G.abierto = !G.abierto; G.error = '';
      if (G.abierto && !G.nombre) G.nombre = pr ? pr.nombre : (ed.titulo || '').toUpperCase();
      repintar();
    } }, pr ? '💾 Guardar cambios del modelo' : '💾 Guardar como modelo nuevo');
    var papelera = pr ? h('button', { class: 'btn', type: 'button', onclick: function () {
      if (!confirm('¿Mandar a la papelera el modelo propio "' + pr.nombre + '"? Este escrito no cambia, y el modelo se puede recuperar.')) return;
      apiPost({ a: 'borrarModelo', id: pr.id }).then(function (r) {
        if (!r.ok) throw new Error(r.error || 'No se pudo borrar');
        actualizarPropios(r.propios); manual.propio = null; aviso('Modelo "' + pr.nombre + '" en la papelera');
        pintarEscritos(); if (manual.fila) pintarEleccion();
      }).catch(function (e) { aviso(traducirError(e)); });
    } }, 'Mandar el modelo a la papelera') : null;
    if (!G.abierto) return { boton: boton, papelera: papelera, panel: null };

    var titulo = Redactar.sacarDatosDelJuicio(ed.titulo, f), cuerpo = Redactar.sacarDatosDelJuicio(ed.cuerpo, f);
    var nombre = h('input', { class: 'campo-form', id: 'mod-nombre-propio', autocomplete: 'off', maxlength: '120', value: G.nombre, placeholder: 'Ej.: OFICIO A CATASTRO POR INMUEBLES' });
    nombre.addEventListener('input', function () { G.nombre = nombre.value; });
    function guardar(reemplazar) {
      G.guardando = true; G.error = ''; repintar();
      apiPost({ a: 'guardarModelo', nombre: G.nombre, base: manual.tipo, titulo: titulo.texto, cuerpo: cuerpo.texto, cierre: !!ed.cierre, arca: !!ed.arca, reemplazar: !!reemplazar })
        .then(function (r) {
          G.guardando = false;
          if (!r.ok && r.existe) {
            if (confirm(r.error + ' ¿Reemplazarlo por este texto? (el anterior queda guardado en el archivo)')) return guardar(true);
            repintar(); return;
          }
          if (!r.ok) throw new Error(r.error || 'No se pudo guardar');
          actualizarPropios(r.propios);
          manual.propio = r.modelo; G.abierto = false;
          aviso('Modelo "' + r.modelo.nombre + '" guardado: aparece con ★ en la lista de Escritos');
          pintarEscritos(); if (manual.fila) pintarEleccion();
        }).catch(function (e) { G.guardando = false; G.error = traducirError(e); repintar(); });
    }
    var cambios = titulo.cambios + cuerpo.cambios;
    var panel = h('div', { class: 'panel red-guardar' },
      h('b', { text: pr ? 'Guardar los cambios del modelo propio' : 'Guardar como modelo nuevo' }),
      h('p', { class: 'ayuda chica', text: 'Se guarda el título y el texto tal como están ahora' + (m.generico ? '' : ', apoyado en "' + m.nombre + '" (los datos entre llaves se completan cada vez)') +
        '. Queda en el Drive (MODELOS PROPIOS.json) y aparece con ★ en la lista de modelos. El modelo de la app no se toca.' }),
      cambios ? h('p', { class: 'ayuda chica', text: 'El nombre del demandado, el CUIT o el Nº de este juicio (' + (cambios === 1 ? 'una vez' : cambios + ' veces') + ') se guardan como {DEMANDADO}, {CUIT} o {EXPTE}: al usarlo, se completan con el juicio que elijas.' }) : null,
      h('p', { class: 'ayuda chica', text: 'Revisá que no queden montos, fechas o bancos propios de este juicio (si hace falta, cambialos por [COMPLETAR: …]).' }),
      h('label', { class: 'etiqueta', for: 'mod-nombre-propio', text: 'Nombre del modelo' }), nombre,
      G.error ? h('p', { class: 'error', text: G.error }) : null,
      h('div', { class: 'botones', style: 'margin-top:6px' },
        h('button', { class: 'btn primario', type: 'button', disabled: G.guardando || null, onclick: function () { guardar(false); } }, G.guardando ? 'Guardando…' : '💾 Guardar'),
        h('button', { class: 'btn', type: 'button', onclick: function () { G.abierto = false; repintar(); } }, 'Cancelar')));
    return { boton: boton, papelera: papelera, panel: panel };
  }

  /** Lista nueva de modelos propios (después de guardar o borrar): también en la copia local de los datos. */
  function actualizarPropios(lista) {
    estado.modelosPropios = lista || [];
    var copia = leer(LS.datos);
    if (copia) { copia.modelosPropios = estado.modelosPropios; guardar(LS.datos, copia); }
  }

  /**
   * SOLICITO TRANSFERENCIA A LA CUENTA DE DGR (pedido de Carlos, 18/11/2026): lo que dice el SAE (sentencia, embargos),
   * la cuenta de la DGR del sistema y lo leído del informe bancario (cuenta judicial, CBU, sucursal y saldo).
   */
  /** COMUNICO ESTADO DE LA DEUDA / CANCELACIÓN O REGULARIZACIÓN: qué se tomó del último IVP de Gmail (02/12/2026). */
  function panelIvpModelo(ivp, ed, m) {
    if (!ivp.encontrado) return h('div', { class: 'alerta', text: ivp.error });
    var unir = h('input', { type: 'checkbox', checked: !!ed.unirIvp });
    unir.addEventListener('change', function () { ed.unirIvp = unir.checked; pintarEleccion(); });
    var est = (ivp.estados || []).filter(function (x) { return x.estado; });
    var v = (m.variantes || [])[ed.variante || 0];
    return h('div', { class: 'panel caja-ok' },
      h('b', { text: 'Datos tomados del IVP I ' + ivp.nro + (ivp.fecha ? ' del ' + ivp.fecha : '') }),
      h('span', { class: 'ayuda chica', text: ' · recibido el ' + ivp.recibido + (ivp.modificacion ? ' · MODIFICACIÓN' : '') }),
      h('div', { text: ivp.motivo || ivp.resultado }),
      est.length ? h('div', { class: 'ayuda chica', text: est.map(function (x) { return x.boleta + ': ' + x.estado; }).join(' · ') }) : null,
      h('div', { class: 'ayuda chica', text: 'Nº' + ((ivp.boletas || []).length ? ', boletas' : '') + (ivp.saldo ? ', saldo ($ ' + ivp.saldo + ')' : '') +
        ' ya están en los datos de abajo' + (v ? ' y quedó la variante "' + v.nombre + '"' : '') + ': revisalos.' + (ivp.saldo ? '' : ' El IVP no dice el saldo: escribilo de la planilla o dejalo vacío y se saca del texto.') }),
      (ivp.avisos || []).map(function (a) { return h('div', { class: 'alerta', text: a }); }),
      h('div', null, h('a', { href: ivp.url, target: '_blank', rel: 'noopener', text: 'Ver el IVP ↗' })),
      h('label', { class: 'check-hon' }, unir, ' Unir el PDF del IVP detrás del escrito (no hace falta subirlo)'));
  }

  function panelTransferencia(t, ed, f) {
    var filas = [];
    filas.push(t.sentencia ? h('div', { class: 'ayuda chica', style: 'color:inherit', text: '✓ Sentencia de trance y remate en el SAE: ' + t.fechaSentencia + (t.detalleSentencia ? ' (' + t.detalleSentencia.replace(/^[\d/]+ · /, '') + ')' : '') })
                           : h('div', { class: 'alerta', text: 'No encontré la sentencia de trance y remate en el SAE. Revisá el juicio y escribí la fecha a mano si existe.' }));
    if (t.embargos.length) {
      filas.push(h('div', { class: 'ayuda chica', style: 'color:inherit', text: 'Embargo en el SAE (lo más reciente):' }));
      t.embargos.slice(0, 4).forEach(function (x) { filas.push(h('div', { class: 'ayuda chica', text: '· ' + x.fecha + ' — ' + x.desc })); });
    } else filas.push(h('div', { class: 'alerta', text: 'No encontré en el SAE movimientos de embargo de fondos. Revisá que se haya pedido y trabado.' }));
    if (!t.cuentaDgr.vigente) filas.push(h('div', { class: 'alerta', text: 'La cuenta de la DGR se está actualizando: el escrito no se puede generar hasta cargar la nueva.' }));
    var inf = ed.informe;
    if (!inf) filas.push(h('div', { class: 'ayuda chica', style: 'color:inherit', text: '→ Subí abajo el informe bancario del Colegio de Abogados: leo la cuenta judicial, el CBU, la sucursal y lo embargado.' }));
    else if (inf.leyendo) filas.push(h('div', { class: 'cargando-txt', text: 'Leyendo el informe bancario…' }));
    else if (inf.error) filas.push(h('div', { class: 'alerta', text: 'No pude leer el informe: ' + inf.error + '. Completá los datos a mano.' }));
    else {
      var d = inf.datos, demandado = Modelos.monto(ed.campos['MONTO A TRANSFERIR']) || Modelos.monto(String(f.i || '')) || Number(f.i) || 0;   // el que quedó en el escrito
      filas.push(h('div', { class: 'ayuda chica', style: 'color:inherit', text: '✓ Leído del informe: cuenta ' + (d.cuenta || '—') + ' · CBU ' + (d.cbu || '—') + ' · sucursal ' + (d.sucursal || '—') +
        ' · saldo ' + (d.saldo != null ? Modelos.pesos(d.saldo) : '—') + (d.fechaSaldo ? ' al ' + d.fechaSaldo : '') }));
      if (d.faltan.length) filas.push(h('div', { class: 'alerta', text: 'Del informe no pude sacar: ' + d.faltan.join(', ') + '. Completalo a mano mirando el PDF.' }));
      if (d.saldo === 0) filas.push(h('div', { class: 'alerta', text: 'La cuenta judicial no tiene fondos (saldo $0): todavía no hay nada para transferir.' }));
      else if (d.saldo != null && demandado && d.saldo < demandado) filas.push(h('div', { class: 'alerta', text: 'Embargo PARCIAL: lo embargado (' + Modelos.pesos(d.saldo) + ') no cubre el monto demandado (' + Modelos.pesos(demandado) + '). ' +
        'Quedó elegida la variante "Embargo parcial": pide transferir lo embargado a cuenta y mantener el embargo por el saldo (' + Modelos.pesos(Math.round((demandado - d.saldo) * 100) / 100) + '). ' +
        'Es un texto propuesto: revisalo y, si hace falta, cambialo en Google Docs antes de firmar.' }));
      else if (d.saldo != null && demandado) filas.push(h('div', { class: 'ayuda chica', style: 'color:inherit', text: '✓ Embargo TOTAL: lo embargado cubre el monto demandado (' + Modelos.pesos(demandado) + ').' }));
      (inf.avisos || []).forEach(function (a) { filas.push(h('div', { class: 'alerta', text: a })); });
    }
    var ok = t.sentencia && t.embargos.length && t.cuentaDgr.vigente && inf && inf.datos && !inf.datos.faltan.length;
    return h('div', { class: 'panel ' + (ok ? 'caja-ok' : 'caja-aviso') }, h('b', { text: 'Antes de pedir la transferencia' }), filas);
  }

  function leerInformeBancario(archivo, ed, f) {
    ed.informe = { leyendo: true };
    prepararArchivo(archivo).then(function (a) {
      return apiPost({ a: 'leerInforme', e: f.e, mime: a.mime, datos: a.datos });
    }).then(function (r) {
      if (!r.ok) throw new Error(r.error || 'No se pudo');
      ed.informe = { datos: r.informe, avisos: r.avisos || [] };
      var d = r.informe;
      if (d.sucursal) ed.campos.SUCURSAL = d.sucursal;
      if (d.cuenta) ed.campos['CUENTA JUDICIAL'] = d.cuenta;
      if (d.cbu) ed.campos['CBU DE LA CUENTA JUDICIAL'] = d.cbu;
      if (d.saldo) ed.campos['MONTO EMBARGADO'] = Modelos.pesos(d.saldo).slice(1);
      // Embargo total o parcial: elige sola la variante del texto (si Carlos no cambió el cuerpo a mano).
      var vs = manual.previa && manual.previa.modelo && manual.previa.modelo.variantes || [];
      var dem = Modelos.monto(ed.campos['MONTO A TRANSFERIR']) || Number(f.i) || 0;
      if (vs.length > 1 && d.saldo > 0 && dem) {
        var quiero = d.saldo < dem ? 1 : 0, ahora = ed.variante || 0;
        if (quiero !== ahora && ed.cuerpo.trim() === vs[ahora].cuerpo.join('\n\n').trim()) { ed.variante = quiero; ed.cuerpo = vs[quiero].cuerpo.join('\n\n'); }
      }
      if (manual.ed === ed) pintarEleccion();
    }).catch(function (e) { ed.informe = { error: traducirError(e) }; if (manual.ed === ed) pintarEleccion(); });
  }

  /**
   * DEVUELVO PUBLICACION DE EDICTOS: lo que encontró el servidor en el Boletín Oficial (Edictos.js).
   * Elegir otro edicto cambia las fechas y lo que se une; "No unir" deja subirlos a mano.
   */
  function panelEdictos(pe, ed) {
    if (pe.error || !pe.grupos.length) {
      return h('div', { class: 'alerta', text: (pe.error ? 'No pude consultar el Boletín Oficial: ' + pe.error
        : 'No encontré edictos de este juicio en el Boletín Oficial.') + ' Completá las fechas y subí los edictos a mano.' });
    }
    var g = pe.grupos[ed.grupoEdicto];
    var rotulo = function (x) {
      return x.nombreClase + ' · ' + (x.dias ? x.dias + ' días' : 'días sin leer') + ' · ' + x.primero.fecha + (x.publicados > 1 ? ' al ' + x.ultimo.fecha : '') +
        (x.dias && x.publicados !== x.dias ? ' (' + x.publicados + ' de ' + x.dias + ')' : '');
    };
    var avisos = [];
    if (g && !g.completo) avisos.push('Todavía se está publicando: van ' + g.publicados + ' de ' + g.dias + ' días. Esperá al último día.');
    if (g && g.dias && g.publicados > g.dias) avisos.push('Se publicó ' + g.publicados + ' veces y el edicto ordena ' + g.dias + ' días: revisá cuál es el último.');
    if (g && !g.dias) avisos.push('No pude leer en el texto por cuántos días se publica: revisá "quinto o décimo".');
    if (g && g.clase !== 'INTIMACION') avisos.push('Este edicto notifica ' + g.nombreClase.toLowerCase() + ', no la intimación de pago: revisá si corresponde este escrito.');
    var sel = h('select', { id: 'mod-edicto', class: 'campo-form' },
      pe.grupos.map(function (x, i) { return h('option', { value: String(i), selected: i === ed.grupoEdicto }, rotulo(x)); }),
      h('option', { value: '-1', selected: ed.grupoEdicto < 0 }, 'No unir los del Boletín (los subo yo)'));
    sel.addEventListener('change', function () {
      var i = Number(sel.value), x = pe.grupos[i];
      ed.grupoEdicto = x ? i : -1;
      ed.edictos = x ? { primero: x.primero.id, ultimo: x.ultimo.id } : null;
      if (x) { ed.campos['PRIMER DIA'] = x.primero.fecha; ed.campos['ULTIMO DIA'] = x.ultimo.fecha; if (x.ordinal) ed.campos['DIA DE PUBLICACION'] = x.ordinal; }
      pintarEleccion();
    });
    return h('div', { class: 'panel ' + (g && !avisos.length ? 'caja-ok' : 'caja-aviso') },
      h('b', { text: g ? 'Edictos del Boletín Oficial: se unen el primer y el último día' : 'Edictos del Boletín Oficial: no se unen' }),
      h('label', { class: 'etiqueta', for: 'mod-edicto', text: pe.grupos.length > 1 ? 'Este juicio tiene ' + pe.grupos.length + ' edictos. ¿Cuál?' : 'Edicto' }), sel,
      g ? h('div', { class: 'ayuda chica' },
        h('a', { href: g.primero.url, target: '_blank', rel: 'noopener', text: 'Primer día (' + g.primero.fecha + ') ↗' }), ' · ',
        h('a', { href: g.ultimo.url, target: '_blank', rel: 'noopener', text: 'Último día (' + g.ultimo.fecha + ') ↗' })) : null,
      avisos.map(function (t) { return h('div', { class: 'ayuda chica', text: '⚠️ ' + t }); }));
  }

  // ───────── Configuración ─────────
  function decodificar(codigo) {
    // Acepta la línea completa del registro ("CÓDIGO DE CONFIGURACIÓN (pegar en la app): eyJ1…"):
    // el código siempre empieza con "eyJ" (es {"u":… en base64).
    var m = String(codigo).match(/eyJ[\w\-]+=*/);
    var b = (m ? m[0] : codigo.trim()).replace(/-/g, '+').replace(/_/g, '/');
    while (b.length % 4) b += '=';
    var json = decodeURIComponent(escape(atob(b)));
    var c = JSON.parse(json);
    if (!c.u || !c.k) throw new Error('Código incompleto');
    return c;
  }

  function validarCfg(c) {
    if (/\/dev$/.test(c.u)) throw new Error('El código trae la dirección de prueba (termina en /dev). Tocá "Cargar URL y clave por separado" y pegá en "URL" la de Implementar → Administrar implementaciones (termina en /exec). El código dejalo como está.');
    // Apps Script en producción, o el servidor de desarrollo local (herramientas/servidor_dev.js).
    if (!/^(https:\/\/script\.google(usercontent)?\.com\/.+|http:\/\/localhost:\d+\/dev)\/exec$/.test(c.u)) throw new Error('La URL tiene que ser la de la app web de Apps Script y terminar en /exec');
    return c;
  }

  function abrirConfig() {
    var dlg = $('dlg-config');
    $('cfg-error').hidden = true;
    $('cfg-codigo').value = '';
    $('cfg-url').value = '';
    $('cfg-clave').value = '';
    $('cfg-siri').hidden = !estado.cfg;
    dlg.showModal();
  }

  function aplicarCfg(c) {
    estado.cfg = c;
    guardar(LS.cfg, c);
    estado.ultimaCarga = 0;
    return refrescar(true);
  }

  function iniciarConfig() {
    $('btn-config').addEventListener('click', abrirConfig);
    $('cfg-cancelar').addEventListener('click', function () { $('dlg-config').close(); });
    $('form-config').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var err = $('cfg-error');
      try {
        // El código trae URL y clave; lo que se escriba en los campos sueltos tiene prioridad
        // (Google a veces pone en el código la URL /dev en vez de la /exec).
        var codigo = $('cfg-codigo').value.trim();
        var c = codigo ? decodificar(codigo) : { u: '', k: '' };
        var u = $('cfg-url').value.trim(), k = $('cfg-clave').value.trim();
        if (u) c.u = u;
        if (k) c.k = k;
        validarCfg(c);
        $('dlg-config').close();
        aplicarCfg(c);
      } catch (e) {
        err.textContent = e.message; err.hidden = false;
      }
    });
    $('cfg-copiar-siri').addEventListener('click', function () {
      if (!estado.cfg) return;
      copiar(estado.cfg.u + '?a=voz&k=' + encodeURIComponent(estado.cfg.k) + '&q=', 'Enlace copiado');
    });
    $('doc-cerrar').addEventListener('click', function () { $('dlg-doc').close(); });
    $('btn-ayuda').addEventListener('click', abrirAyuda);
    $('ayuda-cerrar').addEventListener('click', function () { $('dlg-ayuda').close(); });
    $('subir-cerrar').addEventListener('click', function () { $('dlg-subir').close(); });
    $('ayuda-q').addEventListener('input', pintarAyuda);
    ['dlg-config', 'dlg-doc', 'dlg-ayuda'].forEach(function (id) {
      $(id).addEventListener('click', function (ev) { if (ev.target === ev.currentTarget) ev.currentTarget.close(); });
    });
  }

  // ───────── Ayuda (botón "?"): guía con buscador, en ayuda.js. Funciona sin conexión. ─────────
  var ayuda = { seccion: '' };

  function abrirAyuda() {
    // Abre en la sección de la pestaña en la que está Carlos (si tiene preguntas).
    ayuda.seccion = Ayuda.seccionDeVista(estado.vista) || '';
    $('ayuda-q').value = '';
    pintarAyuda();
    $('dlg-ayuda').showModal();
    if (matchMedia('(pointer: fine)').matches) $('ayuda-q').focus();
  }

  function pintarAyuda() {
    var texto = $('ayuda-q').value.trim(), secc = $('ayuda-secciones'), lista = $('ayuda-lista');
    secc.textContent = '';
    lista.textContent = '';
    [{ id: '', nombre: 'Todas' }].concat(Ayuda.SECCIONES).forEach(function (s) {
      secc.appendChild(h('button', { type: 'button', class: ayuda.seccion === s.id && !texto ? 'activo' : '',
                                     onclick: function () { ayuda.seccion = s.id; $('ayuda-q').value = ''; pintarAyuda(); } }, s.nombre));
    });
    var res = texto ? Ayuda.buscar(texto) : Ayuda.deSeccion(ayuda.seccion);
    if (!res.length) {
      lista.appendChild(h('p', { class: 'ayuda', text: 'No encontré nada con esas palabras. Probá con otras (por ejemplo: "embargo", "PIN", "imprimir") o elegí una sección.' }));
      return;
    }
    if (texto) lista.appendChild(h('p', { class: 'ayuda chica', text: res.length === 1 ? '1 respuesta' : res.length + ' respuestas' }));
    res.forEach(function (e, i) {
      var resp = h('div', { class: 'ayuda-resp' }, e.texto.map(function (p) { return h('p', { text: p }); }),
        e.pasos ? h('ol', null, e.pasos.map(function (p) { return h('li', { text: p }); })) : null,
        e.id === 'modelos-lista' ? h('ul', null, Modelos.lista().map(function (t) { return h('li', { text: t.nombre }); })) : null,
        e.nota ? h('p', { class: 'ayuda chica', text: e.nota }) : null,
        e.ir ? h('div', { class: 'botones', style: 'margin-top:6px' }, h('button', { class: 'btn chico', type: 'button', onclick: function () {
          $('dlg-ayuda').close(); cambiarVista(e.ir);
        } }, 'Ir a ' + Ayuda.nombreVista(e.ir) + ' ›')) : null);
      var d = h('details', { class: 'ayuda-item', open: !!texto && i === 0 && res.length <= 3 },
        h('summary', null, h('span', { text: e.pregunta }), texto || !ayuda.seccion ? h('span', { class: 'ayuda-seccion', text: Ayuda.nombreSeccion(e.seccion) }) : null), resp);
      lista.appendChild(d);
    });
  }

  // ───────── Arranque ─────────
  function iniciar() {
    // Enlace de configuración: …/#cfg=CODIGO (se borra de la barra enseguida).
    var m = location.hash.match(/cfg=([\w\-=]+)/);
    if (m) {
      try { estado.cfg = validarCfg(decodificar(m[1])); guardar(LS.cfg, estado.cfg); }
      catch (e) { aviso('Código de configuración inválido'); }
      history.replaceState(null, '', location.pathname + location.search);
    }
    if (!estado.cfg) estado.cfg = leer(LS.cfg);

    var copia = leer(LS.datos);
    if (copia && copia.filas) { cargarDatos(copia); sync('Copia local · ' + haceCuanto(copia.generado), 'offline'); }

    var inicial = new URLSearchParams(location.search).get('q');
    if (inicial) q.value = inicial;

    iniciarConfig();
    iniciarVoz();
    estado.vista = 'buscar';
    document.querySelectorAll('.pestana').forEach(function (b) { b.addEventListener('click', function () { cambiarVista(b.dataset.vista); }); });
    $('aviso-agenda').addEventListener('click', function () { cambiarVista('agenda'); });
    agenda.datos = leer(LS.agenda);
    actualizarAlertasAgenda();
    cargarAgenda();
    seg.datos = leer(LS.seg);
    actualizarAlertasSeg();
    cargarSeg();
    // PIN de Honorarios en pausa: se entra sin PIN desde el arranque (estudio, seguimientos de honorarios…)
    if (estado.cfg) apiPost({ a: 'honPinEstado' }).then(function (r) { hon.pinEstado = r.configurado; if (r.pausado) entrarSinPin(); }).catch(function () { /* se pregunta al abrir Honorarios */ });
    $('btn-presentados').addEventListener('click', marcarPresentados);
    $('btn-imprimir-lote').addEventListener('click', imprimirLote);
    $('btn-ver-listado').addEventListener('click', abrirListado);
    $('doc-imprimir').addEventListener('click', function () { if (estado.doc) Impresion.documentoSae(estado.doc.titulo, estado.doc.texto, estado.doc.f); });
    ['pointerdown', 'keydown', 'scroll'].forEach(function (ev) { $('honorarios').addEventListener(ev, usoHon, { passive: true }); });
    $('btn-honorarios').addEventListener('click', function (ev) {
      if (hon.pin && hon.datos) { usoHon(); return; }               // desbloqueado: abre la planilla
      ev.preventDefault();
      hon.msgPin = 'Ingresá el PIN para abrir la planilla HONORARIOS.';
      cambiarVista('honorarios');
    });
    actualizarBtnHon();
    var copiaFirmar = leer(LS.firmar);
    if (copiaFirmar && copiaFirmar.porFirmar) { quitarEnCola(copiaFirmar); contarFirmar(copiaFirmar.porFirmar.length); }
    if (estado.cfg) api({ a: 'escritos' }).then(function (d) { d.guardado = Date.now(); guardar(LS.firmar, d); quitarEnCola(d); firmar.datos = d; if (d.porFirmar) contarFirmar(d.porFirmar.length); }).catch(function () {});
    mostrarCola();
    q.addEventListener('input', render);
    q.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') q.blur(); });
    $('btn-limpiar').addEventListener('click', function () { q.value = ''; render(); q.focus(); });
    $('estado-sync').addEventListener('click', function () { refrescar(true); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { refrescar(false); actualizarAlertasAgenda(); cargarAgenda(); cargarSeg(); } });
    window.addEventListener('online', function () { enviarCola().then(function () { refrescar(true); cargarAgenda(); cargarSeg(); }); });
    window.addEventListener('offline', function () { sync('Sin conexión · ' + haceCuanto(estado.generado), 'offline'); });

    render();
    refrescar(true);
    if (!estado.cfg) setTimeout(abrirConfig, 300);
    else if (matchMedia('(pointer: fine)').matches) q.focus();

    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
  }

  iniciar();
})();
