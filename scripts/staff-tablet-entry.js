// Run before the exported staff app mounts, including its installed PWA entry.
// iPadOS may advertise itself as macOS; touch capability distinguishes it from
// desktop Macs. Native apps and the dedicated iPhone web app are unaffected.
(function () {
  var ipad = /iPad/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ipad) window.location.replace('/inventory' + window.location.search + window.location.hash);
}());
