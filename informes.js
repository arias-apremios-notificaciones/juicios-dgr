/**
 * informes.js — Pestaña INFORMES (pedido de Carlos, 14/12/2026).
 *
 * Los informes los pide Carlos en Claude Code (con su plan, sin gastar créditos de la API). Claude Code los arma con
 * los datos del MAESTRO / SAE / HONORARIOS y los guarda en el Drive (BORRADORES AUTOMATICOS/INFORMES, un .json por
 * informe, con herramientas/guardar_informe.py). La app solo los LEE: lista con buscador, ver, ordenar, filtrar,
 * imprimir, copiar, Excel. Nada de esto va al repositorio público: los datos están solo en el Drive.
 *
 * Formato de un informe (formato 1):
 * { formato: 1, titulo, fecha (ISO), pedido (lo que pidió Carlos), resumen, etiquetas: [..], fuente,
 *   secciones: [{ titulo, texto?, tabla?: { columnas: [{ t, tipo? }], filas: [[..]], total?: [..] } }] }
 * tipo de columna: texto (por defecto) · numero · pesos · fecha (AAAA-MM-DD) · expte (abre el juicio en Buscar).
 */
var Informes = (function () {
  'use strict';

  var TIPOS = ['texto', 'numero', 'pesos', 'fecha', 'expte'];
  var MAX_FILAS = 20000;
  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  function norm(t) { return String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase(); }

  /** Controla y ordena un informe. → { ok, informe } o { ok:false, error } */
  function validar(x) {
    if (!x || typeof x !== 'object') return { ok: false, error: 'El informe no es un objeto' };
    var titulo = String(x.titulo || '').replace(/\s+/g, ' ').trim();
    if (titulo.length < 3) return { ok: false, error: 'Falta el título' };
    if (titulo.length > 200) return { ok: false, error: 'Título demasiado largo' };
    if (!x.fecha || isNaN(Date.parse(x.fecha))) return { ok: false, error: 'Falta la fecha (ISO)' };
    if (!Array.isArray(x.secciones) || !x.secciones.length) return { ok: false, error: 'El informe no tiene secciones' };
    var filas = 0, error = '';
    var secciones = x.secciones.map(function (s, i) {
      var sec = { titulo: String(s.titulo || '').trim() };
      if (s.texto) sec.texto = String(s.texto);
      if (s.tabla) {
        var cols = (s.tabla.columnas || []).map(function (c) { return typeof c === 'string' ? { t: c } : { t: String(c.t || ''), tipo: c.tipo || 'texto' }; });
        if (!cols.length) error = error || 'Sección ' + (i + 1) + ': la tabla no tiene columnas';
        cols.forEach(function (c) { if (TIPOS.indexOf(c.tipo || 'texto') < 0) error = error || 'Tipo de columna desconocido: ' + c.tipo; if (!c.tipo) c.tipo = 'texto'; });
        var f = s.tabla.filas || [];
        f.forEach(function (r, j) { if (!Array.isArray(r) || r.length !== cols.length) error = error || 'Sección ' + (i + 1) + ', fila ' + (j + 1) + ': no tiene ' + cols.length + ' columnas'; });
        if (s.tabla.total && s.tabla.total.length !== cols.length) error = error || 'Sección ' + (i + 1) + ': el total no tiene ' + cols.length + ' columnas';
        filas += f.length;
        sec.tabla = { columnas: cols, filas: f };
        if (s.tabla.total) sec.tabla.total = s.tabla.total;
      }
      if (!sec.texto && !sec.tabla) error = error || 'Sección ' + (i + 1) + ' vacía';
      return sec;
    });
    if (error) return { ok: false, error: error };
    if (filas > MAX_FILAS) return { ok: false, error: 'Demasiadas filas (' + filas + ')' };
    var inf = { formato: 1, titulo: titulo, fecha: new Date(x.fecha).toISOString(), pedido: String(x.pedido || '').trim(), resumen: String(x.resumen || '').trim(),
                etiquetas: (x.etiquetas || []).map(function (e) { return String(e).trim().toLowerCase(); }).filter(Boolean),
                fuente: String(x.fuente || '').trim(), hechoPor: String(x.hechoPor || 'Claude Code'), secciones: secciones };
    if (/(\d[\s.-]?){22,}/.test(JSON.stringify(inf))) return { ok: false, error: 'El informe tiene algo que parece un CBU o número de cuenta' };
    return { ok: true, informe: inf };
  }

  /** Datos cortos para la lista (los arma el servidor con cada archivo). */
  function resumenParaLista(inf) {
    var filas = 0, juicios = 0;
    inf.secciones.forEach(function (s) {
      if (!s.tabla) return;
      filas += s.tabla.filas.length;
      if (s.tabla.columnas.some(function (c) { return c.tipo === 'expte'; })) juicios += s.tabla.filas.length;
    });
    return { titulo: inf.titulo, fecha: inf.fecha, pedido: inf.pedido.slice(0, 400), resumen: inf.resumen.slice(0, 400), etiquetas: inf.etiquetas,
             secciones: inf.secciones.map(function (s) { return s.titulo; }).filter(Boolean).slice(0, 30), filas: filas, juicios: juicios };
  }

  /** Busca en título, pedido, resumen, etiquetas, secciones y fecha ("diciembre 2026", "14/12"). Todas las palabras tienen que estar. */
  function buscar(lista, texto) {
    var palabras = norm(texto).split(/\s+/).filter(Boolean);
    if (!palabras.length) return lista.slice();
    return lista.filter(function (x) {
      var d = new Date(x.fecha);
      var todo = norm([x.titulo, x.pedido, x.resumen, (x.etiquetas || []).join(' '), (x.secciones || []).join(' '),
                       MESES[d.getMonth()] + ' ' + d.getFullYear(), ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear()].join(' '));
      return palabras.every(function (p) { return todo.indexOf(p) >= 0; });
    });
  }

  // ---- Valores ----
  function dmy(iso) { var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + '/' + m[2] + '/' + m[1] : String(iso || ''); }
  function pesos(v) { return typeof v === 'number' ? '$ ' + v.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : String(v == null ? '' : v); }
  function mostrar(v, tipo) {
    if (v == null || v === '') return '';
    if (tipo === 'pesos') return pesos(v);
    if (tipo === 'numero') return typeof v === 'number' ? v.toLocaleString('es-AR') : String(v);
    if (tipo === 'fecha') return dmy(v);
    return String(v);
  }
  function clave(v, tipo) {
    if (v == null || v === '') return null;
    if (tipo === 'pesos' || tipo === 'numero') return typeof v === 'number' ? v : Number(String(v).replace(/[^\d,-]/g, '').replace(',', '.'));
    if (tipo === 'expte') { var m = String(v).match(/(\d+)\s*\/\s*(\d+)/); return m ? (+m[2] < 100 ? 2000 + +m[2] : +m[2]) * 1e7 + +m[1] : String(v); }
    return norm(v);
  }
  /** Ordena filas por una columna; los vacíos siempre al final. */
  function ordenar(filas, i, tipo, asc) {
    return filas.slice().sort(function (a, b) {
      var x = clave(a[i], tipo), y = clave(b[i], tipo);
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      var r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es');
      return asc ? r : -r;
    });
  }
  function filtrarFilas(filas, texto) {
    var p = norm(texto).split(/\s+/).filter(Boolean);
    if (!p.length) return filas;
    return filas.filter(function (r) { var t = norm(r.join(' ')); return p.every(function (x) { return t.indexOf(x) >= 0; }); });
  }

  function fechaLarga(iso) { var d = new Date(iso); return d.getDate() + ' de ' + MESES[d.getMonth()] + ' de ' + d.getFullYear(); }

  /** Texto para copiar/pegar. */
  function texto(inf) {
    var l = [inf.titulo.toUpperCase(), 'Informe del ' + fechaLarga(inf.fecha) + (inf.fuente ? ' · ' + inf.fuente : '')];
    if (inf.pedido) l.push('Pedido: ' + inf.pedido);
    if (inf.resumen) l.push('', inf.resumen);
    inf.secciones.forEach(function (s) {
      l.push('');
      if (s.titulo) l.push(s.titulo.toUpperCase());
      if (s.texto) l.push(s.texto);
      if (s.tabla) {
        var c = s.tabla.columnas;
        l.push(c.map(function (x) { return x.t; }).join(' · '));
        s.tabla.filas.forEach(function (r) { l.push(r.map(function (v, i) { return mostrar(v, c[i].tipo); }).join(' · ')); });
        if (s.tabla.total) l.push('TOTAL: ' + s.tabla.total.map(function (v, i) { return mostrar(v, c[i].tipo); }).filter(Boolean).join(' · '));
      }
    });
    return l.join('\n');
  }

  /** CSV para Excel (separador ; y coma decimal). Una columna "Sección" adelante. */
  function csv(inf) {
    function celda(v, tipo) {
      if (v == null) return '';
      if ((tipo === 'pesos' || tipo === 'numero') && typeof v === 'number') return String(v).replace('.', ',');
      if (tipo === 'fecha') v = dmy(v);
      v = String(v);
      return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }
    var l = [];
    inf.secciones.forEach(function (s) {
      if (!s.tabla) return;
      var c = s.tabla.columnas;
      l.push(['Sección'].concat(c.map(function (x) { return celda(x.t); })).join(';'));
      s.tabla.filas.forEach(function (r) { l.push([celda(s.titulo)].concat(r.map(function (v, i) { return celda(v, c[i].tipo); })).join(';')); });
      if (s.tabla.total) l.push([celda((s.titulo ? s.titulo + ' · ' : '') + 'TOTAL')].concat(s.tabla.total.map(function (v, i) { return celda(v, c[i].tipo); })).join(';'));
      l.push('');
    });
    return '﻿' + l.join('\r\n');
  }

  // ───────── Pantalla ─────────
  // deps: { h, api, apiPost, importe, verJuicio(expte), copiar(texto,msg), exportar(contenido,nombre,tipo), compartir(texto,titulo), imprimir(inf), aviso, traducirError, botonDictar? }
  var est = { lista: null, cargando: false, error: '', q: '', etiqueta: '', abierto: null, guardado: null };

  function pintar(cont, deps) {
    est.deps = deps; est.cont = cont;
    if (est.abierto) return pintarInforme();
    if (!est.lista && !est.cargando) cargar();
    pintarLista();
  }

  function cargar() {
    var deps = est.deps;
    est.cargando = true; est.error = '';
    deps.api({ a: 'informes' }).then(function (d) {
      est.lista = d.informes || []; est.cargando = false; est.guardado = Date.now();
      if (!est.abierto) pintarLista();
    }).catch(function (e) { est.cargando = false; est.error = deps.traducirError(e); if (!est.abierto) pintarLista(); });
  }

  function pintarLista() {
    var h = est.deps.h, cont = est.cont;
    cont.textContent = '';
    var q = h('input', { class: 'campo-form', type: 'search', value: est.q, placeholder: 'Buscar: título, pedido, etiqueta, mes (ej.: demoras 2024, diciembre)', 'aria-label': 'Buscar informes' });
    var res = h('div', { class: 'inf-lista' });
    cont.appendChild(h('section', { class: 'seccion' },
      h('h2', { text: 'Informes' }),
      h('p', { class: 'ayuda chica', text: 'Los informes se piden en Claude Code (sin gastar créditos de la API) y quedan guardados acá. Tocá uno para verlo, ordenarlo, imprimirlo, copiarlo o pasarlo a Excel.' }),
      h('div', { class: 'inf-buscar' }, q, est.deps.botonDictar ? est.deps.botonDictar(q, function () { est.q = q.value; dibujar(); }) : null,
        h('button', { class: 'btn', type: 'button', onclick: function () { est.lista = null; pintar(cont, est.deps); } }, 'Actualizar')),
      h('div', { class: 'inf-etiquetas' }), res));
    var etq = cont.querySelector('.inf-etiquetas');
    q.addEventListener('input', function () { est.q = q.value; dibujar(); });
    function dibujar() {
      res.textContent = ''; etq.textContent = '';
      if (est.cargando && !est.lista) { res.appendChild(h('div', { class: 'cargando-txt', text: 'Trayendo los informes del Drive…' })); return; }
      if (est.error) { res.appendChild(h('p', { class: 'error', text: 'No se pudo: ' + est.error })); return; }
      var lista = est.lista || [];
      if (!lista.length) { res.appendChild(h('p', { class: 'ayuda', text: 'Todavía no hay informes. Pedile uno a Claude Code, por ejemplo: "Informe de todos los juicios ordenados por mayor demora, separados por año".' })); return; }
      var todas = {};
      lista.forEach(function (x) { (x.etiquetas || []).forEach(function (e) { todas[e] = (todas[e] || 0) + 1; }); });
      Object.keys(todas).sort().forEach(function (e) {
        etq.appendChild(h('button', { type: 'button', class: 'chip' + (est.etiqueta === e ? ' activa' : ''), onclick: function () { est.etiqueta = est.etiqueta === e ? '' : e; dibujar(); } }, e + ' (' + todas[e] + ')'));
      });
      var ver = buscar(lista, est.q).filter(function (x) { return !est.etiqueta || (x.etiquetas || []).indexOf(est.etiqueta) >= 0; })
        .sort(function (a, b) { return String(b.fecha).localeCompare(String(a.fecha)); });
      if (!ver.length) { res.appendChild(h('p', { class: 'ayuda', text: 'Ningún informe coincide con la búsqueda.' })); return; }
      var mes = '';
      ver.forEach(function (x) {
        var d = new Date(x.fecha), m = MESES[d.getMonth()] + ' ' + d.getFullYear();
        if (m !== mes) { mes = m; res.appendChild(h('div', { class: 'inf-mes', text: m.charAt(0).toUpperCase() + m.slice(1) })); }
        res.appendChild(h('button', { type: 'button', class: 'inf-tarjeta', onclick: function () { abrir(x); } },
          h('b', { class: 'inf-titulo', text: x.titulo }),
          h('span', { class: 'ayuda chica', text: d.toLocaleDateString('es-AR') + (x.juicios ? ' · ' + x.juicios + (x.juicios === 1 ? ' juicio' : ' juicios') : x.filas ? ' · ' + x.filas + (x.filas === 1 ? ' fila' : ' filas') : '') + (x.secciones && x.secciones.length > 1 ? ' · ' + x.secciones.length + ' secciones' : '') }),
          x.resumen ? h('span', { class: 'inf-resumen', text: x.resumen }) : null,
          (x.etiquetas || []).length ? h('span', { class: 'inf-etq' }, x.etiquetas.map(function (e) { return h('span', { class: 'chip chica', text: e }); })) : null));
      });
    }
    dibujar();
  }

  function abrir(x) {
    var deps = est.deps, h = deps.h;
    est.abierto = { meta: x, informe: null };
    est.cont.textContent = '';
    est.cont.appendChild(h('div', { class: 'cargando-txt', text: 'Abriendo el informe…' }));
    deps.api({ a: 'informe', id: x.id }).then(function (d) {
      if (!est.abierto || est.abierto.meta !== x) return;
      est.abierto.informe = d.informe; pintarInforme(); window.scrollTo(0, 0);
    }).catch(function (e) { est.abierto = null; pintarLista(); deps.aviso('No se pudo abrir: ' + deps.traducirError(e)); });
  }

  function pintarInforme() {
    var deps = est.deps, h = deps.h, cont = est.cont, x = est.abierto.meta, inf = est.abierto.informe;
    if (!inf) return;
    cont.textContent = '';
    var filtro = h('input', { class: 'campo-form', type: 'search', placeholder: 'Filtrar las filas (deudor, expediente, estado…)', 'aria-label': 'Filtrar el informe' });
    var cuerpo = h('div');
    var orden = {};   // por sección: { i, asc }
    var nombre = 'Informe ' + inf.titulo.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80) + ' ' + inf.fecha.slice(0, 10);
    function visible() {
      return Object.assign({}, inf, { secciones: inf.secciones.map(function (s, k) {
        if (!s.tabla) return s;
        var f = filtrarFilas(s.tabla.filas, filtro.value);
        if (orden[k]) f = ordenar(f, orden[k].i, s.tabla.columnas[orden[k].i].tipo, orden[k].asc);
        return Object.assign({}, s, { tabla: Object.assign({}, s.tabla, { filas: f, total: filtro.value ? null : s.tabla.total }) });
      }) });
    }
    cont.appendChild(h('section', { class: 'seccion inf-ver' },
      h('button', { class: 'btn', type: 'button', onclick: function () { est.abierto = null; pintarLista(); window.scrollTo(0, 0); } }, '← Volver a los informes'),
      h('h2', { text: inf.titulo }),
      h('div', { class: 'ayuda chica', text: 'Informe del ' + fechaLarga(inf.fecha) + ' · ' + inf.hechoPor + (inf.fuente ? ' · Datos: ' + inf.fuente : '') }),
      inf.pedido ? h('div', { class: 'inf-pedido' }, h('b', { text: 'Pedido: ' }), inf.pedido) : null,
      inf.resumen ? h('p', { class: 'inf-resumen-largo', text: inf.resumen }) : null,
      h('div', { class: 'botones' },
        h('button', { class: 'btn primario', type: 'button', onclick: function () { deps.imprimir(visible()); } }, 'Imprimir / PDF'),
        h('button', { class: 'btn', type: 'button', onclick: function () { deps.copiar(texto(visible()), 'Informe copiado'); } }, 'Copiar el texto'),
        h('button', { class: 'btn', type: 'button', onclick: function () { deps.exportar(csv(visible()), nombre + '.csv', 'text/csv'); } }, 'Excel (CSV)'),
        h('button', { class: 'btn', type: 'button', onclick: function () { deps.compartir(texto(visible()), inf.titulo); } }, 'Compartir'),
        h('button', { class: 'btn', type: 'button', onclick: function () {
          if (!window.confirm('¿Mandar "' + inf.titulo + '" a la papelera del Drive?\n\nSe puede recuperar desde la papelera del Drive durante 30 días.')) return;
          deps.apiPost({ a: 'borrarInforme', id: x.id }).then(function () {
            est.lista = (est.lista || []).filter(function (y) { return y.id !== x.id; }); est.abierto = null; pintarLista(); deps.aviso('Informe enviado a la papelera');
          }).catch(function (e) { deps.aviso('No se pudo: ' + deps.traducirError(e)); });
        } }, 'Papelera')),
      inf.secciones.some(function (s) { return s.tabla; }) ? filtro : null,
      cuerpo));
    filtro.addEventListener('input', dibujar);
    function dibujar() {
      cuerpo.textContent = '';
      var v = visible();
      v.secciones.forEach(function (s, k) {
        var sec = h('div', { class: 'inf-seccion' });
        if (s.titulo) sec.appendChild(h('h3', { text: s.titulo + (s.tabla ? ' (' + s.tabla.filas.length + ')' : '') }));
        if (s.texto) String(s.texto).split(/\n{2,}/).forEach(function (p) { sec.appendChild(h('p', { class: 'inf-texto', text: p })); });
        if (s.tabla) {
          var c = s.tabla.columnas;
          if (!s.tabla.filas.length) { sec.appendChild(h('p', { class: 'ayuda chica', text: 'Ninguna fila coincide con el filtro.' })); cuerpo.appendChild(sec); return; }
          var tabla = h('table', { class: 'inf-tabla' },
            h('thead', null, h('tr', null, c.map(function (col, i) {
              var o = orden[k], marca = o && o.i === i ? (o.asc ? ' ▲' : ' ▼') : '';
              return h('th', { class: (col.tipo === 'pesos' || col.tipo === 'numero' ? 'num ' : '') + 'ordenable', title: 'Ordenar por ' + col.t,
                onclick: function () { orden[k] = o && o.i === i ? { i: i, asc: !o.asc } : { i: i, asc: !(col.tipo === 'pesos' || col.tipo === 'numero' || col.tipo === 'fecha') }; dibujar(); } }, col.t + marca);
            }))),
            h('tbody', null, s.tabla.filas.map(function (r) {
              return h('tr', null, r.map(function (v, i) {
                var t = c[i].tipo, txt = mostrar(v, t);
                if (t === 'expte' && txt && deps.verJuicio) return h('td', null, h('a', { href: '#', text: txt, onclick: function (ev) { ev.preventDefault(); deps.verJuicio(txt); } }));
                return h('td', { class: t === 'pesos' || t === 'numero' ? 'num' : null, text: txt });
              }));
            })),
            s.tabla.total ? h('tfoot', null, h('tr', null, s.tabla.total.map(function (v, i) { return h('td', { class: c[i].tipo === 'pesos' || c[i].tipo === 'numero' ? 'num' : null, text: mostrar(v, c[i].tipo) }); }))) : null);
          sec.appendChild(h('div', { class: 'inf-tabla-caja' }, tabla));
        }
        cuerpo.appendChild(sec);
      });
    }
    dibujar();
  }

  function reiniciar() { est.lista = null; est.abierto = null; }

  return { validar: validar, resumenParaLista: resumenParaLista, buscar: buscar, ordenar: ordenar, filtrarFilas: filtrarFilas, mostrar: mostrar,
           texto: texto, csv: csv, pintar: pintar, reiniciar: reiniciar, fechaLarga: fechaLarga };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Informes;
