/* ── SERVICE WORKER · RODEN2 ───────────────────────────────────────────────────
   ÚNICO cometido: notificaciones push. No cachea, no intercepta fetch, no hace
   offline. La app sigue cargando exactamente igual que hoy — si este archivo
   fallara, lo único que se pierde son las notificaciones.

   Deliberadamente SIN lógica de negocio: no decide a quién le toca un aviso, no
   consulta elegibilidad y no marca nada como leído. Muestra lo que le mandan y
   abre la app donde corresponde.

   Va en `public/`, así que Vite lo copia tal cual a la raíz: se sirve en /sw.js
   con ámbito «/», que es el que necesita para gobernar toda la PWA.

   Servido como archivo estático, Cloudflare Pages lo entrega antes de aplicar el
   fallback SPA de _redirects. */

const DESTINO_POR_DEFECTO = '/avisos';

/* SA-021 · Destinos de navegación. Copia de src/lib/destinoSeguro.ts (el SW no importa módulos de la App;
   las pruebas de ambos comparten corpus). Solo rutas internas, limpias y sin ambigüedad. */
function rutaInternaSegura(url) {
  if (typeof url !== 'string' || url.length === 0 || url.length > 2048) return null;
  if (/[\u0000-\u0020\u007f-\u009f\u2028\u2029\\]/.test(url)) return null;
  if (url[0] !== '/' || url[1] === '/') return null;
  let actual = url;
  for (let i = 0; i < 3; i += 1) {
    let siguiente;
    try { siguiente = decodeURIComponent(actual); } catch (e) { return null; }
    if (siguiente === actual) break;
    actual = siguiente;
    if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029\\]/.test(actual) || actual.indexOf('//') === 0) return null;
  }
  try {
    const u = new URL(url, 'https://interno.invalid');
    if (u.origin !== 'https://interno.invalid' || u.pathname.indexOf('//') === 0) return null;
  } catch (e) { return null; }
  return url;
}


/* Toma el control cuanto antes: sin esto, la primera instalación no recibiría
   pushes hasta que se cerraran todas las pestañas de la PWA. */
self.addEventListener('install', (evento) => {
  evento.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(self.clients.claim());
});

/* ── PUSH ──────────────────────────────────────────────────────────────────────
   El payload viaja cifrado extremo a extremo (RFC 8291) y lo descifra el
   navegador antes de entregárnoslo. Aun así solo contiene lo justo para pintar
   la notificación: nunca RUT, correo, pulsaciones ni métricas. */
/* SA-027 · ¿Hay una persona con sesión en este dispositivo? La App lo anota en IndexedDB al entrar y al salir.
   Sin la marca (teléfono que nunca la escribió, IndexedDB no disponible) se asume que sí: igual que antes. */
function hayPersonaConSesion() {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined' || !indexedDB) { resolve(true); return; }
      const req = indexedDB.open('roden2-push', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('pendiente')) req.result.createObjectStore('pendiente');
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          const lectura = db.transaction('pendiente', 'readonly').objectStore('pendiente').get('sesion');
          lectura.onsuccess = () => { const v = lectura.result; db.close(); resolve(!(v && v.activa === false)); };
          lectura.onerror = () => { db.close(); resolve(true); };
        } catch (e) { db.close(); resolve(true); }
      };
      req.onerror = () => resolve(true);
      req.onblocked = () => resolve(true);
    } catch (e) { resolve(true); }
  });
}

self.addEventListener('push', (evento) => {
  evento.waitUntil(hayPersonaConSesion().then((hay) => (hay ? mostrarPush(evento) : mostrarSinSesion())));
});

/* Un aviso llegó cuando nadie tiene sesión aquí: es de la cuenta anterior. Se muestra algo neutro (el sistema
   exige mostrar una notificación) y NUNCA su contenido ni se confirma su entrega. */
function mostrarSinSesion() {
  return self.registration.showNotification('RODEN2', {
    body: 'Inicia sesión para ver tus avisos.',
    icon: '/icons/icon-192.png', badge: '/icons/icon-192.png',
    tag: 'roden2-sin-sesion', renotify: false, data: { url: '/login', popup_id: null, subscription_id: null },
  });
}

function mostrarPush(evento) {
  let datos = {};
  try { datos = evento.data ? evento.data.json() : {}; } catch { datos = {}; }

  const titulo = datos.title || 'RODEN2';
  const cuerpo = datos.message || '';
  const popupId = datos.popup_id || null;

  /* Los avisos de reservas (CRM) no son comunicaciones de Monitor: traen su propia
     dirección y etiqueta. Solo se aceptan rutas internas. */
  const propia = rutaInternaSegura(datos.url);
  const url = popupId ? `${DESTINO_POR_DEFECTO}?popup=${encodeURIComponent(popupId)}`
                      : (propia || DESTINO_POR_DEFECTO);

  const opciones = {
    body: cuerpo,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    /* `tag` con el popup_id: si por lo que sea llegaran dos pushes de la misma
       comunicación, el sistema reemplaza la notificación en vez de apilar dos.
       Es la última barrera de idempotencia, ya en el teléfono. */
    tag: popupId ? `roden2-${popupId}` : (typeof datos.tag === 'string' ? datos.tag : 'roden2'),
    renotify: false,
    data: { url, popup_id: popupId, subscription_id: datos.subscription_id || null },
  };

  /* showNotification es obligatorio: los navegadores penalizan —y iOS revoca—
     a quien recibe un push y no muestra nada. */
  return self.registration.showNotification(titulo, opciones)
    .then(() => confirmarEntrega(datos));
}

