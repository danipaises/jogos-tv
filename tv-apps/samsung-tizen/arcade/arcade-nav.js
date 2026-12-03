(function () {
  'use strict';
  var keys = { 13: 'Enter', 27: 'Escape', 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 10009: 'Escape' };
  function key(event) { return keys[event.keyCode] || event.key || ''; }
  function visible(root) {
    return Array.prototype.filter.call(root.querySelectorAll('button:not(:disabled), a[href], select:not(:disabled)'), function (item) {
      return item.getClientRects().length && !item.closest('[hidden], .hidden');
    });
  }
  function focusMove(controls, selected, direction) {
    if (!controls.length) return;
    var index = controls.indexOf(selected);
    if (index === -1) index = direction > 0 ? -1 : 0;
    controls[(index + direction + controls.length) % controls.length].focus();
  }
  function handle(event, controls) {
    var name = key(event), active = document.activeElement;
    if (name === 'ArrowUp' || name === 'ArrowDown') {
      focusMove(controls, active, name === 'ArrowUp' ? -1 : 1);
    } else if (name === 'ArrowLeft' || name === 'ArrowRight') {
      var step = name === 'ArrowLeft' ? -1 : 1;
      if (active.tagName === 'SELECT') {
        var options = Array.prototype.filter.call(active.options, function (option) { return !option.disabled && !option.hidden; });
        if (options.length) {
          var current = options.indexOf(active.options[active.selectedIndex]);
          active.value = options[(current + step + options.length) % options.length].value;
          active.dispatchEvent(new Event('change', { bubbles: true }));
        }
      } else focusMove(controls, active, step);
    } else if (name === 'Enter' && controls.indexOf(active) >= 0) {
      if (!event.repeat && active.tagName !== 'SELECT') active.click();
    } else return false;
    event.preventDefault();
    event.stopImmediatePropagation();
    return true;
  }
  window.ArcadeNav = { key: key, visible: visible, handle: handle };
})();
