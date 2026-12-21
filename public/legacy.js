// Shown only by browsers that are too old for the page (they ignore type="module" scripts).
(function () {
  var app = document.getElementById('app');
  if (!app) return;
  var box = document.createElement('div');
  box.className = 'card error';
  var h = document.createElement('h2');
  h.appendChild(document.createTextNode('Browser zu alt'));
  var p = document.createElement('p');
  p.appendChild(document.createTextNode('Dieser Browser kann die Notfallangaben nicht anzeigen. Bitte ein aktuelles Handy oder einen aktuellen Browser verwenden.'));
  box.appendChild(h);
  box.appendChild(p);
  app.insertBefore(box, app.firstChild);
})();
