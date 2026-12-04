// Runs only in browsers that cannot load the app's modules, and says so in plain words.
(function () {
  var app = document.getElementById('app');
  if (!app) return;
  var box = document.createElement('section');
  box.className = 'unsupported';
  var h1 = document.createElement('h1');
  h1.appendChild(document.createTextNode('Skillink needs a newer browser'));
  var p = document.createElement('p');
  p.appendChild(document.createTextNode('Open this page in the latest Chrome or Firefox, or update your browser, then try again.'));
  box.appendChild(h1);
  box.appendChild(p);
  app.replaceChildren ? app.replaceChildren(box) : (app.innerHTML = '', app.appendChild(box));
})();
