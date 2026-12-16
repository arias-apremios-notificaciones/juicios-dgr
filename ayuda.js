/*
 * Ayuda de la app (botón "?"): guía por secciones con buscador. Pedido de Carlos del 05/11/2026.
 * Archivo puro y sin conexión: lo usa la app y se prueba en la Mac con pruebas/prueba_ayuda.js.
 * REGLA: cada entrega que agrega o cambia una función de la app actualiza esta guía (y su prueba controla que estén todas las pestañas).
 * Cada pregunta: id, seccion, pregunta, claves (palabras para el buscador), texto (párrafos), pasos (optativo), nota (optativo), ir (pestaña).
 */
var Ayuda = (function () {
  'use strict';

  var VISTAS = { buscar: 'Buscar', agenda: 'Agenda', seguimientos: 'Seguimientos', firmar: 'Para firmar', escritos: 'Escritos', honorarios: 'Honorarios', tablero: 'Tablero', informes: 'Informes' };
  var SECCIONES = [
    { id: 'general', nombre: 'General' },
    { id: 'buscar', nombre: 'Buscar', vista: 'buscar' },
    { id: 'agenda', nombre: 'Agenda', vista: 'agenda' },
    { id: 'seguimientos', nombre: 'Seguimientos', vista: 'seguimientos' },
    { id: 'firmar', nombre: 'Para firmar', vista: 'firmar' },
    { id: 'escritos', nombre: 'Escritos', vista: 'escritos' },
    { id: 'honorarios', nombre: 'Honorarios', vista: 'honorarios' },
    { id: 'tablero', nombre: 'Tablero', vista: 'tablero' },
    { id: 'informes', nombre: 'Informes', vista: 'informes' },
    { id: 'conexion', nombre: 'Sin conexión' }
  ];

  var GUIA = [];   // se completa abajo, sección por sección

  function sinAcentos(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function clave(s) { return sinAcentos(s).toLowerCase().replace(/[^a-z0-9ñ]+/g, ' ').trim(); }
  // Palabras que no ayudan a buscar ("¿cómo hago para…?").
  var VACIAS = { como: 1, hago: 1, para: 1, que: 1, el: 1, la: 1, los: 1, las: 1, un: 1, una: 1, de: 1, del: 1, en: 1, y: 1, o: 1, a: 1, al: 1, se: 1, es: 1, me: 1, mi: 1,
                 por: 1, con: 1, lo: 1, le: 1, puedo: 1, donde: 1, cuando: 1, cual: 1, hay: 1, quiero: 1, hacer: 1, sirve: 1, significa: 1, esta: 1, este: 1, eso: 1, esto: 1 };

  function palabras(texto) { return clave(texto).split(' ').filter(function (p) { return p && !VACIAS[p]; }); }
  // Coincide al principio de una palabra; con 4 letras o más tolera la última distinta ("embargos" → "embargo").
  // Devuelve 2 si está entera, 1 si solo coincide la raíz, 0 si no está.
  function contiene(donde, p) { return donde.indexOf(' ' + p) >= 0 ? 2 : (p.length > 3 && donde.indexOf(' ' + p.slice(0, -1)) >= 0 ? 1 : 0); }

  /**
   * Buscador: cada palabra suma si aparece en la pregunta (más), en las claves o en la respuesta (sin tildes ni mayúsculas;
   * "embargos" encuentra "embargo"). Sale ordenado por puntaje; con 1 o 2 palabras tienen que aparecer todas, con más alcanza la mitad.
   */
  function buscar(texto) {
    var ps = palabras(texto);
    if (!ps.length) return [];
    return GUIA.map(function (e, i) {
      var preg = ' ' + clave(e.pregunta), cla = ' ' + clave(e.claves), resp = ' ' + clave((e.texto || []).concat(e.pasos || [], e.nota || '').join(' '));
      var puntos = 0, halladas = 0;
      ps.forEach(function (p) {
        var en = contiene(preg, p) * 3 || contiene(cla, p) * 2 || contiene(resp, p);
        puntos += en; if (en) halladas++;
      });
      return { e: e, i: i, puntos: puntos, halladas: halladas };
    }).filter(function (x) { return x.halladas && (ps.length <= 2 ? x.halladas === ps.length : x.halladas * 2 >= ps.length); })
      .sort(function (a, b) { return (b.halladas - a.halladas) || (b.puntos - a.puntos) || (a.i - b.i); })
      .map(function (x) { return x.e; });
  }

  function deSeccion(id) { return GUIA.filter(function (e) { return !id || e.seccion === id; }); }
  function seccionDeVista(v) { var s = SECCIONES.filter(function (x) { return x.vista === v; })[0]; return s ? s.id : ''; }
  function nombreSeccion(id) { var s = SECCIONES.filter(function (x) { return x.id === id; })[0]; return s ? s.nombre : ''; }
  function nombreVista(v) { return VISTAS[v] || v; }

  function agregar(seccion, ir, items) {
    items.forEach(function (e) { GUIA.push(Object.assign({ seccion: seccion, ir: ir, texto: [] }, e)); });
  }

  // ══════════════ CONTENIDO ══════════════
  agregar('general', '', [
    { id: 'g-que-es', pregunta: '¿Qué hace la app?', claves: 'inicio resumen funciones para que sirve',
      texto: ['Junta en un solo lugar los juicios del MAESTRO, el SAE, la agenda, los escritos para firmar y los honorarios. Lee el MAESTRO (la fuente de verdad) y solo escribe en él cuando vos lo confirmás.',
              'La app redacta y prepara: los escritos los firmás y los subís al SAE siempre vos. Nada se presenta solo.'] },
    { id: 'g-pestanas', pregunta: '¿Qué hay en cada pestaña?', claves: 'pestañas menu secciones',
      texto: ['Buscar: encontrar un juicio y ver su ficha (MAESTRO, SAE, deuda). Agenda: vencimientos, audiencias y tareas. Seguimientos: listas de juicios para revisar cada tantos días. Para firmar: los escritos listos para firmar e imprimir. Escritos: hacer un escrito a mano con un modelo. Honorarios: el listado semanal, cobros y escritos de honorarios (con PIN). Tablero: números y gráficos.',
              'El botón "?" de arriba abre esta guía en la sección de la pestaña en la que estás.'] },
    { id: 'g-sync', pregunta: '¿Qué significa la pastilla de arriba ("N juicios · hace X")? ¿Cómo actualizo los datos?', claves: 'actualizar sincronizar refrescar datos copia local pastilla',
      texto: ['Dice cuántos juicios trajo del MAESTRO y hace cuánto. Tocala para actualizar en el momento. La app también se actualiza sola al volver a la pantalla, si pasaron más de 5 minutos.',
              '"Copia local" o "Sin conexión" quiere decir que estás viendo lo último que se guardó en el teléfono. "Sin configurar" quiere decir que falta conectarla (engranaje).'] },
    { id: 'g-config', pregunta: '¿Cómo conecto la app en un teléfono o computadora nueva?', claves: 'configurar configuracion engranaje codigo conectar dispositivo nuevo instalar',
      texto: ['Se hace una vez por dispositivo, desde el engranaje (Configuración).'],
      pasos: ['En Apps Script, ejecutá la función configurar() y copiá el código que te da.', 'En la app tocá el engranaje y pegalo en "Código de configuración".', 'Tocá "Guardar y conectar".'],
      nota: 'El código incluye tu clave: no lo compartas. Si dice que la dirección termina en /dev, es la de prueba: tiene que ser la de la app web, que termina en /exec.' },
    { id: 'g-botones', pregunta: '¿Para qué son los botones de arriba?', claves: 'botones encabezado maestro honorarios engranaje planilla abrir',
      texto: ['El icono de tabla abre la planilla MAESTRO. El "$" abre la planilla HONORARIOS (si no entraste con el PIN, te lleva a la pestaña Honorarios para pedirlo). El "?" abre esta ayuda y el engranaje, la configuración.'] },
    { id: 'g-siri', pregunta: '¿Cómo uso "Oye Siri, juicio"?', claves: 'siri atajo voz iphone dictar',
      texto: ['Con un Atajo del iPhone, decís "Oye Siri, juicio", después el nombre o el número, y Siri te lee el estado y el último movimiento (hasta 3 juicios).'],
      pasos: ['En la app: engranaje → "Atajo de Siri" → "Copiar enlace para el Atajo".', 'En la app Atajos: + → nombre "Juicio".', 'Agregá "Dictar texto" (Español – Argentina).', 'Agregá "URL": pegá el enlace y al final agregá la variable "Texto dictado".', 'Agregá "Obtener contenido de URL" y "Mostrar resultado".'],
      nota: 'El enlace incluye tu clave: no lo compartas.' },
    { id: 'g-avisos', pregunta: '¿Qué son los avisos que aparecen debajo de las pestañas?', claves: 'avisos banner cartel rojo amarillo alerta',
      texto: ['"⚠ Agenda: …" resume lo vencido, lo de hoy y lo próximo; en rojo si hay algo vencido o para hoy. Tocalo para ir a la Agenda.',
              '"⏳ N cambios hechos sin conexión" son cambios guardados en el teléfono que se envían solos al volver la señal.',
              '"📤 Recordatorio mensual" te recuerda subir al Drive lo del mes anterior guardado en la PC del trabajo.'] },
    { id: 'g-drive', pregunta: '¿Qué es el recordatorio de subir archivos al Drive?', claves: 'drive recordatorio mensual semanal mes anterior vencido subir pc trabajo facturas word pdf firmados carpeta donde guardo enlace demandas',
      texto: ['Es MENSUAL: desde el día 1 de cada mes, hasta que lo marques, aparece "📤 Recordatorio mensual: subí al Drive todo lo de <mes anterior> que quedó en la PC del trabajo: facturas, escritos en Word y PDF firmados". Así se sube todo el mes vencido de una sola vez. Si tampoco lo marcaste el mes pasado, dice "Quedó pendiente del mes pasado".',
              'Abajo trae un botón por carpeta, ya en el lugar exacto: "Facturas ↗" (1. ESCRITOS E INFORMES <año> / HONORARIOS <año> / FACTURA ELECTRONICA / FACTURAS <año>, la que lee el control de facturas), "Escritos en Word ↗" (la carpeta JUDICIAL del mes, o la del mes si no tiene JUDICIAL), "PDF firmados ↗" (FIRMADO DIGITALMENTE del mes) y "Demandas firmadas ↗" (DEMANDAS / FIRMADAS DIGITALMENTE del mes). Tocá el botón, se abre la carpeta en el Drive y arrastrás los archivos desde la PC. Primero aparecen las carpetas del mes anterior (el que hay que subir) y después las del mes en curso.',
              '"Ya lo subí" lo marca como hecho y "Abrir Drive ↗" abre el Drive. Es también una tarea que se repite en la Agenda: si la borrás, no vuelve.'] },
    { id: 'g-subir', pregunta: '¿Cómo subo al Drive solo los archivos que faltan?', claves: 'subir drive faltan todos los archivos del mes carpeta entera escritos facturas pdf firmados duplicados semana anterior pc trabajo',
      texto: ['En el recordatorio mensual tocá "📤 Subir solo lo que falta" (o en la Agenda, "📤 Subir al Drive (solo lo que falta)"). Elegí TODOS los archivos del mes anterior con "📄 Elegir archivos", o la carpeta entera con "📁 Elegir una carpeta entera" (en la PC).',
              'La app se fija qué hay en el Drive y te muestra la lista: "Falta" (tildado, se sube), "Ya está" (no se sube) y los que no se suben (planillas, temporales de Word, más de 20 MB). Si hay uno con el mismo nombre pero otro tamaño, queda sin tildar: tildalo si querés subirlo igual.',
              'Cada archivo va a su carpeta: Word a la carpeta JUDICIAL del mes; PDF con firma digital a FIRMADO DIGITALMENTE; PDF sin firma a DIGITALIZADO PARA LA FIRMA; facturas a FACTURAS del año; demandas a DEMANDAS (firmadas a FIRMADAS DIGITALMENTE). El mes sale de la fecha del archivo. Si alguno quedó mal, cambiá la carpeta en la lista antes de subir.',
              'Tocá "📤 Subir N archivos". Al final podés marcar el recordatorio como hecho. Si una carpeta del mes no existe, se crea con el nombre de siempre. No borra ni reemplaza nada del Drive.'] },
    { id: 'g-contadores', pregunta: '¿Qué indican los números rojos en las pestañas?', claves: 'contador numero globo pestaña badge',
      texto: ['Agenda: vencidos + para hoy + próximos. Seguimientos: juicios que toca revisar o que cambiaron de estado. Para firmar: escritos esperando tu firma.'] },
    { id: 'g-presenta', pregunta: '¿La app presenta los escritos sola en el SAE?', claves: 'presentar subir sae firmar automatico solo',
      texto: ['No. La app redacta y arma los PDF; vos los firmás y los subís al SAE. Después, con "Marcar como presentados", se anota en el MAESTRO. Toda escritura en el MAESTRO o en HONORARIOS pide confirmación.'] },
    { id: 'g-imprimir', pregunta: '¿Cómo imprimo desde el iPhone o la computadora?', claves: 'imprimir impresora airprint guardar pdf papel',
      texto: ['Los botones "Imprimir" arman una hoja A4 con tu pie de firma. En el iPhone se abre el menú del sistema: elegís la impresora (AirPrint) o "Guardar como PDF". Los escritos se imprimen desde su propio PDF ("Abrir PDF" o "Imprimir juntos").'] },
    { id: 'g-mails', pregunta: '¿Qué mails me manda la app?', claves: 'mail correo gmail aviso mañana diario',
      texto: ['Cerca de las 7 de la mañana pueden llegar dos mails: el de la Agenda (vencidos, plazos fatales, vencimientos y audiencias que se acercan) y el de Seguimientos (juicios que toca revisar). Como máximo uno por día de cada uno, y ninguno si no hay nada para avisar.'] },
    { id: 'g-error-servidor', pregunta: '¿Qué hago si dice "El servidor respondió algo inesperado" o "todavía no tiene esta función"?', claves: 'error servidor apps script version implementar falla no funciona',
      texto: ['Casi siempre falta actualizar el Apps Script: pegar el código nuevo y crear una versión nueva.', 'Si es "No hay conexión con el servidor", revisá la señal e intentá de nuevo.'],
      pasos: ['Abrí el proyecto en Apps Script y pegá el código nuevo.', 'Implementar → Gestionar implementaciones → editar → Nueva versión → Implementar.'],
      nota: 'Si el error se repite, mandale una captura a Claude.' },
    { id: 'g-menu-maestro', pregunta: '¿Qué hago si no aparece el menú SAE en el MAESTRO en otra computadora?', claves: 'menu sae maestro extensiones no aparece pc trabajo windows zoom ancho chrome',
      texto: ['El menú está, pero no entra en el ancho de la ventana: queda escondido después de "Ayuda".',
              'En Chrome achicá el zoom a 67 % (Ctrl y la tecla −, o en los tres puntos → Zoom) y recargá la planilla: el menú SAE aparece a la derecha de "Ayuda". El zoom de la ventana de incógnito es aparte: hay que cambiarlo también en la ventana normal.'],
      nota: 'En esa notebook F11 cambia el brillo; la pantalla completa es Fn + F11.' }
  ]);

  agregar('buscar', 'buscar', [
    { id: 'b-como', pregunta: '¿Cómo busco un juicio?', claves: 'buscar encontrar deudor nombre cuit expediente',
      texto: ['Escribí parte del nombre del deudor, el número de expediente o el CUIT. No importan tildes, mayúsculas, "S.A.", "SRL" ni errores típicos de dictado (v/b, s/z/c, ll/y, h).',
              'Tienen que aparecer todas las palabras (con 3 o más, puede fallar una). Si hay un solo resultado, la ficha se abre directamente.'] },
    { id: 'b-numero', pregunta: '¿Cómo busco por número de expediente o CUIT?', claves: 'numero expediente expte año barra cuit',
      texto: ['"7108/24" o "7108-24" busca ese expediente exacto; "7108" solo, ese número en cualquier año. Con 7 o más números busca por CUIT, completo o en parte. También entiende números dictados ("siete mil ciento ocho barra veinticuatro").'] },
    { id: 'b-voz', pregunta: '¿Cómo busco por voz?', claves: 'voz microfono dictar hablar',
      texto: ['Tocá el micrófono. En el iPhone el cursor queda en el campo: tocá el 🎤 del teclado y decí el nombre o el número. En la computadora (Chrome o Edge) escucha directamente; permití el micrófono la primera vez.'] },
    { id: 'b-colores', pregunta: '¿Qué significan los colores del estado?', claves: 'color colores estado chip verde rojo naranja amarillo azul celeste violeta',
      texto: ['Son los mismos colores del MAESTRO. Verde: en trámite (intimación, excepciones, prueba, autos para resolver, planilla fiscal, recurso, edictos). Naranja: sentencia o ejecución. Rojo: honorarios pendientes o plan de pagos caduco. Azul: cancelado parcial. Amarillo: cancelado total. Celeste: deuda regularizada o plan de pagos activo. Violeta: sin bienes / inhibición. DEMANDA no tiene color.'] },
    { id: 'b-semaforo', pregunta: '¿Qué significa el punto de color y "hace N días"?', claves: 'semaforo punto dias movimiento ultimo antiguedad',
      texto: ['Son los días desde el último movimiento (columna ÚLTIMO MOV. del MAESTRO o la última fecha del SEGUIMIENTO). Verde: menos de un año. Amarillo: entre 365 y 659 días. Rojo: 660 días o más. Los CANCELADO TOTAL no llevan color.'] },
    { id: 'b-ficha', pregunta: '¿Qué hay en la ficha de un juicio?', claves: 'ficha detalle juicio datos importe fila',
      texto: ['Importe, CUIT, último movimiento y fila del MAESTRO; el estado con "Cambiar estado"; "Abrir en el MAESTRO" (va a esa fila); el SEGUIMIENTO completo del MAESTRO; y los botones del SAE y de la deuda. También "Agendar" y "Seguir".'] },
    { id: 'b-estado', pregunta: '¿Cómo cambio el estado de un juicio en el MAESTRO?', claves: 'cambiar estado maestro columna otros subestado',
      texto: ['Se escribe en la columna ESTADO del MAESTRO, siempre con confirmación. Necesita conexión.'],
      pasos: ['Abrí la ficha del juicio.', 'Tocá "Cambiar estado" y elegí el nuevo.', 'Si elegís OTROS, escribí el subestado (queda "OTROS: TEXTO").', 'Tocá "Guardar" y confirmá.'] },
    { id: 'b-sae', pregunta: '¿Cómo veo los movimientos del SAE de un juicio?', claves: 'sae movimientos proveido leer caratula juzgado expediente',
      texto: ['En la ficha, "Ver en SAE" trae la carátula, el juzgado y los últimos 12 movimientos (la primera vez tarda unos 10 segundos). "Leer" muestra el texto de un movimiento con sus adjuntos y "Último proveído" va directo al último; desde ahí se puede imprimir.',
              'Si avisa que la carátula no coincide con el deudor, verificalo. Los números de formato antiguo no se pueden buscar en el SAE.'],
      nota: '"Copiar Nº" copia el número; "Portal SAE ↗" lo copia y abre el portal de consulta.' },
    { id: 'b-deuda', pregunta: '¿Cómo veo el detalle de la deuda (boletas de la demanda)?', claves: 'deuda boletas demanda detalle total impuesto padron exportar excel',
      texto: ['En la ficha, "Detalle de deuda" busca la demanda en el SAE y muestra cada boleta con su concepto completo, tal como lo dice la demanda (origen del título, acta, expediente, resolución, períodos), el padrón o dominio y el importe, con el total reclamado; y controla que la suma coincida.',
              'Se puede imprimir para darle al demandado (con el total en letras), exportar a Excel o compartir. La consulta queda guardada 30 días; no se incorpora al MAESTRO.'] },
    { id: 'b-imprimir-estado', pregunta: '¿Cómo imprimo el estado del juicio?', claves: 'imprimir estado juicio ficha uso interno',
      texto: ['En la ficha, "Imprimir estado del juicio (con SAE)". El primer toque trae los movimientos del SAE; cuando dice "Listo: tocá para imprimir", tocá otra vez (el iPhone solo imprime con un toque directo). Si antes abriste "Detalle de deuda", la deuda sale también.'] },
    { id: 'b-agendar', pregunta: '¿Cómo agendo o sigo un juicio desde su ficha?', claves: 'agendar seguir ficha vencimiento seguimiento',
      texto: ['"Agendar" abre el formulario de la Agenda con el juicio ya puesto. "Seguir" lo suma a una lista de Seguimientos. Si ya está en alguna lista, la ficha dice "👁 En seguimiento: …".'] },
    { id: 'b-imprimir-lista', pregunta: '¿Puedo imprimir los resultados de una búsqueda?', claves: 'imprimir lista resultados busqueda',
      texto: ['Sí: cuando hay más de un resultado aparece "Imprimir lista" (hoja apaisada). Si querés elegir qué juicios van, armá un listado tildándolos (ver abajo).'] },
    { id: 'b-listado', pregunta: '¿Cómo armo un listado eligiendo los juicios?', claves: 'armar listado lista tildar tildando tildo tildados elegir juicios seleccionar marcar imprimir descargar excel copiar personalizado',
      texto: ['Buscá como siempre y tildá el cuadrito a la izquierda de cada juicio. Podés hacer varias búsquedas seguidas: lo tildado se va sumando. "Tildar los N para el listado" (al lado de la cantidad de resultados) los tilda todos de una vez.',
              'Abajo aparece la barra "Listado: N juicios tildados" → "Ver listado e imprimir". Desde el inicio de Buscar también está el botón "Ver mi listado".',
              'En el listado elegís el título, el orden (deudor, importe de mayor a menor, expediente, último movimiento, estado o juzgado), si lo agrupás (por deudor, estado o juzgado, con subtotales) y qué columnas lleva. Abajo ves cómo queda; con ✕ sacás un juicio.',
              'Botones: "Imprimir / PDF" (hoja con tu pie de firma; en la compu elegís "Guardar como PDF"), "Descargar para Excel" (se abre directo en Excel, con los importes como números para sumar), "Copiar como texto" (para pegar en un mail o WhatsApp) y "Vaciar listado".',
              'Lo tildado queda guardado en ese dispositivo (la Mac, la PC o el iPhone por separado) hasta que lo saques o vacíes el listado. No cambia nada de la planilla.'] },
    { id: 'b-estudio', pregunta: '¿Cómo pido un estudio del deudor a Claude?', claves: 'estudio deudor claude ia inteligencia artificial estrategia embargos analizar juicios plan accion',
      texto: ['Abrí cualquier juicio del deudor y tocá "✦ Estudio del deudor (Claude)": entran todos sus juicios del MAESTRO (mismo CUIT; si no tiene CUIT, mismo nombre). También desde "Mi listado" con "✦ Estudiar con Claude" (hasta 30 juicios, de uno o varios deudores).',
              'Antes de pedirlo ves qué juicios entran y el costo aproximado (unos centavos de dólar por juicio, de los créditos mensuales de la API). Tocá "Estudiar con Claude": tarda uno o dos minutos y podés seguir usando la app.',
              'Claude (Opus 5.5) lee el MAESTRO y los últimos 40 movimientos del SAE de cada juicio y devuelve: un resumen, la situación del deudor, un plan de acción en orden de prioridad, alertas, datos para averiguar y una ficha por juicio (estado, sentencia, embargos, bienes, pagos, qué falta, próximo paso y urgencia).',
              'Cuando sugiere un escrito que la app ya tiene, aparece "Armar este escrito": te lleva a Escritos con el modelo y el juicio elegidos. Claude no redacta escritos ni inventa datos: si algo no consta, lo dice.'] },
    { id: 'b-estudio-pedido', pregunta: '¿Puedo pedirle algo especial a Claude en el estudio (por ejemplo, los padrones de cada juicio)?', claves: 'pedido especial personalizado claude estudio padrones demanda boletas dictar voz oficios bancos contestaciones buscar',
      texto: ['Sí. En la pantalla del estudio, antes de pedirlo, escribí o dictá (botón 🎤 Dictar) tu pedido en "Tu pedido para Claude". Ej.: "decime de qué padrones es cada juicio y si se repiten", "qué bancos contestaron los oficios".',
              'Claude lo responde arriba de todo (mirando todos los juicios juntos) y en cada ficha ("Tu pedido").',
              'Para que tenga los datos, tildá lo que tiene que leer: "Leer la demanda de cada juicio" (boletas, impuestos, padrones o dominios, montos y domicilio) y "Leer completas las contestaciones de oficios e informes" (hasta 3 por juicio). Si tu pedido habla de padrones, boletas, oficios o bancos, la casilla se tilda sola.',
              'Leer demandas y oficios tarda un poco más y cuesta algo más (el botón muestra el costo aproximado). Con muchos juicios, si se acaba el tiempo, en los últimos no se leen y el estudio te avisa.'] },
    { id: 'b-estudio-honorarios', pregunta: '¿Claude puede cruzar el estudio con la planilla HONORARIOS?', claves: 'honorarios planilla cruzar estudio claude regulados cobrados factura registro fiscalia pin',
      texto: ['Sí. En la pantalla del estudio tildá "Cruzar con la planilla HONORARIOS". Claude lee, de cada juicio, los honorarios regulados, si están cobrados, el modo de pago, la factura, el registro en Fiscalía y el trámite anotado (no lee contactos ni teléfonos).',
              'En cada ficha aparece la línea "Honorarios" (regulados, cobrados o pendientes y qué falta), y el plan de acción los tiene en cuenta.',
              'Como HONORARIOS está protegida, la casilla se puede tildar solo con el PIN puesto: si está gris, abrí la pestaña Honorarios, poné el PIN y volvé al estudio. Si tu pedido habla de honorarios, la casilla se tilda sola.',
              'Un estudio hecho con HONORARIOS queda guardado igual que los otros, pero para volver a verlo hace falta el PIN; cuando Honorarios se bloquea, el estudio también se cierra.'] },
    { id: 'b-estudio-guardado', pregunta: '¿Dónde queda el estudio? ¿Lo pago otra vez si lo vuelvo a abrir?', claves: 'estudio guardado drive volver ver costo pagar imprimir copiar claude',
      texto: ['Queda guardado en Drive, en la carpeta ESTUDIOS DE DEUDORES. Al volver a abrir el estudio del mismo deudor, la app muestra el último guardado sin pagar de nuevo; "Hacer un estudio nuevo" lo actualiza (eso sí se paga).',
              'Botones: "Imprimir / PDF" y "Copiar como texto" (para un mail).',
              'Solo ves en el SAE los títulos de los movimientos: si Claude necesita leer uno completo (por ejemplo, la contestación de un banco), lo indica en "Leer en el SAE" con su fecha y número.'] },
    { id: 'b-estudio-clave', pregunta: '¿Qué hago si el estudio dice que falta la clave de Claude o que se terminaron los créditos?', claves: 'clave claude anthropic api key creditos terminaron error estudio propiedades script',
      texto: ['La clave de la API va en el Apps Script: Configuración del proyecto → Propiedades de la secuencia de comandos → ANTHROPIC_API_KEY. Para probarla, en el editor elegí la función probarClaude y tocá Ejecutar: el registro dice si anduvo.',
              'Los créditos son los US$ 100 por mes del plan Max: si se terminan, el estudio avisa y vuelve a andar cuando se renuevan (no cobra nada extra).'] },
    { id: 'b-listado-pegar', pregunta: '¿Puedo armar el listado pegando números de expediente?', claves: 'listado pegar expedientes lista mail excel agregar varios',
      texto: ['Sí: en el listado abrí "Agregar pegando números de expediente" y pegá el texto de un mail, una columna de Excel o una lista (por ejemplo 2041/04, 4741/2022). La app busca cada número en el MAESTRO, agrega los que encuentra y te dice cuáles no están.'] }
  ]);

  agregar('agenda', 'agenda', [
    { id: 'a-que', pregunta: '¿Qué puedo cargar en la Agenda?', claves: 'agenda tipos vencimiento audiencia reunion tarea',
      texto: ['Cuatro tipos, cada uno con su tarjeta: Vencimiento (con fecha), Audiencia o reunión (fecha y hora), Tarea sin fecha (con el lugar: Tribunales, Computadora, Teléfono, Despacho) y Tarea que se repite (todos los días, semanas o meses).',
              'La Agenda se guarda en la planilla del MOTOR: no toca el MAESTRO.'] },
    { id: 'a-agregar', pregunta: '¿Cómo agrego un vencimiento?', claves: 'agregar cargar nuevo vencimiento plazo fecha',
      pasos: ['Tocá "+ Agregar".', 'En "Qué vas a cargar" elegí Vencimiento.', 'Escribí de qué se trata (ej.: Contestar traslado) y la fecha (o calculala con "Contar días hábiles").', 'Si querés, tildá "Plazo fatal", buscá el juicio y agregá notas.', 'Tocá "Agregar a la agenda".'],
      nota: 'Si la fecha cae en un día inhábil, la app te avisa.' },
    { id: 'a-habiles', pregunta: '¿Cómo cuento días hábiles para un plazo?', claves: 'dias habiles contar calcular plazo feriado feria notificacion',
      texto: ['En el formulario de un Vencimiento, abrí "Contar días hábiles": poné la fecha de notificación y la cantidad de días, y tocá "Calcular". Cuenta desde el día siguiente y saltea fines de semana, feriados y ferias (pestaña CALENDARIO de la planilla del MOTOR). El resultado queda en Fecha.'],
      nota: 'Controlá el resultado antes de guardar. Los feriados de 2027 todavía están "A CONFIRMAR".' },
    { id: 'a-fatal', pregunta: '¿Qué hace "Plazo fatal"?', claves: 'plazo fatal aviso diario urgente',
      texto: ['Marca el vencimiento con el chip PLAZO FATAL y avisa todos los días desde 7 días antes, en la app y en el mail de la mañana. Los demás vencimientos avisan 7, 3, 1 y 0 días antes.'] },
    { id: 'a-repite', pregunta: '¿Cómo funcionan las tareas que se repiten?', claves: 'repite recurrente diaria semanal mensual periodo',
      texto: ['Son para lo que hacés cada día, semana o mes (ej.: subir la constancia de ARCA). "Cumplido" marca el período actual; al empezar el siguiente, la tarea vuelve sola a pendientes.'] },
    { id: 'a-cumplido', pregunta: '¿Cómo marco algo como cumplido, lo edito o lo borro?', claves: 'cumplido hecho deshacer editar borrar ver cumplidos',
      texto: ['Cada tarjeta tiene "Cumplido" (o "Deshacer" si ya estaba hecho), "Editar" y "Borrar" (pide confirmación). Lo cumplido de los últimos 60 días se ve con "Ver cumplidos". "Expte. … ›" abre el juicio.'] },
    { id: 'a-avisos', pregunta: '¿Cuándo me avisa la Agenda?', claves: 'avisos mail correo vencido proximo audiencia',
      texto: ['En la app: el cartel "⚠ Agenda" y el número de la pestaña. Por mail, cerca de las 7: vencidos todos los días, plazos fatales desde 7 días antes, otros vencimientos a 7, 3, 1 y 0 días, y audiencias a 7, 1 y 0 días.'] }
  ]);

  agregar('seguimientos', 'seguimientos', [
    { id: 's-que', pregunta: '¿Para qué sirven los Seguimientos?', claves: 'seguimientos listas vigilar revisar seguir de cerca',
      texto: ['Son listas de juicios que querés vigilar, cada una con su tarjeta y cada cuántos días revisarlos. Vienen tres: "Juicios a seguir de cerca" (7 días), "Honorarios a seguir" (15) y "Vencimientos a vigilar" (3).',
              'Te avisa cuando toca revisar un juicio, cuando cambia su estado o cuando hay un movimiento nuevo en el MAESTRO desde la última revisión. Lo que toca revisar llega también por mail a la mañana.'] },
    { id: 's-agregar', pregunta: '¿Cómo sumo un juicio a una lista?', claves: 'agregar sumar juicio seguir lista',
      pasos: ['Tocá "+ Agregar juicio" (o "Seguir" en la ficha del juicio).', 'Buscá el juicio y elegí la lista.', 'Si querés, poné la próxima revisión y una nota (ej.: esperar el informe del banco).', 'Tocá "Agregar al seguimiento".'] },
    { id: 's-listas', pregunta: '¿Cómo creo, cambio o borro una lista?', claves: 'nueva lista crear renombrar borrar editar dias',
      texto: ['"+ Nueva lista": nombre y cada cuántos días revisar. Dentro de una lista, "Editar lista" permite cambiar el nombre, los días o borrarla. Al borrarla, sus juicios salen del seguimiento (en la planilla quedan anotados). Máximo 20 listas.'] },
    { id: 's-alertas', pregunta: '¿Qué significan los avisos en la tarjeta de un juicio seguido?', claves: 'alerta aviso cambio estado movimiento nuevo sin movimiento no aparece',
      texto: ['"Cambió el estado: X → Y": el estado del MAESTRO no es el de tu última revisión. "Movimiento nuevo en el MAESTRO": hay una línea nueva desde que lo revisaste. "Sin movimiento hace N días": 90 días o más quieto. "No aparece en el MAESTRO": no se encuentra ese expediente.',
              '"Toca revisar hoy" o "Revisión atrasada" indican que se cumplieron los días de la lista.'] },
    { id: 's-honorarios', pregunta: '¿La lista "Honorarios a seguir" mira el MAESTRO o la planilla HONORARIOS?', claves: 'honorarios a seguir lista seguimiento seguir planilla pin tramite pendiente cobrado revisar',
      texto: ['La planilla HONORARIOS. Al agregar un juicio a esa lista (o a cualquier lista con "honorarios" en el nombre), el buscador busca en HONORARIOS y muestra el monto; si Honorarios está bloqueado, te pide poner el PIN (mientras tanto busca en el MAESTRO).',
              'La tarjeta muestra PENDIENTE o COBRADO, el monto y la última línea del TRAMITE PENDIENTE. Avisa si hubo un movimiento nuevo en HONORARIOS o si pasó de PENDIENTE a COBRADO desde la última vez que tocaste "Revisado". "Abrir su fila en HONORARIOS ↗" abre la planilla HONORARIOS directo en la fila de ese juicio.',
              'Con Honorarios bloqueado no se ven esos datos (solo la fecha de revisión): poné el PIN y volvé a Seguimientos.'] },
    { id: 's-revisado', pregunta: '¿Qué hace "Revisado"?', claves: 'revisado revisar marcar proxima revision',
      texto: ['Anota que lo revisaste hoy, toma el estado y el último movimiento actuales como referencia (se borran esos avisos) y fija la próxima revisión según los días de la lista.', '"Quitar" lo saca de la lista; "Editar" cambia la lista, la fecha o la nota.'] }
  ]);

  agregar('firmar', 'firmar', [
    { id: 'f-que', pregunta: '¿Qué hay en Para firmar?', claves: 'para firmar tarjetas pendientes escritos',
      texto: ['Tres tarjetas: "Pedidos de sentencia" (los arma el motor los domingos y los miércoles), "Cancelaciones (IVP)" (los arma al llegar un IVP a Gmail) y "Honorarios y otros" (los de la pestaña Honorarios y los modelos de Escritos). Cada una dice cuántos hay para firmar.'] },
    { id: 'f-flujo', pregunta: '¿Cómo firmo y presento los escritos?', claves: 'firmar presentar subir sae pasos flujo',
      pasos: ['Abrí la tarjeta y revisá cada escrito ("Abrir PDF", "Ver juicio").', 'Tildá los que vas a firmar e imprimilos con "Imprimir juntos" (o abrí cada PDF).', 'Firmalos y subilos al SAE (eso lo hacés vos).', 'Tildalos y tocá "Marcar como presentados": se anota en el MAESTRO con la fecha de hoy.'],
      nota: 'Al abrir una tarjeta se destilda todo, para no marcar algo que no está en pantalla.' },
    { id: 'f-juntos', pregunta: '¿Qué hace "Imprimir juntos"?', claves: 'imprimir juntos pdf unico varios',
      texto: ['Arma UN solo PDF con los escritos tildados, cada uno con su constancia o IVP (máximo 40). Tarda 1 o 2 minutos; cuando aparece "🖨 PDF para imprimir listo", tocá "Abrir PDF". Queda en la carpeta PARA IMPRIMIR del Drive y se borra a los 7 días.'] },
    { id: 'f-presentados', pregunta: '¿Qué anota "Marcar como presentados" en el MAESTRO?', claves: 'marcar presentados maestro seguimiento anota estado',
      texto: ['En el SEGUIMIENTO agrega "- fecha: TEXTO" (por ejemplo "PIDO SENTENCIA." o "COMUNICO CANCELACION DE LA DEUDA. IVP I …"), actualiza MES y ÚLTIMO MOV., y si el escrito lo indica cambia el ESTADO (CANCELADO TOTAL, CANCELADO PARCIAL o DEUDA REGULARIZADA). Pide confirmación.',
              'Si lo marcás sin conexión, se anota al volver la señal con la fecha del día en que lo marcaste.'] },
    { id: 'f-descartar', pregunta: '¿Qué pasa si descarto un escrito?', claves: 'descartar borrar escrito papelera',
      texto: ['El PDF va a la papelera de Drive y sale de la lista. No escribe nada en el MAESTRO.'] },
    { id: 'f-editar', pregunta: '¿Cómo edito un escrito que ya está en Para firmar?', claves: 'editar cambiar corregir agregar texto word doc docx google docs modificar escrito generado',
      pasos: ['En el escrito, tocá "Editar": aparecen "Editar en Google Docs", "Bajar en Word" y "Rehacer el PDF con los cambios".',
              'Tocá "Editar en Google Docs", cambiá o agregá lo que quieras (se guarda solo) y volvé a la app.',
              'Tocá "Rehacer el PDF con los cambios" y abrí el PDF para revisarlo antes de firmar.'],
      nota: 'Sirve para todos los escritos: pedidos de sentencia, IVP, modelos, genérico y los de Honorarios.' },
    { id: 'f-rehacer', pregunta: '¿Qué hace "Rehacer el PDF con los cambios"?', claves: 'rehacer pdf cambios google docs nuevo pdf papelera arca adjunto unir de nuevo',
      texto: ['Arma el PDF de nuevo con lo que cambiaste en Google Docs. El PDF anterior va a la papelera de Drive (se puede recuperar) y al nuevo se le vuelve a unir lo que llevaba detrás: la constancia de ARCA, el IVP o los archivos subidos (menos de un minuto).',
              'Si el escrito lleva ARCA y no está la constancia del mes, queda "sin ARCA" hasta que la subas.',
              'Si lo cambiaste en Word, el PDF lo hacés vos desde Word (Guardar como PDF) y a ese no se le une la constancia: para eso conviene Google Docs.'] },
    { id: 'f-chips', pregunta: '¿Qué significan "📎 con IVP", "sin ARCA" y los otros chips?', claves: 'chip adjunto arca ivp uniendo sin adjuntos falta',
      texto: ['"📎 con IVP / con ARCA / con adjunto": el adjunto ya está unido al PDF del escrito. "sin adjuntos": va solo. "sin ARCA" (en rojo): necesita la constancia de ARCA del mes y todavía no está. "uniendo…": se está uniendo el adjunto.',
              '"Al presentar: ESTADO → X" avisa qué estado se pone en el MAESTRO al marcarlo presentado.'] },
    { id: 'f-motor', pregunta: '¿Cómo decide el motor los pedidos de sentencia?', claves: 'motor analisis domingo miercoles jueves pedir reiterar esperar revision automatico todos los años',
      texto: ['Los domingos (escritos para el lunes) y los miércoles (para firmar el jueves) revisa en el SAE los juicios de todos los años en DEMANDA, INTIMACION, AUTOS P/RESOLVER y PLANILLA FISCAL, del año más nuevo al más viejo. Si un día no corrió, lo hace en los dos días siguientes. Los que no firmaste quedan en Para firmar y se acumulan: no se generan de nuevo.',
              'Pide sentencia si la intimación está diligenciada con 6 días hábiles y sin excepciones, o si está en despacho sin pedido previo. Reitera si pasaron 15 días o más del último pedido sin sentencia. Espera si el plazo corre o el pedido es reciente.',
              'Lo dudoso (excepciones, recurso, escrito de un tercero, cancelación, edictos, intimación probablemente negativa, etc.) va a "Revisión manual". Con "Analizar ahora" lo corrés en el momento.'],
      nota: 'Los escritos quedan en el Drive en BORRADORES AUTOMATICOS/PEDIDOS DE SENTENCIA, con una copia editable en Google Docs.' },
    { id: 'f-arca', pregunta: '¿Qué es la constancia de ARCA del mes? ¿Cómo la subo?', claves: 'arca constancia mes carpeta unir afip subir monotributo nueva cambiar',
      texto: ['Cada pedido de sentencia se sube junto con la constancia de ARCA del mes. Está al día si el archivo más nuevo de la carpeta CONSTANCIA ARCA es de este mes; entonces se une sola a los escritos, o con "Unir la constancia a N escritos".',
              'Para subirla: bajá el PDF de ARCA y, en Para firmar, tocá "Subir constancia de ARCA" (si falta la del mes) o "Subir una constancia nueva" (para reemplazar la del mes, por ejemplo al cambiar de categoría). Se guarda en CONSTANCIA ARCA y desde ese momento es la que se une.'],
      nota: 'Los escritos que ya están para firmar quedan con la constancia que tenían: si hace falta la nueva, descartalos y generalos de nuevo.' },
    { id: 'f-revision', pregunta: '¿Qué es "Revisión manual" y "Ya tienen sentencia en el SAE"?', claves: 'revision manual criterio ya tienen sentencia cambiar estado s01 sin excepciones multa reconoce',
      texto: ['"Revisión manual": juicios en los que el motor no genera escrito porque necesitan tu criterio (también los IVP dudosos). Tocá uno para ver su ficha.',
              '"Ya tienen sentencia en el SAE": en el MAESTRO figuran como INTIMACION o AUTOS P/RESOLVER pero el SAE ya muestra la sentencia. Destildá los que no quieras cambiar y tocá "Cambiar ESTADO a SENTENCIA".',
              'El motor reconoce la sentencia aunque el SAE la escriba de distintas formas: "SENTENCIA DE TRANCE", "S01 SENTENCIA SIN EXCEPCIONES (…)", "SENTENCIA MULTA ART. 83", "SENTENCIA (IMP./ART.50 …)", "A01 - SENTENCIA N° …". Las interlocutorias y las de embargo preventivo no cuentan como sentencia.'] },
    { id: 'f-ivp', pregunta: '¿Cómo funcionan las cancelaciones por IVP?', claves: 'ivp cancelacion gmail etiqueta comunico cancelacion parcial regularizacion',
      texto: ['Todos los días (o con "Revisar IVP ahora") lee los mails de Gmail con la etiqueta IVP de los últimos 30 días: guarda el PDF, lo clasifica (total, parcial o regularizada), lo controla contra el MAESTRO y el SAE, y arma el "COMUNICO …" con el IVP unido.',
              'Los IVP impagos o poco claros van a revisión. Si hay embargo en el expediente, avisa para evaluar pedir el levantamiento y la devolución de fondos.'] },
    { id: 'f-errores', pregunta: '¿Qué hago si aparece "⚠ El motor tuvo N errores"?', claves: 'errores motor panel rojo falla instalarmotor',
      texto: ['Muestra los errores de los últimos 7 días. Si se repite, mandale una captura a Claude; el detalle está en la pestaña ERRORES de la planilla de control.',
              'Si dice "El motor todavía no está instalado", en Apps Script ejecutá una sola vez la función instalarMotor.'] }
  ]);

  agregar('escritos', 'escritos', [
    { id: 'e-nuevo', pregunta: '¿Cómo hago un escrito con un modelo?', claves: 'nuevo escrito modelo generar redactar manual',
      pasos: ['En "Modelo de escrito" buscá por palabra (cédula, oficio, bono, planilla…) y elegilo.', 'En "Expediente o deudor" elegí el juicio. La app consulta el SAE para el encabezado y la carátula.', 'Completá los datos, revisá "Así queda:" y subí el adjunto si lo pide.', 'Tocá "Generar escrito". Queda en Para firmar.'],
      nota: 'El MAESTRO se anota recién cuando lo marcás como presentado.' },
    { id: 'modelos-lista', pregunta: '¿Qué modelos de escritos hay?', claves: 'modelos lista cuales disponibles sellados',
      texto: ['Estos son los modelos cargados hoy, en orden alfabético:'] },
    { id: 'e-campos', pregunta: '¿Cómo completo los datos que van entre llaves {…}?', claves: 'datos campos llaves completar monto fecha cuit banco opciones',
      texto: ['En "Datos del escrito" cada campo dice a qué {…} del texto corresponde. Las fechas van dd/mm/aaaa y los montos como 15.500 o 85.870,33. Algunos se completan solos (demandado, CUIT) y otros calculan (aportes, total, saldo). En los desplegables, "Otro (escribirlo)" permite poner un valor que no está en la lista.',
              '"Así queda:" muestra el texto final en vivo o lo que falta completar.'] },
    { id: 'e-adjunto', pregunta: '¿Cómo adjunto un archivo al escrito?', claves: 'adjunto archivo pdf foto subir unir',
      texto: ['Si el modelo lleva adjunto, aparece su casilla: subí uno o varios PDF o fotos (hasta 10 archivos, 15 MB cada uno, 25 MB en total; las fotos grandes se achican). Se unen detrás del escrito en un solo PDF.',
              '"Unir la constancia de ARCA del mes" agrega la constancia de ARCA.',
              'Si la casilla dice "(optativo…)", el escrito se puede generar sin adjunto (por ejemplo, DOY CUMPLIMIENTO o SE NOTIFIQUE POR EDICTOS). Si subís el archivo, se une igual: sale un solo PDF completo para firmar.'] },
    { id: 'e-requisitos', pregunta: '¿Qué es "Antes de generar, confirmá"?', claves: 'requisitos confirmar antes de generar casillas inhibicion',
      texto: ['Algunos modelos piden controlar algo antes (por ejemplo, en la inhibición: que el informe del Registro Inmobiliario ya esté subido y que el de ARCA sea negativo de actividades). Hasta que no tildes todo, no se genera.'] },
    { id: 'e-variante', pregunta: '¿Qué es "Variante del texto"?', claves: 'variante texto parrafo alternativa estado deuda sin pagos pago parcial',
      texto: ['Algunos modelos tienen más de una versión del cuerpo (por ejemplo, COMUNICO ESTADO DE LA DEUDA: "Con pago parcial" o "Sin pagos"). Al elegir otra, se reemplaza el cuerpo; si lo habías editado, te pregunta antes.',
              'Cuando hay IVP, la variante se elige sola según lo que dice (impaga → "Sin pagos"; regularizada → "Regularización"). Si la variante tiene su propio título, el título cambia con ella, salvo que lo hayas editado.'] },
    { id: 'e-editar', pregunta: '¿Puedo cambiar el título o el texto de un escrito?', claves: 'editar cambiar texto titulo cuerpo volver al modelo pido sentencia',
      texto: ['Sí: el título y el cuerpo son editables (un renglón en blanco separa los párrafos). Los cambios valen solo para ese escrito; el modelo queda como está. "Volver al modelo" restaura el texto original y conserva los archivos subidos.',
              '"+ Pido sentencia" agrega el pedido de sentencia al título y al texto, y tilda ARCA.'],
      nota: 'Encabezado, carátula, comparecencia y cierre los pone el sistema. Después de generarlo también se puede cambiar en Google Docs o Word ("Editar en Google Docs").' },
    { id: 'e-encabezado', pregunta: '¿De dónde salen el encabezado (OGA, Juzgado) y la carátula?', claves: 'encabezado oga juzgado nominacion caratula',
      texto: ['Del juzgado y la carátula del SAE. Si el expediente no se encuentra en el SAE, el encabezado sale de la nominación del MAESTRO (OGA N° 1): revisalo en el PDF.'] },
    { id: 'e-motor', pregunta: '¿Puedo hacer a mano un pedido de sentencia o un comunico de IVP?', claves: 'manual pedido sentencia ivp comunico motor',
      texto: ['Sí: elegí "SOLICITO DICTADO DE SENTENCIA" o "COMUNICO CANCELACIÓN (IVP)". La app muestra qué haría el motor (pedir, reiterar, esperar, revisión) y, en el IVP, el IVP encontrado en Gmail. Si el motor no lo aconseja o ya hay un escrito esperando firma, te pregunta "¿Generar igual?".'] },
    { id: 'e-despues', pregunta: '¿Qué pasa después de "Generar escrito"?', claves: 'generado resultado pdf listo uniendo',
      texto: ['Aparece "✓ Escrito generado". Si lleva adjunto o ARCA, espera a que se unan (menos de un minuto) y después "Abrir PDF". El escrito queda en Para firmar; "Otro escrito" empieza uno nuevo.',
              'Abajo están "Editar en Google Docs", "Bajar en Word" y "Rehacer el PDF con los cambios", para cambiar o agregar texto antes de firmar.'] },
    { id: 'e-transferencia-dgr', pregunta: '¿Cómo pido la transferencia de los fondos embargados a la cuenta de la DGR?', claves: 'transferencia fondos embargados cuenta judicial informe bancario sentencia oficio banco macro 611 5480 embargo parcial saldo pendiente',
      texto: ['Escritos → modelo "SOLICITO TRANSFERENCIA A LA CUENTA DE DGR" → elegí el juicio. Sirve cuando ya hay sentencia, se pidió el embargo de fondos y la plata está embargada.',
              'La app busca en el SAE la sentencia de trance y remate (pone la fecha) y los movimientos de embargo. Subí el informe bancario del Colegio de Abogados: lee la cuenta judicial, el CBU, la sucursal y el saldo, y completa los datos. El monto a transferir es el demandado (IMPORTE del MAESTRO) y la cuenta de destino es la de la DGR que tiene el sistema.',
              'Si lo embargado no alcanza para el monto demandado (embargo parcial), la app elige sola la variante "Embargo parcial": pide transferir todo lo embargado a cuenta de capital, intereses y costas, dice el saldo pendiente y pide mantener el embargo por ese saldo. Es un texto propuesto: revisalo y cambialo en Google Docs si hace falta ("Editar" → "Rehacer el PDF").',
              'Si el saldo es $0, avisa que no hay nada para transferir. Si la cuenta de la DGR no está actualizada, no deja generar el escrito. Los escritos llevan solo el CBU de la DGR, sin número de cuenta.'] },
    { id: 'e-embargo-parcial', pregunta: '¿Qué pasa si lo embargado no alcanza (embargo parcial)?', claves: 'embargo parcial no alcanza saldo pendiente transferencia a cuenta mantener embargo',
      texto: ['En "SOLICITO TRANSFERENCIA A LA CUENTA DE DGR", al leer el informe bancario la app compara lo embargado con el monto demandado. Si no alcanza, elige sola la variante "Embargo parcial" y lo avisa en amarillo con el saldo pendiente.',
              'Ese texto pide transferir toda la suma embargada a cuenta de capital, intereses y costas, dice el saldo pendiente y pide que se mantenga el embargo hasta cubrirlo. Es un texto propuesto por Claude: revisalo y cambialo en la app o en Google Docs si hace falta.',
              'No deja equivocarse: con "Embargo total" y fondos que no alcanzan, o con "Embargo parcial" y fondos que sí alcanzan, avisa y no genera. En el SEGUIMIENTO queda "SOLICITO TRANSFERENCIA DE $… (EMBARGO PARCIAL) A LA CUENTA DE DGR."'],
      nota: 'Si querés dejar fijo otro texto para el embargo parcial, pasáselo a Claude.' },
    { id: 'e-generico', pregunta: '¿Cómo hago un escrito que no tiene modelo (escrito genérico)?', claves: 'generico libre en blanco sin modelo otro escrito titulo propio redactar caratula',
      texto: ['Escritos → botón "✎ Escrito genérico" (arriba a la derecha de "Nuevo escrito") → elegí el juicio. El sistema pone el encabezado, la carátula y "CARLOS E. ARIAS, apoderado en autos por la actora, a V.S. respetuosamente me presento y digo:".',
              'El título y el texto los escribís vos: en la app antes de generarlo o, si los dejás vacíos, después en Google Docs (quedan [TÍTULO DEL ESCRITO] y un renglón para el texto). Elegís el cierre y, si querés, un archivo para unir detrás y la constancia de ARCA.',
              'Si lo completaste en Google Docs, tocá "Rehacer el PDF con los cambios": el título que escribiste pasa al nombre del archivo y al SEGUIMIENTO del MAESTRO al marcarlo Presentado.'] },
    { id: 'e-dictar', pregunta: '¿Puedo dictar o cambiar un párrafo del escrito con la voz o con Claude?', claves: 'dictar voz cambiar parrafo agregar borrar tal cual lo dicto redacte claude editar modelo',
      texto: ['Sí. En cualquier escrito, abrí "✦ Dictar y editar (con tu voz o con Claude)" y tocá el título o un párrafo: aparecen "Cambiar este párrafo", "Agregar un párrafo abajo" y "Borrar este párrafo" (abajo de todo, "+ Agregar un párrafo al final").',
              'Escribí o dictá (🎤 Dictar) y elegí: "Tal cual lo dicto" pone tus palabras con la puntuación y las mayúsculas arregladas (sin Claude y sin costo; dictá "coma", "punto", "dos puntos", "punto y aparte" para otro párrafo). "✦ Que lo redacte Claude" toma la idea y la escribe como escrito judicial (Opus 5.5, centavos de dólar).',
              'Ves el antes y el después: "✓ Aceptar" lo pone en el escrito; "Deshacer" lo descarta. "↶ Deshacer el último cambio" vuelve atrás lo que ya aceptaste.',
              'Los cambios valen solo para ese escrito: el modelo sellado no se toca. Claude no inventa datos: lo que falta lo marca como [COMPLETAR: …], y nunca pone números de cuenta ni CBU (si aparece uno, la app no lo acepta). Para honorarios usa el art. 611.'] },
    { id: 'e-claude-escrito', pregunta: '¿Claude me puede redactar un escrito entero si no hay modelo?', claves: 'claude redacta escrito completo sin modelo generico sugiere modelo dictar que necesito',
      texto: ['Sí. Tocá "✎ Escrito genérico", elegí el juicio y, en "Escrito completo con Claude", escribí o dictá qué escrito necesitás. Tocá "✦ Que lo redacte Claude".',
              'Si un modelo de la app sirve, te lo sugiere ("Usar ese modelo"). Igual te muestra un escrito genérico redactado (título y párrafos): "✓ Usar este texto" lo pasa al escrito para que lo revises y lo corrijas párrafo por párrafo.',
              'Revisalo siempre antes de generar: lo que dice [COMPLETAR: …] son datos que tenés que poner vos. Después se genera como cualquier escrito, en Para firmar; firmar y subir al SAE lo hacés vos.'] },
    { id: 'b-anotar', pregunta: '¿Cómo anoto algo en el SEGUIMIENTO del MAESTRO desde la app?', claves: 'anotar seguimiento maestro escribir linea fecha estado cambiar varios juicios listado frase rapida',
      texto: ['En la ficha del juicio, debajo de "Seguimiento · MAESTRO", tocá "✎ Anotar". Escribí o dictá qué pasó, o tocá una frase rápida (PIDO SENTENCIA, SALIÓ SENTENCIA, REMITO EXPTE A COBROS…). La fecha es la de hoy; podés cambiarla (hasta 60 días atrás).',
              'Si la frase lo amerita, la app SUGIERE cambiar el ESTADO (ej. SALIÓ SENTENCIA → SENTENCIA, ARCHIVAR → CANCELADO TOTAL); si no corresponde, elegí "No cambiar el ESTADO". Antes de escribir te muestra la línea exacta ("- dd/mm/aaaa: TEXTO") y pide confirmación.',
              'Para anotar lo mismo en varios juicios: tildalos, abrí "Mi listado" y tocá "✎ Anotar en los N". MES y ÚLTIMO MOV. se actualizan solos (una fecha vieja no pisa un movimiento más nuevo).'] },
    { id: 'b-reclamar', pregunta: '¿Cómo le reclamo la deuda al deudor por WhatsApp o mail?', claves: 'reclamar deuda principal whatsapp celular mail contacto deudor mensaje plan de facilidades contactos',
      texto: ['En la ficha del juicio tocá "📣 Reclamar la deuda". Arma un mensaje SIN MONTO, con el expediente y el recordatorio del plan de facilidades vigente hasta el último día hábil del mes (lo podés editar).',
              'Poné el celular (característica sin 0 y número sin 15, ej. 381 5123456) y/o el mail, y tocá "WhatsApp" o "Mail" (el mail sale del programa de correo de la compu: en el trabajo, Outlook). También "Copiar".',
              'El celular y el mail quedan guardados en la pestaña CONTACTOS de la planilla del motor (no en el MAESTRO), por CUIT: aparecen solos en los otros juicios del mismo deudor y en "Mail al deudor". Después de mandarlo, la app te ofrece anotar "LE MANDÉ WHATSAPP/MAIL RECLAMANDO LA DEUDA" en el MAESTRO.'] },
    { id: 'b-mail-deudor', pregunta: '¿Cómo le mando un mail al deudor avisando que la deuda está en juicio, con la demanda?', claves: 'mail correo email outlook deudor otra jurisdicción demanda firmada adjunta avisar juicio plan de facilidades',
      texto: ['Buscá el juicio, abrilo y tocá "✉ Mail al deudor (deuda en juicio)" (al final de la ficha).',
              'La app arma el asunto y el texto: que la deuda está en ejecución fiscal (con la carátula y el juzgado del SAE) y el recordatorio del plan de facilidades de pago vigente hasta el último día hábil del mes. El detalle de deuda no va en el mail: va la demanda firmada adjunta. Podés corregir el texto ahí mismo.',
              'La demanda la busca en el Drive por el nombre del demandado ("… - DEMANDA DIGITAL_firmado.pdf"). La primera de la lista es la más probable (firmada y de la fecha de la demanda); tocá "Ver" para revisarla. Si no está, elegí el PDF desde la compu.',
              'La app NO manda el mail: se manda desde el correo oficial de Rentas. En la PC del trabajo tocá "✉ Preparar el mail para Outlook" y después el botón "📩 Guardar …eml" que aparece abajo. Queda en la carpeta "Descargas" (o Ctrl + J). Doble clic en el archivo y Outlook lo abre como mail nuevo con todo cargado (si lo abre otro programa: clic derecho → "Abrir con" → Outlook; si el navegador lo bloquea, en Ctrl + J elegí "Conservar"). Ponés el destinatario si falta y tocás Enviar. El remitente ("De") viene puesto con tu correo oficial de Rentas; antes de enviar, fijate en "De" que sea ese.',

              'Si Outlook no lo abre así (por ejemplo, si usás Outlook en el navegador): "Copiar el asunto", "Copiar el texto" y "📄 Preparar solo la demanda (PDF)", y lo armás a mano.'] },
    { id: 'e-modelo-propio', pregunta: '¿Cómo guardo un escrito como modelo nuevo para usarlo otra vez?', claves: 'guardar modelo nuevo propio estrella reutilizar usar otra vez papelera borrar reemplazar',
      texto: ['Cuando el escrito te quedó como querés (escrito a mano, dictado o redactado con Claude), tocá "💾 Guardar como modelo nuevo", al lado de "Generar escrito". Poné un nombre y tocá "💾 Guardar".',
              'Se guarda el título y el texto tal como están. El nombre del demandado, el CUIT y el Nº de ese juicio se cambian solos por {DEMANDADO}, {CUIT} y {EXPTE}: cuando lo uses con otro juicio, se completan con los datos de ese juicio. Revisá que no queden montos, fechas o bancos de ese juicio.',
              'Aparece con ★ arriba de todo en la lista de modelos de Escritos (y el buscador también lo encuentra). Si lo abrís, lo cambiás y tocás "💾 Guardar cambios del modelo", te pregunta si lo reemplaza; la versión anterior queda guardada.',
              'Se guarda en el Drive (MODELOS PROPIOS.json, en la carpeta raíz), no en el código de la app. Los modelos de la app (sellados) no se tocan. "Mandar el modelo a la papelera" lo saca de la lista, pero queda en el archivo y se puede recuperar.',
              'Cuando le pedís a Claude un escrito completo, también puede sugerirte uno de tus modelos.'] },
    { id: 'e-generico-falta', pregunta: '¿Qué hago si el escrito genérico salió con [TÍTULO DEL ESCRITO]?', claves: 'generico titulo del escrito falta escribir corchetes renglon vacio aviso',
      texto: ['Es porque lo generaste sin título o sin texto: quedan [TÍTULO DEL ESCRITO] y [Escribir acá el texto del escrito.] para completarlos, y en Para firmar aparece el aviso "Falta escribir el título o el texto".',
              'Tocá "Editar" → "Editar en Google Docs", reemplazá esos renglones y después "Rehacer el PDF con los cambios": el aviso se va y el título que escribiste pasa al nombre del archivo y al SEGUIMIENTO.'] },
    { id: 'e-editar-escrito', pregunta: '¿Cómo cambio el texto de un escrito ya generado (Google Docs o Word)?', claves: 'editar cambiar corregir agregar texto word doc docx google docs modificar rehacer pdf',
      texto: ['Para firmar → en el escrito, botón "Editar": "Editar en Google Docs" abre el escrito para cambiarlo (se guarda solo) y "Bajar en Word" lo baja como .docx. También aparecen al terminar de generarlo.',
              'Después de cambiarlo en Google Docs, tocá "Rehacer el PDF con los cambios": el PDF anterior va a la papelera de Drive y al nuevo se le vuelve a unir lo que llevaba detrás (constancia de ARCA, IVP, adjuntos).',
              'El Word es para cambiarlo en la PC: ese lo imprimís o lo guardás como PDF vos; a ese archivo no se le une la constancia.'] },
    { id: 'e-cuenta-dgr', pregunta: '¿Dónde copio los datos de la cuenta de la DGR para una transferencia?', claves: 'cuenta dgr cbu transferencia banco macro copiar fondos',
      texto: ['Al final de la pestaña Escritos, en "Cuenta de la DGR para transferencias": titular, CUIT, banco, CBU y alias. El número de cuenta no va (es muy largo y el juzgado lo confunde con el CBU).',
              '"Copiar para escrito" copia la frase de los escritos ("a la Cuenta CBU … del actor Provincia de Tucumán DGR…"); "Copiar datos (mail)" copia los datos en renglones; "Copiar CBU", solo el CBU.'] },
    { id: 'e-sin-numero-cuenta', pregunta: '¿Por qué los escritos no llevan el número de cuenta de la DGR?', claves: 'numero de cuenta dgr sin numero cbu confunde juzgado depositos judiciales',
      texto: ['El número de cuenta verdadero es muy largo y el juzgado lo confundía con el CBU, así que los escritos y "Copiar para escrito" llevan solo el CBU: "…a la Cuenta CBU 2850… del actor Provincia de Tucumán DGR, CUIT … en Banco MACRO S.A. Casa Central".',
              'Ningún escrito sale con la cuenta vieja. Si cambia la cuenta de la DGR, pasale los datos nuevos a Claude.'] },
    { id: 'e-embargos', pregunta: '¿Cómo pido un embargo al ejecutar la sentencia?', claves: 'embargo ejecuto sentencia banco cuenta inmueble automotor vehiculo dominio matricula padron dnrpa registro',
      texto: ['Hay tres modelos: "EJECUTO SENTENCIA. PIDO EMBARGO" (sobre cuentas: elegí el banco en el desplegable; el monto sale solo del importe del juicio y se puede cambiar), "… PIDO EMBARGO SOBRE INMUEBLE" (matrícula y padrón; adjuntá el informe del Registro Inmobiliario y el dominial) y "… PIDO EMBARGO AUTOMOTOR" (marca, modelo, dominio, año y registro seccional; adjuntá la ficha de la DNRPA y el recibo del arancel).'] },
    { id: 'e-pagos-parciales', pregunta: '¿Cómo comunico un pago parcial o una cancelación con embargo?', claves: 'imputacion pago parcial actualizo ejecucion cancelacion levantamiento embargo devolucion fondos saldo',
      texto: ['"COMUNICO IMPUTACION. ACTUALIZO EJECUCION" tiene dos modelos: uno con embargo (monto imputado, fecha del pago, saldo y banco) y otro de pago parcial sin embargo (monto imputado, IVP y saldo). Adjuntá el IVP y la planilla.',
              'Si el contribuyente canceló y hay embargo: "COMUNICO CANCELACION (PIDO LEVANTAMIENTO DE EMBARGO) O REGULARIZACION DE LA DEUDA", con el IVP y el informe bancario del Colegio de Abogados. En "Variante del texto", "Cancelación · con informe bancario" agrega la frase que lo acompaña.'] },
    { id: 'e-ivp-datos', pregunta: '¿De dónde salen el N° de IVP, las boletas y el saldo del escrito?', claves: 'ivp numero boleta boletas saldo automatico gmail estado deuda cancelacion regularizacion datos solos',
      texto: ['En "COMUNICO ESTADO DE LA DEUDA" y en "COMUNICO CANCELACION … O REGULARIZACION", la app busca el último IVP del expediente en Gmail (etiqueta IVP), lo lee y completa sola el N° de IVP, las boletas y el saldo. Arriba muestra un cuadro con el IVP, el estado de cada boleta y "Ver el IVP".',
              'Revisá los datos antes de generar: en el estado de la deuda van las boletas que siguen debiendo (impagas o con pago parcial). Si el IVP no dice el saldo (por ejemplo, cuando sale de la planilla), escribilo vos o dejalo vacío.',
              'Si no hay IVP en Gmail, aparece un aviso y los datos se completan a mano como antes.'] },
    { id: 'e-boletas-opcional', pregunta: '¿La boleta de deuda y el saldo son obligatorios?', claves: 'boleta deuda saldo optativo opcional obligatorio vacio singular plural boletas',
      texto: ['No. En COMUNICO ESTADO DE LA DEUDA son optativos: si dejás vacía la boleta, se saca "por la Boleta de Deuda …" del texto; si dejás vacío el saldo, se saca "de $…" (o "y asciende a la suma de $…"). El N° de IVP sí es obligatorio.',
              'Con una boleta el escrito dice "la Boleta de Deuda BTE/…"; con varias (separadas por punto y coma) dice "las Boletas de Deuda A, B y C". La vista "Así queda" te muestra cómo sale.'] },
    { id: 'e-regularizacion', pregunta: '¿Cómo comunico una regularización (plan de pagos)?', claves: 'regularizacion regularizada plan de pagos comunico deuda modelo variante ivp',
      texto: ['Elegí "COMUNICO CANCELACION (PIDO LEVANTAMIENTO DE EMBARGO) O REGULARIZACION DE LA DEUDA". Si el último IVP dice que la deuda está regularizada, la app elige sola la variante "Regularización" y el título pasa a "COMUNICO REGULARIZACION DE LA DEUDA".',
              'Es tu texto de siempre: "Vengo a poner en conocimiento que la demandada ha regularizado la deuda en ejecución. Acompaño Informe de Verificación de Pagos N° …". No pide el levantamiento del embargo, porque con plan de pagos la deuda no está cancelada.',
              'Los IVP regularizados que llegan por mail los sigue comunicando el sistema solo (pestaña Para firmar).'] },
    { id: 'e-ivp-unido', pregunta: '¿Tengo que subir el IVP al escrito?', claves: 'subir ivp pdf unido adjunto planilla calculo informe bancario detras',
      texto: ['No, si la app lo encontró en Gmail: queda tildado "Unir el PDF del IVP detrás del escrito" y va primero, antes de lo que subas. Subí solo lo demás (la planilla de cálculo o el informe bancario).',
              'Si destildás esa casilla, tenés que subir el IVP a mano.'] },
    { id: 'e-notificaciones', pregunta: '¿Qué modelos hay para cédulas, mandamientos y edictos?', claves: 'cedula nueva mandamiento juzgado paz edictos notifique publicacion devuelvo pido sentencia',
      texto: ['"SE LIBRE CEDULA" y "SE LIBRE NUEVA CEDULA" (al Juzgado de Paz que elijas), "SE LIBRE NUEVO MANDAMIENTO" (el juzgado que informó y el nuevo), "SE NOTIFIQUE POR EDICTOS" (domicilio y fecha de la notificación fallida) y "DEVUELVO PUBLICACION DE EDICTOS. PIDO SENTENCIA" (las fechas y los edictos los busca sola en el Boletín Oficial: ver la pregunta de los edictos).',
              'En todos, el texto del modelo viene cargado y lo podés editar antes de generar.'] },
    { id: 'e-edictos', pregunta: '¿Cómo devuelvo la publicación de edictos y pido sentencia?', claves: 'edictos boletin oficial publicacion primer ultimo dia quinto decimo devuelvo pido sentencia intimacion',
      texto: ['Elegí "DEVUELVO PUBLICACION DE EDICTOS. PIDO SENTENCIA" y el juicio. La app busca el expediente en el Boletín Oficial del Poder Judicial (edictos.justucuman.gov.ar), elige el edicto de la intimación de pago y completa sola el primer día, el último día y si es el quinto o el décimo.',
              'El primer y el último día se unen detrás del escrito, cada uno en una hoja como "Visualización de Edicto" (con la fecha de publicación y el enlace). No hace falta subir nada.',
              'Si el juicio tiene varios edictos (intimación, sentencia, planilla), elegí cuál en "Este juicio tiene … edictos". Los enlaces abren cada día en la página del Boletín para revisarlo.'],
      nota: 'Avisa si todavía se está publicando (por ejemplo, 3 de 5 días) o si el edicto no es de intimación. Si el Boletín no responde o no encuentra nada, completás las fechas y subís los edictos a mano, como antes; si subís archivos, van esos en lugar de los del Boletín.' },
    { id: 'e-oficios-cne-catastro', pregunta: '¿Cómo pido un oficio a la Cámara Nacional Electoral o a Catastro?', claves: 'cne camara nacional electoral juzgado electoral domicilio catastro colindantes numeracion oficial justicia',
      texto: ['"PIDO OFICIO A LA CNE" pide el domicilio del demandado a la Cámara Nacional Electoral (se encuentra buscando CNE, Cámara o Juzgado Electoral).',
              '"SE OFICIE A CATASTRO (INMUEBLES COLINDANTES)" se usa cuando el oficial de justicia informa que no hay numeración visible: pide a Catastro los datos de los inmuebles linderos del domicilio.'] },
    { id: 'e-cuaderno', pregunta: '¿Cómo hago un escrito para un cuaderno de prueba (A1, A2…)?', claves: 'cuaderno prueba a1 a2 a3 actor documental informativa expediente numero',
      texto: ['En Escritos, debajo de "Expediente o deudor", elegí en "Cuaderno" el cuaderno de prueba (A1, A2…; la A es del actor). Sirve para cualquier modelo y para el escrito genérico.',
              'El cuaderno se agrega al número del expediente del escrito ("EXPTE. N° 3624/26-A2"), al nombre del archivo y al SEGUIMIENTO del MAESTRO ("… (CUADERNO A2).").',
              'Si no va a un cuaderno, dejá "Expediente principal". El pedido de sentencia y el comunico de IVP van siempre al principal. En "Ofrezco prueba" el cuaderno también se elige en los datos del escrito.'] },
    { id: 'e-prueba', pregunta: '¿Cómo ofrezco prueba en un cuaderno de prueba (documental o informativa)?', claves: 'ofrezco prueba documental informativa instrumental cuaderno a1 a2 excepciones apertura contestacion oficio expediente administrativo',
      texto: ['Elegí "OFREZCO PRUEBA DOCUMENTAL" u "OFREZCO PRUEBA INFORMATIVA" y el juicio. La app busca tu contestación de excepciones (primero en el Drive y si no en el SAE) y copia lo que ofreciste en la sección PRUEBAS: la instrumental o documental en uno, la informativa en el otro. Arriba dice de qué archivo lo copió.',
              'Si no la encuentra, queda el texto habitual (en la informativa, completás el expediente administrativo). En "Variante del texto" podés pasar de la copia al texto habitual.',
              'En "Cuaderno de prueba" elegí A1, A2…: va pegado al número (3624/26-A1) y en el nombre del archivo.'] },
    { id: 'e-doy-cumplimiento', pregunta: '¿Cómo hago un DOY CUMPLIMIENTO?', claves: 'doy cumplimiento demanda firmada en blanco libre',
      texto: ['Elegí "DOY CUMPLIMIENTO". En "Variante del texto" elegí "Acompaño demanda firmada" o "En blanco (lo escribís vos)" y escribí el cuerpo. El adjunto es optativo.'] },
    { id: 'e-nuevos-modelos', pregunta: '¿Cómo se agrega un modelo nuevo?', claves: 'agregar modelo nuevo carpeta drive sellar',
      texto: ['Subí el escrito en Word a la carpeta MODELOS PARA LA APP del Drive con tus observaciones y avisale a Claude. Se carga como modelo, lo revisás y, cuando lo sellás, aparece en la lista.', 'Si al elegirlo dice que el servidor todavía no tiene el modelo, falta actualizar el Apps Script (nueva versión).'] }
  ]);

  agregar('honorarios', 'honorarios', [
    { id: 'h-pin-pausa', pregunta: '¿Cómo desactivo (o vuelvo a activar) el PIN de Honorarios?', claves: 'desactivar sacar quitar pin pausa sin pin activar reactivar volver a poner',
      texto: ['En Honorarios, arriba, tocá "Desactivar el PIN": te explica qué queda a la vista y te pide el PIN actual. Desde ese momento Honorarios se abre sin PIN en todos tus dispositivos y no se bloquea solo.',
              'El PIN no se borra. Para volver a usarlo, tocá "🔓 PIN desactivado · Volver a activarlo": es el mismo PIN de antes.',
              'Ojo: mientras está desactivado, cualquiera que use la app en tu teléfono, la Mac o la PC del trabajo ve los honorarios.'] },
    { id: 'h-pin', pregunta: '¿Cómo funciona el PIN de Honorarios? ¿Qué hago si lo olvido?', claves: 'pin clave bloqueo olvide cambiar contraseña',
      texto: ['La primera vez creás un PIN de 4 a 8 números. Lo controla el servidor; no se guarda en el teléfono. Se bloquea tras 10 minutos sin uso o 2 minutos fuera de la app, y 5 intentos fallidos lo bloquean 15 minutos.',
              '"Cambiar PIN" pide el actual y el nuevo. Si lo olvidaste, ejecutá borrarPinHonorarios() en Apps Script y la app te pide crear uno nuevo.'],
      nota: 'Honorarios necesita conexión.' },
    { id: 'h-buscar', pregunta: '¿Cómo busco un juicio en Honorarios?', claves: 'buscar buscador honorarios expediente deudor cuit fila planilla abrir en honorarios',
      texto: ['Arriba de las tarjetas está "Buscar en HONORARIOS": escribí el expediente, parte del nombre o el CUIT, como en la pestaña Buscar (tolera errores de tipeo). Mientras hay texto, se ven las filas de la planilla en lugar de las tarjetas.',
              'Cada fila muestra si está pendiente o cobrada, el monto, el último movimiento, "Abrir en HONORARIOS ↗" (va directo a la fila) y "Ver juicio". Los pendientes traen los mismos botones que el listado de la semana (Anotar, Reclamar, Cobro, Comprobante…); los cobrados, "Comprobante". Las filas sin saldo pendiente aparecen con su número de fila. Si no está, te ofrece agregarlo.',
              'Si en lugar de "Ver juicio" dice "Sin ficha: el expediente no está en el MAESTRO", es un juicio viejo que está en HONORARIOS pero no en el MAESTRO: no hay ficha para mostrar.',
              'Desde la pestaña Buscar también: al pie de los resultados está "Buscar … en Honorarios", y al abrir un juicio, el botón "Abrir en Honorarios". Si Honorarios está bloqueado, primero pide el PIN.'] },
    { id: 'h-registro', pregunta: '¿Cómo se completa solo el Registro de Honorarios de Fiscalía?', claves: 'registro honorarios fiscalia estado verificado expediente tramite mail gmail lunes verde presentacion 546',
      texto: ['Los lunes el sistema lee los mails de Fiscalía de Estado (fiscaliatucuman.gob.ar): "Tiene una respuesta a una presentación" (recibida y vinculada al expediente N° …) y "Registro de Honorarios de Abogados del Estado" (Trámite VERIFICADO). Para hacerlo en el momento: tarjeta "Registro de Honorarios (Fiscalía)" → "Revisar Gmail ahora".',
              'El mail no dice de qué juicio es. Se busca en el PDF de la nota que adjunta Fiscalía; si no, el formulario RH que armaste en la app esos días (si hay uno solo); si no, lo elegís vos con "Elegir juicio". "No es de honorarios" lo saca de la lista.',
              'En HONORARIOS anota el Nº en "N° EXPTE. REGISTRO DE HONORARIOS" y la fecha en "FECHA DE PRESENTACION", solo si la celda está vacía. Cuando Fiscalía lo da por VERIFICADO, pinta de verde la celda del Nº y la tarjeta queda verde. Si la celda ya tenía otro número, no la cambia y te avisa. Las notas quedan en la carpeta REGISTRO FISCALIA del Drive.'] },
    { id: 'h-etiqueta', pregunta: '¿Cómo creo la etiqueta de Gmail para los mails de Fiscalía?', claves: 'etiqueta gmail filtro fiscalia registro honorarios crear label',
      texto: ['En la computadora, en Gmail: tocá el ícono de opciones de la barra de búsqueda (las rayitas a la derecha). En "De" escribí fiscaliatucuman.gob.ar. En "Contiene las palabras" escribí: "Registro de Honorarios de Abogados del Estado" OR "respuesta a una presentación" (con las comillas).',
              'Tocá "Crear filtro". Marcá "Aplicar la etiqueta" → "Nueva etiqueta…" → REGISTRO HONORARIOS (exactamente así). Marcá también "Aplicar el filtro a las N conversaciones que coinciden" y tocá "Crear filtro".',
              'Listo: los mails nuevos y los viejos quedan en esa etiqueta. Mientras no exista, el sistema busca los mismos mails igual.'],
      nota: 'No marques "Omitir Recibidos" si querés seguir viéndolos en la bandeja.' },
    { id: 'h-tramitados', pregunta: '¿Qué muestra la tarjeta Tramitados de Honorarios? ¿Cómo elijo las fechas?', claves: 'tramitados honorarios esta semana semana pasada elegir fechas periodo desde hasta movimientos tramite pendiente imprimir app escritos facturas',
      texto: ['Muestra los juicios de HONORARIOS pendientes de cobro que tuvieron movimiento en el período. Arriba elegís: "Esta semana" (de lunes a hoy), "Semana pasada" o "📅 Elegir fechas" (desde y hasta, hasta un año) y tocás "Ver tramitados".',
              'Cuenta lo anotado en la columna TRAMITE PENDIENTE (líneas con fecha) y también lo hecho en la app aunque no lo hayas anotado: escritos generados y facturas. Esas líneas aparecen con 📱. Si ese día ya está anotado a mano, no se repite.',
              'Los cobrados salen de la lista. Con "🖨 Imprimir" sacás el listado del período.'] },
    { id: 'h-tarjetas', pregunta: '¿Qué hay en la pestaña Honorarios?', claves: 'tarjetas honorarios por cobrar panel',
      texto: ['Arriba, el total por cobrar y el botón "Abrir HONORARIOS ↗". Ocho tarjetas: Listado de la semana, Escritos y Formulario RH, Cobrado en el mes anterior, Tramitados, Para revisar, Agregar un juicio, Registro de Honorarios (Fiscalía) y Carta de pago, recibo y factura.',
              'Toda escritura en HONORARIOS pide confirmación y el PIN.'] },
    { id: 'h-listado', pregunta: '¿Qué es el listado de la semana?', claves: 'listado semana semanal pendientes domingo prioridad',
      texto: ['Se arma solo el domingo a la noche (con PDF). Muestra los honorarios pendientes ordenados: cuotas que vencen, prioridad (fondos embargados, orden de pago, fechas anotadas) y el resto por monto. Salen de la lista solo cuando se cobran.',
              'Cada juicio dice el último movimiento y "→ Tu próximo paso", y tiene: Anotar, Reclamar, Cobro, Cuotas, Comprobante, Formulario RH, Escrito y Fila ↗. Se puede imprimir.'] },
    { id: 'h-anotar', pregunta: '¿Cómo anoto un trámite en HONORARIOS?', claves: 'anotar tramite pendiente honorarios linea',
      texto: ['En el juicio del listado, "Anotar": escribí el texto o usá un botón rápido (LE MANDÉ MSJ…, PIDO ORDEN DE PAGO, ACTUALIZO PLANILLA…, PIDO EMBARGO…). "Anotar en HONORARIOS" agrega "- fecha: TEXTO" en TRAMITE PENDIENTE.'] },
    { id: 'h-reclamar', pregunta: '¿Cómo le reclamo los honorarios a un deudor por WhatsApp o mail?', claves: 'reclamar whatsapp mail mensaje deudor cobrar',
      texto: ['"Reclamar" arma un mensaje con la carátula, el monto y tus datos para transferencia. Elegí WhatsApp, Mail o Copiar; después te ofrece anotarlo en HONORARIOS.', 'Primero cargá tus datos en "Datos para transferencia" (titular, CUIT, banco, cuenta, CBU, alias).'] },
    { id: 'h-cobro', pregunta: '¿Cómo registro un cobro?', claves: 'cobro cobrar pago fecha de pago factura transferencia',
      texto: ['"Cobro": fecha, modo de pago y factura o recibo (y el comprobante si querés). Completa FECHA DE PAGO, MODO y FACTURA, pinta la fila de amarillo y anota "PAGARON HONORARIOS: $…".'] },
    { id: 'h-cuotas', pregunta: '¿Cómo cargo un plan de pago en cuotas?', claves: 'cuotas plan de pago cuota',
      texto: ['"Cuotas": cantidad (2 a 36), monto de cada una y vencimiento de la primera. Después "Cobrar cuota" registra cada una; con la última la fila queda cobrada. Entre cuota y cuota el juicio sale del listado hasta la semana del próximo vencimiento.'] },
    { id: 'h-comprobante', pregunta: '¿Cómo adjunto una factura, recibo o carta de pago?', claves: 'comprobante factura recibo carta de pago adjuntar',
      texto: ['"Comprobante" → "Subir un archivo": elegí el tipo, el número (optativo) y el PDF o foto. La factura va a FACTURAS del año; el recibo y la carta, a COMPROBANTES DE PAGO. Queda como enlace en la columna AGREGAR FACTURA/CARTA DE PAGO.'] },
    { id: 'h-generar-comprobante', pregunta: '¿Cómo genero una carta de pago o un recibo?', claves: 'generar crear carta de pago recibo honorarios firma sello pdf aportes cuota',
      texto: ['Tarjeta "Carta de pago, recibo y factura": buscá el juicio y elegí "Carta de pago" o "Recibo". También está el botón "Comprobante" en el listado de la semana y en los resultados del buscador de Honorarios. Sale con el demandado, el expediente y la nominación de HONORARIOS; podés cambiar quién paga (y si es el Sr., la Sra. o una empresa), el CUIT o DNI, sumar otros expedientes del mismo deudor (19633/24; 7133/25) y cargar honorarios y aportes.',
              'Carta de pago: el texto de tus cartas. Con "Con montos" dice "cancelación total y definitiva… por un monto de…"; si paga otra persona, agrega "abona a cuenta y orden del juicio". Recibo: pago total, a cuenta o de una cuota, con el monto en letras y la fecha.',
              'Abajo ves "Así queda"; con "Editar el texto" lo cambiás solo para ese comprobante. Al generar (con confirmación) se arma el PDF con tu firma y sello escaneados, se guarda en COMPROBANTES DE PAGO y queda enlazado en la columna AGREGAR FACTURA/CARTA DE PAGO. Nunca pisa uno anterior.'] },
    { id: 'h-factura-arca', pregunta: '¿Cómo hago la factura de honorarios?', claves: 'factura arca afip emitir factura c monotributo comprobantes en linea',
      texto: ['Tarjeta "Carta de pago, recibo y factura" (o el botón "Comprobante" del juicio) → "Factura (ARCA)": "Abrir ARCA" te lleva a la página para entrar con tu clave fiscal (la app no la pide ni la guarda). En "Comprobantes en línea" emití la Factura C (Concepto: Servicios).',
              'La app te muestra para copiar el receptor, el CUIT o DNI, el importe y tu texto para la descripción ("CANCELACION DE HONORARIOS PROFESIONALES… vs. [demandado]… DE LA [I°/II°] NOMINACION DEL CENTRO JUDICIAL [CAPITAL/CONCEPCION] POR EXPEDIENTE N° […]"). Las variables salen del juicio y las podés corregir arriba del texto; cada factura arranca de nuevo del modelo. "Copiar el texto" avisa si quedó algún [***] sin completar.',
              'Después, "Ya la emití: subir el PDF": queda en FACTURAS del año (entra en el control del reporte mensual) y enlazada en HONORARIOS.'] },
    { id: 'h-factura-donde', pregunta: '¿Dónde guardo la factura una vez emitida?', claves: 'donde guardo factura emitida pdf subir carpeta facturas guardar',
      texto: ['No la guardes a mano: en el mismo juicio, "Comprobante" → "Factura (ARCA)" → "Ya la emití: subir el PDF" y elegí el PDF que bajaste de ARCA.',
              'La app la guarda en la carpeta FACTURAS del año en el Drive y pone el enlace en la fila de HONORARIOS (si es para varios juicios, en cada uno). Así entra en el control de facturas del reporte mensual.'] },
    { id: 'h-factura-varios', pregunta: '¿Cómo hago una sola factura para dos o más juicios del mismo deudor?', claves: 'factura varios juicios dos expedientes mismo deudor sumar importe nominaciones enlazar',
      texto: ['Abrí "Factura (ARCA)" desde cualquiera de los juicios. En "Juicios de esta factura" aparecen los otros juicios del mismo deudor que están en HONORARIOS (mismo nombre o mismo CUIT): marcá los que cubre la factura. Si alguno no aparece, buscalo en "Agregar otro juicio".',
              'Cada juicio trae su expediente, nominación, centro e importe, y los podés corregir. El importe de la factura se suma solo y el texto pone la nominación de cada juicio (los del mismo juzgado van juntos: "POR EXPEDIENTE N° 1/24 Y 2/25"; los de otro juzgado siguen con "Y ANTE EL JUZGADO…").',
              'Al subir el PDF ("Ya la emití: subir el PDF") queda un solo archivo en FACTURAS y el enlace se agrega en la fila de HONORARIOS de cada juicio marcado. Si alguna fila cambió, no guarda nada y te avisa.'] },
    { id: 'h-escritos', pregunta: '¿Cómo hago un escrito de honorarios (orden de pago, embargo, planilla, regulación)?', claves: 'escrito orden de pago embargo planilla regulacion honorarios',
      texto: ['En "Escritos y Formulario RH" buscá el juicio y tocá "Escrito". Hay: Solicito orden de pago, Pido embargo ejecutorio por honorarios, Actualizo planilla por honorarios y Solicito regulación de honorarios. Calcula los aportes del 10 % cuando corresponde (sin IVA: Monotributista desde el 03/11/2026). Quedan en Para firmar → Honorarios y otros.'] },
    { id: 'h-rh', pregunta: '¿Cómo genero el Formulario RH (Registro de Honorarios, Res. 546)?', claves: 'formulario rh registro honorarios 546 fiscalia declaracion jurada',
      texto: ['En "Escritos y Formulario RH" buscá el juicio y tocá "Formulario RH". Busca las sentencias en el SAE y el IVP en tu Gmail (hasta un minuto). Compará los textos con la sentencia y cargá vos el "Monto a percibir". Lo que está entre corchetes hay que completarlo.',
              '"Generar formulario con firma y sello" arma el PDF en la carpeta REGISTRO DE HONORARIOS del demandado, con el IVP y las sentencias.'],
      nota: 'Es una declaración jurada que sale con tu firma: revisalo siempre.' },
    { id: 'h-actualizar', pregunta: '¿Cómo anoto en el MAESTRO y en HONORARIOS lo que generé?', claves: 'generados esta semana actualizar planillas maestro honorarios',
      texto: ['En "Generados esta semana", el panel "¿Actualizar el MAESTRO y HONORARIOS?" trae el texto (editable) y dos casillas. "Actualizar planillas" agrega la línea con la fecha de hoy. Si ya lo anotaste en el MAESTRO desde acá, "Presentado" no lo repite.'] },
    { id: 'h-cobrado', pregunta: '¿Dónde veo lo cobrado en el mes y el control de facturas?', claves: 'cobrado mes reporte facturas control iva neto',
      texto: ['La tarjeta "Cobrado en <mes>" lista los cobros, el reporte en PDF (se genera solo el primer día hábil del mes) y el control de facturas de la carpeta FACTURAS: cobros sin factura, facturas sin cobro, montos que no coinciden.'] },
    { id: 'h-revisar', pregunta: '¿Qué es "Para revisar"?', claves: 'para revisar diferencias cruce maestro sae no corresponde',
      texto: ['Diferencias entre HONORARIOS, el MAESTRO y el SAE: filas repetidas, cobrados sin FECHA DE PAGO, movimientos que faltan, juicios que faltan en HONORARIOS, etc. Corregí la planilla y el aviso desaparece solo; si no corresponde, tocá "No corresponde". El cruce con el SAE se hace cada 7 días ("Consultar SAE ahora" lo corre en el momento).'] },
    { id: 'h-agregar', pregunta: '¿Cómo agrego a HONORARIOS un juicio que no está?', claves: 'agregar juicio fila nueva honorarios',
      texto: ['Tarjeta "Agregar un juicio": buscalo en el MAESTRO, cargá el monto (si lo sabés) y la primera línea del TRAMITE PENDIENTE, y tocá "Agregar a HONORARIOS". Se inserta una fila nueva en orden alfabético.'] }
  ]);

  agregar('tablero', 'tablero', [
    { id: 't-que', pregunta: '¿Qué muestra el Tablero?', claves: 'tablero graficos numeros estadisticas resumen',
      texto: ['Juicios según el MAESTRO: totales (en trámite, con sentencia, en ejecución, cancelados) y gráficos de los últimos 12 meses (escritos, movimientos, sentencias, ejecución, demandas), por estado y por año.',
              'Honorarios según la planilla: cobrado en el año y por mes, por cobrar, promedio y modo de pago. Esta parte se ve solo después de entrar con el PIN en Honorarios.'] },
    { id: 't-usar', pregunta: '¿Cómo veo el número exacto de un gráfico?', claves: 'grafico barra numero ver tabla',
      texto: ['Tocá una barra para ver su número, o "Ver tabla" debajo del gráfico.'] }
  ]);

  agregar('informes', 'informes', [
    { id: 'i-pedir', pregunta: '¿Cómo pido un informe nuevo?', claves: 'informe pedir nuevo claude code reporte armar sin costo api',
      texto: ['Los informes se piden en Claude Code (en la Mac), con tus palabras. Por ejemplo: "Hacé un informe de todos los juicios ordenados por mayor demora, separados por año".',
              'Así no se gastan créditos de la API. Claude Code lee el MAESTRO (y el SAE si hace falta), arma el informe y lo guarda en el Drive (BORRADORES AUTOMATICOS/INFORMES).',
              'En la app: pestaña Informes → "Actualizar". Podés pedir que lo separe por año, por monto, por estado, por juzgado, etc.'] },
    { id: 'i-buscar', pregunta: '¿Cómo encuentro un informe?', claves: 'buscar informe encontrar etiqueta mes filtro',
      texto: ['Escribí en el buscador de la pestaña Informes: palabras del título, de lo que pediste, una etiqueta o el mes (ej.: "demoras 2024", "diciembre").',
              'Las etiquetas de arriba filtran con un toque. Los informes están ordenados del más nuevo al más viejo, agrupados por mes.'] },
    { id: 'i-usar', pregunta: '¿Qué puedo hacer con un informe abierto?', claves: 'imprimir pdf copiar excel csv ordenar filtrar compartir papelera borrar',
      texto: ['Tocá el título de una columna para ordenar (otra vez, al revés). "Filtrar las filas" deja solo las que tienen esas palabras.',
              '"Imprimir / PDF", "Copiar el texto" (para pegar en un mail o escrito), "Excel (CSV)" y "Compartir" usan lo que estás viendo (ordenado y filtrado).',
              'Tocá un expediente para abrir ese juicio. "Papelera" lo manda a la papelera del Drive (se recupera durante 30 días).'] }
  ]);

  agregar('conexion', '', [
    { id: 'c-que', pregunta: '¿Qué puedo hacer sin conexión?', claves: 'sin conexion offline sin señal internet',
      texto: ['Buscar y ver las fichas con la copia guardada en el teléfono. En Agenda y Seguimientos podés agregar, editar, marcar y borrar. En Para firmar podés tildar y marcar "Presentado" o "Descartar".',
              'Esos cambios quedan en la cola ("⏳ N cambios hechos sin conexión") y se envían solos, en orden, al volver la señal.'] },
    { id: 'c-no', pregunta: '¿Qué necesita conexión?', claves: 'necesita conexion no funciona sin señal',
      texto: ['Ver en SAE, Detalle de deuda, Cambiar estado, Imprimir juntos, Analizar, la constancia de ARCA, abrir los PDF, la pestaña Escritos, Honorarios y los números de honorarios del Tablero.'] },
    { id: 'c-vuelve', pregunta: '¿Qué pasa cuando vuelve la señal?', claves: 'vuelve señal enviar cola cambios',
      texto: ['Se envían los cambios pendientes y aparece "Se enviaron N cambios hechos sin conexión". Si el servidor rechaza alguno, la app te muestra cuáles. Lo marcado como presentado se anota con la fecha en que lo marcaste.'] }
  ]);

  return { VISTAS: VISTAS, SECCIONES: SECCIONES, GUIA: GUIA, buscar: buscar, deSeccion: deSeccion,
           seccionDeVista: seccionDeVista, nombreSeccion: nombreSeccion, nombreVista: nombreVista, clave: clave };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Ayuda;
