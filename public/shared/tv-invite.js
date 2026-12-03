(function () {
  'use strict';
  window.PaisesInvite = {
    set(image, fallback, page, joinUrl, qrUrl) {
      const base = new URL(page).origin;
      fallback.textContent = 'Entrada manual — ' + page.replace(/^https?:\/\//i, '');
      fallback.hidden = false;
      image.hidden = true;
      image.onload = () => { image.hidden = false; };
      image.onerror = () => { image.hidden = true; };
      if (window.paisesQRImage) {
        try {
          image.src = window.paisesQRImage(joinUrl);
          return;
        } catch (error) {}
      }
      image.src = qrUrl || base + '/api/qr.png?url=' + encodeURIComponent(joinUrl) + '&scale=12';
    }
  };
})();
