/* RODEN2 DEMO · accesos rápidos retirados (2026-12-22) para probar el login normal del socio.
   Solo borra lo que el acceso rápido había guardado en el dispositivo. Para restaurarlo: revertir este commit. */
try { localStorage.removeItem('r2demo_accesos'); } catch (e) {}
var viejo = document.getElementById('r2-acceso-rapido'); if (viejo) viejo.remove();
