/* RODEN2 DEMO · accesos rápidos de la PWA. El paquete público solo contiene un bloque CIFRADO (AES-GCM, PBKDF2);
   sin el código de dispositivo, que solo tiene el propietario, no revela nada. Se activa una vez por dispositivo. */
(function () {
  var BLOQUE = '{"s":"+cIKbAHtPgFWjIH/uoDf7Q==","v":"ZAo2xIkAh2VWk86R","i":250000,"c":"7XNEdEzuI7vWotA3KpO7oLe6gkZkAU1+V0zsM8weg5dz8GwODjqwfY8sRrfyi3Sgwo/3AobkMPq+bntNgrLdyC1j4+gt2acSaSudKLeDEPG0XBNYLSmAdCPODqAxOpXP+ErKRRq1zGFRaiFRB8Svch7spsYWkarwh46LDKrIzn8XSwu341/veRCUzDa4S98p7xqPjxlTmAOlgXSAwJAvInsm5Rd0Z2+DFxhXzXCmQU0l5rEPzJv+FQMrE703vSnNUO1UmHYgAIBSDeaY2tgcWQJSNbQvwp4C8sD/s3tNExQqOTLOxSiZSrraR9hbpvrvAMnhLjh/0OgurQ9FLW5RL6GZN7ZO5AcuqTJpZWtRb34="}';
  var CLAVE = 'r2demo_accesos';
  var ETQ = { socio: 'Entrar como socio', profesor: 'Entrar como profesor', propietario: 'Entrar como propietario' };
  function b64(s) { var b = atob(s), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
  function fijar(el, v) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }
  async function descifrar(codigo) {
    var d = JSON.parse(BLOQUE), enc = new TextEncoder();
    var base = await crypto.subtle.importKey('raw', enc.encode(codigo), 'PBKDF2', false, ['deriveKey']);
    var k = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(d.s), iterations: d.i, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    var claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(d.v) }, k, b64(d.c));
    return JSON.parse(new TextDecoder().decode(claro));
  }
  function estilo(b, fondo) { b.style.cssText = 'background:' + fondo + ';color:#000;border:0;border-radius:10px;padding:12px 16px;font:600 14px -apple-system,Segoe UI,Arial,sans-serif;margin:4px 0;width:100%;'; }
  function panel() {
    var login = document.querySelector('input[type=email]') && document.querySelector('input[type=password]');
    var p = document.getElementById('r2-acceso-rapido');
    if (!login) { if (p) p.remove(); return; }
    if (p) return;
    p = document.createElement('div'); p.id = 'r2-acceso-rapido';
    p.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(env(safe-area-inset-bottom,0px) + 12px);z-index:99998;background:#111;border:1px solid #14e0d0;border-radius:14px;padding:10px 12px;color:#fff;font:13px -apple-system,Segoe UI,Arial,sans-serif;';
    var guardado = null; try { guardado = JSON.parse(localStorage.getItem(CLAVE) || 'null'); } catch (e) {}
    if (guardado) {
      ['socio', 'profesor', 'propietario'].forEach(function (rol) {
        var c = guardado[rol]; if (!c) return;
        var b = document.createElement('button'); b.type = 'button'; b.textContent = ETQ[rol]; estilo(b, '#14e0d0');
        b.onclick = function () {
          b.textContent = 'Entrando…';
          fijar(document.querySelector('input[type=email]'), c.usuario); fijar(document.querySelector('input[type=password]'), c.pass);
          var bt = Array.prototype.filter.call(document.querySelectorAll('button'), function (x) { return /iniciar sesi/i.test(x.innerText); })[0];
          if (bt) bt.click();
        };
        p.appendChild(b);
      });
      var o = document.createElement('div'); o.style.cssText = 'text-align:center;margin-top:4px;'; o.innerHTML = '<a href="#" style="color:#888;font-size:11px">Olvidar accesos de este dispositivo</a>';
      o.firstChild.onclick = function (e) { e.preventDefault(); localStorage.removeItem(CLAVE); p.remove(); panel(); };
      p.appendChild(o);
    } else {
      p.innerHTML = '<div style="margin-bottom:6px">Accesos rápidos RODEN2 DEMO · escribe tu código de dispositivo (una sola vez)</div>';
      var i = document.createElement('input'); i.type = 'text'; i.autocapitalize = 'off'; i.autocomplete = 'off'; i.setAttribute('data-r2', '1');
      i.style.cssText = 'width:100%;box-sizing:border-box;padding:10px;border-radius:8px;border:1px solid #444;background:#000;color:#fff;font-size:16px;margin-bottom:6px;';
      var b = document.createElement('button'); b.type = 'button'; b.textContent = 'Activar accesos rápidos'; estilo(b, '#14e0d0');
      var m = document.createElement('div'); m.style.cssText = 'color:#f88;margin-top:4px;min-height:14px;';
      b.onclick = function () { descifrar(i.value.trim()).then(function (x) { localStorage.setItem(CLAVE, JSON.stringify(x)); p.remove(); panel(); }).catch(function () { m.textContent = 'Código incorrecto.'; }); };
      p.appendChild(i); p.appendChild(b); p.appendChild(m);
    }
    document.body.appendChild(p);
  }
  new MutationObserver(panel).observe(document.documentElement, { childList: true, subtree: true }); panel();
})();
