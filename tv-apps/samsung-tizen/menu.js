(function () {
  'use strict';
  var cards = document.querySelectorAll('.game-card');
  cards[0].focus();
  document.addEventListener('keydown', function (event) {
    var key = event.keyCode;
    if (key >= 37 && key <= 40) {
      event.preventDefault();
      var index = Array.prototype.indexOf.call(cards, document.activeElement);
      if (index === -1) { cards[0].focus(); return; }
      var columns = window.innerWidth <= 720 ? 1 : 2;
      var next = index;
      if (key === 37 && index % columns > 0) next--;
      if (key === 39 && index % columns < columns - 1) next++;
      if (key === 38 && index >= columns) next -= columns;
      if (key === 40 && index + columns < cards.length) next += columns;
      if (next < cards.length) cards[next].focus();
    } else if (key === 13 && document.activeElement.matches('.game-card')) {
      event.preventDefault();
      document.activeElement.click();
    } else if (key === 10009 || key === 27) {
      try { if (window.tizen) window.tizen.application.getCurrentApplication().exit(); } catch (error) {}
    }
  });
})();
