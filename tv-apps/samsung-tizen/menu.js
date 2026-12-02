(function () {
  'use strict';
  var cards = document.querySelectorAll('.game-card');
  cards[0].focus();
  document.addEventListener('keydown', function (event) {
    var key = event.keyCode;
    if (key >= 37 && key <= 40) {
      event.preventDefault();
      cards[key === 37 || key === 38 ? 0 : 1].focus();
    } else if (key === 13 && document.activeElement.matches('.game-card')) {
      event.preventDefault();
      document.activeElement.click();
    } else if (key === 10009 || key === 27) {
      try { if (window.tizen) window.tizen.application.getCurrentApplication().exit(); } catch (error) {}
    }
  });
})();
