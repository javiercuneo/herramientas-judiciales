(function (global) {
    'use strict';

    // ---------------------------------------------------------------------
    // Que una calculadora no quede, horas despues, con la configuracion del
    // caso anterior (Javier, 20/11/2026).
    //
    // EL PROBLEMA. En el tablero cada herramienta queda abierta y oculta
    // cuando se pasa a otra, asi que lo que se eligio para un caso sigue
    // puesto para el siguiente. «Hago un calculo con una fecha, sigo
    // laburando, vuelvo a la hora a calcular otra y me olvido que la deje en
    // por nota.» Nada en pantalla decia que eso no era lo de siempre.
    //
    // DOS COSAS, Y LAS DOS HACEN FALTA:
    //
    //   1. LA MARCA. Lo que no esta en su valor de siempre lleva el rotulo
    //      «cambiado», con texto y no solo color: con el uso diario el ojo
    //      se acostumbra a un color y deja de verlo.
    //
    //   2. LA VUELTA A CERO, CON RECUPERAR. Pasados MINUTOS sin tocar la
    //      herramienta, si lo cargado no es el estado de arranque, se limpia
    //      sola y deja un aviso con la hora y lo que habia, y un boton que lo
    //      devuelve. Lo seguro es lo que pasa por defecto, y no se pierde
    //      nada. Un borrado silencioso tenia su propia trampa: volver a los
    //      dieciseis minutos y no entender que paso.
    //
    // NO CALCULA NADA. Llama a funciones de la pantalla: `limpiar` es la
    // misma del boton Limpiar, `leer` y `poner` copian y reponen los campos.
    // Por eso no puede mover un numero; a lo sumo vuelve a hoy una fecha.
    //
    // LOS MINUTOS CUENTAN DESDE EL ULTIMO TOQUE, no desde que se abrio: el
    // que esta trabajando nunca pierde lo que tiene en la mano. Y el estado
    // de arranque lo da la pantalla en cada consulta (`cero`), con la fecha
    // de HOY: una pagina que quedo abierta de un dia para otro tiene la de
    // ayer, y eso tambien vuelve a cero.
    //
    // Uso:
    //   VueltaACero.instalar({
    //     contenedor: el panel del formulario (ahi va el aviso),
    //     limpiar:  function () {...},        // el boton Limpiar
    //     leer:     function () { return {...} },  // objeto plano
    //     poner:    function (estado) {...},
    //     cero:     function () { return {...} },  // mismo formato que leer
    //       --- o, en vez de `cero` ---
    //     enCero:   function () { return bool },   // cuando el cero no es un
    //                                              // objeto: renglones, datos
    //                                              // que el sistema carga solo
    //     resumen:  function (estado) { return 'texto corto' },
    //     marcas:   [{ elemento: nodo, distinto: function () { return bool } }]
    //               --- o una funcion que devuelve esa lista, si los
    //               elementos se crean y se borran (renglones) ---
    //   })
    //
    // Para las pantallas de pocos campos fijos, `VueltaACero.campos(ids)` arma
    // `leer` y `poner` desde los ids: valor, o tildado si es una casilla.
    // `poner` escribe todo y DESPUES avisa `input` y `change` a cada campo,
    // para que la pantalla haga lo que hace cuando la persona escribe:
    // mostrar lo que corresponde y calcular sola.
    // ---------------------------------------------------------------------

    var MINUTOS = 15;
    var CADA = 20 * 1000;           // cada cuanto se mira el reloj
    var GRACIA = 1000;              // ver ocultarSiEdita()
    var CLASE_MARCA = 'fuera-de-lo-habitual';
    var CLASE_AVISO = 'aviso-cero';

    // Igualdad de dos objetos planos sin depender del orden de las claves.
    function iguales(a, b) {
        return JSON.stringify(ordenar(a)) === JSON.stringify(ordenar(b));
    }
    function ordenar(v) {
        if (Array.isArray(v)) return v.map(ordenar);
        if (v && typeof v === 'object') {
            var o = {};
            Object.keys(v).sort().forEach(function (k) { o[k] = ordenar(v[k]); });
            return o;
        }
        return v;
    }

    function hora(fecha) {
        return String(fecha.getHours()).padStart(2, '0') + ':' +
               String(fecha.getMinutes()).padStart(2, '0');
    }

    function instalar(op) {
        var minutos = op.minutos || MINUTOS;
        var ultimo = Date.now();
        var guardado = null;
        var cuandoLimpio = 0;

        // ---- la marca ----------------------------------------------------
        // Un <span> en el DOM y no un ::after: el lector de pantalla lo lee
        // como parte del rotulo («Automatica, cambiado»).
        function marcar() {
            var lista = typeof op.marcas === 'function' ? op.marcas() : (op.marcas || []);
            lista.forEach(function (m) {
                var el = m.elemento;
                if (!el) return;
                var si = !!m.distinto();
                el.classList.toggle(CLASE_MARCA, si);
                var chip = el.querySelector(':scope > .marca-habitual');
                if (si && !chip) {
                    chip = document.createElement('span');
                    chip.className = 'marca-habitual';
                    chip.textContent = 'cambiado';
                    chip.title = 'No es el valor de arranque: revisá que sea lo que querés para este caso.';
                    el.appendChild(chip);
                } else if (!si && chip) {
                    chip.remove();
                }
            });
        }
        // Despues de los oyentes de la pantalla: un cambio de modalidad, por
        // ejemplo, destilda casillas que la marca tiene que ver ya destildadas.
        function marcarDespues() { setTimeout(marcar, 0); }

        // ---- el aviso ----------------------------------------------------
        function aviso() {
            return op.contenedor.querySelector(':scope > .' + CLASE_AVISO);
        }
        function ocultar() {
            var a = aviso();
            if (a) a.remove();
            guardado = null;
        }
        function avisar(antes, cuando) {
            ocultar();
            guardado = antes;
            var p = document.createElement('div');
            p.className = CLASE_AVISO;
            p.setAttribute('role', 'status');
            var texto = document.createElement('p');
            texto.textContent = 'Volvió a cero a las ' + hora(cuando) + ': pasaron ' + minutos +
                ' minutos sin usarla.' + (op.resumen ? ' Tenía ' + op.resumen(antes) + '.' : '');
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn-suave btn-chico';
            b.textContent = 'Recuperar lo anterior';
            b.addEventListener('click', function () {
                var estado = guardado;
                ocultar();
                if (estado) op.poner(estado);
                ultimo = Date.now();
                marcar();
            });
            p.appendChild(texto);
            p.appendChild(b);
            op.contenedor.insertBefore(p, op.contenedor.firstChild);
        }

        // ---- el reloj ----------------------------------------------------
        function revisar() {
            if (Date.now() - ultimo < minutos * 60 * 1000) return;
            if (op.enCero ? op.enCero() : iguales(op.leer(), op.cero())) return;
            var antes = op.leer();
            op.limpiar();
            // El reloj vuelve a empezar: sin esto la proxima revision, con el
            // mismo `ultimo`, podia limpiar otra vez y pisar lo guardado con
            // un estado que ya era casi el de cero.
            cuandoLimpio = ultimo = Date.now();
            avisar(antes, new Date(cuandoLimpio));
            marcar();
        }

        // El aviso se va cuando la persona empieza a cargar otro caso. Con
        // una gracia de un segundo: si la vuelta a cero la disparo el mismo
        // clic que llega a un campo, el `change` de ese clic no es «empezo
        // otro caso» y el aviso tiene que quedar a la vista.
        function ocultarSiEdita(e) {
            if (!aviso() || (e.target && e.target.closest && e.target.closest('.' + CLASE_AVISO))) return;
            if (Date.now() - cuandoLimpio < GRACIA) return;
            ocultar();
        }

        // Antes de anotar el toque, se mira si ya correspondia volver a cero:
        // el primer clic al volver no tiene que caer sobre el caso viejo.
        ['pointerdown', 'keydown', 'touchstart'].forEach(function (tipo) {
            document.addEventListener(tipo, function () { revisar(); ultimo = Date.now(); }, true);
        });
        ['input', 'change', 'wheel', 'scroll'].forEach(function (tipo) {
            document.addEventListener(tipo, function () { ultimo = Date.now(); }, { capture: true, passive: true });
        });
        ['input', 'change'].forEach(function (tipo) {
            op.contenedor.addEventListener(tipo, function (e) { ocultarSiEdita(e); marcarDespues(); });
        });
        op.contenedor.addEventListener('click', marcarDespues);
        document.addEventListener('visibilitychange', function () { if (!document.hidden) revisar(); });
        global.addEventListener('focus', revisar);
        setInterval(revisar, CADA);

        marcar();
        return { marcar: marcar, revisar: revisar };
    }

    function campos(ids) {
        function el(id) { return document.getElementById(id); }
        function esCasilla(e) { return e.type === 'checkbox' || e.type === 'radio'; }
        return {
            leer: function () {
                var o = {};
                ids.forEach(function (id) { var e = el(id); o[id] = esCasilla(e) ? e.checked : e.value; });
                return o;
            },
            poner: function (estado) {
                ids.forEach(function (id) {
                    var e = el(id);
                    if (esCasilla(e)) e.checked = !!estado[id]; else e.value = estado[id];
                });
                ids.forEach(function (id) {
                    el(id).dispatchEvent(new Event('input', { bubbles: true }));
                    el(id).dispatchEvent(new Event('change', { bubbles: true }));
                });
            }
        };
    }

    global.VueltaACero = { instalar: instalar, campos: campos, MINUTOS: MINUTOS };
})(window);