/* Avisa a la nube de que este dispositivo mostró la notificación. Es la única
   evidencia real de ENTREGA: que el servicio de push aceptara el mensaje no
   prueba que llegara a ningún teléfono.

   No marca leído. Nadie ha leído nada todavía.

   Sin sesión de Supabase —el SW se despierta sin usuario—, así que se identifica
   con el par (popup, suscripción) que venía en el propio payload cifrado: solo
   lo conoce quien recibió este push. Falla en silencio: perder la confirmación
   es irrelevante comparado con no mostrar el aviso. */
function confirmarEntrega(datos) {
  /* Reservas (CRM): confirma con el valor que vino en este mensaje. No marca leído. */
  if (datos.entrega && datos.anon_key && String(datos.entrega_url || '').startsWith('https://')) {
    return fetch(datos.entrega_url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': datos.anon_key,
        'Authorization': `Bearer ${datos.anon_key}`,
      },
      body: JSON.stringify({ entregado: datos.entrega }),
    }).catch(() => { /* silencio deliberado: ver cabecera */ });
  }
  if (!datos.popup_id || !datos.subscription_id || !datos.supabase_url || !datos.anon_key) {
    return Promise.resolve();
  }
  return fetch(`${datos.supabase_url}/rest/v1/rpc/confirmar_entrega_push`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': datos.anon_key,
      'Authorization': `Bearer ${datos.anon_key}`,
    },
    body: JSON.stringify({
      p_popup_id: datos.popup_id,
      p_subscription_id: datos.subscription_id,
    }),
  }).catch(() => { /* silencio deliberado: ver cabecera */ });
}

/* ── CLICK ─────────────────────────────────────────────────────────────────────
   Si la PWA ya está abierta se ENFOCA la ventana existente y se la lleva al
   aviso; abrir una segunda dejaría dos copias de la app conviviendo. Si está
   cerrada, se abre en el aviso directamente. */
/* EL RECADO. Qué comunicación quiso abrir la persona, guardado en IndexedDB
   porque es el único canal que sobrevive a todo: a que la App estuviera
   cerrada, a que el sistema reescriba la dirección y a que un `postMessage`
   llegue antes de que la App tenga a nadie escuchando.

   Medido en la prueba real del 04-09: el `start_url` del manifiesto es `/hoy` y
   el teléfono aterrizó en `/avisos`, así que la RUTA llegó pero el `?popup=`
   no. La URL, por tanto, no basta.

   Falla en silencio: perder el recado degrada a abrir el Centro de Avisos, no
   impide que la notificación abra la App. */
function guardarRecado(popupId) {
  if (!popupId) return Promise.resolve();
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open('roden2-push', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('pendiente')) {
          req.result.createObjectStore('pendiente');
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction('pendiente', 'readwrite');
          tx.objectStore('pendiente').put({ popupId: popupId, ts: Date.now() }, 'ultimo');
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror    = () => { db.close(); resolve(); };
        } catch (e) { db.close(); resolve(); }
      };
      req.onerror   = () => resolve();
      req.onblocked = () => resolve();
    } catch (e) { resolve(); }
  });
}

self.addEventListener('notificationclick', (evento) => {
  evento.notification.close();
  const datos = evento.notification.data || {};
  const destino = rutaInternaSegura(datos.url) || DESTINO_POR_DEFECTO;
  const popupId = datos.popup_id || null;

  evento.waitUntil((async () => {
    // PRIMERO el recado: si todo lo demás falla, la App lo encontrará igual.
    await guardarRecado(popupId);

    const mensaje = { tipo: 'roden2:abrir-aviso', url: destino, popup_id: popupId };
    const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });

    for (const ventana of ventanas) {
      if ('focus' in ventana) {
        try {
          await ventana.focus();
          /* El mensaje va SIEMPRE, también cuando `navigate` existe: puede
             estar y no llevar a ninguna parte, y entonces esto es lo único que
             despierta a la App. Antes iba en el `else`, así que en cuanto
             `navigate` existía nadie recibía nada. */
          try { ventana.postMessage(mensaje); } catch (e) { /* ventana muda */ }
          if ('navigate' in ventana) {
            try { await ventana.navigate(destino); } catch (e) { /* no navega */ }
          }
          return;
        } catch (e) { /* si falla el enfoque, se abre una ventana nueva */ }
      }
    }

    if (self.clients.openWindow) {
      const nueva = await self.clients.openWindow(destino);
      // La recién abierta puede no tener todavía a nadie escuchando; por eso el
      // recado de IndexedDB es la vía principal y esto solo un extra.
      if (nueva) { try { nueva.postMessage(mensaje); } catch (e) { /* arrancando */ } }
    }
  })());
});
