// Asks the service how it is, from the phone of whoever is looking. Kept on the front end's host so it can answer when the server cannot.
(function () {
  var now = document.getElementById('now');
  var say = function (up) { now.textContent = up ? 'The service is answering.' : 'The service is not answering from here. Check your connection, then try again in a few minutes.'; };
  fetch('/api/health', { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (b) { say(!!(b && b.ok)); })
    .catch(function () { say(false); });
})();
